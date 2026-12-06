import { useEffect, useMemo, useRef, useState } from 'react';
import { Face } from '../components/Face';
import { MiraSays, MiraStrip } from '../components/Mira';
import { RemoteAudio, Video } from '../components/Video';
import { type CallEngine, type CallState } from '../lib/call';
import { useCallEngine } from '../lib/useCallEngine';
import { enablePush, pushStatus, type PushStatus } from '../lib/push';
import { clock, duration, greeting, longDate } from '../lib/format';
import { introLine, miraSay, rememberLine, stopSpeaking } from '../lib/mira';
import { startRingtone } from '../lib/sound';
import { storeFor, uid } from '../lib/store';
import { useHousehold } from '../lib/useHousehold';
import { useMira } from '../lib/useMira';
import { summariseCall } from '../lib/ai';
import type { CallRecord, Household, Memory, Person } from '../types';

/** The elder's phone: home with big photo tiles, and the call screens. */
export function ElderApp({ householdId, onReset }: { householdId: string; onReset?: () => void }) {
  const data = useHousehold(householdId);
  const { engine, call, online } = useCallEngine(householdId, 'elder');

  if (data.loading) return <div className="center-card"><p>Loading…</p></div>;
  if (!data.household)
    return (
      <div className="center-card">
        <h1>This phone isn't linked yet</h1>
        <p>Ask your family to set up Anchor and give you the code.</p>
        {onReset ? <button className="btn btn-primary" onClick={onReset}>Enter a code</button> : null}
      </div>
    );

  const peer = data.people.find((p) => p.id === call.peer);
  if (engine && call.phase !== 'idle' && call.phase !== 'ended' && peer)
    return <CallView engine={engine} call={call} person={peer} people={data.people} household={data.household} memories={data.memories} />;
  if (engine && call.phase === 'ended' && peer)
    return <Ended engine={engine} call={call} person={peer} household={data.household} memories={data.memories} />;

  return <Home household={data.household} people={data.people} online={online} onCall={(p, kind) => engine?.call(p.id, kind)} onUnlink={onReset} />;
}

/* ---------------------------------------------------------------- home */

