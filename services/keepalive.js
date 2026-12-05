/**
 * services/keepalive.js — OPTIMISATION 6 : empêcher Render (offre gratuite) de mettre le serveur en veille
 *
 * Render endort un service gratuit après ~15 min sans requête ; le réveil prend 30–60 s : c'est la cause n°1 d'un
 * premier message très lent. Ce module appelle /api/health toutes les 10 min par l'URL PUBLIQUE (il faut passer par le
 * proxy de Render pour que ça compte comme du trafic).
 *
 * Limites à connaître :
 *   • il ne tourne que tant que le serveur est réveillé : après un déploiement ou une coupure, la 1re requête réveille
 *     toujours le service. Pour un filet « de l'extérieur », active aussi le workflow GitHub fourni (.github/workflows/keepalive.yml)
 *     ou un ping UptimeRobot / cron-job.org sur  https://TON-SERVICE.onrender.com/api/health  (toutes les 5–10 min).
 *   • /api/health répond 503 de 00h à 04h UTC (veille programmée de ton application) : on n'envoie pas de ping dans cette
 *     plage, pour respecter ce choix et économiser les heures d'instance gratuites (750 h/mois).
 *
 * Réglages (variables d'environnement, tous facultatifs) :
 *   KEEPALIVE=off            désactive
 *   KEEPALIVE_URL            URL de base (défaut : RENDER_EXTERNAL_URL, fournie automatiquement par Render)
 *   KEEPALIVE_INTERVAL_MIN   intervalle en minutes (défaut 10, minimum 1)
 */
export function isSleepHourUTC(date = new Date()) {
  const h = date.getUTCHours();
  return h >= 0 && h < 4;                       // même plage que la veille programmée de /api/health
}

export function startKeepAlive({ logger, env = process.env, fetchImpl = globalThis.fetch, now = () => new Date() } = {}) {
  const base = String(env.KEEPALIVE_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
  if (env.KEEPALIVE === 'off' || !base) return null;
  const everyMs = Math.max(1, Number(env.KEEPALIVE_INTERVAL_MIN) || 10) * 60 * 1000;
  const log = logger || { info() {}, warn() {}, debug() {} };

  const ping = async () => {
    if (isSleepHourUTC(now())) return log.debug('keep-alive : plage de veille programmée, pas de ping');
    try {
      const res = await fetchImpl(base + '/api/health', { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'revisio-keepalive' } });
      log.debug({ status: res.status }, 'keep-alive ping');
    } catch (e) { log.warn({ err: String(e && e.message || e).slice(0, 120) }, 'keep-alive : ping échoué'); }
  };
  const timer = setInterval(ping, everyMs);
  timer.unref?.();                              // ne retient jamais l'arrêt du processus
  log.info({ every_min: everyMs / 60000, url: base }, 'keep-alive Render activé');
  return { stop: () => clearInterval(timer), ping };
}
