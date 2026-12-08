import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Face } from '../components/Face';
import { MiraSays, MiraStrip } from '../components/Mira';
import { aiHealth, summariseCall, ttsAudio } from '../lib/ai';
import { DEMO_CALLER_ID, DEMO_FALLBACK_SUMMARY, DEMO_HOUSEHOLD_ID, DEMO_SCRIPT } from '../lib/demoData';
import { clock, duration, greeting, longDate } from '../lib/format';
import { introLine, miraSay, rememberLine, speakBrowser, stopSpeaking } from '../lib/mira';
import { startRingtone } from '../lib/sound';
import { storeFor, uid } from '../lib/store';
import { useHousehold } from '../lib/useHousehold';
import { useMira } from '../lib/useMira';
import type { Person } from '../types';

type Phase = 'home' | 'incoming' | 'active' | 'ended';

/** ILMU voices for the two people in the demo call (Mira keeps her own). */
const DEMO_VOICES = { caller: 'voice_3', elder: 'voice_2' } as const;
let lineAudio: HTMLAudioElement | null = null;

function stopLine() {
  lineAudio?.pause();
  lineAudio = null;
}

/** Fetch every scripted line's ILMU audio ahead of time, so the call has no gaps. */
function prefetchLines() {
  void aiHealth().then(({ ilmu }) => {
    if (!ilmu) return;
    for (const l of DEMO_SCRIPT) void ttsAudio(l.text, 'en', 15000, DEMO_VOICES[l.who]);
  });
}

/** Say one scripted line in a natural ILMU voice, or the browser's voice if ILMU is not there. */
async function speakLine(text: string, who: 'caller' | 'elder') {
  const { ilmu } = await aiHealth();
  const blob = ilmu ? await ttsAudio(text, 'en', 8000, DEMO_VOICES[who]) : null;
  if (blob) {
    const a = new Audio(URL.createObjectURL(blob));
    lineAudio = a;
    const ok = await new Promise<boolean>((resolve) => {
      a.onended = () => resolve(true);
      a.onerror = () => resolve(false);
      a.play().catch(() => resolve(false));
    });
    if (ok) return;
  }
  const v = voices();
  await speakBrowser(text, 'en', who === 'caller' ? { voice: v.caller, pitch: 1, rate: 1 } : { voice: v.elder, pitch: 0.9, rate: 0.85 });
}

