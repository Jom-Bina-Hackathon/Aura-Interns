import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { Face } from '../components/Face';
import { MiraSays, MiraStrip, type MiraStripMode } from '../components/Mira';
import { Switch } from '../components/Switch';
import { RemoteAudio, Video } from '../components/Video';
import { type CallEngine, type CallState } from '../lib/call';
import { useCallEngine } from '../lib/useCallEngine';
import { ago, duration } from '../lib/format';
import { introLine, rememberLine } from '../lib/mira';
import { startRingtone } from '../lib/sound';
import { storeFor, uid } from '../lib/store';
import { useHousehold, type HouseholdData } from '../lib/useHousehold';
import { DEMO_HOUSEHOLD_ID } from '../lib/demoData';
import type { Household, Person } from '../types';

const COLORS = ['#0E5A55', '#7A4B12', '#3D4E8A', '#8A3D5C', '#4E5A2E', '#5B3F8C', '#2F6D8C'];

/** The family's web dashboard: set up people, see calls, switch Mira on or off, call the elder. */
export function FamilyApp({
  householdId,
  personId,
  onSignOut,
  base = '/family',
}: {
  householdId: string;
  personId: string;
  onSignOut: () => void;
  base?: string;
}) {
  const data = useHousehold(householdId);
  const { engine, call, online } = useCallEngine(householdId, personId);

  const me = data.people.find((p) => p.id === personId);
  const h = data.household;
  useEffect(() => {
    if (engine && me) engine.pushMeta = { householdId, fromName: me.name, relation: me.relation };
  }, [engine, me, householdId]);

  if (data.loading) return <div className="center-card"><p>Loading…</p></div>;
  if (!h)
    return (
      <div className="center-card">
        <h1>Family not found</h1>
        <p>The code {householdId} doesn't match a family. {data.error ? `(${data.error})` : ''}</p>
        <button className="btn btn-primary" onClick={onSignOut}>Start again</button>
      </div>
    );

  if (engine && call.phase !== 'idle') return <FamilyCall engine={engine} call={call} household={h} me={me} />;

  const elderOnline = online.has('elder');
  return (
    <div className="family">
      <nav className="side" aria-label="Family menu">
        <a className="brand" href="/">
          <img src="/icons/icon.svg" alt="" /> Anchor
        </a>
        <NavLink className={({ isActive }) => `nav ${isActive ? 'active' : ''}`} to={`${base}/people`}>
          People
        </NavLink>
        <NavLink className={({ isActive }) => `nav ${isActive ? 'active' : ''}`} to={`${base}/calls`}>
          Recent calls
        </NavLink>
        <NavLink className={({ isActive }) => `nav ${isActive ? 'active' : ''}`} to={`${base}/settings`}>
          Mira and settings
        </NavLink>
        <div className="who-am-i">
          <button className="btn btn-ghost" style={{ minHeight: 36, fontSize: 14, marginTop: 8 }} onClick={onSignOut}>
            Not {me?.name ?? 'you'}? Switch
          </button>
        </div>
      </nav>
      <main className="main">
        <div className="head-row identity-row" style={{ marginBottom: 12 }}>
          <div className="identity" aria-label="Who you are signed in as">
            {me ? <Face person={me} /> : null}
            <div>
              <div className="identity-label">You are signed in as</div>
              <b>
                {me?.name ?? 'Family member'}
                {me?.relation ? <span className="identity-rel"> · {me.relation.replace(/^your\s+/i, `${h.elderName}'s `)}</span> : null}
              </b>
              <div className="identity-label">
                {h.elderName}'s family · code <span className="mono">{h.id}</span>
              </div>
            </div>
          </div>
          <div className="row-actions">
            <span className="status-line" style={{ alignSelf: 'center', fontSize: 15 }}>
              {h.elderName}'s phone is {elderOnline ? <b style={{ color: '#2e8b57' }}>online</b> : 'offline'}
            </span>
            <button className="btn btn-primary" disabled={!elderOnline || !me} onClick={() => engine?.call('elder', 'video')}>
              Video call {h.elderName}
            </button>
            <button className="btn btn-soft" disabled={!elderOnline || !me} onClick={() => engine?.call('elder', 'voice')}>
              Voice call
            </button>
          </div>
        </div>
        <Routes>
          <Route path="people" element={<People data={data} household={h} online={online} base={base} />} />
          <Route path="people/:id" element={<EditPerson data={data} household={h} base={base} />} />
          <Route path="calls" element={<Calls data={data} household={h} />} />
          <Route path="settings" element={<Settings household={h} />} />
          <Route path="*" element={<Navigate to={`${base}/people`} replace />} />
        </Routes>
      </main>
    </div>
  );
}

