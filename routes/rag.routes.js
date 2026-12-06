/**
 * routes/rag.routes.js — MODULE 1 : routes de l'assistant « cours uniquement »
 *
 *   POST   /api/tutor/ask                      (connecté)  { question, history?, refresh? } → { answer, refused, sources[], rewritten?, timings }
 *                                                              (Accept: application/x-ndjson → flux d'événements d'état, voir plus bas)
 *   POST   /api/admin/kb/ingest                (admin)     { doc_id, title, text, source_url? }
 *   POST   /api/admin/kb/preview-chunks        (admin)     { text } → découpage qui SERAIT appliqué (rien n'est stocké, aucun appel IA)
 *   GET/PUT /api/admin/kb/web-search           (admin)     { enabled } — active/désactive la recherche web de secours
 *   GET    /api/admin/kb/docs                  (admin)
 *   DELETE /api/admin/kb/docs/:docId           (admin)
 *   GET    /api/admin/kb/unanswered?status=    (admin)
 *   PATCH  /api/admin/kb/unanswered/:id        (admin)     { status: 'open' | 'resolved' }
 *   DELETE /api/admin/kb/unanswered/:id        (admin)
 *
 * Monté dans server.js APRÈS app.use('/api', authenticate) : req.user est donc déjà renseigné.
 */
import express from 'express';
import { z } from 'zod';
import { childLogger } from '../logger.js';
import { chunkText, chunkStats } from '../services/rag/chunker.js';
import { askTutor, isWebSearchEnabled, setWebSearchEnabled, ingestDocument, listDocuments, deleteDocument, listUnanswered, setUnansweredStatus, deleteUnanswered } from '../services/rag/rag-service.js';

const log = childLogger('rag-routes');
const uuid = z.string().uuid();

// history : les 3 derniers échanges (le serveur re-tronque et nettoie : sanitizeHistory)
const AskSchema = z.object({
  question: z.string().trim().min(3).max(1000),
  history: z.array(z.object({ q: z.string().max(2000), a: z.string().max(6000) })).max(6).optional(),
  refresh: z.boolean().optional()      // « Rafraîchir la réponse » : ignore le cache serveur
});
const IngestSchema = z.object({
  doc_id: uuid,
  title: z.string().trim().min(1).max(200),
  text: z.string().min(20).max(80000),
  source_url: z.string().trim().max(500).regex(/^https?:\/\/\S+$/i).nullable().optional().or(z.literal(''))
});
const PreviewSchema = z.object({ text: z.string().min(1).max(80000) });
const WebSchema = z.object({ enabled: z.boolean() });
const StatusSchema = z.object({ status: z.enum(['open', 'resolved']) });