function voices() {
  const all = 'speechSynthesis' in window ? speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')) : [];
  // First name in each list that this device has wins. Ajju gets an Indian English voice where there is one.
  const pick = (names: RegExp[]) => {
    for (const n of names) {
      const v = all.find((x) => n.test(x.name));
      if (v) return v;
    }
    return undefined;
  };
  const male = all.filter((v) => /male|david|daniel|alex|george|ryan|guy|thomas|mark|rishi|ravi|prabhat/i.test(v.name) && !/female/i.test(v.name));
  const elder = pick([/^rishi/i, /ravi/i, /prabhat/i, /en-IN.*male/i, /^grandpa \(english \(united kingdom/i, /^grandpa/i, /^daniel/i]) ?? male[0] ?? all[0];
  const caller =
    pick([/^daniel/i, /^reed \(english \(united kingdom/i, /google uk english male/i, /^eddy \(english \(united kingdom/i, /^aaron/i]) ??
    male.find((v) => v !== elder) ??
    all.find((v) => v !== elder) ??
    elder;
  return { caller, elder };
}

/**
 * A guided demo for judges: Ram calls his grandfather Ajju. Mira says who
 * it is, Ajju gets stuck, and Mira helps live (using ILMU when the server
 * has a key). Nothing to install, and no second device needed.
 */
export function Demo() {
  const data = useHousehold(DEMO_HOUSEHOLD_ID);
  const [phase, setPhase] = useState<Phase>('home');
  const person = data.people.find((p) => p.id === DEMO_CALLER_ID);
  const h = data.household;

  if (!h || !person) return <div className="center-card"><p>Loading the demo…</p></div>;
  if (phase === 'home') return <DemoHome elderName={h.elderName} people={data.people} onStart={() => setPhase('incoming')} />;
  return <DemoCall phase={phase} setPhase={setPhase} person={person} data={data} />;
}

function DemoHome({ elderName, people, onStart }: { elderName: string; people: Person[]; onStart: () => void }) {
  const now = new Date();
  return (
    <div className="phone">
      <div className="notice">
        <b>Demo.</b> This is {elderName}'s phone. It shows one example call, based on a real conversation Ram had with his grandfather, to show how Anchor and Mira help during a call. Turn your sound on, then start the call from his grandson Ram. Voices and photos here are stand-ins.{' '}
        <Link to="/">Back</Link>
      </div>
      <div className="greet">
        <h1>
          {greeting(now)}, {elderName}.
        </h1>
        <p>
          It's {longDate(now)}, {clock(now)}.
        </p>
      </div>
      <button className="btn btn-primary btn-big" onClick={onStart}>
        Simulate a call from Ram
      </button>
      <div className="tiles">
        {people.map((p) => (
          <div key={p.id} className="tile">
            <Face person={p} style={{ fontSize: 56 }} />
            <div className="name">{p.name}</div>
            <div className="rel">{p.relation}</div>
          </div>
        ))}
      </div>
      <p className="status-line" style={{ fontSize: 15 }}>
        Want to see the family side? <Link to="/family-demo">Open the family dashboard demo</Link>
      </p>
    </div>
  );
}

function DemoCall({
  phase,
  setPhase,
  person,
  data,
}: {
  phase: Phase;
  setPhase: (p: Phase) => void;
  person: Person;
  data: ReturnType<typeof useHousehold>;
}) {
  const h = data.household!;
  const mine = useMemo(() => data.memories.filter((m) => m.personId === person.id), [data.memories, person.id]);
  const mira = useMira({ household: h, person, people: data.people, memories: data.memories, active: phase === 'active' });
  const [callerTalking, setCallerTalking] = useState(false);
  const [line, setLine] = useState<{ who: string; text: string } | null>(null);
  const [answeredAt, setAnsweredAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [pointIdx, setPointIdx] = useState(0);
  const [endText, setEndText] = useState('');
  const [endTalking, setEndTalking] = useState(false);
  const cancelled = useRef(false);
  const miraRef = useRef(mira);
  miraRef.current = mira;

  useEffect(() => {
    cancelled.current = false;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(id);
      cancelled.current = true;
      stopSpeaking();
      stopLine();
    };
  }, []);

  // Ringing: chime, and Mira says who it is plus what she remembers.
  useEffect(() => {
    if (phase !== 'incoming') return;
    const stop = startRingtone();
    prefetchLines();
    let off = false;
    (async () => {
      const intro = introLine(person);
      mira.setBubble(intro);
      await new Promise((r) => setTimeout(r, 700));
      if (off) return;
      await miraSay(intro, 'en');
      const mem = rememberLine(mine);
      if (off || !mem) return;
      mira.setBubble(`${intro} ${mem}`);
      await miraSay(mem, 'en');
    })();
    return () => {
      off = true;
      stop();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // On the call: play the script. After a "stuck" line, Mira steps in.
  useEffect(() => {
    if (phase !== 'active') return;
    let off = false;
    (async () => {
      mira.setBubble(`It's ${person.name}. You could ask about: ${person.talkingPoints[0]}.`);
      await new Promise((r) => setTimeout(r, 1500));
      for (const l of DEMO_SCRIPT) {
        if (off || cancelled.current) return;
        const who = l.who === 'caller' ? person.name : 'You';
        setLine({ who, text: l.text });
        if (l.who === 'caller') miraRef.current.heardCaller({ who: 'caller', text: l.text, at: Date.now() });
        else miraRef.current.addLine({ who: 'elder', text: l.text, at: Date.now() });
        if (l.who === 'caller') setCallerTalking(true);
        await speakLine(l.text, l.who);
        setCallerTalking(false);
        await new Promise((r) => setTimeout(r, l.pause));
        if (l.stuck) {
          // Ajju goes quiet: show it, then Mira helps.
          setLine({ who: 'You', text: '…' });
          await new Promise((r) => setTimeout(r, 2200));
          if (off) return;
          await miraRef.current.help('pause', true);
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      if (!off) setPhase('ended');
    })();
    return () => {
      off = true;
      stopSpeaking();
      stopLine();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    if (phase !== 'active') return;
    const id = setInterval(() => setPointIdx((i) => (i + 1) % person.talkingPoints.length), 12000);
    return () => clearInterval(id);
  }, [phase, person.talkingPoints.length]);

  // Ended: save the call, summarise it, and remember one thing.
  useEffect(() => {
    if (phase !== 'ended') return;
    let off = false;
    (async () => {
      stopSpeaking();
      const store = storeFor(h.id);
      const transcript = miraRef.current.transcript;
      const record = {
        id: uid(),
        householdId: h.id,
        personId: person.id,
        direction: 'incoming' as const,
        kind: 'video' as const,
        startedAt: new Date(answeredAt || Date.now()).toISOString(),
        endedAt: new Date().toISOString(),
        answered: true,
        transcript,
        helps: miraRef.current.helps,
        summary: undefined as string | undefined,
      };
      const first = `That was ${person.name}, ${person.relation}.`;
      setEndText(first);
      setEndTalking(true);
      await miraSay(first, 'en');
      setEndTalking(false);
      if (off) return;
      const sum =
        (await summariseCall({
          elderName: h.elderName,
          person,
          memories: mine.slice(0, 6),
          transcript,
          language: 'en',
        })) ?? DEMO_FALLBACK_SUMMARY;
      record.summary = sum.summary;
      await store.saveCall(record);
      if (sum.memory)
        await store.addMemory({ id: uid(), householdId: h.id, personId: person.id, text: sum.memory, createdAt: new Date().toISOString() });
      if (off || !sum.memory) return;
      const l = `I'll remember: ${sum.memory}`;
      setEndText(l);
      setEndTalking(true);
      await miraSay(l, 'en');
      setEndTalking(false);
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  if (phase === 'incoming')
    return (
      <div className="callscreen ringing">
        <div className="status-line">Video call</div>
        <div className="who">
          <Face person={person} />
          <h1>{person.name}</h1>
          <div className="rel">{person.relation}</div>
        </div>
        <MiraSays text={mira.bubble} talking />
        <div className="answer-row">
          <button className="btn btn-notnow" onClick={() => setPhase('home')}>
            Not now
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              stopSpeaking();
              setAnsweredAt(Date.now());
              setPhase('active');
            }}
          >
            Answer
          </button>
        </div>
      </div>
    );

  if (phase === 'ended')
    return (
      <div className="callscreen">
        <div className="status-line" style={{ marginTop: 20 }}>
          Call ended
        </div>
        <div className="who">
          <Face person={person} />
          <h1>{person.name}</h1>
          <div className="rel">{person.relation}</div>
        </div>
        <MiraSays text={endText} talking={endTalking} />
        <div style={{ display: 'grid', gap: 10, marginTop: 'auto' }}>
          <Link className="btn btn-soft btn-big" to="/family-demo/calls">
            See it on the family dashboard
          </Link>
          <button
            className="btn btn-primary btn-big"
            onClick={() => {
              stopSpeaking();
              setPhase('home');
            }}
          >
            Done
          </button>
        </div>
      </div>
    );

  const point = person.talkingPoints[pointIdx];
  return (
    <div className="callscreen dark">
      <div className="video-stage">
        <div className="remote-fallback">
          <Face
            person={person}
            style={{
              boxShadow: callerTalking ? '0 0 0 10px rgba(220,235,232,0.35)' : 'none',
              transition: 'box-shadow 0.2s',
            }}
          />
        </div>

        <div className="name-banner">
          <Face person={person} />
          <div>
            <b>{person.name}</b>
            <span className="nb-rel">{person.relation}</span>
          </div>
        </div>
      </div>
      <MiraStrip
        mode={mira.mode === 'off' ? 'listening' : mira.mode}
        text={mira.bubble}
        tip={mira.tip || (point && !mira.bubble ? `Things to talk about: ${point}` : '')}
        onAsk={() => mira.help('button')}
      />
      <div className="status-line timer">On the call {duration(now - answeredAt)}</div>
      {line ? (
        <div className="captions">
          {line.who}: “{line.text}”
        </div>
      ) : null}
      <div className="call-controls">
        <span />
        <span />
        <button
          className="btn btn-danger"
          onClick={() => {
            cancelled.current = true;
            stopSpeaking();
            setPhase('ended');
          }}
        >
          End call
        </button>
      </div>
    </div>
  );
}
