/**
 * routes/first-login.routes.js — Première connexion (mot de passe par défaut 123456) : routes HTTP
 *
 *  PUBLIQUES (avant l'authentification) :
 *    POST /api/auth/default-account   { matricule }  → crée le compte s'il n'existe pas + ajoute le matricule aux autorisés (idempotent)
 *    POST /api/auth/account-status    { matricule }  → { exists, registration_open } (pour choisir le bon message d'erreur)
 *  CONNECTÉES :
 *    POST /api/auth/complete-onboarding { full_name, filiere, niveau, new_password } → profil + nouveau mot de passe + fin de l'onboarding
 *  ADMIN :
 *    GET  /api/admin/authorized-matricules?search=   → contenu de la liste des matricules autorisés
 *
 * Protection contre l'abus (l'inscription est ouverte et le mot de passe par défaut est public) :
 *   limites par adresse IP (par minute et par heure), plafond quotidien global de créations (services/first-login.js),
 *   interrupteur d'urgence OPEN_REGISTRATION=off.
 *   Attention aux écoles : tout un établissement peut partager une seule IP → plafond horaire généreux (OPEN_REG_PER_IP_HOUR, 80 par défaut).
 */
import express from 'express';
import { z } from 'zod';
import { createFirstLoginService } from '../services/first-login.js';

const MatriculeSchema = z.object({ matricule: z.string().trim().min(1).max(80) });
const OnboardingSchema = z.object({
  full_name: z.string().max(200), filiere: z.string().max(100), niveau: z.string().max(100), new_password: z.string().max(200)
});

export function createFirstLoginRouters({ limiter, requireAdmin, logger, env = process.env }) {
  const service = createFirstLoginService({ env, log: logger });
  const publicRouter = express.Router(), apiRouter = express.Router();
  const perMinute = limiter({ max: 15, message: { error: 'Trop de tentatives. Réessaie dans une minute.' } });
  const perHour = limiter({ windowMs: 60 * 60 * 1000, max: Number(env.OPEN_REG_PER_IP_HOUR) > 0 ? Number(env.OPEN_REG_PER_IP_HOUR) : 80, message: { error: 'Trop de tentatives depuis ce réseau. Réessaie plus tard.' } });
  const onboardingLimiter = limiter({ max: 10, keyGenerator: (req) => req.user?.id || req.ip, message: { error: 'Trop de tentatives. Réessaie dans une minute.' } });
  const adminLimiter = limiter({ max: 30, keyGenerator: (req) => req.user?.id || req.ip });
  const send = (res, r) => res.status(r.status).set('Cache-Control', 'no-store').json(r.body);
  const bad = (res) => res.status(400).json({ error: 'Données invalides.' });

  publicRouter.post('/auth/default-account', perMinute, perHour, async (req, res) => {
    const p = MatriculeSchema.safeParse(req.body); if (!p.success) return bad(res);
    try { send(res, await service.ensureDefaultAccount(p.data.matricule)); }
    catch (e) { logger.error({ err: String(e && e.message).slice(0, 200) }, 'auth/default-account'); res.status(500).json({ error: 'Service indisponible. Réessaie dans un instant.' }); }
  });

  publicRouter.post('/auth/account-status', perMinute, perHour, async (req, res) => {
    const p = MatriculeSchema.safeParse(req.body); if (!p.success) return bad(res);
    try { send(res, await service.accountStatus(p.data.matricule)); }
    catch (e) { logger.error({ err: String(e && e.message).slice(0, 200) }, 'auth/account-status'); res.status(500).json({ error: 'Service indisponible.' }); }
  });

  apiRouter.post('/auth/complete-onboarding', onboardingLimiter, async (req, res) => {
    const p = OnboardingSchema.safeParse(req.body); if (!p.success) return bad(res);
    try { send(res, await service.completeOnboarding(req.user.id, p.data)); }
    catch (e) { logger.error({ err: String(e && e.message).slice(0, 200) }, 'auth/complete-onboarding'); res.status(500).json({ error: 'Mise à jour impossible pour l\u2019instant.' }); }
  });

  apiRouter.get('/admin/authorized-matricules', requireAdmin, adminLimiter, async (req, res) => {
    try { send(res, await service.listAuthorized(req.query.search)); }
    catch (e) { res.status(500).json({ error: String(e && e.message).slice(0, 200) }); }
  });

  return { publicRouter, apiRouter };
}
