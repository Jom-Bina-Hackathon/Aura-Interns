import { useCallback, useEffect, useRef, useState } from 'react';
import { aiHealth, askHint, assess } from './ai';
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

/** What Mira is doing right now. Both people on the call see this. */
export type MiraMode = 'off' | 'listening' | 'thinking' | 'waiting' | 'speaking';

interface Params {
  household: Household | null;
  person?: Person;
  /** Everyone the elder knows, for name reminders. */
  people?: Person[];
  memories: Memory[];
  /** Call is connected and both streams are flowing. */
  active: boolean;
  local?: MediaStream;
  remote?: MediaStream;
  /** Mirror transcript lines to the other side of the call. */
  onCaption?: (who: string, text: string) => void;
  /** Mirror Mira's state to the other side of the call. */
  onMiraState?: (mode: MiraMode, text: string, tip?: string) => void;
  /** Silence the elder's mic while Mira talks. */
  gateMic?: (on: boolean) => void;
}

const AUTO_COOLDOWN_MS = 15000;
const QUESTION_WAIT_MS = 6000;
const GAP_MS = 900; // both sides quiet this long = a natural gap to speak in
const LULL_MS = 15000;
const NAME_COOLDOWN_MS = 60000;

type Reason = 'button' | 'phrase' | 'pause' | 'assess';

/**
 * Mira during a call.
 * - Listens to both sides (with consent) and keeps a transcript.
 * - Steps in when the elder is stuck: a stuck phrase, a long pause after a
 *   question, a smarter check after each reply, or the help button.
 * - Waits for a natural gap before speaking, mutes the elder's mic while she
 *   talks, and tells both screens when she is listening, thinking or speaking.
 * - Quietly shows (without speaking) who a name is, and a topic in a lull.
 */