/* --------------------------------------------------------------- people */

function People({ data, household, online, base }: { data: HouseholdData; household: Household; online: Set<string>; base: string }) {
  const nav = useNavigate();
  return (
    <>
      <div className="head-row">
        <div>
          <h1>People {household.elderName} talks to</h1>
          <p className="sub">These show as big photo tiles on {household.elderName}'s phone. Mira uses the notes to help during calls.</p>
        </div>
        <button className="btn btn-primary" onClick={() => nav(`${base}/people/new`)}>
          Add a person
        </button>
      </div>
      <div className="people-list">
        {data.people.length === 0 ? <p className="empty">No one yet. Add the people {household.elderName} calls most.</p> : null}
        {data.people.map((p) => (
          <div className="card person-row" key={p.id}>
            <Face person={p} />
            <div className="meta">
              <b>{p.name}</b>
              {online.has(p.id) ? <span className="pill">online</span> : null}
              <div>{p.relation}</div>
              <div>{p.talkingPoints.length} things to talk about · {data.memories.filter((m) => m.personId === p.id).length} memories</div>
            </div>
            <div className="row-actions">
              <button className="btn btn-ghost" onClick={() => nav(`${base}/people/${p.id}`)}>
                Edit
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/** Downscale a picked photo to a small square JPEG so it syncs fast. */
async function photoToDataUrl(file: File, size = 320): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const s = Math.min(img.width, img.height);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d')!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function EditPerson({ data, household, base }: { data: HouseholdData; household: Household; base: string }) {
  const { id } = useParams();
  const nav = useNavigate();
  const existing = data.people.find((p) => p.id === id);
  const [p, setP] = useState<Person>(
    () =>
      existing ?? {
        id: uid(),
        householdId: household.id,
        name: '',
        relation: '',
        phone: '',
        about: '',
        talkingPoints: [''],
        color: COLORS[data.people.length % COLORS.length],
        sort: data.people.length,
      },
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (existing && existing.id !== p.id) setP(existing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing?.id]);
  const set = (patch: Partial<Person>) => setP((x) => ({ ...x, ...patch }));
  const memories = data.memories.filter((m) => m.personId === p.id);

  const save = async () => {
    if (!p.name.trim()) return setErr('Add a name first.');
    setSaving(true);
    setErr('');
    try {
      await storeFor(household.id).upsertPerson({
        ...p,
        name: p.name.trim(),
        relation: p.relation.trim(),
        talkingPoints: p.talkingPoints.map((t) => t.trim()).filter(Boolean),
      });
      nav(`${base}/people`);
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setSaving(false);
    }
  };

  const del = async () => {
    if (!existing) return nav(`${base}/people`);
    if (!window.confirm(`Remove ${existing.name} from ${household.elderName}'s phone?`)) return;
    await storeFor(household.id).deletePerson(household.id, existing.id);
    nav(`${base}/people`);
  };

  const preview: Person = { ...p, name: p.name || 'Name', relation: p.relation || 'your …' };
  return (
    <>
      <div className="head-row">
        <div>
          <h1>{existing ? `Edit ${existing.name}` : 'Add a person'}</h1>
          <p className="sub">Write it the way you'd say it to {household.elderName}.</p>
        </div>
      </div>
      <div className="edit-grid">
        <div className="card">
          <div className="field">
            <label>Photo</label>
            <div className="photo-pick">
              <Face person={preview} />
              <label className="btn btn-soft" style={{ cursor: 'pointer' }}>
                Choose photo
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) set({ photo: await photoToDataUrl(f) });
                  }}
                />
              </label>
              {p.photo ? (
                <button className="btn btn-ghost" onClick={() => set({ photo: '' })}>
                  Remove
                </button>
              ) : null}
            </div>
          </div>
          <div className="field">
            <label htmlFor="f-name">Name</label>
            <input id="f-name" value={p.name} onChange={(e) => set({ name: e.target.value })} placeholder="Priya" />
          </div>
          <div className="field">
            <label htmlFor="f-rel">Who they are to {household.elderName}</label>
            <input id="f-rel" value={p.relation} onChange={(e) => set({ relation: e.target.value })} placeholder="your daughter" />
            <span className="hint">Mira says: “{introLine(preview)}”</span>
          </div>
          <div className="field">
            <label htmlFor="f-phone">Phone number (for a normal phone call when they're not on Anchor)</label>
            <input id="f-phone" value={p.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} placeholder="+60 12-345 6789" inputMode="tel" />
          </div>
          <div className="field">
            <label htmlFor="f-about">About them</label>
            <textarea id="f-about" value={p.about ?? ''} onChange={(e) => set({ about: e.target.value })} placeholder="Lives in Penang with Kumar. Works as a nurse." />
            <span className="hint">Mira uses this to help if {household.elderName} gets stuck.</span>
          </div>
          <div className="field">
            <label>Things to talk about</label>
            <div className="points">
              {p.talkingPoints.map((t, i) => (
                <div className="pt" key={i}>
                  <input
                    aria-label={`Talking point ${i + 1}`}
                    value={t}
                    onChange={(e) => set({ talkingPoints: p.talkingPoints.map((x, j) => (j === i ? e.target.value : x)) })}
                    placeholder="Her trip to Cameron Highlands"
                  />
                  <button className="icon-btn" aria-label="Remove" onClick={() => set({ talkingPoints: p.talkingPoints.filter((_, j) => j !== i) })}>
                    ×
                  </button>
                </div>
              ))}
              <button className="btn btn-ghost" onClick={() => set({ talkingPoints: [...p.talkingPoints, ''] })}>
                Add another
              </button>
            </div>
          </div>
          {memories.length ? (
            <div className="field">
              <label>What Mira remembers from calls</label>
              {memories.slice(0, 5).map((m) => (
                <div key={m.id} className="hint">
                  • {m.text} <i>({ago(m.createdAt)})</i>
                </div>
              ))}
            </div>
          ) : null}
          {err ? <p className="notice">{err}</p> : null}
          <div className="row-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button className="btn btn-ghost" onClick={() => nav(`${base}/people`)}>
              Cancel
            </button>
            {existing ? (
              <button className="btn btn-ghost" style={{ color: 'var(--end)' }} onClick={del}>
                Remove person
              </button>
            ) : null}
          </div>
        </div>
        <div>
          <p className="sub" style={{ marginBottom: 8 }}>
            What {household.elderName} sees when they call
          </p>
          <div className="preview-phone" aria-label="Phone preview">
            <div className="status-line" style={{ fontSize: 15 }}>Video call</div>
            <div className="who">
              <Face person={preview} />
              <h1>{preview.name}</h1>
              <div className="rel">{preview.relation}</div>
            </div>
            <MiraSays compact text={`${introLine(preview)} ${rememberLine(memories)}`.trim()} />
            {p.talkingPoints.find((t) => t.trim()) ? (
              <div className="talk-card">
                <div className="label">Things to talk about</div>
                <p>{p.talkingPoints.find((t) => t.trim())}</p>
              </div>
            ) : null}
            <div className="answer-row" style={{ marginTop: 'auto' }}>
              <span className="btn btn-notnow" style={{ minHeight: 56, fontSize: 18 }}>Not now</span>
              <span className="btn btn-primary" style={{ minHeight: 56, fontSize: 18 }}>Answer</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- calls */

function Calls({ data, household }: { data: HouseholdData; household: Household }) {
  const byId = new Map(data.people.map((p) => [p.id, p]));
  return (
    <>
      <div className="head-row">
        <div>
          <h1>Recent calls</h1>
          <p className="sub">Who {household.elderName} spoke to, and what Mira remembered.</p>
        </div>
      </div>
      <div className="card calls-list">
        {data.calls.length === 0 ? <p className="empty">No calls yet.</p> : null}
        {data.calls.map((c) => {
          const p = byId.get(c.personId);
          const mins = c.endedAt ? duration(new Date(c.endedAt).getTime() - new Date(c.startedAt).getTime()) : '';
          return (
            <div className="call" key={c.id}>
              <Face person={p ?? { name: '?', color: '#999' }} />
              <div style={{ flex: 1 }}>
                <b>
                  {c.direction === 'incoming' ? `${p?.name ?? 'Someone'} called` : `Called ${p?.name ?? 'someone'}`}
                </b>
                {!c.answered ? <span className="pill warn">missed</span> : null}
                {c.helps ? <span className="pill">Mira helped {c.helps}×</span> : null}
                <div className="when">
                  {ago(c.startedAt)} · {c.kind} {c.answered && mins ? `· ${mins}` : ''}
                </div>
                {c.summary ? <div className="summary">{c.summary}</div> : null}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/* ------------------------------------------------------------- settings */

function Settings({ household }: { household: Household }) {
  const s = household.settings;
  const upd = (patch: Partial<Household['settings']>) =>
    storeFor(household.id).updateHousehold({ ...household, settings: { ...s, ...patch } });
  const isDemo = household.id === DEMO_HOUSEHOLD_ID;
  return (
    <>
      <div className="head-row">
        <div>
          <h1>Mira and settings</h1>
          <p className="sub">Mira only listens when this is on and {household.elderName} has agreed on their phone.</p>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="toggle-row">
          <div>
            <b>Mira listens during calls</b>
            <span>Turns speech into text so she can help when {household.elderName} gets stuck. Audio is never stored.</span>
          </div>
          <Switch checked={s.miraListens} onChange={(v) => upd({ miraListens: v })} label="Mira listens during calls" />
        </div>
        <div className="toggle-row">
          <div>
            <b>Mira remembers calls</b>
            <span>Keeps a one-line summary of each call, so next time she can say “Last time, Priya told you…”.</span>
          </div>
          <Switch checked={s.miraRemembers} onChange={(v) => upd({ miraRemembers: v })} label="Mira remembers calls" />
        </div>
        <div className="toggle-row">
          <div>
            <b>Mira speaks out loud</b>
            <span>Off means captions only.</span>
          </div>
          <Switch checked={s.miraSpeaks} onChange={(v) => upd({ miraSpeaks: v })} label="Mira speaks out loud" />
        </div>
        <div className="toggle-row">
          <div>
            <b>Language</b>
            <span>For Mira's voice and listening.</span>
          </div>
          <select className="btn btn-ghost" value={s.language} onChange={(e) => upd({ language: e.target.value })} aria-label="Language">
            <option value="auto">Mixed (detect automatically)</option>
            <option value="en">English</option>
            <option value="ms">Bahasa Malaysia</option>
            <option value="zh">中文</option>
          </select>
        </div>
        <div className="toggle-row">
          <div>
            <b>{household.elderName} agreed to Mira</b>
            <span>{s.elderConsent ? 'Yes, on their phone.' : 'Not yet. They are asked when their phone is set up.'}</span>
          </div>
        </div>
      </div>
      <div className="card">
        <b>Link {household.elderName}'s phone</b>
        <p className="sub" style={{ margin: '6px 0 12px' }}>
          On {household.elderName}'s phone, open this website, choose “This is {household.elderName}'s phone” and enter:
        </p>
        <span className="code">{household.id}</span>
        <p className="sub" style={{ marginTop: 12 }}>
          Other family members can join with the same code from “I'm family”. {isDemo ? 'This is the demo family: it lives only in this browser.' : ''}
        </p>
      </div>
    </>
  );
}

/* ----------------------------------------------------------- the call */

function FamilyCall({ engine, call, household, me }: { engine: CallEngine; call: CallState; household: Household; me?: Person }) {
  const [caption, setCaption] = useState<{ who: string; text: string } | null>(null);
  const [mira, setMira] = useState<{ mode: string; text: string; tip?: string }>({ mode: 'listening', text: '' });
  const [now, setNow] = useState(Date.now());
  useEffect(() => engine.onCaption((c) => c.who !== 'mira' && setCaption(c)), [engine]);
  useEffect(() => engine.onMira(setMira), [engine]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (call.phase !== 'incoming') return;
    return startRingtone();
  }, [call.phase]);
  const elder = { name: household.elderName, color: '#16191D' };

  if (call.phase === 'ended')
    return (
      <div className="center-card">
        <h1>Call ended</h1>
        <p>
          {call.endReason === 'declined'
            ? `${household.elderName} said not now.`
            : call.endReason === 'missed'
              ? `${household.elderName} didn't answer.`
              : call.endReason === 'failed'
                ? 'The connection failed. Check both devices are online and try again.'
                : 'Thanks for calling.'}
        </p>
        <button className="btn btn-primary" onClick={() => engine.reset()}>
          Back to dashboard
        </button>
      </div>
    );

  if (call.phase === 'incoming')
    return (
      <div className="callscreen ringing">
        <div className="who" style={{ marginTop: 40 }}>
          <Face person={elder} />
          <h1>{household.elderName} is calling</h1>
          <div className="rel">{call.kind} call</div>
        </div>
        <div className="answer-row">
          <button className="btn btn-notnow" onClick={() => engine.decline()}>
            Decline
          </button>
          <button className="btn btn-primary" onClick={() => engine.answer()}>
            Answer
          </button>
        </div>
      </div>
    );

  const isVideo = call.kind === 'video';
  return (
    <div className="callscreen dark">
      <RemoteAudio stream={isVideo ? undefined : call.remote} />
      <div className="video-stage">
        <div className="remote-fallback">
          <Face person={elder} />
        </div>
        {isVideo ? <Video stream={call.remote} className="remote" /> : null}
        {call.local && !call.cameraOff ? <Video stream={call.local} muted className="self" /> : null}
        {call.local && !call.cameraOff ? <span className="you-tag">You{me ? ` (${me.name})` : ''}</span> : null}
        <div className="name-banner">
          <Face person={elder} />
          <div>
            <b>{household.elderName}</b>
            <span className="nb-rel">You are {me?.name ?? 'family'}</span>
          </div>
        </div>
      </div>
      {household.settings.miraListens && household.settings.elderConsent && call.phase === 'active' ? (
        <MiraStrip
          mode={(['off', 'listening', 'thinking', 'waiting', 'speaking'].includes(mira.mode) ? mira.mode : 'listening') as MiraStripMode}
          text={mira.text}
          tip={mira.tip}
          forName={household.elderName}
        />
      ) : null}
      <div className="status-line">
        {call.phase === 'outgoing'
          ? `Calling ${household.elderName}…`
          : call.phase === 'connecting'
            ? 'Connecting…'
            : `With ${household.elderName} · ${call.answeredAt ? duration(now - call.answeredAt) : ''}`}
        {call.muted ? ' · you are muted' : ''}
      </div>
      {caption ? (
        <div className="captions">
          {caption.who === 'elder' ? household.elderName : 'You'}: “{caption.text}”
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
