import type { Bus, Signal } from './bus';
import { notifyCall } from './push';

export type CallPhase = 'idle' | 'incoming' | 'outgoing' | 'connecting' | 'active' | 'ended';

export interface CallState {
  phase: CallPhase;
  callId?: string;
  /** The other side's device id ('elder' or a person id). */
  peer?: string;
  kind: 'voice' | 'video';
  direction?: 'incoming' | 'outgoing';
  startedAt?: number;
  answeredAt?: number;
  endReason?: 'hangup' | 'declined' | 'missed' | 'failed' | 'remote-hangup';
  local?: MediaStream;
  remote?: MediaStream;
  muted: boolean;
  cameraOff: boolean;
}

const TURN_URL = import.meta.env.VITE_TURN_URL as string | undefined;
const TURN_USER = import.meta.env.VITE_TURN_USERNAME as string | undefined;
const TURN_PASS = import.meta.env.VITE_TURN_CREDENTIAL as string | undefined;

function iceServers(): RTCIceServer[] {
  const s: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (TURN_URL) s.push({ urls: TURN_URL.split(','), username: TURN_USER, credential: TURN_PASS });
  return s;
}

const RING_TIMEOUT_MS = 45000;

/**
 * One call at a time between two devices of the same household, over WebRTC.
 * The caller rings, the callee accepts, then the caller sends the offer.
 */
export class CallEngine {
  state: CallState = { phase: 'idle', kind: 'video', muted: false, cameraOff: false };
  private listeners = new Set<(s: CallState) => void>();
  private captionListeners = new Set<(c: { who: string; text: string }) => void>();
  private miraListeners = new Set<(m: { mode: string; text: string; tip?: string }) => void>();
  private micGated = false;
  private pc?: RTCPeerConnection;
  private pendingIce: RTCIceCandidateInit[] = [];
  private ringTimer?: number;
  private reRing?: number;
  private finished = new Set<string>();
  /** Set by the family app so a ring also sends a push to a closed phone. */
  pushMeta?: { householdId: string; fromName: string; relation: string };
  private off: () => void;
  /** Transcript and help count of the last call, for the call-ended screen. */
  lastSession?: { transcript: import('../types').TranscriptLine[]; helps: number };

  constructor(
    readonly bus: Bus,
    readonly selfId: string,
  ) {
    this.off = bus.onSignal((m) => this.onSignal(m));
  }

  subscribe(cb: (s: CallState) => void) {
    this.listeners.add(cb);
    cb(this.state);
    return () => {
      this.listeners.delete(cb);
    };
  }
  onCaption(cb: (c: { who: string; text: string }) => void) {
    this.captionListeners.add(cb);
    return () => {
      this.captionListeners.delete(cb);
    };
  }
  private set(patch: Partial<CallState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((cb) => cb(this.state));
  }

  /** Start a call to another device in the household. */
  async call(peer: string, kind: 'voice' | 'video') {
    if (this.state.phase !== 'idle' && this.state.phase !== 'ended') return;
    const callId = crypto.randomUUID();
    this.set({
      phase: 'outgoing',
      callId,
      peer,
      kind,
      direction: 'outgoing',
      startedAt: Date.now(),
      answeredAt: undefined,
      endReason: undefined,
      remote: undefined,
      muted: false,
      cameraOff: kind === 'voice',
    });
    try {
      await this.getMedia(kind);
    } catch {
      /* calling without a mic still rings; we retry on connect */
    }
    const ring = () => this.bus.send({ t: 'ring', callId, from: this.selfId, to: peer, kind });
    ring();
    // Keep ringing: a phone that was asleep or just opened from a notification still catches it.
    this.reRing = window.setInterval(() => (this.state.phase === 'outgoing' ? ring() : clearInterval(this.reRing)), 2500);
    if (this.pushMeta && peer === 'elder') notifyCall({ ...this.pushMeta, to: peer, kind, callId });
    this.ringTimer = window.setTimeout(() => {
      if (this.state.phase === 'outgoing') {
        this.bus.send({ t: 'hangup', callId, from: this.selfId, to: peer });
        this.finish('missed');
      }
    }, RING_TIMEOUT_MS);
  }

  /** Answer the ringing incoming call. */
  async answer() {
    const { callId, peer, kind } = this.state;
    if (this.state.phase !== 'incoming' || !callId || !peer) return;
    this.set({ phase: 'connecting', answeredAt: Date.now() });
    try {
      await this.getMedia(kind);
    } catch {
      /* continue without local media: still hear the caller */
    }
    this.createPc();
    this.bus.send({ t: 'accept', callId, from: this.selfId, to: peer });
  }

  decline() {
    const { callId, peer } = this.state;
    if (!callId || !peer) return;
    this.bus.send({ t: 'decline', callId, from: this.selfId, to: peer });
    this.finish('declined');
  }

  hangup() {
    const { callId, peer, phase } = this.state;
    if (!callId || !peer || phase === 'idle' || phase === 'ended') return;
    this.bus.send({ t: 'hangup', callId, from: this.selfId, to: peer });
    this.finish(phase === 'outgoing' ? 'missed' : 'hangup');
  }

  onMira(cb: (m: { mode: string; text: string; tip?: string }) => void) {
    this.miraListeners.add(cb);
    return () => {
      this.miraListeners.delete(cb);
    };
  }

  sendMira(mode: string, text: string, tip?: string) {
    const { callId, peer } = this.state;
    if (!callId || !peer) return;
    this.bus.send({ t: 'mira', callId, from: this.selfId, to: peer, mode, text, tip });
  }

