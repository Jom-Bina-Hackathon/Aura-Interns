import { supabaseFor } from './store';

/** Signalling messages between the devices of one household. */
export type Signal =
  | { t: 'ring'; callId: string; from: string; to: string; kind: 'voice' | 'video' }
  | { t: 'accept'; callId: string; from: string; to: string }
  | { t: 'decline'; callId: string; from: string; to: string }
  | { t: 'hangup'; callId: string; from: string; to: string }
  | { t: 'sdp'; callId: string; from: string; to: string; sdp: RTCSessionDescriptionInit }
  | { t: 'ice'; callId: string; from: string; to: string; cand: RTCIceCandidateInit }
  /** Live caption line, so the caller's screen can show what Mira hears and says. */
  | { t: 'caption'; callId: string; from: string; to: string; who: string; text: string }
  /** What Mira is doing on the elder's phone, so the caller sees it too. */
  | { t: 'mira'; callId: string; from: string; to: string; mode: string; text: string; tip?: string };

export interface Bus {
  send(msg: Signal): void;
  onSignal(cb: (msg: Signal) => void): () => void;
  /** Device ids currently online in this household ('elder' or a person id). */
  online(): Set<string>;
  onPresence(cb: (online: Set<string>) => void): () => void;
  close(): void;
}

/** Supabase Realtime broadcast + presence. */
function supabaseBus(householdId: string, selfId: string): Bus | null {
  const sb = supabaseFor(householdId);
  if (!sb) return null;
  const sigs = new Set<(m: Signal) => void>();
  const pres = new Set<(o: Set<string>) => void>();
  let online = new Set<string>();
  const ch = sb.channel(`call-${householdId}`, {
    config: { broadcast: { self: false }, presence: { key: selfId } },
  });
  ch.on('broadcast', { event: 'sig' }, ({ payload }) => {
    const m = payload as Signal;
    if (m.to === selfId) sigs.forEach((cb) => cb(m));
  });
  ch.on('presence', { event: 'sync' }, () => {
    online = new Set(Object.keys(ch.presenceState()));
    pres.forEach((cb) => cb(online));
  });
  ch.subscribe((status) => {
    if (status === 'SUBSCRIBED') ch.track({ at: Date.now() });
  });
  return {
    send: (m) => void ch.send({ type: 'broadcast', event: 'sig', payload: m }),
    onSignal: (cb) => {
      sigs.add(cb);
      return () => void sigs.delete(cb);
    },
    online: () => online,
    onPresence: (cb) => {
      pres.add(cb);
      cb(online);
      return () => void pres.delete(cb);
    },
    close: () => void sb.removeChannel(ch),
  };
}

/** Same-browser bus (two tabs), used for the demo household and when no backend is set up. */
function localBus(householdId: string, selfId: string): Bus {
  const ch = new BroadcastChannel(`anchor-call-${householdId}`);
  const sigs = new Set<(m: Signal) => void>();
  const pres = new Set<(o: Set<string>) => void>();
  const seen = new Map<string, number>();
  const online = () => {
    const now = Date.now();
    const s = new Set<string>([selfId]);
    seen.forEach((at, id) => now - at < 6000 && s.add(id));
    return s;
  };
  const beat = () => ch.postMessage({ hb: selfId });
  ch.onmessage = (e) => {
    const d = e.data;
    if (d?.hb) {
      const isNew = !seen.has(d.hb) || Date.now() - (seen.get(d.hb) ?? 0) > 6000;
      seen.set(d.hb, Date.now());
      if (isNew) {
        beat();
        pres.forEach((cb) => cb(online()));
      }
      return;
    }
    if (d?.t && d.to === selfId) sigs.forEach((cb) => cb(d as Signal));
  };
  beat();
  const timer = window.setInterval(() => {
    beat();
    pres.forEach((cb) => cb(online()));
  }, 3000);
  return {
    send: (m) => ch.postMessage(m),
    onSignal: (cb) => {
      sigs.add(cb);
      return () => void sigs.delete(cb);
    },
    online,
    onPresence: (cb) => {
      pres.add(cb);
      cb(online());
      return () => void pres.delete(cb);
    },
    close: () => {
      clearInterval(timer);
      ch.close();
    },
  };
}

export function openBus(householdId: string, selfId: string): Bus {
  return supabaseBus(householdId, selfId) ?? localBus(householdId, selfId);
}
