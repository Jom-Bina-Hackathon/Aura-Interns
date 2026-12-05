import type { VercelRequest, VercelResponse } from '@vercel/node';

/** Server-side ILMU client. The key never leaves the server. */
export const ILMU_BASE = process.env.ILMU_BASE_URL || 'https://api.ilmu.ai/v1';
export const ILMU_KEY = process.env.ILMU_API_KEY || '';
export const CHAT_MODEL = process.env.ILMU_CHAT_MODEL || 'ilmu-mini-v3.3';
export const ASR_MODEL = process.env.ILMU_ASR_MODEL || 'ilmu-asr-v4.2';
export const TTS_MODEL = process.env.ILMU_TTS_MODEL || 'ilmu-tts-v2.1';
export const TTS_VOICE = process.env.ILMU_TTS_VOICE || 'voice_1';

/**
 * Soft spend guard: a per-instance daily request budget. Serverless instances
 * are short-lived, so this is a brake, not a hard cap; the hard cap is the
 * prepaid credit itself (no auto top-up).
 */
const LIMIT = Number(process.env.ILMU_DAILY_LIMIT || 1500);
let day = '';
let used = 0;
export function underBudget(): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    used = 0;
  }
  used++;
  return used <= LIMIT;
}

export function guard(req: VercelRequest, res: VercelResponse): boolean {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST only' });
    return false;
  }
  if (!ILMU_KEY) {
    res.status(503).json({ error: 'ILMU is not configured on this server' });
    return false;
  }
  if (!underBudget()) {
    res.status(429).json({ error: 'Daily limit reached' });
    return false;
  }
  return true;
}

export async function chat(messages: { role: string; content: string }[], maxTokens = 160): Promise<string> {
  const r = await fetch(`${ILMU_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ILMU_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: CHAT_MODEL, messages, max_tokens: maxTokens, temperature: 0.4 }),
  });
  if (!r.ok) throw new Error(`ILMU chat ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
  return (j.choices?.[0]?.message?.content ?? '').trim();
}