  /** Silence our mic while Mira talks, so the caller isn't talked over and Mira isn't transcribed. */
  gateMic(on: boolean) {
    this.micGated = on;
    this.state.local?.getAudioTracks().forEach((t) => (t.enabled = !on && !this.state.muted));
  }

  sendCaption(who: string, text: string) {
    const { callId, peer } = this.state;
    if (!callId || !peer) return;
    this.bus.send({ t: 'caption', callId, from: this.selfId, to: peer, who, text });
  }

  toggleMute() {
    const muted = !this.state.muted;
    this.state.local?.getAudioTracks().forEach((t) => (t.enabled = !muted && !this.micGated));
    this.set({ muted });
  }

  toggleCamera() {
    const cameraOff = !this.state.cameraOff;
    this.state.local?.getVideoTracks().forEach((t) => (t.enabled = !cameraOff));
    this.set({ cameraOff });
  }

  reset() {
    if (this.state.phase === 'ended') this.set({ phase: 'idle' });
  }

  destroy() {
    this.hangup();
    this.off();
  }

  /* ---------------------------------------------------------------- */

  private async getMedia(kind: 'voice' | 'video') {
    if (this.state.local) return this.state.local;
    const local = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: kind === 'video' ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false,
    });
    this.set({ local });
    return local;
  }

  private createPc() {
    this.pc?.close();
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    this.pc = pc;
    this.pendingIce = [];
    const remote = new MediaStream();
    this.set({ remote });
    pc.ontrack = (e) => {
      e.streams[0]?.getTracks().forEach((t) => remote.addTrack(t));
      if (!e.streams[0]) remote.addTrack(e.track);
      this.set({ remote });
    };
    pc.onicecandidate = (e) => {
      const { callId, peer } = this.state;
      if (e.candidate && callId && peer)
        this.bus.send({ t: 'ice', callId, from: this.selfId, to: peer, cand: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') this.set({ phase: 'active', answeredAt: this.state.answeredAt ?? Date.now() });
      if (pc.connectionState === 'failed') {
        this.hangup();
        this.set({ endReason: 'failed' });
      }
    };
    this.state.local?.getTracks().forEach((t) => pc.addTrack(t, this.state.local!));
    // Receive video even on a voice call from our side, so the other side can show their face.
    if (!this.state.local?.getVideoTracks().length && this.state.kind === 'video')
      pc.addTransceiver('video', { direction: 'recvonly' });
    if (!this.state.local?.getAudioTracks().length) pc.addTransceiver('audio', { direction: 'recvonly' });
    return pc;
  }

  private async onSignal(m: Signal) {
    if (m.t === 'ring') {
      if (m.callId === this.state.callId || this.finished.has(m.callId)) return; // repeat of a ring we know
      if (this.state.phase !== 'idle' && this.state.phase !== 'ended') {
        this.bus.send({ t: 'decline', callId: m.callId, from: this.selfId, to: m.from });
        return;
      }
      this.state.local?.getTracks().forEach((t) => t.stop());
      this.set({
        phase: 'incoming',
        callId: m.callId,
        peer: m.from,
        kind: m.kind,
        direction: 'incoming',
        startedAt: Date.now(),
        answeredAt: undefined,
        endReason: undefined,
        local: undefined,
        remote: undefined,
        muted: false,
        cameraOff: m.kind === 'voice',
      });
      return;
    }
    if (m.callId !== this.state.callId) return;
    switch (m.t) {
      case 'accept': {
        clearTimeout(this.ringTimer);
        clearInterval(this.reRing);
        this.set({ phase: 'connecting', answeredAt: Date.now() });
        try {
          await this.getMedia(this.state.kind);
        } catch {
          /* no mic */
        }
        const pc = this.createPc();
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.bus.send({ t: 'sdp', callId: m.callId, from: this.selfId, to: m.from, sdp: offer });
        break;
      }
      case 'sdp': {
        const pc = this.pc ?? this.createPc();
        await pc.setRemoteDescription(m.sdp);
        for (const c of this.pendingIce) await pc.addIceCandidate(c).catch(() => {});
        this.pendingIce = [];
        if (m.sdp.type === 'offer') {
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          this.bus.send({ t: 'sdp', callId: m.callId, from: this.selfId, to: m.from, sdp: ans });
        }
        break;
      }
      case 'ice': {
        if (this.pc?.remoteDescription) await this.pc.addIceCandidate(m.cand).catch(() => {});
        else this.pendingIce.push(m.cand);
        break;
      }
      case 'decline':
        this.finish('declined');
        break;
      case 'hangup':
        this.finish(this.state.phase === 'incoming' ? 'missed' : 'remote-hangup');
        break;
      case 'caption':
        this.captionListeners.forEach((cb) => cb({ who: m.who, text: m.text }));
        break;
      case 'mira':
        this.miraListeners.forEach((cb) => cb({ mode: m.mode, text: m.text, tip: m.tip }));
        break;
    }
  }

  private finish(reason: CallState['endReason']) {
    clearTimeout(this.ringTimer);
    clearInterval(this.reRing);
    if (this.state.callId) this.finished.add(this.state.callId);
    this.pc?.close();
    this.pc = undefined;
    this.state.local?.getTracks().forEach((t) => t.stop());
    this.set({ phase: 'ended', endReason: reason, local: undefined });
  }
}
