import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ILMU_BASE, ILMU_KEY, TTS_MODEL, TTS_VOICE, guard } from './_ilmu.js';

/** Mira's voice (ILMU TTS). Short lines only. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return;
  const { text, language, voice } = (req.body ?? {}) as { text?: string; language?: string; voice?: string };
  // Mira uses the default voice; the demo call can ask for one of ILMU's other voices.
  const useVoice = typeof voice === 'string' && /^voice_[1-9]$/.test(voice) ? voice : TTS_VOICE;
  if (!text || typeof text !== 'string' || text.length > 400) return res.status(400).json({ error: 'text 1-400 chars' });
  try {
    const r = await fetch(`${ILMU_BASE}/audio/speech`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ILMU_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: TTS_MODEL,
        voice: useVoice,
        input: text,
        response_format: 'mp3',
        speed: 0.9,
        language: language && /^(en|ms|zh)$/.test(language) ? language : 'auto',
        sample_rate: 24000,
      }),
    });
    if (!r.ok) return res.status(502).json({ error: `tts ${r.status}`, detail: (await r.text()).slice(0, 300) });
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.status(200).send(buf);
  } catch (e) {
    res.status(500).json({ error: String((e as Error).message) });
  }
}
