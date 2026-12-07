// Tests du service « première connexion » (Supabase simulé). Lancer : node tests/first-login.test.mjs
import assert from 'node:assert/strict';
import { createFirstLoginService, normalizeMatricule, validateOnboarding, needsOnboarding, DEFAULT_PASSWORD } from '../services/first-login.js';

const ENV = { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'svc' };
let calls, users, whitelist, mode;
const res = (status, body) => ({ ok: status < 400, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
const fake = async (url, init = {}) => {
  url = String(url); const method = init.method || 'GET', body = init.body ? JSON.parse(init.body) : null; calls.push({ url, method, body });
  if (url.includes('/rest/v1/authorized_matricules') && method === 'POST') { if (mode.whitelistDown) return res(404, { message: 'relation does not exist' }); body.forEach((r) => whitelist.add(r.matricule)); return res(201); }
  if (url.includes('/rest/v1/authorized_matricules')) return res(200, [...whitelist].map((m) => ({ matricule: m })));
  if (url.includes('/rest/v1/rpc/rv_account_exists')) return mode.noRpc ? res(404, { message: 'no function' }) : res(200, [...users.values()].some((u) => u.email === body.p_email));
  if (url.endsWith('/auth/v1/admin/users') && method === 'POST') {
    if (mode.weak) return res(422, { error_code: 'weak_password', msg: 'Password is known to be weak' });
    if (mode.trigger && !whitelist.has(body.user_metadata.matricule)) return res(500, { msg: 'Database error: matricule not authorized' });
    if ([...users.values()].some((u) => u.email === body.email)) return res(422, { error_code: 'email_exists', msg: 'A user with this email address has already been registered' });
    const u = { id: 'u' + (users.size + 1), email: body.email, user_metadata: body.user_metadata, app_metadata: body.app_metadata, password: body.password }; users.set(u.id, u); return res(200, u);
  }
  if (url.includes('/auth/v1/admin/users?page')) return res(200, { users: [...users.values()] });
  const m = url.match(/\/auth\/v1\/admin\/users\/([^/?]+)$/);
  if (m && method === 'GET') return users.has(m[1]) ? res(200, users.get(m[1])) : res(404, {});
  if (m && method === 'PUT') { const u = users.get(m[1]); Object.assign(u, { password: body.password, user_metadata: body.user_metadata, app_metadata: body.app_metadata }); return res(200, u); }
  throw new Error('appel inattendu ' + method + ' ' + url);
};
const reset = (extra = {}) => { calls = []; users = new Map(); whitelist = new Set(); mode = {}; return createFirstLoginService({ env: { ...ENV, ...extra }, fetchImpl: fake, now: () => new Date('2026-12-08T10:00:00Z') }); };
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('✓', name); };

await t('matricule : normalisation (même e-mail que le formulaire d’inscription) et rejets', () => {
  assert.deepEqual(normalizeMatricule('  IDE 2024/045 '), { matricule: 'IDE 2024/045', email: 'ide2024/045@comptest.local' });
  assert.equal(normalizeMatricule('ab'), null); assert.equal(normalizeMatricule('a@b.com'), null); assert.equal(normalizeMatricule('x'.repeat(41)), null); assert.equal(normalizeMatricule('<script>'), null);
});
await t('CAS 1 compte inexistant : matricule ajouté à la liste AVANT la création, compte créé avec 123456 + drapeaux', async () => {
  const s = reset(); const r = await s.ensureDefaultAccount('Etu 001');
  assert.equal(r.status, 200); assert.equal(r.body.created, true); assert.equal(r.body.authorized, true); assert.ok(whitelist.has('Etu 001'));
  const order = calls.map((c) => (c.url.includes('authorized_matricules') ? 'liste' : c.url.endsWith('/admin/users') ? 'creation' : '?')); assert.deepEqual(order, ['liste', 'creation']);
  const u = [...users.values()][0]; assert.equal(u.email, 'etu001@comptest.local'); assert.equal(u.password, DEFAULT_PASSWORD);
  assert.equal(u.user_metadata.is_first_login, true); assert.equal(u.app_metadata.must_onboard, true); assert.equal(u.user_metadata.role, 'etudiant');
});
await t('CAS 2 compte existant : rien n’est recréé ni écrasé (mot de passe et profil intacts)', async () => {
  const s = reset(); await s.ensureDefaultAccount('Etu 001'); const u = [...users.values()][0]; u.password = 'MonVraiMotDePasse'; u.user_metadata.is_first_login = false;
  const r = await s.ensureDefaultAccount('ETU 001'); assert.equal(r.body.created, false); assert.equal(users.size, 1); assert.equal(u.password, 'MonVraiMotDePasse');
});
await t('liste des autorisés : pas de doublon, et réellement lisible par l’admin', async () => {
  const s = reset(); await s.ensureDefaultAccount('Etu 001'); await s.ensureDefaultAccount('Etu 002'); await s.ensureDefaultAccount('Etu 001');
  const l = await s.listAuthorized(); assert.equal(l.body.count, 2); assert.deepEqual(l.body.rows.map((r) => r.matricule).sort(), ['Etu 001', 'Etu 002']);
});
await t('liste injoignable (table absente) : le compte est quand même créé, authorized=false, aucune exception', async () => {
  const s = reset(); mode.whitelistDown = true; const r = await s.ensureDefaultAccount('Etu 003'); assert.equal(r.body.created, true); assert.equal(r.body.authorized, false);
});
await t('déclencheur de base « matricule non autorisé » : réussit grâce à l’ajout préalable à la liste', async () => {
  const s = reset(); mode.trigger = true; const r = await s.ensureDefaultAccount('Etu 004'); assert.equal(r.body.created, true);
  const s2 = reset(); mode.trigger = true; mode.whitelistDown = true; const r2 = await s2.ensureDefaultAccount('Etu 004'); assert.equal(r2.status, 403); assert.equal(r2.body.code, 'NOT_AUTHORIZED');
});
await t('SÉCURITÉ : interrupteur d’urgence OPEN_REGISTRATION=off → aucune création, aucune écriture', async () => {
  const s = reset({ OPEN_REGISTRATION: 'off' }); const r = await s.ensureDefaultAccount('Etu 005'); assert.equal(r.status, 403); assert.equal(r.body.code, 'REGISTRATION_CLOSED'); assert.equal(calls.length, 0);
});
await t('SÉCURITÉ : plafond quotidien de créations', async () => {
  const s = reset({ OPEN_REG_DAILY_MAX: '2' }); await s.ensureDefaultAccount('aaa1'); await s.ensureDefaultAccount('aaa2'); const r = await s.ensureDefaultAccount('aaa3');
  assert.equal(r.status, 429); assert.equal(users.size, 2);
});
await t('Supabase refuse 123456 (mots de passe compromis) → erreur claire, pas de compte à moitié créé', async () => {
  const s = reset(); mode.weak = true; const r = await s.ensureDefaultAccount('Etu 006'); assert.equal(r.status, 500); assert.equal(r.body.code, 'DEFAULT_PASSWORD_REJECTED'); assert.equal(users.size, 0);
});
await t('statut du compte : existe / n’existe pas (RPC, puis repli par liste)', async () => {
  const s = reset(); await s.ensureDefaultAccount('Etu 007');
  assert.equal((await s.accountStatus('Etu 007')).body.exists, true); assert.equal((await s.accountStatus('Inconnu 9')).body.exists, false);
  mode.noRpc = true; assert.equal((await s.accountStatus('Etu 007')).body.exists, true); assert.equal((await s.accountStatus('Inconnu 9')).body.exists, false);
  assert.equal((await reset({ OPEN_REGISTRATION: 'off' }).accountStatus('Zzz 1')).body.registration_open, false);
});
await t('onboarding : règles du mot de passe (123456 interdit, court, facile, = matricule) et champs obligatoires', () => {
  const ok = { full_name: 'Koné Aïcha', filiere: 'IDE', niveau: 'LICENCE 1', new_password: 'S0leil!Matin' };
  assert.equal(validateOnboarding(ok).ok, true);
  for (const [patch, field] of [[{ new_password: '123456' }, 'new_password'], [{ new_password: '12345' }, 'new_password'], [{ new_password: 'aaaaaaa' }, 'new_password'], [{ new_password: 'azerty' }, 'new_password'], [{ new_password: 'x'.repeat(73) }, 'new_password'],
    [{ full_name: '' }, 'full_name'], [{ full_name: '12' }, 'full_name'], [{ filiere: '' }, 'filiere'], [{ niveau: '<b>' }, 'niveau']]) { const v = validateOnboarding({ ...ok, ...patch }); assert.equal(v.ok, false, JSON.stringify(patch)); assert.equal(v.field, field); }
  assert.equal(validateOnboarding({ ...ok, new_password: 'ETU 001' }, { matricule: 'etu 001' }).ok, false);
});
await t('ONBOARDING réussi : mot de passe changé, drapeaux à false, nom/filière/niveau enregistrés (user ET app metadata)', async () => {
  const s = reset(); await s.ensureDefaultAccount('Etu 008'); const id = [...users.keys()][0];
  const r = await s.completeOnboarding(id, { full_name: '  Koné   Aïcha ', filiere: 'IDE', niveau: 'LICENCE 2', new_password: 'S0leil!Matin' });
  assert.equal(r.status, 200); const u = users.get(id);
  assert.equal(u.password, 'S0leil!Matin'); assert.notEqual(u.password, DEFAULT_PASSWORD);                                   // « 123456 ne doit plus fonctionner »
  assert.equal(u.user_metadata.is_first_login, false); assert.equal(u.app_metadata.must_onboard, false); assert.equal(needsOnboarding(u), false);
  assert.equal(u.user_metadata.full_name, 'Koné Aïcha'); assert.equal(u.app_metadata.full_name, 'Koné Aïcha'); assert.equal(u.user_metadata.filiere, 'IDE'); assert.equal(u.user_metadata.niveau, 'LICENCE 2');
  assert.equal(u.user_metadata.matricule, 'Etu 008'); assert.equal(u.user_metadata.role, 'etudiant');                         // le reste du profil est conservé
});
await t('ONBOARDING refusé : 123456, champs invalides → rien n’est modifié ; compte déjà complété → 409', async () => {
  const s = reset(); await s.ensureDefaultAccount('Etu 009'); const id = [...users.keys()][0];
  const bad = await s.completeOnboarding(id, { full_name: 'Koné Aïcha', filiere: 'IDE', niveau: 'LICENCE 1', new_password: '123456' }); assert.equal(bad.status, 400);
  assert.equal(users.get(id).password, DEFAULT_PASSWORD); assert.equal(users.get(id).app_metadata.must_onboard, true);
  await s.completeOnboarding(id, { full_name: 'Koné Aïcha', filiere: 'IDE', niveau: 'LICENCE 1', new_password: 'S0leil!Matin' });
  const again = await s.completeOnboarding(id, { full_name: 'Pirate', filiere: 'IDE', niveau: 'LICENCE 1', new_password: 'Autre!Passe1' }); assert.equal(again.status, 409); assert.equal(users.get(id).password, 'S0leil!Matin');
  assert.equal((await s.completeOnboarding('inconnu', {})).status, 404);
});
await t('needsOnboarding : le drapeau serveur fait foi même si l’utilisateur falsifie user_metadata', () => {
  assert.equal(needsOnboarding({ app_metadata: { must_onboard: true }, user_metadata: { is_first_login: false } }), true);
  assert.equal(needsOnboarding({ app_metadata: {}, user_metadata: { is_first_login: true } }), true); assert.equal(needsOnboarding({ app_metadata: {}, user_metadata: {} }), false); assert.equal(needsOnboarding(null), false);
});
import fs from 'node:fs';
await t('VERROU SERVEUR : routes publiques avant l’authentification, route d’onboarding seule autorisée tant que must_onboard=true', () => {
  const sv = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const iPublic = sv.indexOf('app.use(\'/api\', firstLogin.publicRouter)'), iAuth = sv.indexOf("app.use('/api', authenticate)"), iApi = sv.indexOf('app.use(\'/api\', firstLogin.apiRouter)');
  assert.ok(iPublic > 0 && iAuth > iPublic && iApi > iAuth, 'ordre de montage');
  assert.ok(sv.includes('const mustOnboard = user.app_metadata?.must_onboard === true') && sv.includes("code: 'ONBOARDING_REQUIRED'") && sv.includes('pending: u.app_metadata?.must_onboard === true'));
  const re = new RegExp(sv.match(/if \(mustOnboard && !isAdmin && !\/(.+?)\/\.test/)[1]);                    // la regex RÉELLE du serveur
  assert.equal(re.test('/api/auth/complete-onboarding'), true); assert.equal(re.test('/api/auth/complete-onboarding/'), true);
  for (const blocked of ['/api/quizzes', '/api/tutor/ask', '/api/generate-post-test', '/api/auth/complete-onboarding-x', '/api/admin/users', '/api/auth/default-account/x']) assert.equal(re.test(blocked), false, blocked);
  assert.ok(sv.includes("'first-login.js'"));
});
console.log(n + ' tests OK');
