// Comportements de la page : apparition au défilement, barre mobile, consentement, mesure.
const base = document.body.dataset.base ?? '';
const CONSENT_KEY = 'tlc-consent';
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

const storage = {
  get(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* navigation privée */ } },
};

/* ── Apparition au défilement ─────────────────────────────────────────────── */
const reveals = document.querySelectorAll<HTMLElement>('.reveal');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }),
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  reveals.forEach((el) => io.observe(el));
} else {
  reveals.forEach((el) => el.classList.add('is-in'));
}

/* ── Barre d'appel à l'action fixe (mobile) ──────────────────────────────── */
const sticky = document.getElementById('sticky-cta');
const waitlist = document.getElementById('liste-attente');
const hero = document.querySelector('.hero');
if (sticky && waitlist && hero && 'IntersectionObserver' in window) {
  document.body.classList.add('has-sticky');
  const seen = { hero: true, waitlist: false, footer: false };
  const update = () => sticky.classList.toggle('is-visible', !seen.hero && !seen.waitlist && !seen.footer);
  const watch = (el: Element, key: keyof typeof seen) =>
    new IntersectionObserver(([e]) => { seen[key] = e.isIntersecting; update(); }).observe(el);
  watch(hero, 'hero');
  watch(waitlist, 'waitlist');
  const footer = document.querySelector('.footer');
  if (footer) watch(footer, 'footer');
}

/* ── Consentement et mesure d'audience ───────────────────────────────────── */
const params = new URLSearchParams(location.search);
const utm: Record<string, string> = {};
for (const k of UTM_KEYS) { const v = params.get(k); if (v) utm[k] = v.slice(0, 120); }
const sid = Math.random().toString(36).slice(2, 12);
const consent = () => storage.get(CONSENT_KEY);
let trackingStarted = false;

function track(name: string, detail?: string) {
  if (consent() !== 'granted') return;
  let referrer = '';
  try { referrer = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* référent illisible */ }
  const body = JSON.stringify({ name, detail, path: location.pathname, sid, referrer, utm });
  const url = `${base}/api/event`;
  if (!navigator.sendBeacon?.(url, new Blob([body], { type: 'text/plain' }))) {
    fetch(url, { method: 'POST', body, keepalive: true }).catch(() => {});
  }
  if (name === 'cta_click' && detail === 'flodesk') (window as any).fbq?.('track', 'Lead');
}

function loadPixel(id: string) {
  const w = window as any;
  if (w.fbq) return;
  const fbq: any = (w.fbq = function (...args: unknown[]) { fbq.callMethod ? fbq.callMethod(...args) : fbq.queue.push(args); });
  w._fbq = fbq; fbq.push = fbq; fbq.loaded = true; fbq.version = '2.0'; fbq.queue = [];
  const s = document.createElement('script');
  s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.appendChild(s);
  fbq('init', id); fbq('track', 'PageView');
}

function startTracking() {
  if (trackingStarted || consent() !== 'granted') return;
  trackingStarted = true;
  track('pageview');
  const pixel = document.body.dataset.pixel;
  if (pixel) loadPixel(pixel);
  const marks = [25, 50, 75, 100];
  let ticking = false;
  addEventListener('scroll', () => {
    if (ticking || !marks.length) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const depth = ((scrollY + innerHeight) / document.documentElement.scrollHeight) * 100;
      while (marks.length && depth >= marks[0]) track('scroll', String(marks.shift()));
    });
  }, { passive: true });
}

document.addEventListener('click', (e) => {
  const cta = (e.target as Element).closest<HTMLElement>('[data-cta]');
  if (cta) track('cta_click', cta.dataset.cta);
});

const banner = document.getElementById('cookies');
if (banner) {
  if (!consent()) banner.hidden = false;
  banner.querySelectorAll<HTMLButtonElement>('[data-consent]').forEach((btn) =>
    btn.addEventListener('click', () => {
      storage.set(CONSENT_KEY, btn.dataset.consent!);
      banner.hidden = true;
      startTracking();
    }),
  );
  document.querySelectorAll('[data-cookies-open]').forEach((btn) =>
    btn.addEventListener('click', () => { banner.hidden = false; banner.querySelector<HTMLButtonElement>('button')?.focus(); }),
  );
}
startTracking();
