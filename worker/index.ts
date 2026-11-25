import { d1Store } from './store';
import type { Env, TrackedEvent } from './types';
import { handleSubmission, replayDue } from './waitlist';

const EVENT_NAMES = ['pageview', 'scroll', 'cta_click', 'signup'];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const str = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : null);

/** Lit un corps JSON ou un formulaire classique (envoi sans JavaScript). */
async function readBody(request: Request): Promise<{ data: Record<string, unknown>; isForm: boolean } | null> {
  const type = request.headers.get('Content-Type') ?? '';
  try {
    if (type.includes('application/json')) {
      const data = await request.json();
      return data && typeof data === 'object' ? { data: data as Record<string, unknown>, isForm: false } : null;
    }
    const form = await request.formData();
    const data: Record<string, unknown> = {};
    for (const key of new Set(form.keys())) {
      const values = form.getAll(key).filter((v): v is string => typeof v === 'string');
      data[key] = key === 'interests' ? values : values[0];
    }
    return { data, isForm: true };
  } catch {
    return null;
  }
}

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

    if (url.pathname === `${base}/api/waitlist`) {
      if (request.method !== 'POST') return json({ ok: false, code: 'method' }, 405);
      if (!sameOrigin(request)) return json({ ok: false, code: 'origin' }, 403);
      const body = await readBody(request);
      if (!body) return json({ ok: false, code: 'invalid' }, 400);

      const outcome = await handleSubmission(body.data, env, { store: d1Store(env.DB), waitUntil: (p) => ctx.waitUntil(p) });
      if (body.isForm) {
        const target = outcome.ok ? `${base}/merci/` : `${base}/?erreur=${outcome.code}#liste-attente`;
        return Response.redirect(`${url.origin}${target}`, 303);
      }
      return outcome.ok ? json({ ok: true }) : json({ ok: false, code: outcome.code, fields: outcome.fields }, outcome.status);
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

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      replayDue(env, { store: d1Store(env.DB) }).then((r) => {
        if (r.due) console.log(`[replay] ${r.due} à rejouer, ${r.synced} transmises, ${r.failed} en échec`);
      }),
    );
  },
} satisfies ExportedHandler<Env>;
