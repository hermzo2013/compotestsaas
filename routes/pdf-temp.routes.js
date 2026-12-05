/**
 * routes/pdf-temp.routes.js — MODULE 2 (APK)
 *
 * Le pont Android `window.Android.downloadFile(url, nom)` (DownloadManager) n'accepte que des URL http(s).
 * Le PDF de l'export est généré dans le navigateur ; pour que l'APK puisse le télécharger, le client l'envoie ici
 * (base64), reçoit un jeton, puis passe l'URL  /dl/<jeton>/<nom>.pdf  au pont.
 *
 *   POST /api/pdf-temp   (connecté)  { name, data(base64) }  →  { token, expiresInSeconds }
 *   GET  /dl/:token/:name            (public, jeton aléatoire de 192 bits, valable 5 min)
 *
 * Stockage en mémoire uniquement (rien sur disque, rien dans Supabase) : purge automatique, plafonds de taille et de nombre.
 * Le GET est public parce que DownloadManager ne peut pas envoyer l'en-tête Authorization ; le jeton non devinable
 * joue le rôle d'autorisation, et le contenu (un PDF de quiz que l'utilisateur vient de générer) expire vite.
 */
import express from 'express';
import crypto from 'node:crypto';

const TTL_MS = 5 * 60 * 1000;
const MAX_BYTES = 6 * 1024 * 1024;     // 6 Mo décodés (un PDF de quiz fait quelques dizaines de Ko)
const MAX_ENTRIES = 100;
const store = new Map();               // token → { buf, name, expires }

function sweep() {
  const now = Date.now();
  for (const [k, v] of store) if (v.expires <= now) store.delete(k);
}
const sweeper = setInterval(sweep, 60 * 1000);
sweeper.unref?.();                     // ne retient pas le processus à l'arrêt / dans les tests

function safeName(n) {
  const base = String(n || 'document.pdf').replace(/[\\/:*?"<>|\r\n]+/g, '_').replace(/^\.+/, '').trim().slice(0, 100) || 'document.pdf';
  return /\.pdf$/i.test(base) ? base : base + '.pdf';
}

export function createPdfTempRouters({ limiter }) {
  const apiRouter = express.Router();
  const publicRouter = express.Router();
  const postLimiter = limiter({ max: 10, message: { error: "Trop d'exports PDF, réessaie dans une minute." } });

  apiRouter.post('/pdf-temp', postLimiter, (req, res) => {
    const { name, data } = req.body || {};
    if (typeof data !== 'string' || !data || !/^[A-Za-z0-9+/=\s]+$/.test(data)) return res.status(400).json({ error: 'PDF invalide.' });
    const buf = Buffer.from(data, 'base64');
    if (!buf.length || buf.length > MAX_BYTES) return res.status(413).json({ error: 'PDF trop volumineux.' });
    if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') return res.status(400).json({ error: "Ce n'est pas un PDF." });
    sweep();
    if (store.size >= MAX_ENTRIES) return res.status(503).json({ error: 'Serveur occupé, réessaie dans un instant.' });
    const token = crypto.randomBytes(24).toString('base64url');
    store.set(token, { buf, name: safeName(name), expires: Date.now() + TTL_MS });
    res.json({ token, expiresInSeconds: TTL_MS / 1000 });
  });

  publicRouter.get('/dl/:token/:name?', (req, res) => {
    const entry = store.get(req.params.token);
    if (!entry || entry.expires <= Date.now()) {
      store.delete(req.params.token);
      return res.status(404).type('text/plain').send('Lien expiré. Relance l\u2019export depuis Révisio.');
    }
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': String(entry.buf.length),
      'Content-Disposition': `attachment; filename="${entry.name.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(entry.name)}`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.send(entry.buf);               // pas supprimé après lecture : DownloadManager peut réessayer ; l'expiration (5 min) suffit
  });

  return { apiRouter, publicRouter };
}
