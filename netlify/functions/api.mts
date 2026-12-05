// Netlify adapter: runs the same /api handlers that Vercel runs, so the app can
// be hosted on either free tier without changing any code.
import mira from '../../api/mira.ts';
import asr from '../../api/asr.ts';
import tts from '../../api/tts.ts';
import health from '../../api/health.ts';
import push from '../../api/push.ts';

type Handler = (req: any, res: any) => unknown;
const routes: Record<string, Handler> = { mira, asr, tts, health, push };

export default async (request: Request) => {
  const url = new URL(request.url);
  const name = url.pathname.replace(/^\/api\//, '').replace(/\/$/, '');
  const handler = routes[name];
  if (!handler) return new Response('Not found', { status: 404 });

  const raw = Buffer.from(await request.arrayBuffer());
  const headers = Object.fromEntries(request.headers.entries());
  const isJson = (headers['content-type'] || '').includes('application/json');
  const req = {
    method: request.method,
    headers,
    query: Object.fromEntries(url.searchParams),
    body: isJson && raw.length ? JSON.parse(raw.toString()) : undefined,
    async *[Symbol.asyncIterator]() {
      yield raw;
    },
  };

  let status = 200;
  const outHeaders = new Headers();
  let payload: BodyInit | null = null;
  const res = {
    setHeader: (k: string, v: string) => outHeaders.set(k, v),
    status(n: number) {
      status = n;
      return res;
    },
    json(b: unknown) {
      outHeaders.set('Content-Type', 'application/json');
      payload = JSON.stringify(b);
    },
    send(b: Buffer | string) {
      payload = typeof b === 'string' ? b : new Uint8Array(b);
    },
  };
  await handler(req, res);
  return new Response(payload, { status, headers: outHeaders });
};

export const config = { path: '/api/*' };