function Home({
  household,
  people,
  online,
  onCall,
  onUnlink,
}: {
  household: Household;
  people: Person[];
  online: Set<string>;
  onCall: (p: Person, kind: 'voice' | 'video') => void;
  /** Present only on a real linked phone: lets family link it to a different family. */
  onUnlink?: () => void;
}) {
  const [now, setNow] = useState(new Date());
  const [picked, setPicked] = useState<Person | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  if (picked) {
    const isOnline = online.has(picked.id);
    return (
      <div className="callscreen">
        <div className="who" style={{ marginTop: 20 }}>
          <Face person={picked} />
          <h1>{picked.name}</h1>
          <div className="rel">{picked.relation}</div>
        </div>
        <MiraSays
          text={isOnline ? `Would you like to call ${picked.name}?` : `${picked.name} isn't on Anchor right now. You can phone instead.`}
        />
        <div style={{ display: 'grid', gap: 12, marginTop: 'auto' }}>
          {isOnline ? (
            <>
              <button className="btn btn-primary btn-big" onClick={() => onCall(picked, 'video')}>
                Video call
              </button>
              <button className="btn btn-soft btn-big" onClick={() => onCall(picked, 'voice')}>
                Voice call
              </button>
            </>
          ) : null}
          {picked.phone ? (
            <a className={`btn btn-big ${isOnline ? 'btn-ghost' : 'btn-primary'}`} href={`tel:${picked.phone.replace(/[^+\d]/g, '')}`}>
              Phone {picked.name}
            </a>
          ) : null}
          <button className="btn btn-notnow btn-big" onClick={() => setPicked(null)}>
            Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="phone">
      <div className="top-row">
        <div className="device-owner" aria-label="Whose phone this is">
          <img src="/icons/icon.svg" alt="" />
          <span>
            This is <b>{household.elderName}'s</b> phone
          </span>
        </div>
        {onUnlink ? <PhoneMenu household={household} onUnlink={onUnlink} /> : null}
      </div>
      <div className="greet">
        <h1>
          {greeting(now)}, {household.elderName}.
        </h1>
        <p>
          It's {longDate(now)}, {clock(now)}.
        </p>
      </div>
      <RingSetup householdId={household.id} />
      <MiraSays compact text={people.length ? 'Tap a photo to call someone.' : 'Your family will add people here.'} />
      <div className="tiles">
        {people.map((p) => (
          <button key={p.id} className="tile" onClick={() => setPicked(p)} aria-label={`${p.name}, ${p.relation}`}>
            <Face person={p} style={{ fontSize: 56 }} />
            <div className="name">
              {online.has(p.id) ? <span className="dot" aria-label="online" /> : null}
              {p.name}
            </div>
            <div className="rel">{p.relation}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Three dots, for family: shows which family this phone is linked to and lets them link it to another. */
function PhoneMenu({ household, onUnlink }: { household: Household; onUnlink: () => void }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  return (
    <div className="phone-menu">
      <button className="dots-btn" aria-label="Settings for family" aria-expanded={open} onClick={() => (setOpen(!open), setSure(false))}>
        <span />
        <span />
        <span />
      </button>
      {open ? (
        <div className="menu-pop" role="menu">
          <div className="menu-info">
            Linked to {household.elderName}'s family
            <br />
            <span className="mono">{household.id}</span>
          </div>
          {sure ? (
            <>
              <p style={{ fontSize: 15 }}>This phone will stop getting calls from this family. Link it to a different family?</p>
              <button className="btn btn-danger btn-block" onClick={onUnlink}>
                Yes, link to another family
              </button>
              <button className="btn btn-ghost btn-block" onClick={() => setSure(false)}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-soft btn-block" onClick={() => setSure(true)}>
                Link to another family
              </button>
              <button className="btn btn-ghost btn-block" onClick={() => setOpen(false)}>
                Close
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Offer to let the phone ring when Anchor is closed (Web Push). Needs one tap from the elder or family. */
function RingSetup({ householdId }: { householdId: string }) {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    pushStatus(householdId).then(setStatus);
  }, [householdId]);
  if (!status || status === 'on' || status === 'unsupported' || status === 'unconfigured') return null;
  if (status === 'blocked')
    return <p className="notice">Calls can't ring when Anchor is closed, because notifications are blocked for this site in the phone's settings.</p>;
  return (
    <div className="notice" style={{ display: 'grid', gap: 10 }}>
      <b style={{ fontSize: 19 }}>Let calls ring even when Anchor is closed</b>
      <button
        className="btn btn-primary btn-block"
        onClick={async () => {
          setErr('');
          try {
            setStatus(await enablePush(householdId, 'elder'));
          } catch (e) {
            setErr(String((e as Error).message ?? e));
          }
        }}
      >
        Turn on ringing
      </button>
      {err ? <span>{err}</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------ in a call */

function CallView({
  engine,
  call,
  person,
  people,
  household,
  memories,
}: {
  engine: CallEngine;
  call: CallState;
  person: Person;
  people: Person[];
  household: Household;
  memories: Memory[];
}) {
  const mine = useMemo(() => memories.filter((m) => m.personId === person.id), [memories, person.id]);
  const active = call.phase === 'active';
  const mira = useMira({
    household,
    person,
    memories,
    active,
    local: call.local,
    remote: call.remote,
    people,
    onCaption: (who, text) => engine.sendCaption(who, text),
    onMiraState: (mode, text, tip) => engine.sendMira(mode, text, tip),
    gateMic: (on) => engine.gateMic(on),
  });

  // Keep the transcript and help count for the ended screen.
  const sessionRef = useRef({ transcript: mira.transcript, helps: mira.helps });
  sessionRef.current = { transcript: mira.transcript, helps: mira.helps };
  useEffect(() => {
    return () => {
      engine.lastSession = sessionRef.current;
    };
  }, [engine]);

  // Incoming: ring softly, and Mira says who it is.
  useEffect(() => {
    if (call.phase !== 'incoming') return;
    const stopRing = startRingtone();
    const line = introLine(person, 'incoming');
    const memory = rememberLine(mine);
    let cancelled = false;
    (async () => {
      await new Promise((r) => setTimeout(r, 600));
      if (cancelled) return;
      mira.setBubble(line);
      await miraSay(line, 'en');
      if (cancelled) return;
      if (memory) {
        mira.setBubble(`${line} ${memory}`);
        await miraSay(memory, 'en');
      }
    })();
    return () => {
      cancelled = true;
      stopRing();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.phase === 'incoming', person.id]);

  // Outgoing: Mira says who we are calling.
  useEffect(() => {
    if (call.phase !== 'outgoing') return;
    const line = introLine(person, 'outgoing');
    mira.setBubble(line);
    miraSay(line, 'en');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.phase === 'outgoing']);

  // Connected: a gentle reminder of who it is and what to talk about.
  useEffect(() => {
    if (!active) return;
    const points = person.talkingPoints;
    mira.setBubble(points[0] ? `It's ${person.name}. You could ask about: ${points[0]}.` : `It's ${person.name}, ${person.relation}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // One talking point rotates during the call.
  const [pointIdx, setPointIdx] = useState(0);
  useEffect(() => {
    if (!active || person.talkingPoints.length < 2) return;
    const id = setInterval(() => setPointIdx((i) => (i + 1) % person.talkingPoints.length), 20000);
    return () => clearInterval(id);
  }, [active, person.talkingPoints.length]);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (call.phase === 'incoming') {
    return (
      <div className="callscreen ringing">
        <div className="status-line">{call.kind === 'video' ? 'Video call' : 'Phone call'}</div>
        <div className="who">
          <Face person={person} />
          <h1>{person.name}</h1>
          <div className="rel">{person.relation}</div>
        </div>
        <MiraSays text={mira.bubble} talking={mira.talking} />
        <div className="answer-row">
          <button className="btn btn-notnow" onClick={() => engine.decline()}>
            Not now
          </button>
          <button className="btn btn-primary" onClick={() => engine.answer()}>
            Answer
          </button>
        </div>
      </div>
    );
  }

  const isVideo = call.kind === 'video';
  const point = person.talkingPoints[pointIdx];
  const elapsed = call.answeredAt ? duration(now - call.answeredAt) : '';
  const status =
    call.phase === 'outgoing' ? 'Calling…' : call.phase === 'connecting' ? 'Connecting…' : `On the call ${elapsed}`;

  const stripMode = !active ? (mira.talking ? 'speaking' : 'listening') : mira.mode;
  const tip = mira.tip || (active && point && !mira.bubble ? `Things to talk about: ${point}` : '');

  return (
    <div className={`callscreen ${isVideo ? 'dark' : ''}`}>
      <RemoteAudio stream={isVideo ? undefined : call.remote} />
      {isVideo ? (
        <div className="video-stage">
          <div className="remote-fallback">
            <Face person={person} />
          </div>
          <Video stream={call.remote} className="remote" />
          {call.local && !call.cameraOff ? (
            <>
              <Video stream={call.local} muted className="self" />
              <span className="you-tag">You</span>
            </>
          ) : null}
          <div className="name-banner">
            <Face person={person} />
            <div>
              <b>{person.name}</b>
              <span className="nb-rel">{person.relation}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="who">
          <Face person={person} />
          <h1>{person.name}</h1>
          <div className="rel">{person.relation}</div>
        </div>
      )}
      <MiraStrip mode={stripMode} text={mira.bubble} tip={tip} onAsk={active && mira.allowed !== undefined ? () => mira.help('button') : undefined} />
      <div className="status-line timer" aria-live="polite">
        {status}
        {call.muted ? ' · you are muted' : ''}
      </div>
      {mira.lastHeard ? (
        <div className="captions">
          {mira.lastHeard.who === 'caller' ? `${person.name}: ` : 'You: '}“{mira.lastHeard.text}”
        </div>
      ) : null}
      <div className="call-controls">
        <button className="btn ctl" aria-pressed={call.muted} onClick={() => engine.toggleMute()}>
          {call.muted ? 'Unmute' : 'Mute'}
        </button>
        {isVideo ? (
          <button className="btn ctl" aria-pressed={call.cameraOff} onClick={() => engine.toggleCamera()}>
            {call.cameraOff ? 'Camera on' : 'Camera off'}
          </button>
        ) : (
          <span />
        )}
        <button className="btn btn-danger" onClick={() => engine.hangup()}>
          End call
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- ended */

function Ended({
  engine,
  call,
  person,
  household,
  memories,
}: {
  engine: CallEngine;
  call: CallState;
  person: Person;
  household: Household;
  memories: Memory[];
}) {
  const [text, setText] = useState('');
  const [talking, setTalking] = useState(false);
  const saved = useRef(false);

  useEffect(() => {
    if (saved.current) return;
    saved.current = true;
    const session = engine.lastSession ?? { transcript: [], helps: 0 };
    const answered = !!call.answeredAt && call.endReason !== 'declined' && call.endReason !== 'missed';
    const record: CallRecord = {
      id: call.callId ?? uid(),
      householdId: household.id,
      personId: person.id,
      direction: call.direction ?? 'incoming',
      kind: call.kind,
      startedAt: new Date(call.startedAt ?? Date.now()).toISOString(),
      endedAt: new Date().toISOString(),
      answered,
      transcript: household.settings.miraRemembers ? session.transcript : [],
      helps: session.helps,
    };
    const store = storeFor(household.id);
    const said = answered
      ? `That was ${person.name}, ${person.relation}.`
      : call.endReason === 'declined'
        ? `That's okay. ${person.name} can call again later.`
        : `${person.name} couldn't answer. You can try again later.`;
    setText(said);
    (async () => {
      setTalking(true);
      await miraSay(said, 'en');
      setTalking(false);
      await store.saveCall(record).catch(() => {});
      const spoken = session.transcript.filter((l) => l.who !== 'mira');
      if (answered && household.settings.miraRemembers && spoken.length >= 2) {
        const sum = await summariseCall({
          elderName: household.elderName,
          person,
          memories: memories.filter((m) => m.personId === person.id).slice(0, 6),
          transcript: session.transcript,
          language: 'en',
        });
        if (sum) {
          record.summary = sum.summary;
          await store.saveCall(record).catch(() => {});
          if (sum.memory)
            await store
              .addMemory({ id: uid(), householdId: household.id, personId: person.id, text: sum.memory, createdAt: new Date().toISOString() })
              .catch(() => {});
          if (sum.memory) {
            const line = `I'll remember: ${sum.memory}`;
            setText(line);
            setTalking(true);
            await miraSay(line, 'en');
            setTalking(false);
          }
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      <MiraSays text={text} talking={talking} />
      <button
        className="btn btn-primary btn-big"
        style={{ marginTop: 'auto' }}
        onClick={() => {
          stopSpeaking();
          engine.reset();
        }}
      >
        Done
      </button>
    </div>
  );
}
