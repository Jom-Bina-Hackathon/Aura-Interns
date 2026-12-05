import { useCallback, useEffect, useRef, useState } from 'react';
import { aiHealth, askHint } from './ai';
import {
  browserRecognition,
  isQuestion,
  listenTo,
  localHint,
  miraSay,
  silenceWatcher,
  soundsStuck,
  stopSpeaking,
} from './mira';
import type { Household, Memory, Person, TranscriptLine } from '../types';

interface Params {
  household: Household | null;
  person?: Person;
  memories: Memory[];
  /** Call is connected and both streams are flowing. */
  active: boolean;
  local?: MediaStream;
  remote?: MediaStream;
  /** Mirror captions to the other side of the call. */
  onCaption?: (who: string, text: string) => void;
}

const AUTO_COOLDOWN_MS = 20000;
const QUESTION_WAIT_MS = 7000;

/**
 * Mira during a call: listens to both sides (with consent), keeps a running
 * transcript, notices when the elder is stuck, and whispers a short hint.
 */
export function useMira({ household, person, memories, active, local, remote, onCaption }: Params) {
  const [bubble, setBubble] = useState<string>('');
  const [talking, setTalking] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [helps, setHelps] = useState(0);
  const [listening, setListening] = useState(false);
  const [lastHeard, setLastHeard] = useState<TranscriptLine | null>(null);

  const tRef = useRef<TranscriptLine[]>([]);
  const talkingRef = useRef(false);
  const lastHelpAt = useRef(0);
  const lastQuestionAt = useRef(0);
  const busy = useRef(false);
  const ctx = useRef({ household, person, memories, onCaption });
  ctx.current = { household, person, memories, onCaption };

  const settings = household?.settings;
  const lang = settings?.language ?? 'en';

  const say = useCallback(
    async (text: string, opts: { volume?: number } = {}) => {
      setBubble(text);
      ctx.current.onCaption?.('mira', text);
      talkingRef.current = true;
      setTalking(true);
      if (ctx.current.household?.settings.miraSpeaks ?? true) {
        await miraSay(text, ctx.current.household?.settings.language ?? 'en', { volume: opts.volume });
      } else {
        await new Promise((r) => setTimeout(r, 1200 + text.length * 40));
      }
      talkingRef.current = false;
      setTalking(false);
    },
    [],
  );

  const addLine = useCallback((line: TranscriptLine) => {
    tRef.current = [...tRef.current, line].slice(-80);
    setTranscript(tRef.current);
    if (line.who !== 'mira') {
      setLastHeard(line);
      ctx.current.onCaption?.(line.who, line.text);
    }
    if (line.who === 'caller' && isQuestion(line.text)) lastQuestionAt.current = Date.now();
    if (line.who === 'elder') lastQuestionAt.current = 0;
  }, []);

  const help = useCallback(
    async (reason: 'button' | 'phrase' | 'pause', force = false) => {
      const { person: p, memories: mem, household: h } = ctx.current;
      if (!p || !h || busy.current) return;
      const now = Date.now();
      if (!force && reason !== 'button' && now - lastHelpAt.current < AUTO_COOLDOWN_MS) return;
      busy.current = true;
      lastHelpAt.current = now;
      lastQuestionAt.current = 0;
      try {
        setBubble('Let me help…');
        setTalking(false);
        const { ilmu } = await aiHealth();
        const hint =
          (ilmu
            ? await askHint({
                elderName: h.elderName,
                person: p,
                memories: mem.filter((m) => m.personId === p.id).slice(0, 6),
                transcript: tRef.current.slice(-14),
                language: h.settings.language,
                reason:
                  reason === 'button'
                    ? 'they pressed the help button'
                    : reason === 'phrase'
                      ? 'they said they cannot remember'
                      : 'long pause after a question',
              })
            : null) ??
          localHint(
            p,
            mem.filter((m) => m.personId === p.id),
            tRef.current,
          );
        setHelps((n) => n + 1);
        addLine({ who: 'mira', text: hint, at: Date.now() });
        await say(hint, { volume: 0.85 });
      } finally {
        busy.current = false;
      }
    },
    [addLine, say],
  );

  /** Lines heard from the elder: check if they sound stuck. */
  const onElderLine = useCallback(
    (line: TranscriptLine) => {
      if (talkingRef.current) return; // that was Mira's own voice
      addLine(line);
      if (soundsStuck(line.text)) help('phrase');
    },
    [addLine, help],
  );

  // Listening (only with the family's switch on and the elder's consent).
  const allowed = !!(settings?.miraListens && settings?.elderConsent);
  useEffect(() => {
    if (!active || !allowed || !person) return;
    let stops: (() => void)[] = [];
    let cancelled = false;
    const hintWords = [person.name, household?.elderName, 'Mira'].filter(Boolean).join(', ');
    aiHealth().then(({ ilmu }) => {
      if (cancelled) return;
      if (ilmu) {
        if (local) stops.push(listenTo(local, 'elder', { language: lang, hintWords, onLine: onElderLine }));
        if (remote) stops.push(listenTo(remote, 'caller', { language: lang, hintWords, onLine: addLine }));
      } else {
        const stop = browserRecognition(lang, (text) => onElderLine({ who: 'elder', text, at: Date.now() }));
        if (stop) stops.push(stop);
      }
      setListening(stops.length > 0);
    });
    return () => {
      cancelled = true;
      stops.forEach((s) => s());
      stops = [];
      setListening(false);
    };
  }, [active, allowed, local, remote, person, household?.elderName, lang, onElderLine, addLine]);

  // Quiet too long after the caller asked something: step in.
  useEffect(() => {
    if (!active || !allowed || !local) return;
    const sw = silenceWatcher(local);
    const id = window.setInterval(() => {
      const q = lastQuestionAt.current;
      if (q && Date.now() - q > QUESTION_WAIT_MS && sw.quietFor() > QUESTION_WAIT_MS - 1000) help('pause');
    }, 1000);
    return () => {
      clearInterval(id);
      sw.close();
    };
  }, [active, allowed, local, help]);

  useEffect(() => () => stopSpeaking(), []);

  return { bubble, setBubble, talking, listening, transcript, helps, lastHeard, say, help, addLine, allowed };
}
