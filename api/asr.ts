import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ILMU_BASE, ILMU_KEY, ASR_MODEL, guard } from './_ilmu.js';

export const config = { api: { bodyParser: false } };

const MAX_BYTES = 2 * 1024 * 1024; // a few seconds of opus is ~50 KB; refuse anything big

async function readBody(req: VercelRequest): Promise<Buffer> {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    n += c.length;
    if (n > MAX_BYTES) throw new Error('too large');
    parts.push(c);
  }
  return Buffer.concat(parts);
}

/** Speech to text for one short chunk of call audio (ILMU ASR). */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return;
  try {
    const body = await readBody(req);
    if (body.length < 1000) return res.status(200).json({ text: '' });
    const type = String(req.headers['content-type'] || 'audio/webm').split(';')[0];
    const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'mp4' : type.includes('wav') ? 'wav' : 'webm';
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(body)], { type }), `chunk.${ext}`);
    form.append('model', ASR_MODEL);
    form.append('response_format', 'json');
    const lang = String(req.query.language || '');
    if (/^(en|ms|zh)$/.test(lang)) form.append('language', lang);
    const prompt = String(req.query.prompt || '').slice(0, 200);
    if (prompt) form.append('prompt', prompt);
    const r = await fetch(`${ILMU_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ILMU_KEY}` },
      body: form,
    });
    if (!r.ok) return res.status(502).json({ error: `asr ${r.status}`, detail: (await r.text()).slice(0, 300) });
    const j = (await r.json()) as { text?: string };
    res.status(200).json({ text: j.text ?? '' });
  } catch (e) {
    res.status(500).json({ error: String((e as Error).message) });
  }
}
