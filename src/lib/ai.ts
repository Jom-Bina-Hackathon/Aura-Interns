import type { Memory, Person, TranscriptLine } from '../types';

/**
 * Client for our own /api functions, which hold the ILMU key on the server.
 * Every call fails soft: when the API is not configured or slow, callers fall
 * back to on-device behaviour (templates and the browser's own voice).
 */

let healthCache: Promise<{ ilmu: boolean }> | null = null;
export function aiHealth(): Promise<{ ilmu: boolean }> {
  if (!healthCache)
    healthCache = fetch('/api/health')
      .then((r) => (r.ok ? r.json() : { ilmu: false }))
      .catch(() => ({ ilmu: false }));
  return healthCache;
}

async function post<T>(path: string, body: unknown, timeoutMs = 12000): Promise<T | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export interface HintContext {
  elderName: string;
  person: Pick<Person, 'name' | 'relation' | 'about' | 'talkingPoints'>;
  memories: Pick<Memory, 'text' | 'createdAt'>[];
  transcript: TranscriptLine[];
  language: string;
  reason: string;
  /** Other people the elder knows, so Mira can untangle names. */
  family?: { name: string; relation: string }[];
}

/** A short whisper for the elder when they are stuck. */
export async function askHint(ctx: HintContext): Promise<string | null> {
  if (!(await aiHealth()).ilmu) return null;
  const r = await post<{ text: string }>('/api/mira', { task: 'hint', ...ctx }, 9000);
  return r?.text?.trim() || null;
}

export interface CallSummary {
  summary: string;
  memory: string;
  nextPoints: string[];
}

/** Proactive check after the elder speaks: should Mira step in, and with what? */
export async function assess(ctx: Omit<HintContext, 'reason'>): Promise<string | null> {
  if (!(await aiHealth()).ilmu) return null;
  const r = await post<{ help: boolean; whisper: string }>('/api/mira', { task: 'assess', ...ctx }, 7000);
  return r?.help && r.whisper ? r.whisper.trim() : null;
}

/** After the call: what happened, one thing to remember, and ideas for next time. */
export async function summariseCall(ctx: Omit<HintContext, 'reason'>): Promise<CallSummary | null> {
  if (!(await aiHealth()).ilmu) return null;
  return post<CallSummary>('/api/mira', { task: 'summary', ...ctx }, 20000);
}

/** Speech to text for one short audio chunk. */
export async function transcribe(audio: Blob, language: string, prompt?: string): Promise<string | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const q = new URLSearchParams({ language });
    if (prompt) q.set('prompt', prompt.slice(0, 200));
    const r = await fetch(`/api/asr?${q}`, {
      method: 'POST',
      headers: { 'Content-Type': audio.type || 'audio/webm' },
      body: audio,
      signal: ctl.signal,
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { text?: string };
    return j.text?.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Mira's voice from ILMU TTS, cached by text so repeated lines are free. */
export async function ttsAudio(text: string, language: string, timeoutMs = 6000, voice?: string): Promise<Blob | null> {
  const key = `/tts-cache/${language}/${voice ? voice + '/' : ''}${encodeURIComponent(text)}`;
  let cache: Cache | null = null;
  try {
    cache = await caches.open('anchor-tts');
    const hit = await cache.match(key);
    if (hit) return await hit.blob();
  } catch {
    cache = null;
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language, voice }),
      signal: ctl.signal,
    });
    if (!r.ok) return null;
    const blob = await r.blob();
    cache?.put(key, new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/mpeg' } })).catch(() => {});
    return blob;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}
