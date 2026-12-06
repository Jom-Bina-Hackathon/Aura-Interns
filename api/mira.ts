import type { VercelRequest, VercelResponse } from '@vercel/node';
import { chat, guard } from './_ilmu.js';

interface Line {
  who: 'elder' | 'caller' | 'mira';
  text: string;
}
interface Body {
  task: 'hint' | 'summary' | 'assess';
  family?: { name?: string; relation?: string }[];
  elderName?: string;
  person?: { name?: string; relation?: string; about?: string; talkingPoints?: string[] };
  memories?: { text: string; createdAt?: string }[];
  transcript?: Line[];
  language?: string;
  reason?: string;
}

const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);

const LANG_NAME: Record<string, string> = { en: 'English', ms: 'Bahasa Malaysia', zh: 'Mandarin', ta: 'Tamil' };

function context(b: Body) {
  const p = b.person ?? {};
  const elder = clip(b.elderName, 40) || 'the user';
  const caller = clip(p.name, 40) || 'the caller';
  const lines = (b.transcript ?? [])
    .slice(-14)
    .map((l) => `${l.who === 'elder' ? elder : l.who === 'caller' ? caller : 'Mira'}: ${clip(l.text, 300)}`)
    .join('\n');
  const facts = [
    `${caller} is ${elder}'s ${clip(p.relation, 60).replace(/^your\s+/i, '')}.`,
    p.about ? `About ${caller}: ${clip(p.about, 300)}` : '',
    p.talkingPoints?.length ? `Things to talk about: ${p.talkingPoints.slice(0, 6).map((t) => clip(t, 120)).join('; ')}` : '',
    b.memories?.length ? `From earlier calls: ${b.memories.slice(0, 6).map((m) => clip(m.text, 200)).join(' | ')}` : '',
    b.family?.length
      ? `Other people ${elder} knows: ${b.family.slice(0, 12).map((f) => `${clip(f.name, 40)} (${clip(f.relation, 40).replace(/^your\s+/i, `${elder}'s `)})`).join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
  return { elder, caller, lines, facts };
}

/** Mira's brain: one short, gentle hint during a call, or a summary after it. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res)) return;
  const b = (req.body ?? {}) as Body;
  const { elder, caller, lines, facts } = context(b);
  const lang = LANG_NAME[b.language ?? 'en'] ?? 'English';
  try {
    if (b.task === 'hint') {
      const text = await chat(
        [
          {
            role: 'system',
            content:
              `You are Mira, a warm companion inside a phone app for ${elder}, an older person living with dementia. ` +
              `${elder} is on a call with ${caller} and seems stuck. Whisper ONE short helpful prompt to ${elder} ` +
              `(max 22 words, in ${lang}), speaking to them as "you". Give the fact they are reaching for, or a gentle thing to say next. ` +
              `Use only the facts given; never invent. Never mention dementia, memory loss or that they forgot. No greetings, no emojis.`,
          },
          {
            role: 'user',
            content: `Facts:\n${facts}\n\nConversation so far:\n${lines || '(just started)'}\n\nWhy Mira is helping: ${clip(b.reason, 120) || 'pause after a question'}\n\nMira's whisper:`,
          },
        ],
        80,
      );
      return res.status(200).json({ text: text.replace(/^["']|["']$/g, '') });
    }

    if (b.task === 'assess') {
      // Proactive check after the elder replies: are they confused or reaching for something?
      const raw = await chat(
        [
          {
            role: 'system',
            content:
              `You are Mira, quietly supporting ${elder}, an older person living with dementia, during a call with ${caller}. ` +
              `Look at the last few lines. Decide if ${elder} is confused, lost, has the wrong person or fact, or is reaching for a name or detail. ` +
              `Most of the time they are fine: then help is false. Only help when it would clearly make the conversation easier. ` +
              `Reply with JSON only: {"help": boolean, "whisper": string}. whisper: max 18 words in ${lang}, to ${elder} as "you", ` +
              `giving the missing fact or a gentle next thing to say. Use only the facts given. Never mention memory or dementia.`,
          },
          { role: 'user', content: `Facts:\n${facts}\n\nConversation (latest last):\n${lines}` },
        ],
        90,
      );
      const m = raw.match(/\{[\s\S]*\}/);
      try {
        const j = m ? JSON.parse(m[0]) : {};
        return res.status(200).json({ help: !!j.help && !!j.whisper, whisper: clip(j.whisper, 200) });
      } catch {
        return res.status(200).json({ help: false, whisper: '' });
      }
    }

    if (b.task === 'summary') {
      const raw = await chat(
        [
          {
            role: 'system',
            content:
              `You help a family keep a gentle memory of calls for ${elder}, who lives with dementia. ` +
              `Reply with JSON only: {"summary": string, "memory": string, "nextPoints": string[]}. ` +
              `summary: 1-2 sentences for the family about the call. ` +
              `memory: one sentence Mira can say to ${elder} next time ${caller} calls, starting with "${caller}" (e.g. "${caller} told you ..."). ` +
              `nextPoints: up to 3 short things to talk about next time. Use only what was said. Write in ${lang}.`,
          },
          { role: 'user', content: `Facts:\n${facts}\n\nTranscript:\n${lines || '(no speech captured)'}` },
        ],
        260,
      );
      const m = raw.match(/\{[\s\S]*\}/);
      let out = { summary: '', memory: '', nextPoints: [] as string[] };
      if (m) {
        try {
          const j = JSON.parse(m[0]);
          out = {
            summary: clip(j.summary, 400),
            memory: clip(j.memory, 300),
            nextPoints: Array.isArray(j.nextPoints) ? j.nextPoints.slice(0, 3).map((s: unknown) => clip(s, 120)) : [],
          };
        } catch {
          out.summary = clip(raw, 400);
        }
      } else out.summary = clip(raw, 400);
      return res.status(200).json(out);
    }

    res.status(400).json({ error: 'unknown task' });
  } catch (e) {
    res.status(502).json({ error: String((e as Error).message).slice(0, 300) });
  }
}
