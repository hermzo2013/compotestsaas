// Test NAVIGATEUR réel (Chromium) des icônes SVG et du design : node tests/icons-browser.test.mjs
// Nécessite Playwright (npm i -D playwright && npx playwright install chromium). Aucun accès Internet requis : tout est servi en local.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url); let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright')); }
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const srv = http.createServer((req, res) => { const f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html')); fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); res.end(d); }); }).listen(0);
const port = srv.address().port; const browser = await chromium.launch(); let n = 0; const ok = (m) => { n++; console.log('✓', m); };
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 700 } })).newPage();
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' }); await page.waitForTimeout(600);
  await page.evaluate(() => {
    document.querySelectorAll('[id*="auth"],.auth-overlay,#consentBanner').forEach((e) => { e.style.display = 'none'; });
    document.getElementById('mainApp').style.display = 'block';
    const lib = document.getElementById('tab-library'); lib.classList.remove('hide'); lib.style.display = 'block';
    const box = document.createElement('div'); box.id = 'fake';
    box.innerHTML = '<button class="btn-icon" title="Commencer">▶️</button><button class="btn-icon" title="Supprimer">🗑️</button><button id="b1">🗑️ Supprimer</button><button id="b2">🥳 Emoji inconnu</button><div id="examBody"><button class="opt" id="q1">✓ Vrai</button><button class="opt" id="q2">🗑️ contenu de quiz</button></div>';
    lib.prepend(box);
    document.querySelector('.tabs .tab[data-tab="courses"]').classList.add('active');
  });
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const icon = (e) => e && e.querySelector(':scope > svg.icon')?.getAttribute('data-icon');
    return {
      tabs: Object.fromEntries([...document.querySelectorAll('.tabs .tab[data-tab]:not([data-admin-only])')].map((t) => [t.dataset.tab, t.querySelector('.tab-ico svg.icon')?.getAttribute('data-icon')])),
      dyn: [icon(document.querySelector('#fake .btn-icon[title="Commencer"]')), icon(document.querySelector('#fake .btn-icon[title="Supprimer"]')), icon(document.getElementById('b1')), document.getElementById('b1').textContent.trim()],
      aria: document.querySelector('#fake .btn-icon[title="Supprimer"]').getAttribute('aria-label'),
      unknown: document.getElementById('b2').textContent.trim(), q1: document.getElementById('q1').textContent, q2: document.getElementById('q2').textContent, q2svg: !!document.querySelector('#examBody svg'),
      menu: Object.fromEntries([...document.querySelectorAll('#profileMenu button')].map((b) => [b.id, icon(b)])),
      emojiLeft: [...document.querySelectorAll('#profileMenu button')].filter((b) => /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(b.textContent)).map((b) => b.id)
    };
  });
  assert.deepEqual(r.tabs.library, 'grid'); assert.equal(r.tabs.courses, 'book-open'); assert.equal(r.tabs.history, 'clock'); assert.equal(r.tabs.progress, 'trending-up'); ok('menu du bas : 4 onglets avec icône SVG');
  assert.deepEqual(r.dyn, ['play', 'trash', 'trash', 'Supprimer']); assert.equal(r.aria, 'Supprimer'); ok('boutons créés dynamiquement : emoji → SVG, bouton icône seule nommé pour les lecteurs d’écran');
  assert.equal(r.unknown, '🥳 Emoji inconnu'); ok('emoji sans icône associée : laissé tel quel (rien ne casse)');
  assert.equal(r.q1, '✓ Vrai'); assert.equal(r.q2, '🗑️ contenu de quiz'); assert.equal(r.q2svg, false); ok('contenu des quiz (#examBody) JAMAIS modifié');
  for (const id of ['pmProfile', 'pmInbox', 'pushBtn', 'globalSearchBtn', 'darkModeBtn', 'adminBtn', 'pwdBtn', 'apkBtn', 'logoutBtn']) assert.ok(r.menu[id], 'icône manquante : ' + id);
  assert.deepEqual(r.emojiLeft, []); ok('menu profil : 9 entrées avec icône SVG, plus aucun emoji');

  const css = await page.evaluate(() => { const g = (e, p) => getComputedStyle(e)[p], act = document.querySelector('.tabs .tab.active'), ina = document.querySelector('.tabs .tab[data-tab="library"]');
    return { actColor: g(act, 'color'), pill: g(act.querySelector('.tab-ico'), 'backgroundColor'), stroke: g(act.querySelector('svg'), 'stroke'), inaColor: g(ina, 'color'), inaStroke: g(ina.querySelector('svg'), 'stroke'), inaPill: g(ina.querySelector('.tab-ico'), 'backgroundColor'), trans: g(act, 'transitionProperty') + '|' + g(act, 'transitionDuration'), icoStroke: g(act.querySelector('svg'), 'strokeWidth') }; });
  assert.equal(css.actColor, 'rgb(4, 120, 87)'); assert.equal(css.stroke, 'rgb(4, 120, 87)'); assert.equal(css.pill, 'rgba(4, 120, 87, 0.13)'); ok('onglet actif : texte et icône verts + pastille vert pâle');
  assert.equal(css.inaColor, 'rgb(107, 114, 128)'); assert.equal(css.inaStroke, 'rgb(107, 114, 128)'); assert.equal(css.inaPill, 'rgba(0, 0, 0, 0)'); ok('onglet inactif : icône et texte gris, aucune pastille');
  assert.match(css.trans, /^color\|0\.2s/); ok('transition de couleur animée (color 0.2s)');

  // Bouton Thème : icône + libellé d'état, stable (pas de boucle entre icons.js et l'ancien code qui réécrit un emoji)
  await page.evaluate(() => { document.getElementById('profileMenu').hidden = false; });
  const read = () => page.evaluate(() => { const b = document.getElementById('darkModeBtn'); return [b.firstElementChild?.getAttribute('data-icon'), b.textContent.trim()]; });
  assert.deepEqual(await read(), ['moon', 'Thème (Clair)']);
  await page.evaluate(() => { window.__mut = 0; new MutationObserver((m) => { window.__mut += m.length; }).observe(document.getElementById('darkModeBtn'), { childList: true, characterData: true, subtree: true, attributes: true }); });
  await page.evaluate(() => document.getElementById('darkModeBtn').click()); await page.waitForTimeout(500);
  assert.deepEqual(await read(), ['sun', 'Thème (Sombre)']); const mut1 = await page.evaluate(() => window.__mut); await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => window.__mut), mut1, 'le bouton ne doit plus bouger (pas de boucle)');
  await page.evaluate(() => document.getElementById('darkModeBtn').click()); await page.waitForTimeout(500); assert.deepEqual(await read(), ['moon', 'Thème (Clair)']); ok('bouton Thème : « Thème (Clair/Sombre) » avec icône lune/soleil, stable après plusieurs bascules');

  const hov = await page.evaluate(() => getComputedStyle(document.querySelector('#fake .btn-icon')).backgroundColor); await page.evaluate(() => { document.getElementById('profileMenu').hidden = true; }); await page.hover('#fake .btn-icon'); await page.waitForTimeout(400);
  const hov2 = await page.evaluate(() => getComputedStyle(document.querySelector('#fake .btn-icon')).backgroundColor); assert.notEqual(hov, hov2); ok('bouton d’action : fond gris au survol (souris)');
} finally { await browser.close(); srv.close(); }
console.log(n + ' tests navigateur OK');
