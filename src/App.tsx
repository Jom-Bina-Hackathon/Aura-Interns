import { useEffect, useState } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { MiraFace } from './components/Mira';
import { Demo } from './demo/Demo';
import { ElderApp } from './elder/ElderApp';
import { FamilyApp } from './family/FamilyApp';
import { getRole, setRole } from './lib/device';
import { DEMO_CALLER_ID, DEMO_HOUSEHOLD_ID } from './lib/demoData';
import { removePush } from './lib/push';
import { ElderSetup, FamilySetup } from './setup/Setup';
import type { DeviceRole } from './types';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/demo" element={<Demo />} />
        <Route
          path="/family-demo/*"
          element={<FamilyApp householdId={DEMO_HOUSEHOLD_ID} personId={DEMO_CALLER_ID} base="/family-demo" onSignOut={() => void (location.href = '/')} />}
        />
        <Route path="/elder-demo" element={<ElderApp householdId={DEMO_HOUSEHOLD_ID} />} />
        <Route path="/phone" element={<ElderRoute />} />
        <Route path="/family/*" element={<FamilyRoute />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

function useRole() {
  const [role, set] = useState<DeviceRole | null>(getRole());
  return [
    role,
    async (r: DeviceRole | null) => {
      const old = getRole();
      if (old && (!r || r.householdId !== old.householdId || r.kind !== old.kind || (r.kind === 'family' && old.kind === 'family' && r.personId !== old.personId)))
        await removePush(old.householdId);
      setRole(r);
      set(r);
    },
  ] as const;
}

function ElderRoute() {
  const [role, setR] = useRole();
  const nav = useNavigate();
  useWakeLock(role?.kind === 'elder');
  if (role?.kind !== 'elder') return <ElderSetup onDone={setR} />;
  return (
    <ElderApp
      householdId={role.householdId}
      onReset={async () => {
        await setR(null);
        nav('/?home');
      }}
    />
  );
}

function FamilyRoute() {
  const [role, setR] = useRole();
  const nav = useNavigate();
  if (role?.kind !== 'family')
    return (
      <FamilySetup
        onDone={(r) => {
          setR(r);
          nav('/family/people');
        }}
      />
    );
  return (
    <FamilyApp
      householdId={role.householdId}
      personId={role.personId}
      onSignOut={async () => {
        await setR(null);
        nav('/?home');
      }}
    />
  );
}

/** Keep the elder's screen awake so calls can ring through while the app is open. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const get = () =>
      navigator.wakeLock
        .request('screen')
        .then((l) => (lock = l))
        .catch(() => {});
    get();
    const vis = () => document.visibilityState === 'visible' && get();
    document.addEventListener('visibilitychange', vis);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      lock?.release().catch(() => {});
    };
  }, [on]);
}

function Landing() {
  const role = getRole();
  const { search } = useLocation();
  // Stay signed in: opening the site goes straight to your own screen. "Go to home" and sign-out use /?home.
  if (role && !search.includes('home')) return <Navigate to={role.kind === 'elder' ? '/phone' : '/family/people'} replace />;
  return (
    <div className="landing">
      <div className="hero">
        <div>
          <a className="brand" href="/?home" style={{ marginBottom: 28 }}>
            <img src="/icons/icon.svg" alt="" /> Anchor
          </a>
          <h1>Every call starts with knowing who it is.</h1>
          <p className="lead">
            Anchor is a calm calling app for people living with dementia. When a call comes in, Mira says who it is and how you know them. During
            the call she listens, and if you get stuck she quietly reminds you. Afterwards she remembers, so next time she can say what you talked
            about.
          </p>
        </div>
        <div style={{ display: 'grid', placeItems: 'center' }}>
          <MiraFace size={220} talking={false} listening />
        </div>
      </div>
      <div className="choices">
        <Link className="choice feature" to="/demo">
          <b>Try the demo</b>
          <span>See Ram call his grandfather Ajju, with Mira helping. No setup, just turn your sound on.</span>
        </Link>
        <Link className="choice" to="/phone">
          <b>This is my loved one's phone</b>
          <span>{role?.kind === 'elder' ? 'Open their home screen.' : 'Link it with the family code.'}</span>
        </Link>
        <Link className="choice" to="/family">
          <b>I'm family</b>
          <span>{role?.kind === 'family' ? 'Open the family dashboard.' : 'Add the people they talk to, with photos and things to talk about.'}</span>
        </Link>
      </div>
      <div className="how">
        <div>
          <h3>1. Family sets it up</h3>
          <p>Add photos, names, “your daughter”, and a few things to talk about. Takes five minutes.</p>
        </div>
        <div>
          <h3>2. Mira says who's calling</h3>
          <p>Big photo, big name, and Mira's voice: “Ram, your grandson, is calling.” No reading needed.</p>
        </div>
        <div>
          <h3>3. Help when stuck, memory after</h3>
          <p>Mira listens (with consent), steps in when there's a long pause or “I forget”, and keeps a short note of each call.</p>
        </div>
      </div>
      <p className="foot">
        Built for the ILMUcode Jom Bina hackathon by team Aura Interns. Mira's listening, hints, memory and voice run on ILMU (YTL AI Labs) inside
        Malaysia. Demo people are made up. <Link to="/family-demo">Family dashboard demo</Link> · <Link to="/elder-demo">Elder home demo</Link>
      </p>
    </div>
  );
}
