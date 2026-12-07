/**
 * services/first-login.js — Première connexion : compte créé automatiquement avec le mot de passe par défaut
 *
 * POURQUOI CÔTÉ SERVEUR (et pas dans le navigateur)
 *  - Créer un compte déjà confirmé et écrire dans la liste des matricules autorisés exige la clé « service_role », qui ne doit JAMAIS
 *    être dans le navigateur (sinon n'importe qui pourrait s'ajouter à la liste ou créer des comptes à volonté).
 *  - « Interdit d'utiliser 123456 » et « onboarding obligatoire » doivent être vérifiés ICI : une règle écrite seulement dans la modale
 *    se contourne en une ligne depuis la console du navigateur (supabase.auth.updateUser({ password: '123456' }) ou is_first_login=false).
 *
 * DEUX INDICATEURS
 *  - user_metadata.is_first_login : demandé dans le cahier des charges, lu par l'interface. L'utilisateur peut le modifier lui-même.
 *  - app_metadata.must_onboard    : celui qui FAIT FOI. Seul le serveur peut l'écrire ; le middleware d'authentification refuse l'API
 *                                    (403 ONBOARDING_REQUIRED) tant qu'il vaut true.
 *
 * Aucune dépendance : fetch et l'environnement sont injectés (testable sans réseau).
 */

export const DEFAULT_PASSWORD = '123456';
const MATRICULE_RE = /^[\p{L}\p{N}._\-\/ ]{3,40}$/u;          // même règle que routes/profile-codes.routes.js
const WEAK_PASSWORDS = new Set([DEFAULT_PASSWORD, '1234567', '12345678', '123456789', '000000', '111111', '654321', 'password', 'motdepasse', 'azerty', 'azerty123', 'qwerty', 'qwerty123']);
const FIELD_RE = /^[\p{L}\p{N} ._\-\/']{1,40}$/u;               // filière / niveau : texte court, sans caractères exotiques

/** « ab 123 » → { matricule: 'ab 123', email: 'ab123@comptest.local' } ; null si invalide. Même transformation que le formulaire d'inscription. */
export function normalizeMatricule(raw) {
  const matricule = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!MATRICULE_RE.test(matricule)) return null;
  const local = matricule.toLowerCase().replace(/\s+/g, '');
  if (!/^[^\s@]{3,64}$/.test(local)) return null;
  return { matricule, email: `${local}@comptest.local` };
}

/** L'utilisateur doit-il passer par l'onboarding ? (indicateur serveur OU indicateur modifiable : le plus strict l'emporte) */
export function needsOnboarding(user) {
  return !!user && (user.app_metadata?.must_onboard === true || user.user_metadata?.is_first_login === true);
}

/** Valide les données de la modale. @returns {{ok:true, values}|{ok:false, error, field}} */
export function validateOnboarding(body, { matricule = '' } = {}) {
  const b = body || {};
  const full_name = String(b.full_name ?? '').replace(/\s+/g, ' ').trim();
  const filiere = String(b.filiere ?? '').trim();
  const niveau = String(b.niveau ?? '').trim();
  const pwd = typeof b.new_password === 'string' ? b.new_password : '';
  if (full_name.length < 2 || full_name.length > 80 || !/\p{L}{2,}/u.test(full_name)) return { ok: false, field: 'full_name', error: 'Indique ton nom et prénom (2 à 80 caractères).' };
  if (!FIELD_RE.test(filiere)) return { ok: false, field: 'filiere', error: 'Choisis ta filière.' };
  if (!FIELD_RE.test(niveau)) return { ok: false, field: 'niveau', error: 'Choisis ton niveau.' };
  if (pwd.length < 6) return { ok: false, field: 'new_password', error: 'Le mot de passe doit contenir au moins 6 caractères.' };
  if (pwd.length > 72) return { ok: false, field: 'new_password', error: 'Le mot de passe est trop long (72 caractères maximum).' };
  if (pwd === DEFAULT_PASSWORD) return { ok: false, field: 'new_password', error: 'Tu ne peux pas garder le mot de passe par défaut (123456). Choisis-en un autre.' };
  if (WEAK_PASSWORDS.has(pwd.toLowerCase()) || /^(.)\1+$/.test(pwd)) return { ok: false, field: 'new_password', error: 'Ce mot de passe est trop facile à deviner. Choisis-en un autre.' };
  if (matricule && pwd.toLowerCase() === String(matricule).toLowerCase()) return { ok: false, field: 'new_password', error: 'Le mot de passe ne peut pas être ton matricule.' };
  return { ok: true, values: { full_name, filiere, niveau, password: pwd } };
}

/**
 * @param {{ env?:object, fetchImpl?:Function, now?:()=>Date, log?:object }} deps
 */
