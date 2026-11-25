// Génère l'image de partage (public/og.jpg) et l'icône iOS (public/apple-touch-icon.png).
// Usage : serveur local lancé (npm run preview), puis `node scripts/og.mjs`.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const SITE = process.env.SITE ?? 'http://127.0.0.1:8787/the-legacy-circle/';
const dots = (n, r, size, c) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return `<circle cx="${200 + r * Math.cos(a)}" cy="${200 + r * Math.sin(a)}" r="${size}" fill="${c}"/>`; }).join('');
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.goto(SITE);
await p.evaluate((sun) => {
  document.body.innerHTML = `<div style="width:1200px;height:630px;background:#FBF4E8;display:flex;align-items:center;padding:0 80px;gap:40px;overflow:hidden;position:relative">
    <div style="flex:1;position:relative;z-index:1">
      <p style="font-family:var(--font-accent);font-weight:700;font-size:30px;display:inline-block;background:#F3D9A4;padding:12px 26px;border-radius:99px;margin-bottom:34px">the legacy circle</p>
      <h1 style="font-size:84px;line-height:1">Le cercle des femmes qui <span style="color:#A63D68">bâtissent</span></h1>
      <p style="font-family:var(--font-accent);font-weight:600;font-size:30px;margin-top:34px">Rejoins la liste d'attente</p>
    </div>
    <svg viewBox="0 0 400 400" style="width:520px;height:520px;flex:none;margin-right:-150px;overflow:visible">${sun}</svg></div>`;
}, `<circle cx="200" cy="200" r="128" fill="#A63D68"/><circle cx="262" cy="258" r="62" fill="#E8A23C"/>${dots(22, 166, 7.5, '#E8A23C')}${dots(40, 196, 3.6, '#F3D9A4')}`);
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: 'public/og.jpg', type: 'jpeg', quality: 88, clip: { x: 0, y: 0, width: 1200, height: 630 } });
await p.setViewportSize({ width: 180, height: 180 });
await p.goto(new URL('favicon.svg', SITE).href);
await p.evaluate(() => { const s = document.documentElement; s.setAttribute('width', '180'); s.setAttribute('height', '180'); s.querySelector('circle').setAttribute('r', '80'); s.style.background = '#A63D68'; });
await p.screenshot({ path: 'public/apple-touch-icon.png' });
await b.close();
