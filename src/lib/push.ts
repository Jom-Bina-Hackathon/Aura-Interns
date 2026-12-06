import { supabaseFor } from './store';
import { DEMO_HOUSEHOLD_ID } from './demoData';

export type PushStatus = 'unsupported' | 'unconfigured' | 'blocked' | 'off' | 'on';

function b64ToBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function serverKey(): Promise<string | null> {
  try {
    const r = await fetch('/api/push');
    const j = (await r.json()) as { key?: string; enabled?: boolean };
    return j.enabled && j.key ? j.key : null;
  } catch {
    return null;
  }
}

/** Is the phone set up to ring when Anchor is closed? */
export async function pushStatus(householdId: string, deviceId: string): Promise<PushStatus> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (!supabaseFor(householdId) || !(await serverKey())) return 'unconfigured';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub || Notification.permission !== 'granted') return 'off';
  // Make sure this device's subscription is stored for this household and person (it may have been used for another).
  const { data } = await supabaseFor(householdId)!
    .from('push_subscriptions')
    .select('id')
    .eq('household_id', householdId)
    .eq('device_id', deviceId)
    .eq('endpoint', sub.endpoint)
    .maybeSingle();
  return data ? 'on' : 'off';
}

/** Ask permission (must follow a tap), subscribe, and store the subscription for the household. */
export async function enablePush(householdId: string, deviceId: string): Promise<PushStatus> {
  const sb = supabaseFor(householdId);
  const key = await serverKey();
  if (!sb || !key || !('serviceWorker' in navigator)) return 'unconfigured';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const json = sub.toJSON();
  const { error } = await sb
    .from('push_subscriptions')
    .upsert({ household_id: householdId, device_id: deviceId, subscription: json, endpoint: sub.endpoint }, { onConflict: 'household_id,endpoint' });
  if (error) throw error;
  return 'on';
}

/** Tell the other device's push service that a call is ringing. Fire and forget. */
export function notifyCall(p: { householdId: string; to: string; fromName: string; relation: string; kind: string; callId: string }) {
  if (p.householdId === DEMO_HOUSEHOLD_ID) return;
  fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) }).catch(() => {});
}

/** When a phone is unlinked or switched, forget it for that family so the old family can no longer notify it. */
export async function removePush(householdId: string) {
  try {
    const sb = supabaseFor(householdId);
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sb || !sub) return;
    await sb.from('push_subscriptions').delete().eq('household_id', householdId).eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  } catch {
    /* best effort */
  }
}
