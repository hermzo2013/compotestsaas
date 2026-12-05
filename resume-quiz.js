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
      refreshUI();      // met aussi à jour la section « En cours » de l'historique
    };
  }

  /* À appeler à l'ouverture / à la connexion : récupère d'abord le cloud, puis affiche le bandeau s'il y a quelque chose à reprendre. */
  async function sync() {
    try { await pull(); } catch (e) {}
    refreshUI();
  }

  /* ---------- progression d'une sauvegarde (affichage) ---------- */
  function isAnswered(a) { return a !== null && a !== undefined && a !== '' && (!Array.isArray(a) || a.length > 0); }
  function progressOf(st) {
    const total = Array.isArray(st.questions) ? st.questions.length : (Array.isArray(st.answers) ? st.answers.length : 0);
    const n = Array.isArray(st.answers) ? st.answers.filter(isAnswered).length : 0;
    const q = (Number.isInteger(st.currentIndex) ? st.currentIndex : 0) + 1;
    return { total: total, answered: n, q: total ? Math.min(q, total) : q };
  }
  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    return m < 1 ? "à l'instant" : m < 60 ? 'il y a ' + m + ' min' : 'il y a ' + Math.round(m / 60) + ' h';
  }

  /* ---------- Lancer un quiz qui a une sauvegarde : « Reprendre ou Recommencer à zéro ? » ---------- */
  function askResume(st) {
    return new Promise(function (resolve) {
      const old = document.getElementById('rvResumeAsk'); if (old) old.remove();
      const p = progressOf(st);
      const o = document.createElement('div');
      o.id = 'rvResumeAsk'; o.className = 'rv-ask'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'Quiz déjà commencé');
      o.innerHTML = '<div class="rv-ask-box"><h3>⏸️ Quiz déjà commencé</h3>' +
        '<p><b>' + esc(st.title || 'Quiz') + '</b><br>Question ' + p.q + (p.total ? '/' + p.total : '') + ' · ' + p.answered + ' réponse(s) sauvegardée(s) · ' + esc(ago(st.savedAt)) + '</p>' +
        '<button type="button" data-c="resume" class="rv-ask-main">▶ Reprendre où j\u2019en étais</button>' +
        '<button type="button" data-c="restart">↺ Recommencer à zéro</button>' +
        '<button type="button" data-c="cancel" class="rv-ask-ghost">Annuler</button></div>';
      const done = function (c) { document.removeEventListener('keydown', onKey); o.remove(); resolve(c); };
      const onKey = function (e) { if (e.key === 'Escape') done('cancel'); };
      o.addEventListener('click', function (e) { const b = e.target.closest('[data-c]'); if (b) done(b.getAttribute('data-c')); else if (e.target === o) done('cancel'); });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(o);
      const f = o.querySelector('.rv-ask-main'); if (f) f.focus();
    });
  }
  let guardBusy = false;
  function installGuard() {
    if (typeof window.startExam !== 'function' || window.startExam.__rvGuard) return;
    const orig = window.startExam;
    const guarded = function (quiz, options) {
      try {
        options = options || { mode: 'training' };
        if (!options.resume && quiz && quiz.id && !guardBusy) {      // la reprise elle-même (options.resume) passe sans question
          const st = lsGet(quiz.id);
          if (st) {
            guardBusy = true;
            askResume(st).then(function (c) {
              guardBusy = false;
              if (c === 'resume') { if (window.openResumeQuiz) window.openResumeQuiz(st); }
              else if (c === 'restart') { clear(quiz.id); refreshUI(); orig.call(window, quiz, options); }
            });
            return true;
          }
        }
      } catch (e) { guardBusy = false; }
      return orig.apply(this, arguments);
    };
    guarded.__rvGuard = true;
    window.startExam = guarded;
  }

  /* ---------- Historique : section « En cours » avec « Continuer » ---------- */
  function renderInProgress() {
    const list = document.getElementById('historyList'); if (!list || !list.parentNode) return;
    let host = document.getElementById('rvInProgress');
    const items = lsList();
    if (!items.length) { if (host) host.remove(); return; }
    if (!host) {
      host = document.createElement('div'); host.id = 'rvInProgress'; host.className = 'rv-inprogress';
      list.parentNode.insertBefore(host, list);
      host.addEventListener('click', function (e) {
        const c = e.target.closest('[data-rq-continue]');
        if (c) { const st = lsGet(c.getAttribute('data-rq-continue')); if (st && window.openResumeQuiz) window.openResumeQuiz(st); else refreshUI(); return; }
        const d = e.target.closest('[data-rq-drop]');
        if (d && window.confirm('Abandonner ce quiz en cours ? Ta progression sera supprimée.')) { clear(d.getAttribute('data-rq-drop')); refreshUI(); }
      });
    }
    host.innerHTML = '<h2 class="rv-ip-title">⏸️ En cours</h2>' + items.map(function (st) {
      const p = progressOf(st);
      return '<div class="rv-ip-card"><div class="rv-main"><div class="rv-title">' + esc(st.title || 'Quiz') + '</div>' +
        '<div class="rv-sub">Question ' + p.q + (p.total ? '/' + p.total : '') + ' · ' + p.answered + ' réponse(s) · ' + esc(ago(st.savedAt)) + '</div></div>' +
        '<button type="button" class="rv-btn" data-rq-continue="' + esc(st.quizId) + '">▶ Continuer</button>' +
        '<button type="button" class="rv-mini" data-rq-drop="' + esc(st.quizId) + '" title="Abandonner" aria-label="Abandonner ce quiz">🗑️</button></div>';
    }).join('');
  }
  /* Bandeau + section « En cours » : à rappeler dès que les sauvegardes changent (sortie d'un quiz, reprise, abandon, synchro). */
  function refreshUI() { try { showBanner(); } catch (e) {} try { renderInProgress(); } catch (e) {} }

  function initUI() {
    installGuard();
    refreshUI();
    /* Sortie du nouveau joueur (« Quitter » ou fin) : sa racine .qp-root disparaît du DOM → on met à jour le bandeau et l'historique */
    new MutationObserver(function (muts) {
      for (const m of muts) for (const n of m.removedNodes) { if (n.nodeType === 1 && n.classList && n.classList.contains('qp-root')) { setTimeout(refreshUI, 50); return; } }
    }).observe(document.body, { childList: true });
    /* Ancien joueur */
    if (typeof window.closeExamView === 'function' && !window.closeExamView.__rv) {
      const origClose = window.closeExamView;
      const wrapped = function () { const r = origClose.apply(this, arguments); setTimeout(refreshUI, 50); return r; };
      wrapped.__rv = true; window.closeExamView = wrapped;
    }
    /* Ouverture de l'onglet Historique */
    const tab = document.getElementById('tab-history');
    if (tab) new MutationObserver(function () { if (!tab.classList.contains('hide')) renderInProgress(); }).observe(tab, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('storage', function (e) { if (e.key && e.key.indexOf(PREFIX) === 0) refreshUI(); });
  }
  /* Filet : si startExam n'existait pas encore au moment de initUI (chargement tardif), on réinstalle la garde « Reprendre / Recommencer » au "load". */
  window.addEventListener('load', installGuard);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initUI); else initUI();

  window.ResumeQuiz = { save, load, clear, hasPending, list, showBanner, sync, pull, flush, refreshUI, renderInProgress, askResume };
})();
