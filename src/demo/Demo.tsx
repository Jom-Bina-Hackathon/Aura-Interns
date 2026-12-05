import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Face } from '../components/Face';
import { MiraFace, MiraSays } from '../components/Mira';
import { summariseCall } from '../lib/ai';
import { DEMO_HOUSEHOLD_ID, DEMO_SCRIPT } from '../lib/demoData';
import { clock, duration, greeting, longDate } from '../lib/format';
import { introLine, miraSay, rememberLine, speakBrowser, stopSpeaking } from '../lib/mira';
import { startRingtone } from '../lib/sound';
import { storeFor, uid } from '../lib/store';
import { useHousehold } from '../lib/useHousehold';
import { useMira } from '../lib/useMira';
import type { Person } from '../types';

type Phase = 'home' | 'incoming' | 'active' | 'ended';

function voices() {
  const all = 'speechSynthesis' in window ? speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')) : [];
  const female = all.filter((v) => /female|zira|samantha|karen|moira|tessa|serena|victoria|susan|hazel|libby|sonia/i.test(v.name));
  const male = all.filter((v) => /male|david|daniel|alex|fred|george|ryan|guy|thomas|mark/i.test(v.name) && !/female/i.test(v.name));
  return { caller: female[1] ?? female[0] ?? all[1] ?? all[0], elder: male[0] ?? all[2] ?? all[0] };
}

/**
 * A guided demo for judges: Priya (a fake daughter) calls Raj. Mira says who
 * it is, Raj gets stuck twice, and Mira helps live (using ILMU when the server
 * has a key). Nothing to install, and no second device needed.
 */
export function Demo() {
  const data = useHousehold(DEMO_HOUSEHOLD_ID);
  const [phase, setPhase] = useState<Phase>('home');
  const person = data.people.find((p) => p.id === 'demo-priya');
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
        <b>Demo.</b> This is {elderName}'s phone. Turn your sound on, then simulate a call from his daughter Priya. All people here are made up.{' '}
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
        Simulate a call from Priya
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
  const mira = useMira({ household: h, person, memories: data.memories, active: phase === 'active' });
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
    };
  }, []);

  // Ringing: chime, and Mira says who it is plus what she remembers.
  useEffect(() => {
    if (phase !== 'incoming') return;
    const stop = startRingtone();
    let off = false;
    (async () => {
      const intro = introLine(person);
      mira.setBubble(intro);
      await new Promise((r) => setTimeout(r, 700));
      if (off) return;
      await miraSay(intro, h.settings.language);
      const mem = rememberLine(mine);
      if (off || !mem) return;
      mira.setBubble(`${intro} ${mem}`);
      await miraSay(mem, h.settings.language);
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
      const v = voices();
      mira.setBubble(`It's ${person.name}. You could ask about: ${person.talkingPoints[0]}.`);
      await new Promise((r) => setTimeout(r, 1500));
      for (const l of DEMO_SCRIPT) {
        if (off || cancelled.current) return;
        const who = l.who === 'caller' ? person.name : 'You';
        setLine({ who, text: l.text });
        miraRef.current.addLine({ who: l.who, text: l.text, at: Date.now() });
        if (l.who === 'caller') setCallerTalking(true);
        await speakBrowser(l.text, 'en', l.who === 'caller' ? { voice: v.caller, pitch: 1.15, rate: 1 } : { voice: v.elder, pitch: 0.8, rate: 0.85 });
        setCallerTalking(false);
        await new Promise((r) => setTimeout(r, l.pause));
        if (l.stuck) {
          // Raj goes quiet: show it, then Mira helps.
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
      await miraSay(first, h.settings.language);
      setEndTalking(false);
      if (off) return;
      const sum =
        (await summariseCall({
          elderName: h.elderName,
          person,
          memories: mine.slice(0, 6),
          transcript,
          language: h.settings.language,
        })) ?? {
          summary: 'Priya called. Arjun finished his exams, she brought strawberries from Cameron Highlands, and she is visiting on Sunday.',
          memory: 'Priya told you she is visiting on Sunday with strawberries from Cameron Highlands.',
          nextPoints: [],
        };
      record.summary = sum.summary;
      await store.saveCall(record);
      if (sum.memory)
        await store.addMemory({ id: uid(), householdId: h.id, personId: person.id, text: sum.memory, createdAt: new Date().toISOString() });
      if (off || !sum.memory) return;
      const l = `I'll remember: ${sum.memory}`;
      setEndText(l);
      setEndTalking(true);
      await miraSay(l, h.settings.language);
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
        <div className="mira-float">
          <MiraSays text={mira.bubble} talking={mira.talking} listening compact />
        </div>
        <div className="name-banner">
          <Face person={person} />
          <div>
            <b>{person.name}</b>
            <span className="nb-rel">{person.relation}</span>
          </div>
        </div>
      </div>
      <div className="status-line timer">On the call {duration(now - answeredAt)}</div>
      {line ? (
        <div className="captions">
          {line.who}: “{line.text}”
        </div>
      ) : null}
      {point ? (
        <div className="talk-card">
          <div className="label">Things to talk about</div>
          <p>{point}</p>
        </div>
      ) : null}
      <button className="btn btn-soft help-btn" onClick={() => mira.help('button')}>
        <MiraFace size={36} /> Help me remember
      </button>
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
