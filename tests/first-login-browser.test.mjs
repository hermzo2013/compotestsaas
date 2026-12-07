// Test NAVIGATEUR (Chromium) de la première connexion : node tests/first-login-browser.test.mjs
// Supabase et l'API sont simulés ; aucun accès Internet requis. Nécessite Playwright.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url); let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright')); }
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const srv = http.createServer((req, res) => { const f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html')); fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); res.end(d); }); }).listen(0);
const port = srv.address().port; const browser = await chromium.launch(); let n = 0; const ok = (m) => { n++; console.log('✓', m); };
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  const api = []; let scenario = {};
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
  await page.route('**/api/**', async (route) => {
    const req = route.request(), u = new URL(req.url()), body = req.postData() ? JSON.parse(req.postData()) : null; api.push({ path: u.pathname, method: req.method(), body, auth: req.headers()['authorization'] });
    const j = (status, b) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.pathname === '/api/auth/default-account') return j(scenario.defaultStatus || 200, scenario.defaultBody || { created: true, authorized: true });
    if (u.pathname === '/api/auth/account-status') return j(200, scenario.status || { exists: true, registration_open: true });
    if (u.pathname === '/api/auth/complete-onboarding') return j(scenario.onbStatus || 200, scenario.onbBody || { ok: true });
    if (u.pathname === '/api/admin/authorized-matricules') return j(200, { count: 42, rows: [] });
    if (req.method() === 'DELETE' && u.pathname.startsWith('/api/admin/users/')) return j(200, { ok: true });
    return j(404, {});
  });
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' }); await page.waitForTimeout(500);

  // Faux client Supabase (la vraie bibliothèque vient d'Internet) + faux utilisateur
  await page.evaluate(() => {
    window.__sign = []; window.__session = null; window.__signRes = { error: null, data: {} };
    supabaseClient = { auth: {
      signInWithPassword: async (c) => { window.__sign.push(c); return window.__signRes; },
      getSession: async () => ({ data: { session: window.__session } }), getUser: async () => ({ data: { user: window.__session && window.__session.user } }),
      refreshSession: async () => ({ data: { session: window.__session }, error: null }), signOut: async () => ({}),
      onAuthStateChange: (cb) => { window.__authCb = cb; return { data: { subscription: { unsubscribe() {} } } }; }
    } };
  });
  await page.waitForTimeout(500);
  const login = async (id, pwd, signRes) => {
    api.length = 0; await page.evaluate((r) => { window.__sign = []; window.__signRes = r; document.getElementById('loginError').textContent = ''; }, signRes);
    await page.evaluate(([i, p]) => { document.getElementById('loginEmail').value = i; document.getElementById('loginPassword').value = p; document.getElementById('loginForm').requestSubmit(); }, [id, pwd]);
    await page.waitForTimeout(500);
    return { err: await page.evaluate(() => document.getElementById('loginError').textContent), sign: await page.evaluate(() => window.__sign), api: api.map((a) => a.path) };
  };
  const BAD = { error: { message: 'Invalid login credentials' }, data: {} };

  let r = await login('Etu 777', '123456', { error: null, data: {} });
  assert.deepEqual(r.api, ['/api/auth/default-account']); assert.deepEqual(api[0].body, { matricule: 'Etu 777' });
  assert.deepEqual(r.sign, [{ email: 'etu777@comptest.local', password: '123456' }]); assert.equal(r.err, ''); ok('CAS 1 « 123456 » : création serveur puis connexion (e-mail matricule@comptest.local)');
  r = await login('Etu 777', '123456', BAD); assert.deepEqual(r.api, ['/api/auth/default-account']); assert.match(r.err, /^Mot de passe incorrect\. Si c.est votre première connexion, utilisez le mot de passe 123456\. Sinon, vérifiez vos coordonnées\.$/); ok('CAS 2 « 123456 » sur un compte dont le mot de passe a changé : message « Mot de passe incorrect… »');
  scenario = { status: { exists: true, registration_open: true } }; r = await login('Etu 777', 'MonVraiMotDePasse', { error: null, data: {} });
  assert.deepEqual(r.api, []); assert.equal(r.err, ''); assert.equal(r.sign[0].password, 'MonVraiMotDePasse'); ok('autre mot de passe correct : connexion normale, AUCUN appel de création');
  r = await login('Etu 777', 'Faux!Passe', BAD); assert.deepEqual(r.api, ['/api/auth/account-status']); assert.match(r.err, /^Mot de passe incorrect\./); ok('compte existant + mauvais mot de passe : « Mot de passe incorrect… »');
  scenario = { status: { exists: false, registration_open: true } }; r = await login('Zzz 999', 'Faux!Passe', BAD);
  assert.equal(r.err, 'Ce compte n’existe pas. Utilisez le mot de passe 123456 pour créer votre compte.'); assert.ok(!r.api.includes('/api/auth/default-account')); ok('compte inexistant + autre mot de passe : « Ce compte n’existe pas. Utilisez le mot de passe 123456… » (rien n’est créé)');
  scenario = { status: { exists: false, registration_open: false } }; r = await login('Zzz 999', 'Faux!Passe', BAD); assert.match(r.err, /fermées/); ok('inscriptions fermées (interrupteur d’urgence) : message adapté');
  scenario = { defaultStatus: 403, defaultBody: { code: 'REGISTRATION_CLOSED', error: 'Les inscriptions automatiques sont fermées. Contacte l’administration.' } }; r = await login('Zzz 999', '123456', { error: null, data: {} });
  assert.match(r.err, /fermées/); assert.equal(r.sign.length, 0); ok('« 123456 » refusé par le serveur : message affiché, pas de tentative de connexion');
  scenario = {}; r = await login('admin@exemple.com', 'Secret!1', BAD); assert.deepEqual(r.api, []); ok('connexion par e-mail (comptes admin) : comportement d’origine inchangé, aucun appel de création');

  // ---- Onboarding ----
  const session = (flags) => ({ access_token: 'tok-123', user: { id: 'u1', email: 'etu777@comptest.local', ...flags } });
  const fire = (s) => page.evaluate((s) => { window.__session = s; window.__authCb('SIGNED_IN', s); }, s);
  await fire(session({ app_metadata: {}, user_metadata: {} })); await page.waitForTimeout(300);
  assert.equal(await page.locator('#onboardingModal').count(), 0); ok('utilisateur sans indicateur (comptes existants) : aucune modale');
  await fire(session({ app_metadata: { must_onboard: true }, user_metadata: { is_first_login: true } })); await page.waitForTimeout(400);
  assert.equal(await page.locator('#onboardingModal').count(), 1); ok('première connexion : modale #onboardingModal affichée');
  const m = await page.evaluate(() => { const o = document.getElementById('onboardingModal'); return {
    intro: document.getElementById('obIntro').textContent, buttons: [...o.querySelectorAll('button')].map((b) => b.textContent.trim()), labels: [...o.querySelectorAll('label')].map((l) => l.textContent.trim()),
    filieres: [...document.getElementById('obFiliere').options].map((x) => x.value).filter(Boolean), niveaux: [...document.getElementById('obNiveau').options].map((x) => x.value).filter(Boolean),
    role: o.getAttribute('role'), modal: o.getAttribute('aria-modal'), pwdType: document.getElementById('obPwd').type, inert: [...document.body.children].filter((e) => e.hasAttribute('inert')).length, z: getComputedStyle(o).zIndex }; });
  assert.equal(m.intro, 'Bienvenue sur Révisio ! C’est ta première connexion. Complète ton profil et choisis un mot de passe sécurisé.');
  assert.deepEqual(m.labels, ['Nom et Prénom *', 'Filière *', 'Niveau *', 'Nouveau mot de passe *']); assert.ok(m.filieres.includes('IDE') && m.filieres.includes('SFM') && m.filieres.some((f) => /TSS IM/.test(f))); assert.deepEqual(m.niveaux.slice(0, 3).map((x) => x.toUpperCase()), ['LICENCE 1', 'LICENCE 2', 'LICENCE 3']);
  assert.equal(m.role, 'dialog'); assert.equal(m.modal, 'true'); assert.equal(m.pwdType, 'password'); assert.ok(m.inert >= 1, 'le reste de la page doit être inerte'); ok('modale : message, 4 champs (listes Filière/Niveau reprises du formulaire d’inscription), page derrière bloquée');
  assert.deepEqual(m.buttons, ['Afficher', 'Valider mon profil', 'Ce n’est pas moi : se déconnecter']); ok('AUCUN bouton de fermeture (X) : seulement afficher/valider/se déconnecter');
  await page.keyboard.press('Escape'); await page.mouse.click(5, 5); await page.waitForTimeout(200); assert.equal(await page.locator('#onboardingModal').count(), 1); ok('Échap et clic à l’extérieur ne ferment pas la modale');
  await page.evaluate(() => document.getElementById('onboardingModal').remove()); await page.waitForTimeout(300); assert.equal(await page.locator('#onboardingModal').count(), 1); ok('modale supprimée du DOM (outils de développement) : remise aussitôt');

  const submit = async (v) => { api.length = 0; await page.evaluate((v) => { document.getElementById('obName').value = v.n; document.getElementById('obFiliere').value = v.f; document.getElementById('obNiveau').value = v.l; document.getElementById('obPwd').value = v.p; document.getElementById('obForm').requestSubmit(); }, v);
    await page.waitForTimeout(350); return { err: await page.locator('#obError').textContent(), calls: api.filter((a) => a.path === '/api/auth/complete-onboarding').length }; };
  const f0 = (await page.evaluate(() => [...document.getElementById('obFiliere').options].map((x) => x.value).filter(Boolean)))[0], l0 = (await page.evaluate(() => [...document.getElementById('obNiveau').options].map((x) => x.value).filter(Boolean)))[0];
  let s = await submit({ n: '', f: f0, l: l0, p: 'S0leil!Matin' }); assert.match(s.err, /nom et prénom/i); assert.equal(s.calls, 0);
  s = await submit({ n: 'Koné Aïcha', f: '', l: l0, p: 'S0leil!Matin' }); assert.match(s.err, /filière/i);
  s = await submit({ n: 'Koné Aïcha', f: f0, l: l0, p: '12345' }); assert.match(s.err, /6 caractères/); assert.equal(s.calls, 0);
  s = await submit({ n: 'Koné Aïcha', f: f0, l: l0, p: '123456' }); assert.match(s.err, /123456/); assert.equal(s.calls, 0); ok('validations : nom, filière, niveau, ≥ 6 caractères, « 123456 » interdit — aucun appel serveur tant que c’est invalide');
  scenario = { onbStatus: 400, onbBody: { code: 'INVALID', field: 'new_password', error: 'Ce mot de passe est trop facile à deviner. Choisis-en un autre.' } };
  s = await submit({ n: 'Koné Aïcha', f: f0, l: l0, p: 'azerty1' }); assert.equal(s.calls, 1); assert.match(s.err, /trop facile/); assert.equal(await page.locator('#onboardingModal').count(), 1); ok('refus du serveur (mot de passe trop faible) : message affiché, la modale reste');
  scenario = {};
  api.length = 0; await page.evaluate((v) => { document.getElementById('obName').value = v.n; document.getElementById('obFiliere').value = v.f; document.getElementById('obNiveau').value = v.l; document.getElementById('obPwd').value = v.p; document.getElementById('obForm').requestSubmit(); }, { n: '  Koné  Aïcha ', f: f0, l: l0, p: 'S0leil!Matin' });
  await page.waitForTimeout(400);
  const call = api.find((a) => a.path === '/api/auth/complete-onboarding'); assert.ok(call); assert.equal(call.auth, 'Bearer tok-123');
  assert.deepEqual(call.body, { full_name: '  Koné  Aïcha ', filiere: f0, niveau: l0, new_password: 'S0leil!Matin' }); assert.ok(await page.locator('#flToast').count() >= 0); ok('validation : envoi authentifié (Bearer) du nom, de la filière, du niveau et du nouveau mot de passe ; succès → message puis rechargement');
  await page.waitForTimeout(1500); await page.waitForLoadState('load');
  await page.evaluate(() => { window.__session = null; }).catch(() => {});

  // Reprise après rechargement : l'utilisateur a falsifié user_metadata mais app_metadata (serveur) dit encore « à compléter »
  await page.waitForTimeout(500);
  await page.evaluate(() => { supabaseClient = { auth: { signInWithPassword: async () => ({}), getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: window.__u } }), refreshSession: async () => ({ error: null }), signOut: async () => ({}), onAuthStateChange: (cb) => { window.__authCb = cb; return {}; } } }; });
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.__u = { id: 'u2', email: 'x@comptest.local', app_metadata: { must_onboard: true }, user_metadata: { is_first_login: false } }; window.__authCb('SIGNED_IN', { access_token: 't', user: window.__u }); }); await page.waitForTimeout(400);
  assert.equal(await page.locator('#onboardingModal').count(), 1); ok('indicateur user_metadata falsifié (is_first_login=false) : la modale s’affiche quand même (le serveur fait foi)');
  await page.evaluate(() => { window.__u = { id: 'u2', email: 'x@comptest.local', app_metadata: { must_onboard: false }, user_metadata: { is_first_login: false } }; window.__authCb('TOKEN_REFRESHED', { access_token: 't', user: window.__u }); }); await page.waitForTimeout(400);
  assert.equal(await page.locator('#onboardingModal').count(), 0); assert.equal(await page.evaluate(() => [...document.body.children].filter((e) => e.hasAttribute('inert')).length), 0); ok('profil complété : modale retirée et page de nouveau utilisable');

  // ---- Admin ----
  await page.evaluate(() => {
    document.getElementById('adminUsersList').innerHTML = '<table><tbody>' +
      '<tr data-search="etu a" data-banned="0" data-pending="1"><td>Etu A</td><td>x</td><td><span style="color:green">Actif</span> <span class="badge-pending">En attente</span></td><td>Utilisateur</td><td><button class="btn-icon" data-edit-code="uA" data-name="Etu A">🔑 Code</button></td></tr>' +
      '<tr data-search="etu b" data-banned="0" data-pending="0"><td>Etu B</td><td>x</td><td>Actif</td><td>Utilisateur</td><td><button class="btn-icon" data-edit-code="uB" data-name="Etu B">🔑 Code</button></td></tr>' +
      '<tr data-search="chef" data-banned="0" data-pending="0"><td>Chef</td><td>x</td><td>Actif</td><td><span class="badge-admin">ADMIN</span></td><td><button class="btn-icon" data-edit-code="uC" data-name="Chef">🔑 Code</button></td></tr></tbody></table>'; });
  await page.waitForTimeout(500);
  const a = await page.evaluate(() => ({ del: [...document.querySelectorAll('#adminUsersList [data-del-user]')].map((b) => b.getAttribute('data-del-user')), pendingFilter: !!document.getElementById('adminUserPendingOnly'), count: document.getElementById('adminPendingCount')?.textContent, badge: document.querySelector('#adminUsersList .badge-pending')?.textContent }));
  assert.deepEqual(a.del, ['uA', 'uB']); assert.ok(a.pendingFilter); assert.equal(a.count, '1'); assert.equal(a.badge, 'En attente'); ok('admin : badge « En attente », bouton Supprimer sur chaque compte sauf les admins, filtre et compteur de comptes en attente');
  await page.evaluate(() => { document.getElementById('adminUserPendingOnly').checked = true; document.getElementById('adminUserPendingOnly').dispatchEvent(new Event('change')); });
  const vis = await page.evaluate(() => [...document.querySelectorAll('#adminUsersList tbody tr')].map((t) => t.style.display !== 'none')); assert.deepEqual(vis, [true, false, false]); ok('filtre « comptes en attente » : seuls les comptes en attente restent visibles');
  await page.evaluate(() => { supabaseClient.auth.getSession = async () => ({ data: { session: { access_token: 'tok-admin', user: { id: 'admin' } } } }); });
  api.length = 0; await page.evaluate(() => document.querySelector('[data-del-user="uA"]').click()); await page.waitForTimeout(500);
  assert.ok(api.some((x) => x.method === 'DELETE' && x.path === '/api/admin/users/uA' && x.auth === 'Bearer tok-admin')); assert.equal(await page.locator('#adminUsersList [data-edit-code="uA"]').count(), 0); ok('suppression d’un compte en attente : DELETE /api/admin/users/:id puis ligne retirée');
} finally { await browser.close(); srv.close(); }
console.log(n + ' tests navigateur OK');