export function createFirstLoginService({ env = process.env, fetchImpl = globalThis.fetch, now = () => new Date(), log = { warn() {}, error() {}, info() {} } } = {}) {
  const base = () => String(env.SUPABASE_URL || '').replace(/\/$/, '');
  const svc = () => env.SUPABASE_SERVICE_ROLE_KEY;
  const registrationOpen = () => String(env.OPEN_REGISTRATION || 'on').toLowerCase() !== 'off';     // interrupteur d'urgence : OPEN_REGISTRATION=off
  const dailyMax = () => Number(env.OPEN_REG_DAILY_MAX) > 0 ? Number(env.OPEN_REG_DAILY_MAX) : 500;
  const table = () => env.MATRICULES_TABLE || 'authorized_matricules';
  const column = () => env.MATRICULES_COLUMN || 'matricule';
  let day = '', createdToday = 0;                                                                   // plafond global de créations par jour (UTC)

  const headers = () => ({ apikey: svc(), Authorization: `Bearer ${svc()}`, 'Content-Type': 'application/json' });
  async function call(url, opts = {}) {
    const res = await fetchImpl(url, { ...opts, headers: { ...headers(), ...(opts.headers || {}) }, signal: AbortSignal.timeout(10000) });
    const text = await res.text().catch(() => '');
    let json = {}; try { json = text ? JSON.parse(text) : {}; } catch { /* corps non JSON */ }
    return { ok: res.ok, status: res.status, json };
  }
  const gotrue = (path, method = 'GET', body) => call(`${base()}/auth/v1/admin/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const configured = () => !!(base() && svc());

  /** Ajoute le matricule à la liste des autorisés (insertion sans doublon). Ne lève jamais : renvoie true/false. */
  async function authorizeMatricule(matricule) {
    try {
      const r = await call(`${base()}/rest/v1/${encodeURIComponent(table())}?on_conflict=${encodeURIComponent(column())}`, {
        method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify([{ [column()]: matricule }])
      });
      if (!r.ok) log.warn({ status: r.status, table: table(), msg: String(r.json.message || r.json.hint || '').slice(0, 160) }, 'matricule non ajouté à la liste des autorisés (voir MATRICULES_TABLE / MATRICULES_COLUMN)');
      return r.ok;
    } catch (e) { log.warn({ err: String(e.message).slice(0, 120) }, 'liste des matricules injoignable'); return false; }
  }

  /**
   * Un compte existe-t-il pour cet e-mail ? (RPC rv_account_exists ; repli : parcours de la liste admin)
   * @returns {Promise<boolean|null>} null si impossible à savoir
   */
  async function accountExists(email) {
    try {
      const r = await call(`${base()}/rest/v1/rpc/rv_account_exists`, { method: 'POST', body: JSON.stringify({ p_email: email }) });
      if (r.ok && typeof r.json === 'boolean') return r.json;
    } catch { /* on tente le repli */ }
    try {
      for (let page = 1; page <= 10; page++) {                                                      // 10 000 comptes maximum
        const r = await gotrue(`users?page=${page}&per_page=1000`);
        if (!r.ok) return null;
        const users = r.json.users || [];
        if (users.some((u) => String(u.email || '').toLowerCase() === email)) return true;
        if (users.length < 1000) return false;
      }
    } catch { /* ignoré */ }
    return null;
  }

  return {
    registrationOpen,

    /** Cas « matricule + 123456 » : crée le compte s'il n'existe pas (et autorise le matricule). Idempotent. */
    async ensureDefaultAccount(rawMatricule) {
      if (!configured()) return { status: 503, body: { error: 'Service indisponible.' } };
      if (!registrationOpen()) return { status: 403, body: { code: 'REGISTRATION_CLOSED', error: "Les inscriptions automatiques sont fermées. Contacte l'administration." } };
      const n = normalizeMatricule(rawMatricule);
      if (!n) return { status: 400, body: { code: 'BAD_MATRICULE', error: 'Matricule invalide (3 à 40 caractères : lettres, chiffres, . _ - /).' } };
      const today = now().toISOString().slice(0, 10);
      if (today !== day) { day = today; createdToday = 0; }
      if (createdToday >= dailyMax()) { log.warn({ createdToday }, 'plafond quotidien de créations de comptes atteint'); return { status: 429, body: { code: 'DAILY_CAP', error: 'Trop de créations de comptes aujourd’hui. Réessaie demain ou contacte l’administration.' } }; }

      // 1) Liste des autorisés D'ABORD : si un déclencheur de la base vérifie la liste à la création du compte, le matricule doit déjà y figurer.
      const authorized = await authorizeMatricule(n.matricule);
      // 2) Création du compte déjà confirmé (l'e-mail @comptest.local ne reçoit rien). Les indicateurs d'onboarding sont posés ici, côté serveur.
      const r = await gotrue('users', 'POST', {
        email: n.email, password: DEFAULT_PASSWORD, email_confirm: true,
        user_metadata: { role: 'etudiant', matricule: n.matricule, is_first_login: true },
        app_metadata: { matricule: n.matricule, must_onboard: true }
      });
      if (r.ok) { createdToday++; return { status: 200, body: { created: true, authorized } }; }

      const code = String(r.json.error_code || r.json.code || ''), msg = String(r.json.msg || r.json.message || r.json.error_description || r.json.error || '');
      if (code === 'email_exists' || code === 'user_already_exists' || /already (been )?registered|already exists/i.test(msg)) return { status: 200, body: { created: false, authorized } };
      if (code === 'weak_password' || /password.*(weak|leak|pwned|characters)/i.test(msg)) {
        log.error({ msg: msg.slice(0, 160) }, 'Supabase refuse le mot de passe par défaut (Auth > Providers > Email : désactiver « Prevent use of leaked passwords » / vérifier la longueur minimale)');
        return { status: 500, body: { code: 'DEFAULT_PASSWORD_REJECTED', error: "Création automatique impossible pour l'instant. Contacte l'administration." } };
      }
      if (/not authorized|whitelist|matricule|non autoris/i.test(msg)) {
        log.error({ msg: msg.slice(0, 160), authorized }, 'un déclencheur de la base refuse ce matricule : vérifie MATRICULES_TABLE / MATRICULES_COLUMN');
        return { status: 403, body: { code: 'NOT_AUTHORIZED', error: "Ce matricule n'est pas autorisé à s'inscrire. Contacte l'administration." } };
      }
      log.error({ status: r.status, msg: msg.slice(0, 160) }, 'création automatique du compte échouée');
      return { status: 502, body: { code: 'CREATE_FAILED', error: "Création du compte impossible pour l'instant. Réessaie dans un instant." } };
    },

    /** Pour afficher le bon message quand le mot de passe saisi n'est pas 123456 et que la connexion échoue. */
    async accountStatus(rawMatricule) {
      if (!configured()) return { status: 503, body: { error: 'Service indisponible.' } };
      const n = normalizeMatricule(rawMatricule);
      if (!n) return { status: 200, body: { exists: false, registration_open: registrationOpen() } };
      const exists = await accountExists(n.email);
      return { status: 200, body: { exists: exists === null ? true : exists, registration_open: registrationOpen() } };     // doute → on ne prétend pas « n'existe pas »
    },

    /** Fin de l'onboarding : nom, filière, niveau, nouveau mot de passe, drapeaux à false — en une seule opération serveur. */
    async completeOnboarding(userId, body) {
      if (!configured()) return { status: 503, body: { error: 'Service indisponible.' } };
      const cur = await gotrue(`users/${encodeURIComponent(userId)}`);
      if (!cur.ok || !cur.json || !cur.json.id) return { status: 404, body: { error: 'Compte introuvable.' } };
      if (!needsOnboarding(cur.json)) return { status: 409, body: { code: 'ALREADY_DONE', error: 'Ton profil est déjà complété.' } };
      const local = String(cur.json.email || '').split('@')[0];
      const v = validateOnboarding(body, { matricule: cur.json.app_metadata?.matricule || cur.json.user_metadata?.matricule || local });
      if (!v.ok) return { status: 400, body: { code: 'INVALID', field: v.field, error: v.error } };
      const { full_name, filiere, niveau, password } = v.values;
      const up = await gotrue(`users/${encodeURIComponent(userId)}`, 'PUT', {
        password,
        user_metadata: { ...(cur.json.user_metadata || {}), full_name, filiere, niveau, is_first_login: false },
        app_metadata: { ...(cur.json.app_metadata || {}), full_name, must_onboard: false }          // app_metadata.full_name : prioritaire à l'affichage du profil
      });
      if (!up.ok) {
        const msg = String(up.json.msg || up.json.message || '');
        log.warn({ status: up.status, msg: msg.slice(0, 140) }, 'onboarding : mise à jour refusée');
        if (/password/i.test(msg)) return { status: 400, body: { code: 'INVALID', field: 'new_password', error: 'Mot de passe refusé : choisis-en un plus solide.' } };
        return { status: 502, body: { error: 'Mise à jour impossible pour l\u2019instant. Réessaie dans un instant.' } };
      }
      return { status: 200, body: { ok: true } };
    },

    /** Admin : liste des matricules autorisés (pour vérifier que les nouveaux y sont bien). */
    async listAuthorized(search = '') {
      const q = String(search || '').replace(/[^\p{L}\p{N}._\-\/ ]/gu, '').slice(0, 40);
      const filter = q ? `&${encodeURIComponent(column())}=ilike.*${encodeURIComponent(q)}*` : '';
      const r = await call(`${base()}/rest/v1/${encodeURIComponent(table())}?select=*&order=${encodeURIComponent(column())}.asc&limit=500${filter}`, { headers: { Prefer: 'count=exact' } });
      if (!r.ok) return { status: 500, body: { error: `Table « ${table()} » illisible : ${String(r.json.message || r.json.hint || r.status).slice(0, 160)}` } };
      return { status: 200, body: { table: table(), column: column(), count: Array.isArray(r.json) ? r.json.length : 0, rows: r.json } };
    }
  };
}
