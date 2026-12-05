import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ILMU_KEY, CHAT_MODEL, ASR_MODEL, TTS_MODEL } from './_ilmu.js';

export default function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ ok: true, ilmu: !!ILMU_KEY, models: { chat: CHAT_MODEL, asr: ASR_MODEL, tts: TTS_MODEL } });
}
