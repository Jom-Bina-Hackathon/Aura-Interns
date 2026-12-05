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
export async function miraSay(
  text: string,
  lang = 'en',
  hooks: { onStart?: () => void; onEnd?: () => void; volume?: number } = {},
) {
  stopSpeaking();
  hooks.onStart?.();
  try {
    const { ilmu } = await aiHealth();
    const blob = ilmu ? await ttsAudio(text, lang) : null;
    if (blob) {
      const a = new Audio(URL.createObjectURL(blob));
      a.volume = hooks.volume ?? 1;
      currentAudio = a;
      await new Promise<void>((resolve) => {
        a.onended = () => resolve();
        a.onerror = () => resolve();
        a.play().catch(() => resolve());
      });
    } else {
      await speakBrowser(text, lang);
    }
  } finally {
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
  /** Names to bias recognition: the caller's name, family names. */
  hintWords: string;
  onLine: (line: TranscriptLine) => void;
  /** Elder has been quiet for a while after the caller asked something. */
  onSilenceAfterQuestion?: () => void;
}

const CHUNK_MS = 7000;
const SPEECH_LEVEL = 0.012;

/**
 * Listens to one side of the call: records short chunks, skips silent ones
 * (so we only pay for speech), and sends the rest to ILMU speech to text.
 */
export function listenTo(stream: MediaStream, who: 'elder' | 'caller', opts: ListenerOptions) {
  let stopped = false;
  let rec: MediaRecorder | null = null;
  let meter: ReturnType<typeof levelMeter> | null = null;
  let tick = 0;
  let wait = 0;
  let voiced = 0;
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';

  const begin = () => {
    // The remote stream gets its tracks a moment after the call connects.
    if (stopped) return;
    if (!stream.getAudioTracks().length) {
      wait = window.setTimeout(begin, 500);
      return;
    }
    const audioOnly = new MediaStream(stream.getAudioTracks());
    meter = levelMeter(audioOnly);
    tick = window.setInterval(() => {
      if (meter && meter.level() > SPEECH_LEVEL) voiced++;
    }, 100);

    const cycle = () => {
      if (stopped) return;
      const chunks: Blob[] = [];
      voiced = 0;
      try {
        rec = new MediaRecorder(audioOnly, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 24000 });
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        rec.onstop = async () => {
          const hadSpeech = voiced >= 4; // at least ~0.4 s of voice in the chunk
          if (!stopped) cycle();
          if (!hadSpeech || !chunks.length) return;
          const text = await transcribe(new Blob(chunks, { type: chunks[0].type || 'audio/webm' }), opts.language, opts.hintWords);
          if (text && text.length > 1 && !stopped) opts.onLine({ who, text, at: Date.now() });
        };
        rec.start();
      } catch {
        // Track not ready yet: try again shortly.
        wait = window.setTimeout(cycle, 1000);
        return;
      }
      setTimeout(() => rec?.state === 'recording' && rec.stop(), CHUNK_MS);
    };
    cycle();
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
