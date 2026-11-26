import { d1Store } from './store';
import type { Env, TrackedEvent } from './types';

const EVENT_NAMES = ['pageview', 'scroll', 'cta_click'];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const str = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : null);

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const base = env.BASE_PATH || '/the-legacy-circle';

    if (url.pathname === '/circle' || url.pathname.startsWith('/circle/')) {
      return Response.redirect(`${url.origin}${base}/${url.search}`, 301);
    }

    if (url.pathname === `${base}/api/event`) {
      if (request.method !== 'POST' || !sameOrigin(request)) return new Response(null, { status: 204 });
      try {
        const data = JSON.parse(await request.text()) as Record<string, unknown>;
        if (typeof data.name === 'string' && EVENT_NAMES.includes(data.name)) {
          const utmIn = (data.utm && typeof data.utm === 'object' ? data.utm : {}) as Record<string, unknown>;
          const utm: Record<string, string> = {};
          for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
            const v = str(utmIn[k], 120);
            if (v) utm[k] = v;
          }
          const event: TrackedEvent = {
            name: data.name, detail: str(data.detail, 60), path: str(data.path, 200),
            sid: str(data.sid, 40), referrer: str(data.referrer, 120), utm,
          };
          ctx.waitUntil(d1Store(env.DB).insertEvent(event, new Date().toISOString()).catch((e) => console.error('[event]', e)));
        }
      } catch {
        /* événement illisible : ignoré */
      }
      return new Response(null, { status: 204 });
    }

    if (url.pathname.startsWith(`${base}/api/`)) return json({ ok: false, code: 'not_found' }, 404);

    const res = await env.ASSETS.fetch(request);
    if (res.status !== 404) return res;
    const notFound = await env.ASSETS.fetch(new Request(`${url.origin}${base}/404.html`, { headers: request.headers }));
    return new Response(notFound.body, { status: 404, headers: notFound.headers });
  },
} satisfies ExportedHandler<Env>;
