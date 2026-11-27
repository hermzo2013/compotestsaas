import express from 'express';
import crypto from 'node:crypto';
import { childLogger } from '../logger.js';

const log = childLogger('profile-codes');

const GRANT_TTL_MS = 5 * 60 * 1000;                 // après un code valide : 5 min pour enregistrer
const MAX_FAILS = 5, FAIL_WINDOW_MS = 5 * 60 * 1000; // anti force-brute (6 chiffres = 1 000 000 de combinaisons)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_RE = /^[\p{L}\p{M}0-9 .'’\-]{2,100}$/u;
const MATRICULE_RE = /^[\p{L}\p{N}._\-\/ ]{3,40}$/u;

/**
 * Routes « code temporaire de modification du profil ».
 *  POST /api/admin/users/:id/edit-code   (admin)  → génère un code à 6 chiffres valable 5 min
 *  POST /api/profile/unlock              (user)   → consomme le code (usage unique) et renvoie une autorisation signée de 5 min
 *  POST /api/profile/identity            (user)   → enregistre nom + matricule (exige l'autorisation signée)
 * À monter APRÈS app.use('/api', authenticate) : req.user est déjà renseigné.
 */
export function createProfileCodesRouter({ requireAdmin, supabaseAdmin, limiter }) {
  const router = express.Router();
  const unlockLimiter = limiter({ max: 10, message: { error: 'Trop de tentatives, réessaie dans une minute.' } });
  const saveLimiter = limiter({ max: 10, message: { error: 'Trop de requêtes, réessaie dans une minute.' } });

  const base = () => String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = () => process.env.PROFILE_EDIT_SECRET || key();

  async function rpc(name, args) {
    if (!key()) throw new Error('SUPABASE_SERVICE_ROLE_KEY manquante.');
    const r = await fetch(`${base()}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: key(), Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args)
    });
    const body = await r.json().catch(() => null);
    if (!r.ok) throw new Error((body && (body.message || body.hint)) || 'Erreur base de données.');
    return body;
  }

  // ---- autorisation signée (HMAC) : user + expiration, à usage unique ----
  const sign = (uid, exp) => crypto.createHmac('sha256', secret()).update(`rv-profile-edit|${uid}|${exp}`).digest('base64url');
  const usedGrants = new Map();                           // signature → exp (purgé à la volée)
  function makeGrant(uid) { const exp = Date.now() + GRANT_TTL_MS; return { token: `${exp}.${sign(uid, exp)}`, exp }; }
  function checkGrant(uid, token) {
    const [expStr, sig] = String(token || '').split('.');
    const exp = Number(expStr);
    if (!sig || !Number.isFinite(exp) || exp < Date.now()) return false;
    const good = Buffer.from(sign(uid, exp)), got = Buffer.from(sig);
    if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return false;
    for (const [s, e] of usedGrants) if (e < Date.now()) usedGrants.delete(s);
    return !usedGrants.has(sig);
  }

  // ---- anti force-brute par utilisateur ----
  const fails = new Map();
  function tooMany(uid) { const f = fails.get(uid); return !!f && f.reset > Date.now() && f.n >= MAX_FAILS; }
  function addFail(uid) {
    const f = fails.get(uid);
    if (!f || f.reset <= Date.now()) fails.set(uid, { n: 1, reset: Date.now() + FAIL_WINDOW_MS }); else f.n++;
  }

  // ===== ADMIN : générer un code =====
  router.post('/admin/users/:id/edit-code', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Identifiant invalide.' });
    try {
      await supabaseAdmin(`users/${id}`);                                   // 404/erreur si l'utilisateur n'existe pas
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'); // CSPRNG, 6 chiffres
      const expires_at = await rpc('create_profile_edit_code', { p_user_id: id, p_code: code });
      log.info({ admin: req.user.id, target: id }, 'code de modification généré');
      res.json({ code, expires_at });
    } catch (e) {
      log.error({ err: e.message }, 'génération du code impossible');
      res.status(500).json({ error: 'Génération impossible : ' + e.message });
    }
  });

  // ===== UTILISATEUR : saisir le code =====
  router.post('/profile/unlock', unlockLimiter, async (req, res) => {
    const uid = req.user.id;
    const code = String(req.body?.code ?? '').trim();
    if (tooMany(uid)) return res.status(429).json({ error: 'Trop d’essais. Demande un nouveau code à l’administrateur.' });
    if (!/^[0-9]{6}$/.test(code)) return res.status(400).json({ error: 'Le code doit contenir 6 chiffres.' });
    try {
      const ok = await rpc('consume_profile_edit_code', { p_user_id: uid, p_code: code });   // atomique : vérifie + used = true
      if (ok !== true) { addFail(uid); return res.status(400).json({ error: 'Code invalide, expiré ou déjà utilisé.' }); }
      fails.delete(uid);
      const g = makeGrant(uid);
      res.json({ ok: true, token: g.token, expires_at: new Date(g.exp).toISOString() });
    } catch (e) {
      log.error({ err: e.message }, 'vérification du code impossible');
      res.status(500).json({ error: 'Vérification impossible, réessaie.' });
    }
  });

  // ===== UTILISATEUR : enregistrer nom + matricule =====
  router.post('/profile/identity', saveLimiter, async (req, res) => {
    const uid = req.user.id;
    const { token } = req.body || {};
    const full_name = String(req.body?.full_name ?? '').trim().replace(/\s+/g, ' ');
    const matricule = String(req.body?.matricule ?? '').trim();
    if (!checkGrant(uid, token)) return res.status(403).json({ error: 'Modification non autorisée ou délai dépassé. Redemande un code.' });
    if (!NAME_RE.test(full_name)) return res.status(400).json({ error: 'Nom et prénom invalides (2 à 100 caractères, lettres uniquement).' });
    if (!MATRICULE_RE.test(matricule)) return res.status(400).json({ error: 'Matricule invalide (3 à 40 caractères).' });
    try {
      const current = await supabaseAdmin(`users/${uid}`);
      // app_metadata en plus de user_metadata : la page Profil lit app_metadata en priorité (cf. supabase-profile-hardening.sql)
      await supabaseAdmin(`users/${uid}`, {
        method: 'PUT',
        body: JSON.stringify({
          user_metadata: { ...(current.user_metadata || {}), full_name, matricule },
          app_metadata: { ...(current.app_metadata || {}), full_name, matricule }
        })
      });
      usedGrants.set(String(token).split('.')[1], Number(String(token).split('.')[0]));   // autorisation consommée
      log.info({ user: uid }, 'identité modifiée via code temporaire');
      res.json({ ok: true, full_name, matricule });
    } catch (e) {
      log.error({ err: e.message }, 'enregistrement du profil impossible');
      res.status(500).json({ error: 'Enregistrement impossible : ' + e.message });
    }
  });

  return router;
}
