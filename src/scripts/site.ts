// Comportements de la page : apparition au défilement, barre mobile, consentement, mesure, formulaire.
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
  if (name === 'signup') (window as any).fbq?.('track', 'Lead');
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

/* ── Formulaire de liste d'attente ───────────────────────────────────────── */
const form = document.getElementById('waitlist-form') as HTMLFormElement | null;
if (form) {
  const loadedAt = Date.now();
  const status = form.querySelector<HTMLElement>('.form-status')!;
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const buttonLabel = button.textContent ?? '';
  const email = form.elements.namedItem('email') as HTMLInputElement;
  const hint = document.getElementById('hint-email')!;
  const messages: Record<string, string> = {
    unavailable: "L'inscription n'a pas pu être enregistrée. Réessaie dans un instant.",
    network: 'La connexion semble interrompue. Vérifie ton réseau puis réessaie.',
    invalid: 'Vérifie les champs indiqués, puis réessaie.',
  };

  const setError = (name: string, message: string | null) => {
    const field = form.elements.namedItem(name) as HTMLInputElement | null;
    const box = document.getElementById(`err-${name}`);
    if (field) message ? field.setAttribute('aria-invalid', 'true') : field.removeAttribute('aria-invalid');
    if (box) { box.textContent = message ?? ''; box.hidden = !message; }
  };

  // Fautes de frappe fréquentes dans le nom de domaine : on propose la correction, sans l'imposer.
  const typos: Record<string, string> = {
    'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmail.fr': 'gmail.com', 'gmail.co': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com',
    'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmail.co': 'hotmail.com',
    'outlok.com': 'outlook.com', 'outloo.com': 'outlook.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yaho.fr': 'yahoo.fr',
    'iclou.com': 'icloud.com', 'icloud.co': 'icloud.com', 'orage.fr': 'orange.fr', 'ornage.fr': 'orange.fr',
  };
  const suggest = () => {
    const [local, domain] = email.value.trim().toLowerCase().split('@');
    const fixed = domain && typos[domain];
    hint.hidden = !fixed;
    hint.replaceChildren();
    if (!fixed) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `${local}@${fixed}`;
    btn.addEventListener('click', () => { email.value = `${local}@${fixed}`; hint.hidden = true; setError('email', null); });
    hint.append('Tu voulais dire ', btn, ' ?');
  };
  email.addEventListener('blur', suggest);
  form.addEventListener('input', (e) => {
    const name = (e.target as HTMLInputElement).name;
    if (name) setError(name, null);
    status.textContent = '';
  });

  const validate = () => {
    const errors: Record<string, string> = {};
    const data = new FormData(form);
    if (!String(data.get('first_name') ?? '').trim()) errors.first_name = 'Indique ton prénom.';
    const mail = String(data.get('email') ?? '').trim();
    if (!mail) errors.email = 'Indique ton adresse e-mail.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) errors.email = "Cette adresse e-mail ne semble pas valide. Vérifie qu'il n'y a pas de faute de frappe.";
    if (!data.get('consent')) errors.consent = 'Coche la case pour recevoir les e-mails du Circle.';
    return errors;
  };

  const showErrors = (errors: Record<string, string>) => {
    ['first_name', 'email', 'consent'].forEach((n) => setError(n, errors[n] ?? null));
    const first = Object.keys(errors)[0];
    if (first) (form.elements.namedItem(first) as HTMLElement | null)?.focus();
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errors = validate();
    showErrors(errors);
    if (Object.keys(errors).length) return;

    const data = new FormData(form);
    const payload = {
      first_name: data.get('first_name'), email: data.get('email'), why: data.get('why'),
      interests: data.getAll('interests'), consent: true, website: data.get('website'),
      elapsed: Date.now() - loadedAt,
      utm: consent() === 'granted' ? utm : undefined,
    };
    button.disabled = true;
    button.textContent = 'Inscription en cours…';
    status.textContent = '';
    try {
      const res = await fetch(form.action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.ok) {
        track('signup');
        const success = document.getElementById('waitlist-success')!;
        form.hidden = true;
        success.hidden = false;
        success.focus({ preventScroll: true });
        success.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        return;
      }
      if (out.fields) showErrors(out.fields);
      status.textContent = messages[out.code] ?? messages.unavailable;
    } catch {
      status.textContent = messages.network;
    }
    button.disabled = false;
    button.textContent = buttonLabel;
  });

  // Retour d'un envoi sans JavaScript qui a échoué.
  const code = params.get('erreur');
  if (code) status.textContent = messages[code] ?? messages.unavailable;
}
