import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MiraSays } from '../components/Mira';
import { Face } from '../components/Face';
import { miraSay, stopSpeaking } from '../lib/mira';
import { hasCloud, normaliseCode, storeFor, uid, cloudStore, localStore } from '../lib/store';
import type { DeviceRole, Household, Person } from '../types';

const mainStore = () => cloudStore ?? localStore;

/* ------------------------------------------------------ elder's phone */

/** Link the elder's phone with the family code, then ask for consent in plain words. */
export function ElderSetup({ onDone }: { onDone: (r: DeviceRole) => void }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [h, setH] = useState<Household | null>(null);

  const find = async () => {
    setErr('');
    const id = normaliseCode(code);
    try {
      const found = await storeFor(id).getHousehold(id);
      if (!found) return setErr("That code doesn't match. Check it with your family.");
      setH(found);
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    }
  };

  if (h) return <Consent household={h} onDone={onDone} />;
  return (
    <div className="center-card">
      <MiraSays text="Hello. Your family will give you a code to link this phone." />
      <h1>Link this phone</h1>
      <div className="field">
        <label htmlFor="code">Family code</label>
        <input
          id="code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="ABCD-1234"
          autoCapitalize="characters"
          style={{ fontSize: 28, letterSpacing: '0.08em', textAlign: 'center' }}
        />
      </div>
      {err ? <p className="notice">{err}</p> : null}
      <button className="btn btn-primary btn-big" onClick={find} disabled={code.replace(/\W/g, '').length < 8}>
        Link phone
      </button>
      <Link to="/">Back</Link>
    </div>
  );
}

function Consent({ household, onDone }: { household: Household; onDone: (r: DeviceRole) => void }) {
  const [talking, setTalking] = useState(false);
  const text = `Hello ${household.elderName}, I'm Mira. When someone calls, I'll tell you who it is. During calls I can listen, and help if you can't remember something. Is that okay?`;
  useEffect(() => {
    setTalking(true);
    miraSay(text, household.settings.language).finally(() => setTalking(false));
    return () => stopSpeaking();
  }, [text, household.settings.language]);
  const answer = async (yes: boolean) => {
    stopSpeaking();
    await storeFor(household.id).updateHousehold({
      ...household,
      settings: { ...household.settings, elderConsent: yes },
    });
    onDone({ kind: 'elder', householdId: household.id });
  };
  return (
    <div className="center-card">
      <MiraSays text={text} talking={talking} />
      <button className="btn btn-primary btn-big" onClick={() => answer(true)}>
        Yes, that's fine
      </button>
      <button className="btn btn-notnow btn-big" onClick={() => answer(false)}>
        No, just show who's calling
      </button>
      <p style={{ fontSize: 15 }}>Your family can change this later. Mira never keeps recordings, only a short note of each call.</p>
    </div>
  );
}

/* ------------------------------------------------------------ family */

export function FamilySetup({ onDone }: { onDone: (r: DeviceRole) => void }) {
  const [mode, setMode] = useState<'pick' | 'new' | 'join'>('pick');
  if (mode === 'new') return <NewFamily onDone={onDone} back={() => setMode('pick')} />;
  if (mode === 'join') return <JoinFamily onDone={onDone} back={() => setMode('pick')} />;
  return (
    <div className="center-card">
      <h1>Family setup</h1>
      <p>Set up Anchor for someone you love, or join a family that's already set up.</p>
      {!hasCloud ? (
        <p className="notice">
          Running without a cloud backend: data stays in this browser. Try the <Link to="/demo">demo</Link> instead, or configure Supabase.
        </p>
      ) : null}
      <button className="btn btn-primary btn-big" onClick={() => setMode('new')}>
        Start a new family
      </button>
      <button className="btn btn-soft btn-big" onClick={() => setMode('join')}>
        Join with a code
      </button>
      <Link to="/">Back</Link>
    </div>
  );
}

function NewFamily({ onDone, back }: { onDone: (r: DeviceRole) => void; back: () => void }) {
  const [elder, setElder] = useState('');
  const [me, setMe] = useState('');
  const [rel, setRel] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true);
    setErr('');
    try {
      const h = await mainStore().createHousehold(elder.trim());
      const p: Person = {
        id: uid(),
        householdId: h.id,
        name: me.trim(),
        relation: rel.trim(),
        talkingPoints: [],
        color: '#0E5A55',
        sort: 0,
      };
      await storeFor(h.id).upsertPerson(p);
      onDone({ kind: 'family', householdId: h.id, personId: p.id });
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="center-card">
      <h1>Start a new family</h1>
      <div className="field">
        <label htmlFor="n-elder">Their name (what they like to be called)</label>
        <input id="n-elder" value={elder} onChange={(e) => setElder(e.target.value)} placeholder="Raj" />
      </div>
      <div className="field">
        <label htmlFor="n-me">Your name</label>
        <input id="n-me" value={me} onChange={(e) => setMe(e.target.value)} placeholder="Priya" />
      </div>
      <div className="field">
        <label htmlFor="n-rel">Who you are to them</label>
        <input id="n-rel" value={rel} onChange={(e) => setRel(e.target.value)} placeholder="your daughter" />
        <span className="hint">Mira will say: “{me || 'Priya'}, {rel || 'your daughter'}, is calling.”</span>
      </div>
      {err ? <p className="notice">{err}</p> : null}
      <button className="btn btn-primary btn-big" disabled={busy || !elder.trim() || !me.trim()} onClick={go}>
        {busy ? 'Setting up…' : 'Create'}
      </button>
      <button className="btn btn-ghost" onClick={back}>
        Back
      </button>
    </div>
  );
}

function JoinFamily({ onDone, back }: { onDone: (r: DeviceRole) => void; back: () => void }) {
  const [code, setCode] = useState('');
  const [h, setH] = useState<Household | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [err, setErr] = useState('');
  const find = async () => {
    setErr('');
    const id = normaliseCode(code);
    try {
      const s = storeFor(id);
      const found = await s.getHousehold(id);
      if (!found) return setErr("That code doesn't match a family.");
      setH(found);
      setPeople(await s.listPeople(id));
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    }
  };
  if (h)
    return (
      <div className="center-card">
        <h1>Which one is you?</h1>
        <p>Pick yourself, so calls show your name and photo on {h.elderName}'s phone.</p>
        {people.map((p) => (
          <button key={p.id} className="card person-row" style={{ border: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => onDone({ kind: 'family', householdId: h.id, personId: p.id })}>
            <Face person={p} />
            <div className="meta">
              <b>{p.name}</b>
              <div>{p.relation}</div>
            </div>
          </button>
        ))}
        <p style={{ fontSize: 15 }}>Not listed? Ask whoever set it up to add you under People first.</p>
        <button className="btn btn-ghost" onClick={back}>
          Back
        </button>
      </div>
    );
  return (
    <div className="center-card">
      <h1>Join with a code</h1>
      <div className="field">
        <label htmlFor="j-code">Family code</label>
        <input id="j-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-1234" autoCapitalize="characters" />
      </div>
      {err ? <p className="notice">{err}</p> : null}
      <button className="btn btn-primary btn-big" onClick={find} disabled={code.replace(/\W/g, '').length < 8}>
        Find family
      </button>
      <button className="btn btn-ghost" onClick={back}>
        Back
      </button>
    </div>
  );
}
