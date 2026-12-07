import { aiHealth, ttsAudio, transcribe } from './ai';
import type { Memory, Person, TranscriptLine } from '../types';

/* ------------------------------------------------------------------ voice */

let currentAudio: HTMLAudioElement | null = null;

function pickBrowserVoice(lang: string): SpeechSynthesisVoice | undefined {
  const voices = speechSynthesis.getVoices();
  const want = lang === 'ms' ? 'ms' : lang === 'zh' ? 'zh' : lang === 'ta' ? 'ta' : 'en';
  const female = /female|zira|samantha|karen|moira|tessa|google uk english female|serena|victoria/i;
  return (
    voices.find((v) => v.lang.toLowerCase().startsWith(want) && female.test(v.name)) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(want)) ??
    voices.find((v) => v.lang.toLowerCase().startsWith('en'))
  );
}

/** Speak with the browser's built-in voice. Free and offline. */
export function speakBrowser(text: string, lang = 'en', opts: { rate?: number; pitch?: number; voice?: SpeechSynthesisVoice } = {}) {
  return new Promise<void>((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = opts.voice ?? pickBrowserVoice(lang) ?? null;
    u.rate = opts.rate ?? 0.92;
    u.pitch = opts.pitch ?? 1.05;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
    // Some browsers never fire onend: resolve after a generous estimate.
    setTimeout(resolve, 1500 + text.length * 90);
  });
}

export function stopSpeaking() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  currentAudio?.pause();
  currentAudio = null;
}

/**
 * Mira speaks. Uses ILMU's Malaysian voice when the server has a key (cached,
 * so a caller's intro is only paid for once), else the browser's voice.
 */
let tapWaiting: { text: string; lang: string } | null = null;

/** Remember the last line Mira could not say, and say it on the next tap or key press. */
function sayOnNextTap(text: string, lang: string) {
  const first = !tapWaiting;
  tapWaiting = { text, lang };
  if (!first) return;
  const go = () => {
    window.removeEventListener('pointerdown', go, true);
    window.removeEventListener('keydown', go, true);
    const w = tapWaiting;
    tapWaiting = null;
    if (w) void miraSay(w.text, w.lang);
  };
  window.addEventListener('pointerdown', go, true);
  window.addEventListener('keydown', go, true);
}

export async function miraSay(
  text: string,
  lang = 'en',
  hooks: { onStart?: () => void; onEnd?: () => void; volume?: number; ttsTimeoutMs?: number } = {},
) {
  stopSpeaking();
  let started = false;
  const start = () => {
    if (!started) {
      started = true;
      hooks.onStart?.();
    }
  };
  try {
    const { ilmu } = await aiHealth();
    // ILMU's voice if it arrives quickly (or is cached); otherwise the browser's, so Mira is never late.
    const blob = ilmu ? await ttsAudio(text, lang, hooks.ttsTimeoutMs ?? 6000) : null;
    if (blob) {
      const a = new Audio(URL.createObjectURL(blob));
      a.volume = hooks.volume ?? 1;
      currentAudio = a;
      await new Promise<void>((resolve) => {
        a.onplaying = () => {
          tapWaiting = null; // sound works now: nothing old to catch up on
          start();
        };
        a.onended = () => resolve();
        a.onerror = () => resolve();
        a.play().catch((e: unknown) => {
          // The browser blocks sound until the person has touched the page:
          // say it on their next tap instead of staying silent.
          if ((e as { name?: string })?.name === 'NotAllowedError') sayOnNextTap(text, lang);
          resolve();
        });
      });
    } else {
      start();
      await speakBrowser(text, lang === 'auto' ? 'en' : lang);
    }
  } finally {
    start();
    hooks.onEnd?.();
  }
}

/* ------------------------------------------------------------- templates */

export function introLine(p: Pick<Person, 'name' | 'relation'>, direction: 'incoming' | 'outgoing' = 'incoming') {
  const who = p.relation ? `${p.name}, ${p.relation}` : p.name;
  return direction === 'incoming' ? `${who}, is calling.` : `Calling ${who}.`;
}