export function useMira({ household, person, people = [], memories, active, local, remote, onCaption, onMiraState, gateMic }: Params) {
  const [bubble, setBubbleState] = useState('');
  const [mode, setModeState] = useState<MiraMode>('listening');
  const [tip, setTipState] = useState('');
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [helps, setHelps] = useState(0);
  const [listening, setListening] = useState(false);
  const [lastHeard, setLastHeard] = useState<TranscriptLine | null>(null);

  const tRef = useRef<TranscriptLine[]>([]);
  const modeRef = useRef<MiraMode>('listening');
  const bubbleRef = useRef('');
  const tipRef = useRef('');
  const lastMiraAt = useRef(0);
  const lastHelpAt = useRef(0);
  const lastQuestionAt = useRef(0);
  const namesShownAt = useRef(new Map<string, number>());
  const busy = useRef(false);
  const assessTimer = useRef(0);
  const quiet = useRef<{ elder: () => number; caller: () => number }>({ elder: () => 99999, caller: () => 99999 });
  const ctx = useRef({ household, person, people, memories, onCaption, onMiraState, gateMic });
  ctx.current = { household, person, people, memories, onCaption, onMiraState, gateMic };

  const settings = household?.settings;
  const lang = settings?.language ?? 'en';

  const publish = () => ctx.current.onMiraState?.(modeRef.current, bubbleRef.current, tipRef.current);
  const setMode = (m: MiraMode) => {
    modeRef.current = m;
    setModeState(m);
    publish();
  };
  const setBubble = useCallback((text: string) => {
    bubbleRef.current = text;
    setBubbleState(text);
    publish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setTip = (text: string) => {
    tipRef.current = text;
    setTipState(text);
    publish();
  };

  /** Wait until neither side is talking (or give up after maxMs). */
  const waitForGap = async (maxMs: number) => {
    const until = Date.now() + maxMs;
    while (Date.now() < until) {
      if (quiet.current.elder() > GAP_MS && quiet.current.caller() > GAP_MS) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };

  /** Mira speaks to the elder: waits for a gap, mutes the elder's mic, shows "speaking" on both screens. */
  const say = useCallback(async (text: string, opts: { volume?: number; gapMs?: number } = {}) => {
    setBubble(text);
    lastMiraAt.current = Date.now();
    const h = ctx.current.household;
    if (!(h?.settings.miraSpeaks ?? true)) {
      setMode('speaking');
      await new Promise((r) => setTimeout(r, 1500 + text.length * 45));
      setMode('listening');
      return;
    }
    const maxWait = opts.gapMs ?? 5000;
    if (quiet.current.elder() <= GAP_MS || quiet.current.caller() <= GAP_MS) setMode('waiting');
    const gap = await waitForGap(maxWait);
    if (!gap && maxWait > 2000) {
      // Still talking after a long wait: leave it as a caption, don't talk over them.
      setMode('listening');
      return;
    }
    await miraSay(text, h?.settings.language ?? 'en', {
      volume: opts.volume,
      ttsTimeoutMs: 3000,
      onStart: () => {
        ctx.current.gateMic?.(true);
        setMode('speaking');
      },
    });
    ctx.current.gateMic?.(false);
    lastMiraAt.current = Date.now();
    setMode('listening');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const familyList = () => ctx.current.people.map((p) => ({ name: p.name, relation: p.relation }));

  const help = useCallback(
    async (reason: Reason, force = false, preset?: string) => {
      const { person: p, memories: mem, household: h } = ctx.current;
      if (!p || !h || busy.current) return;
      const now = Date.now();
      if (!force && reason !== 'button' && now - lastHelpAt.current < AUTO_COOLDOWN_MS) return;
      busy.current = true;
      lastHelpAt.current = now;
      lastQuestionAt.current = 0;
      try {
        let hint = preset ?? null;
        if (!hint) {
          setMode('thinking');
          const { ilmu } = await aiHealth();
          hint =
            (ilmu
              ? await askHint({
                  elderName: h.elderName,
                  person: p,
                  memories: mem.filter((m) => m.personId === p.id).slice(0, 6),
                  transcript: tRef.current.slice(-14),
                  language: h.settings.language,
                  family: familyList(),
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
        }
        setHelps((n) => n + 1);
        addLine({ who: 'mira', text: hint, at: Date.now() });
        await say(hint, { volume: 0.9, gapMs: reason === 'button' ? 1500 : 5000 });
      } finally {
        busy.current = false;
        if (modeRef.current === 'thinking' || modeRef.current === 'waiting') setMode('listening');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addLine, say],
  );

  /** Quiet reminder (no voice) when the caller mentions someone the elder knows. */
  const nameReminder = (text: string) => {
    const lower = ` ${text.toLowerCase()} `;
    for (const other of ctx.current.people) {
      const first = other.name.toLowerCase().replace(/^(mrs?|ms|dr)\.?\s+/, '');
      if (!first) continue;
      const re = new RegExp(`[^a-z]${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^a-z]`);
      if (!re.test(lower)) continue;
      const last = namesShownAt.current.get(other.id) ?? 0;
      if (Date.now() - last < NAME_COOLDOWN_MS) continue;
      namesShownAt.current.set(other.id, Date.now());
      const about = other.id !== ctx.current.person?.id && other.about ? ' ' + other.about.split('.')[0] + '.' : '';
      setTip(`${other.name} is ${other.relation}.${about}`);
      return;
    }
  };

  /** After the elder replies, ask ILMU whether they seem stuck (debounced, with a cooldown). */
  const scheduleAssess = () => {
    clearTimeout(assessTimer.current);
    assessTimer.current = window.setTimeout(async () => {
      const { person: p, household: h, memories: mem } = ctx.current;
      if (!p || !h || busy.current || Date.now() - lastHelpAt.current < AUTO_COOLDOWN_MS) return;
      const recent = tRef.current.slice(-8);
      if (!recent.some((l) => l.who === 'caller')) return;
      const whisper = await assess({
        elderName: h.elderName,
        person: p,
        memories: mem.filter((m) => m.personId === p.id).slice(0, 6),
        transcript: recent,
        language: h.settings.language,
        family: familyList(),
      });
      if (whisper) help('assess', false, whisper);
    }, 1200);
  };

  const onCallerLine = useCallback(
    (line: TranscriptLine) => {
      addLine(line);
      nameReminder(line.text);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addLine],
  );

  /** Lines heard from the elder: check if they sound stuck. */
  const onElderLine = useCallback(
    (line: TranscriptLine) => {
      if (modeRef.current === 'speaking') return; // that was Mira's own voice
      addLine(line);
      if (soundsStuck(line.text)) help('phrase');
      else scheduleAssess();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addLine, help],
  );

  // Listening (only with the family's switch on and the elder's consent).
  const allowed = !!(settings?.miraListens && settings?.elderConsent);
  useEffect(() => {
    if (!active) return;
    setMode(allowed ? 'listening' : 'off');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, allowed]);

  useEffect(() => {
    if (!active || !allowed || !person) return;
    let stops: (() => void)[] = [];
    let cancelled = false;
    const hintWords = () => {
      const names = [person.name, household?.elderName, ...ctx.current.people.map((p) => p.name), 'Mira'].filter(Boolean).join(', ');
      const last = tRef.current.filter((l) => l.who !== 'mira').slice(-1)[0]?.text ?? '';
      return `${names}. ${last}`.slice(0, 200);
    };
    aiHealth().then(({ ilmu }) => {
      if (cancelled) return;
      if (ilmu) {
        if (local) stops.push(listenTo(local, 'elder', { language: lang, hintWords, onLine: onElderLine }));
        if (remote) stops.push(listenTo(remote, 'caller', { language: lang, hintWords, onLine: onCallerLine }));
      } else {
        const stop = browserRecognition(lang === 'auto' ? 'en' : lang, (text) => onElderLine({ who: 'elder', text, at: Date.now() }));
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
  }, [active, allowed, local, remote, person, household?.elderName, lang, onElderLine, onCallerLine]);

  // Who is talking right now (for waiting for a gap), and the "stuck after a question" / lull checks.
  useEffect(() => {
    if (!active) return;
    const el = local ? silenceWatcher(local) : null;
    let cw: ReturnType<typeof silenceWatcher> | null = null;
    let wait = 0;
    const attachRemote = () => {
      if (remote?.getAudioTracks().length) cw = silenceWatcher(remote);
      else if (remote) wait = window.setTimeout(attachRemote, 500);
    };
    attachRemote();
    quiet.current = { elder: () => el?.quietFor() ?? 99999, caller: () => cw?.quietFor() ?? 99999 };
    const id = window.setInterval(() => {
      if (!allowed || busy.current) return;
      const q = lastQuestionAt.current;
      if (q && Date.now() - q > QUESTION_WAIT_MS && quiet.current.elder() > QUESTION_WAIT_MS - 1000) {
        help('pause');
        return;
      }
      // A lull: nobody has spoken for a while. Quietly offer a topic (no voice).
      const p = ctx.current.person;
      if (
        local &&
        p?.talkingPoints.length &&
        quiet.current.elder() > LULL_MS &&
        quiet.current.caller() > LULL_MS &&
        Date.now() - lastMiraAt.current > 30000
      ) {
        lastMiraAt.current = Date.now();
        const point = p.talkingPoints[Math.floor(Math.random() * p.talkingPoints.length)];
        setTip(`You could ask ${p.name} about: ${point}`);
      }
    }, 1000);
    return () => {
      clearInterval(id);
      clearTimeout(wait);
      el?.close();
      cw?.close();
      quiet.current = { elder: () => 99999, caller: () => 99999 };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, allowed, local, remote, help]);

  // During the call, what Mira said stays up for a while, then makes room for the talking point.
  useEffect(() => {
    if (!active || !bubble || mode === 'speaking' || mode === 'thinking' || mode === 'waiting') return;
    const t = setTimeout(() => setBubble(''), 15000);
    return () => clearTimeout(t);
  }, [active, bubble, mode, setBubble]);

  // Name reminders and lull tips fade after a while.
  useEffect(() => {
    if (!tip) return;
    const t = setTimeout(() => setTip(''), 12000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tip]);

  useEffect(
    () => () => {
      clearTimeout(assessTimer.current);
      stopSpeaking();
      ctx.current.gateMic?.(false);
    },
    [],
  );

  return {
    bubble,
    setBubble,
    mode,
    talking: mode === 'speaking',
    tip,
    setTip,
    listening,
    transcript,
    helps,
    lastHeard,
    say,
    help,
    addLine,
    /** A line from the caller (also used by the scripted demo): adds it and shows name reminders. */
    heardCaller: onCallerLine,
    allowed,
  };
}