export function createRagRouter({ requireAdmin, limiter }) {
  const router = express.Router();
  const askLimiter = limiter({ max: 8, message: { error: 'Trop de questions, réessaie dans une minute.' } });
  const adminLimiter = limiter({ max: 40, message: { error: 'Trop de requêtes, réessaie dans une minute.' } });

  const bad = (res, parsed) => res.status(400).json({ error: 'Données invalides : ' + parsed.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join(' ; ').slice(0, 300) });
  const fail = (res, e, label) => {
    log.error({ err: String(e && e.message || e).slice(0, 300) }, label);
    res.status(500).json({ error: String(e && e.message || 'Erreur serveur.').slice(0, 300) });
  };

  /* ---------- Étudiants ---------- */
  const friendly = (e) => {
    const unavailable = /Aucun fournisseur IA|Tous les fournisseurs IA|quota|timeout|Délai dépassé/i.test(String(e && e.message));
    return { status: unavailable ? 503 : 500, error: unavailable ? "L'assistant est momentanément indisponible. Réessaie dans quelques minutes." : "Impossible de traiter la question pour l'instant." };
  };
  const serverTiming = (t = {}) => Object.entries({ rewrite: t.rewrite_ms, search: t.search_ms, llm: t.llm_ms, total: t.total_ms }).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => `${k};dur=${v}`).join(', ');

  /**
   * Deux modes selon l'en-tête Accept :
   *   • application/x-ndjson : réponse en FLUX — une ligne JSON par événement :
   *       {"event":"status","phase":"searching"} → {"event":"status","phase":"writing"} → {"event":"done", …résultat…}  (ou {"event":"error",…})
   *     L'interface affiche ainsi la vraie phase en cours (« L'assistant réfléchit… / écrit… »).
   *   • sinon : JSON classique (anciennes interfaces, tests).
   * Dans les deux cas le résultat contient `timings` ; en JSON classique l'en-tête Server-Timing le reprend (onglet Réseau du navigateur).
   */
  router.post('/tutor/ask', askLimiter, async (req, res) => {
    const p = AskSchema.safeParse(req.body);
    if (!p.success) return bad(res, p);
    const args = { question: p.data.question, userId: req.user.id, history: p.data.history, refresh: p.data.refresh === true };
    const stream = /application\/x-ndjson/i.test(String(req.headers.accept || ''));
    const slow = (r) => { if (r && r.timings && r.timings.total_ms > 8000) log.warn({ timings: r.timings, mode: r.mode }, 'réponse lente de l\'assistant'); };

    if (!stream) {
      try {
        const r = await askTutor(args);
        slow(r); res.set('Server-Timing', serverTiming(r.timings)); res.json(r);
      } catch (e) {
        log.error({ err: String(e && e.message || e).slice(0, 300) }, 'tutor/ask');
        const f = friendly(e); res.status(f.status).json({ error: f.error });
      }
      return;
    }

    res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders && res.flushHeaders();
    const send = (o) => { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(o) + '\n'); };
    try {
      send({ event: 'status', phase: 'thinking' });
      const r = await askTutor({ ...args, onStatus: (phase) => send({ event: 'status', phase }) });
      slow(r); send({ event: 'done', ...r });
    } catch (e) {
      log.error({ err: String(e && e.message || e).slice(0, 300) }, 'tutor/ask (flux)');
      send({ event: 'error', error: friendly(e).error });
    }
    res.end();
  });

  /* ---------- Admin : base de connaissances ---------- */
  router.post('/admin/kb/ingest', requireAdmin, adminLimiter, async (req, res) => {
    const p = IngestSchema.safeParse(req.body);
    if (!p.success) return bad(res, p);
    try {
      const r = await ingestDocument({ docId: p.data.doc_id, title: p.data.title, text: p.data.text, sourceUrl: p.data.source_url || null });
      res.json({ ok: true, ...r });
    } catch (e) { fail(res, e, 'kb/ingest'); }
  });

  /* Découpage intelligent (paragraphes, ~512 tokens, overlap 12 %, listes/tableaux entiers) : permet de vérifier un document avant de l'ajouter. */
  router.post('/admin/kb/preview-chunks', requireAdmin, adminLimiter, (req, res) => {
    const p = PreviewSchema.safeParse(req.body);
    if (!p.success) return bad(res, p);
    const chunks = chunkText(p.data.text);
    res.json({ stats: chunkStats(chunks), chunks: chunks.map((c, i) => ({ index: i, chars: c.length, text: c })) });
  });

  /* Recherche web de secours : interrupteur (ai_settings.web_search_enabled) */
  router.get('/admin/kb/web-search', requireAdmin, adminLimiter, async (_req, res) => {
    try { res.json({ enabled: await isWebSearchEnabled() }); } catch (e) { fail(res, e, 'kb/web-search'); }
  });
  router.put('/admin/kb/web-search', requireAdmin, adminLimiter, async (req, res) => {
    const p = WebSchema.safeParse(req.body);
    if (!p.success) return bad(res, p);
    try { await setWebSearchEnabled(p.data.enabled); res.json({ ok: true, enabled: p.data.enabled }); }
    catch (e) { res.status(500).json({ error: /web_search_enabled/.test(String(e.message)) ? 'Colonne manquante : exécute supabase-ai-tutor-websearch.sql dans Supabase.' : String(e.message).slice(0, 200) }); }
  });

  router.get('/admin/kb/docs', requireAdmin, adminLimiter, async (_req, res) => {
    try { res.json({ docs: await listDocuments() }); } catch (e) { fail(res, e, 'kb/docs'); }
  });

  router.delete('/admin/kb/docs/:docId', requireAdmin, adminLimiter, async (req, res) => {
    const p = uuid.safeParse(req.params.docId);
    if (!p.success) return res.status(400).json({ error: 'Identifiant invalide.' });
    try { await deleteDocument(p.data); res.json({ ok: true }); } catch (e) { fail(res, e, 'kb/docs delete'); }
  });

  /* ---------- Admin : questions sans réponse ---------- */
  router.get('/admin/kb/unanswered', requireAdmin, adminLimiter, async (req, res) => {
    try { res.json({ questions: await listUnanswered(req.query.status) }); } catch (e) { fail(res, e, 'kb/unanswered'); }
  });

  router.patch('/admin/kb/unanswered/:id', requireAdmin, adminLimiter, async (req, res) => {
    const id = uuid.safeParse(req.params.id), body = StatusSchema.safeParse(req.body);
    if (!id.success || !body.success) return res.status(400).json({ error: 'Données invalides.' });
    try { await setUnansweredStatus(id.data, body.data.status); res.json({ ok: true }); } catch (e) { fail(res, e, 'kb/unanswered patch'); }
  });

  router.delete('/admin/kb/unanswered/:id', requireAdmin, adminLimiter, async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: 'Identifiant invalide.' });
    try { await deleteUnanswered(id.data); res.json({ ok: true }); } catch (e) { fail(res, e, 'kb/unanswered delete'); }
  });

  return router;
}
