import type { VercelRequest, VercelResponse } from '@vercel/node';
import webpush from 'web-push';

const PUB = process.env.VAPID_PUBLIC_KEY || '';
const PRIV = process.env.VAPID_PRIVATE_KEY || '';
const SB_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
const SB_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

/**
 * Web Push so the elder's phone rings when Anchor is closed.
 * GET  -> the public key the phone needs to subscribe.
 * POST -> { householdId, to, fromName, relation, kind, callId }: notify that device.
 * Subscriptions live in Supabase; row-level security scopes them to the household code.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return res.status(200).json({ key: PUB, enabled: !!(PUB && PRIV && SB_URL && SB_KEY) });
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
  if (!PUB || !PRIV || !SB_URL || !SB_KEY) return res.status(503).json({ error: 'push not configured' });

  const b = (req.body ?? {}) as Record<string, unknown>;
  const householdId = String(b.householdId ?? '');
  const to = String(b.to ?? '');
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(householdId) || !to) return res.status(400).json({ error: 'bad request' });
  const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);

  try {
    webpush.setVapidDetails('mailto:noreply@example.com', PUB, PRIV);
    const q = `${SB_URL}/rest/v1/push_subscriptions?household_id=eq.${encodeURIComponent(householdId)}&device_id=eq.${encodeURIComponent(to)}&select=id,subscription`;
    const r = await fetch(q, { headers: { apikey: SB_KEY, 'x-household': householdId } });
    if (!r.ok) return res.status(502).json({ error: `db ${r.status}` });
    const rows = (await r.json()) as { id: string; subscription: webpush.PushSubscription }[];
    const payload = JSON.stringify({
      title: `${clip(b.fromName, 40) || 'Someone'} is calling`,
      body: `${clip(b.relation, 60)}${b.kind === 'video' ? ' · video call' : ' · phone call'}`.replace(/^ · /, ''),
      callId: clip(b.callId, 60),
      url: to === 'elder' ? '/phone' : '/family',
    });
    let sent = 0;
    await Promise.all(
      rows.map(async (row) => {
        try {
          await webpush.sendNotification(row.subscription, payload, { TTL: 45, urgency: 'high' });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410)
            await fetch(`${SB_URL}/rest/v1/push_subscriptions?id=eq.${row.id}`, {
              method: 'DELETE',
              headers: { apikey: SB_KEY, 'x-household': householdId },
            }).catch(() => {});
        }
      }),
    );
    res.status(200).json({ sent, devices: rows.length });
  } catch (e) {
    res.status(500).json({ error: String((e as Error).message).slice(0, 200) });
  }
}
