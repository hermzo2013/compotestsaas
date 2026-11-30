(function () {
  'use strict';
  const PREFIX = 'revisio_pending_quiz_';
  const MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const CLOUD_DELAY_MS = 3000;          // une sauvegarde cloud au plus toutes les 3 s (avant : 1 requête par clic)
  const CLOUD_MAX_BYTES = 400000;       // au-delà, la sauvegarde reste locale seulement

  /* index.html déclare « let supabaseClient / let currentUser » : ces variables NE sont PAS sur window.
     L'ancienne version lisait window.supabaseClient / window.currentUser (toujours undefined) : la synchro cloud ne faisait donc jamais rien. */
  function sb() { try { return typeof supabaseClient !== 'undefined' ? supabaseClient : null; } catch (e) { return null; } }
  function user() { try { return typeof currentUser !== 'undefined' ? currentUser : null; } catch (e) { return null; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function key(quizId) { return PREFIX + quizId; }

  function lsGet(quizId) {
    try {
      const raw = localStorage.getItem(key(quizId));
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !data.savedAt) return null;
      if (Date.now() - data.savedAt > MAX_AGE_MS) { localStorage.removeItem(key(quizId)); return null; }
      return data;
    } catch (e) { return null; }
  }
  function lsSet(quizId, state) { try { localStorage.setItem(key(quizId), JSON.stringify(state)); } catch (e) {} }
  function lsClear(quizId) { try { localStorage.removeItem(key(quizId)); } catch (e) {} }
  function lsList() {
    const out = [];
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(PREFIX)) continue;
        let data = null; try { data = JSON.parse(localStorage.getItem(k)); } catch (e) {}
        if (data && data.savedAt && Date.now() - data.savedAt < MAX_AGE_MS) out.push(data);
        else localStorage.removeItem(k);
      }
    } catch (e) {}
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }

  /* ---------- cloud (table public.resume_quiz, cf. supabase-resume-quiz.sql) ---------- */
  const cloudTimers = {};
  function cloudSave(state) {
    if (!state || !state.quizId) return;
    clearTimeout(cloudTimers[state.quizId]);
    cloudTimers[state.quizId] = setTimeout(async () => {
      const c = sb(), u = user();
      if (!c || !u) return;
      try {
        if (JSON.stringify(state).length > CLOUD_MAX_BYTES) return;
        await c.from('resume_quiz').upsert({ user_id: u.id, quiz_id: String(state.quizId), state: state, updated_at: new Date().toISOString() }, { onConflict: 'user_id,quiz_id' });
      } catch (e) {}
    }, CLOUD_DELAY_MS);
  }
  async function cloudClear(quizId) {
    clearTimeout(cloudTimers[quizId]);
    const c = sb(), u = user();
    if (!c || !u || !quizId) return;
    try { await c.from('resume_quiz').delete().eq('user_id', u.id).eq('quiz_id', String(quizId)); } catch (e) {}
  }
  /* Récupère les sauvegardes faites sur un autre appareil (moins de 24 h) et les copie en local si elles sont plus récentes. */
  async function pull() {
    const c = sb(), u = user();
    if (!c || !u) return;
    try {
      const since = new Date(Date.now() - MAX_AGE_MS).toISOString();
      const { data, error } = await c.from('resume_quiz').select('quiz_id,state,updated_at').eq('user_id', u.id).gte('updated_at', since);
      if (error || !data) return;
      data.forEach((row) => {
        const st = row.state; if (!st || !st.quizId) return;
        const t = Date.parse(row.updated_at) || st.savedAt || 0;
        const local = lsGet(st.quizId);
        if (!local || (local.savedAt || 0) < t) lsSet(st.quizId, Object.assign({}, st, { savedAt: t }));
      });
    } catch (e) {}
  }

  function save(state) {
    if (!state || !state.quizId) return;
    const enriched = Object.assign({}, state, { savedAt: Date.now() });
    lsSet(state.quizId, enriched);
    cloudSave(enriched);
  }
  function clear(quizId) { lsClear(quizId); cloudClear(quizId); }
  function hasPending() { return lsList().length > 0; }
  function list() { return lsList(); }
  function load(quizId) { return lsGet(quizId); }

  /* ---------- filet de sécurité : l'ancien joueur (réponses courtes, tableaux, QPQ) ne sauvegardait qu'au clic sur un choix.
     Texte saisi, navigation « Suivant / Précédent » et chrono étaient perdus si l'onglet ou l'app se fermait.
     On enregistre l'état (local uniquement, instantané) quand la page se cache / se ferme, et toutes les 10 s. ---------- */
  function flush() {
    try {
      if (typeof examState === 'undefined' || !examState || examState.submitted || !examState.quizId) return;
      if (typeof snapshotExamState !== 'function') return;
      const snap = snapshotExamState(); if (!snap) return;
      lsSet(snap.quizId, Object.assign({}, snap, { savedAt: Date.now() }));
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);
  setInterval(flush, 10000);

  /* ---------- bandeau « Reprendre » ---------- */
  function showBanner() {
    const pending = lsList();
    let banner = document.getElementById('resumeBanner');
    if (!pending.length) { if (banner) banner.style.display = 'none'; return; }
    const first = pending[0];
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'resumeBanner';
      banner.className = 'resume-banner';
      const main = document.getElementById('mainApp');
      if (main) main.insertBefore(banner, main.firstChild);
    }
    const answered = Array.isArray(first.answers) ? first.answers.filter(a => a !== null && a !== undefined && a !== '' && (!Array.isArray(a) || a.length > 0)).length : 0;
    banner.innerHTML = '<span class="resume-icon">⏸️</span>' +
      '<div class="resume-text"><b>Quiz en cours : ' + esc(first.title || 'Quiz') + '</b>' +
      '<span>' + answered + ' réponse(s) sauvegardée(s)</span></div>' +
      '<div class="resume-actions">' +
      '<button type="button" class="resume-resume">Reprendre</button>' +
      '<button type="button" class="resume-dismiss">Ignorer</button>' +
      '</div>';
    banner.style.display = 'flex';
    banner.querySelector('.resume-resume').onclick = () => {
      const state = lsGet(first.quizId);
      if (!state) { showBanner(); return; }
      banner.style.display = 'none';
      if (window.openResumeQuiz) window.openResumeQuiz(state);
    };
    banner.querySelector('.resume-dismiss').onclick = () => {   // « Ignorer » = abandon volontaire : la sauvegarde est supprimée
      clear(first.quizId);
      banner.style.display = 'none';
      showBanner();
    };
  }

  /* À appeler à l'ouverture / à la connexion : récupère d'abord le cloud, puis affiche le bandeau s'il y a quelque chose à reprendre. */
  async function sync() {
    try { await pull(); } catch (e) {}
    if (hasPending()) showBanner();
  }

  window.ResumeQuiz = { save, load, clear, hasPending, list, showBanner, sync, pull, flush };
})();
