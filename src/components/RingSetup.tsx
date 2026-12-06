import { useEffect, useState } from 'react';
import { enablePush, pushStatus, type PushStatus } from '../lib/push';

/** Offer to get a notification for calls when Anchor is closed (Web Push). Needs one tap. */
export function RingSetup({ householdId, deviceId, title }: { householdId: string; deviceId: string; title: string }) {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    pushStatus(householdId, deviceId).then(setStatus);
  }, [householdId, deviceId]);
  if (!status || status === 'on' || status === 'unsupported' || status === 'unconfigured') return null;
  if (status === 'blocked')
    return <p className="notice">Calls can't ring when Anchor is closed, because notifications are blocked for this site in the browser settings.</p>;
  return (
    <div className="notice" style={{ display: 'grid', gap: 10 }}>
      <b style={{ fontSize: 19 }}>{title}</b>
      <button
        className="btn btn-primary btn-block"
        onClick={async () => {
          setErr('');
          try {
            setStatus(await enablePush(householdId, deviceId));
          } catch (e) {
            setErr(String((e as Error).message ?? e));
          }
        }}
      >
        Turn on call notifications
      </button>
      {err ? <span>{err}</span> : null}
    </div>
  );
}