export function rememberLine(memories: Pick<Memory, 'text'>[]) {
  if (!memories.length) return '';
  return `Last time: ${memories[0].text}`;
}

/** Offline fallback hint: pick the talking point or memory that best matches what was just said. */
export function localHint(p: Person, memories: Memory[], transcript: TranscriptLine[]): string {
  const last = [...transcript].reverse().find((l) => l.who === 'caller')?.text.toLowerCase() ?? '';
  const words = new Set(last.split(/[^a-z0-9']+/).filter((w) => w.length > 3));
  const pool = [...memories.map((m) => m.text), ...p.talkingPoints, p.about ?? ''].filter(Boolean);
  let best = '';
  let bestScore = 0;
  for (const s of pool) {
    const score = s
      .toLowerCase()
      .split(/[^a-z0-9']+/)
      .filter((w) => words.has(w)).length;
    if (score > bestScore) {
      best = s;
      bestScore = score;
    }
  }
  if (best) return best;
  return `This is ${p.name}, ${p.relation}.${p.about ? ' ' + p.about : ''}`;
}

/* ------------------------------------------------------- stuck detection */

const STUCK_PHRASES = [
  /\bi (forgot|forget)\b/i,
  /\b(don'?t|do not|cannot|can'?t) (remember|recall)\b/i,
  /\bwho (is this|are you|is that)\b/i,
  /\bwhat'?s your name\b/i,
  /\bremind me\b/i,
  /\bi don'?t know\b/i,
  /\bmira\b/i,
  /\b(lupa|tak ingat|tidak ingat|siapa (ni|ini|tu))\b/i,
];

export function soundsStuck(text: string): boolean {
  return STUCK_PHRASES.some((re) => re.test(text));
}

/** The caller asked something the elder may need help with. */
export function isQuestion(text: string): boolean {
  return /\?\s*$/.test(text) || /^(did|do|have|remember|can you|are you|ingat|tahu)\b/i.test(text.trim());
}

/* -------------------------------------------------------------- listener */

/** Voice activity on a stream, as a 0..1 level, sampled by the caller. */
export function levelMeter(stream: MediaStream) {
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 1024;
  src.connect(an);
  const buf = new Float32Array(an.fftSize);
  return {
    level() {
      an.getFloatTimeDomainData(buf);
      let s = 0;
      for (const v of buf) s += v * v;
      return Math.sqrt(s / buf.length);
    },
    close() {
      ctx.close().catch(() => {});
    },
  };
}

export interface ListenerOptions {
  language: string;
  /** Names and recent words to bias recognition: the caller's name, family names. */
  hintWords: () => string;
  onLine: (line: TranscriptLine) => void;
  /** Voice activity changes, for "is anyone talking right now". */
  onVoice?: (speaking: boolean) => void;
}

export const SPEECH_LEVEL = 0.012;
const FRAME_MS = 50;
const END_PAUSE_MS = 700; // a pause this long ends a sentence
const MIN_SEG_MS = 900;
const MAX_SEG_MS = 14000;
const IDLE_RESET_MS = 8000; // throw away long silent segments
const MIN_VOICED_FRAMES = 6; // ~0.3 s of voice before we pay to transcribe

/** Short phrases speech recognisers often invent on silence or noise. */
const NOISE_TEXT = /^(thank you\.?|thanks\.?|terima kasih\.?|you\.?|bye\.?|\W*)$/i;

/**
 * Listens to one side of the call. The recorder runs continuously and is cut
 * at natural pauses (not every N seconds), so words are not chopped in half
 * and each sentence reaches ILMU speech to text as soon as it ends. Silent
 * stretches are dropped, so we only pay for speech.
 */
export function listenTo(stream: MediaStream, who: 'elder' | 'caller', opts: ListenerOptions) {
  let stopped = false;
  let rec: MediaRecorder | null = null;
  let meter: ReturnType<typeof levelMeter> | null = null;
  let tick = 0;
  let wait = 0;
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';

  let segStart = 0;
  let voicedFrames = 0;
  let lastVoiceAt = 0;
  let speaking = false;
  let seg = { send: false };

  const startSegment = (audioOnly: MediaStream) => {
    if (stopped) return;
    const mySeg = { send: false };
    seg = mySeg;
    voicedFrames = 0;
    lastVoiceAt = 0;
    segStart = Date.now();
    try {
      const r = new MediaRecorder(audioOnly, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 });
      const mine: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && mine.push(e.data);
      r.onstop = async () => {
        if (!stopped) startSegment(audioOnly);
        if (!mySeg.send || !mine.length) return;
        const text = await transcribe(new Blob(mine, { type: mine[0].type || 'audio/webm' }), opts.language, opts.hintWords());
        const clean = text?.trim() ?? '';
        if (clean.length > 1 && !NOISE_TEXT.test(clean) && !stopped) opts.onLine({ who, text: clean, at: Date.now() });
      };
      r.start();
      rec = r;
    } catch {
      wait = window.setTimeout(() => startSegment(audioOnly), 1000);
    }
  };

  const cut = (send: boolean) => {
    seg.send = send;
    if (rec?.state === 'recording') rec.stop();
  };

  const begin = () => {
    if (stopped) return;
    // The remote stream gets its tracks a moment after the call connects.
    if (!stream.getAudioTracks().length) {
      wait = window.setTimeout(begin, 500);
      return;
    }
    const audioOnly = new MediaStream(stream.getAudioTracks());
    meter = levelMeter(audioOnly);
    startSegment(audioOnly);
    tick = window.setInterval(() => {
      if (!meter || rec?.state !== 'recording') return;
      const now = Date.now();
      const voiced = meter.level() > SPEECH_LEVEL;
      if (voiced) {
        voicedFrames++;
        lastVoiceAt = now;
      }
      const isSpeaking = voiced || (lastVoiceAt > 0 && now - lastVoiceAt < 400);
      if (isSpeaking !== speaking) {
        speaking = isSpeaking;
        opts.onVoice?.(speaking);
      }
      const age = now - segStart;
      const hasSpeech = voicedFrames >= MIN_VOICED_FRAMES;
      if (hasSpeech && lastVoiceAt && now - lastVoiceAt > END_PAUSE_MS && age > MIN_SEG_MS) cut(true);
      else if (age > MAX_SEG_MS) cut(hasSpeech);
      else if (!hasSpeech && age > IDLE_RESET_MS) cut(false);
    }, FRAME_MS);
  };
  begin();

  return () => {
    stopped = true;
    clearTimeout(wait);
    clearInterval(tick);
    if (rec?.state === 'recording') rec.stop();
    meter?.close();
  };
}

/** How long the elder has been quiet, for "stuck after a question" detection. */
export function silenceWatcher(stream: MediaStream) {
  const audioOnly = new MediaStream(stream.getAudioTracks());
  if (!audioOnly.getAudioTracks().length) return { quietFor: () => 0, close: () => {} };
  const meter = levelMeter(audioOnly);
  let lastVoice = Date.now();
  const t = window.setInterval(() => {
    if (meter.level() > SPEECH_LEVEL) lastVoice = Date.now();
  }, 100);
  return {
    quietFor: () => Date.now() - lastVoice,
    close: () => {
      clearInterval(t);
      meter.close();
    },
  };
}

/* ----------------------------------------- browser speech recognition */

type SR = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
};

/** Fallback when ILMU is not set up: the browser's own recogniser on the elder's mic. */
export function browserRecognition(lang: string, onLine: (text: string) => void) {
  const Ctor = (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR })
    .SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition;
  if (!Ctor) return null;
  const r = new Ctor();
  r.lang = lang === 'ms' ? 'ms-MY' : lang === 'zh' ? 'zh-CN' : lang === 'ta' ? 'ta-IN' : 'en-GB';
  r.continuous = true;
  r.interimResults = false;
  let stopped = false;
  r.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) onLine(res[0].transcript.trim());
    }
  };
  r.onend = () => {
    if (!stopped) {
      try {
        r.start();
      } catch {
        /* already started */
      }
    }
  };
  r.onerror = () => {};
  try {
    r.start();
  } catch {
    return null;
  }
  return () => {
    stopped = true;
    r.stop();
  };
}
