/* ============================================================================
   quiz-player.js — Nouveau joueur de quiz pour Révisio  (v1.0.0)
   ----------------------------------------------------------------------------
   Remplace UNIQUEMENT l'ancien joueur (écran « examView »). Ne touche pas :
     • la liste des quiz, les filtres, le bouton « Lancer »
     • la pop-up « Choisir le mode » (Entraînement / Examen Blanc / exports)
     • la sauvegarde du score dans l'historique (fournie par index.html via onFinish)

   Chargé À LA DEMANDE par index.html :  loadModule('quiz-player','QuizPlayer','1.0.0')

   API :
     QuizPlayer.canPlay(quiz)  → true si TOUTES les questions sont gérables
                                  (qcm / vrai-faux / multiple). Sinon index.html garde
                                  l'ancien joueur (réponse courte, tableaux, mode QPQ).
     QuizPlayer.start({ quiz, mode, timeLimitSeconds, resume, onFinish, onSave, onClear, onClose })
     QuizPlayer.close()   QuizPlayer.isActive()

   Formats de question acceptés (détectés automatiquement) :
     • Nouveau  : { n, partie, type:"qcm"|"vrai-faux"|"multiple", q, options, answer, explication }
                  answer = index (qcm / vrai-faux) ou tableau d'index (multiple)
     • Révisio  : { type:"mcq"|"tf"|"mcq_multi"|"QCD"|"QCM_UNIQUE"|"QCM_MULTIPLE",
                    text, options, correct, explanation, partie?, n? }   (format déjà en base)

   Validation « multiple » STRICTE : juste = toutes les bonnes cochées ET aucune mauvaise.
   ============================================================================ */
(function () {
  'use strict';
  if (window.QuizPlayer && window.QuizPlayer.version) return;

  var VERSION = '1.0.0';
  var LETTERS = 'ABCDEFGHIJ';
  var DEFAULT_EXPL = /^\s*pas d['’]explication\s*\.?\s*$/i;

  /* ------------------------------------------------------------------ CSS */
  var CSS = [
    '.qp-root{--qp-bg:#F3F7F5;--qp-card:#FFFFFF;--qp-ink:#111827;--qp-sub:#6B7280;--qp-line:#E5E7EB;',
    '--qp-brand:#047857;--qp-brand-d:#065F46;--qp-brand-soft:#ECFDF5;--qp-mark:#9CA3AF;',
    '--qp-ok:#059669;--qp-ok-bg:#ECFDF5;--qp-ok-line:#10B981;--qp-ko:#DC2626;--qp-ko-bg:#FEF2F2;--qp-ko-line:#F87171;',
    '--qp-chip-a:#D1FAE5;--qp-chip-a-ink:#065F46;--qp-chip-b:#E0F2FE;--qp-chip-b-ink:#075985;--qp-shadow:0 2px 12px rgba(16,24,40,.06)}',
    'html.dark .qp-root{--qp-bg:#0F172A;--qp-card:#1E293B;--qp-ink:#F1F5F9;--qp-sub:#94A3B8;--qp-line:#334155;',
    '--qp-brand:#10B981;--qp-brand-d:#A7F3D0;--qp-brand-soft:#064E3B;--qp-mark:#64748B;',
    '--qp-ok:#34D399;--qp-ok-bg:#064E3B;--qp-ok-line:#34D399;--qp-ko:#F87171;--qp-ko-bg:#450A0A;--qp-ko-line:#F87171;',
    '--qp-chip-a:#064E3B;--qp-chip-a-ink:#A7F3D0;--qp-chip-b:#0C4A6E;--qp-chip-b-ink:#BAE6FD;--qp-shadow:0 2px 12px rgba(0,0,0,.35)}',

    '.qp-root{position:fixed;inset:0;z-index:2100;display:flex;flex-direction:column;background:var(--qp-bg);color:var(--qp-ink);',
    'font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-tap-highlight-color:transparent;text-align:left}',
    '.qp-root *{box-sizing:border-box}',

    /* barre du haut */
    '.qp-top{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:calc(10px + env(safe-area-inset-top,0px)) 14px 10px;',
    'background:var(--qp-card);border-bottom:1px solid var(--qp-line)}',
    '.qp-root button.qp-quit{flex:0 0 auto;min-height:40px;padding:0 14px;border:1px solid var(--qp-line);border-radius:10px;',
    'background:transparent;color:var(--qp-ink);font:inherit;font-size:14px;font-weight:700;cursor:pointer}',
    '.qp-root button.qp-quit:hover{background:var(--qp-brand-soft);color:var(--qp-brand-d)}',
    '.qp-title{flex:1 1 auto;min-width:0;font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.qp-timer{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:99px;',
    'background:var(--qp-brand-soft);color:var(--qp-brand-d);font-weight:800;font-size:15px;font-variant-numeric:tabular-nums}',
    '.qp-timer.warn{background:var(--qp-ko-bg);color:var(--qp-ko)}',

    /* zone scrollable */
    '.qp-scroll{flex:1 1 auto;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:16px 14px 28px}',
    '.qp-wrap{max-width:720px;margin:0 auto}',

    /* progression */
    '.qp-prog-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;font-weight:800;font-size:14px}',
    '.qp-prog-head span:last-child{color:var(--qp-sub);font-weight:700}',
    '.qp-prog{height:8px;border-radius:99px;background:var(--qp-line);overflow:hidden;margin-bottom:16px}',
    '.qp-prog>i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--qp-brand),var(--qp-ok-line));transition:width .35s ease}',

    /* carte question */
    '.qp-card{position:relative;overflow:hidden;background:var(--qp-card);border:1px solid var(--qp-line);border-radius:18px;',
    'padding:18px 16px;box-shadow:var(--qp-shadow);margin-bottom:16px}',
    '.qp-card::before{content:"";position:absolute;inset:0;pointer-events:none;user-select:none;background-image:var(--watermark-svg,none);',
    'background-repeat:repeat;background-size:240px 240px;opacity:.5}',
    '.qp-card>*{position:relative}',
    '.qp-badges{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}',
    '.qp-badge{display:inline-block;padding:5px 10px;border-radius:99px;font-size:12px;font-weight:800;line-height:1.2}',
    '.qp-badge.part{background:var(--qp-chip-a);color:var(--qp-chip-a-ink)}',
    '.qp-badge.num{background:var(--qp-chip-b);color:var(--qp-chip-b-ink)}',
    '.qp-question{margin:0;font-size:20px;line-height:1.4;font-weight:700;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--qp-ink)}',
    '.qp-hint{margin:12px 0 0;font-size:13.5px;font-weight:700;color:var(--qp-sub)}',

    /* options */
    '.qp-options{display:flex;flex-direction:column;gap:12px}',
    '.qp-root button.qp-opt{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;margin:0;padding:14px;text-align:left;',
    'border:2px solid var(--qp-line);border-radius:16px;background:var(--qp-card);color:var(--qp-ink);font:inherit;font-size:16px;',
    'font-weight:600;line-height:1.4;cursor:pointer;box-shadow:var(--qp-shadow);transition:border-color .15s,background-color .15s,transform .08s}',
    '.qp-root button.qp-opt:hover{border-color:var(--qp-brand);background:var(--qp-card)}',
    '.qp-root button.qp-opt:active{transform:scale(.99)}',
    '.qp-root button.qp-opt:focus-visible{outline:3px solid var(--qp-brand);outline-offset:2px}',
    '.qp-root button.qp-opt.is-sel{border-color:var(--qp-brand);background:var(--qp-brand-soft)}',
    '.qp-root button.qp-opt.is-correct{border-color:var(--qp-ok-line);background:var(--qp-ok-bg)}',
    '.qp-root button.qp-opt.is-wrong{border-color:var(--qp-ko-line);background:var(--qp-ko-bg)}',
    '.qp-root button.qp-opt.is-locked{cursor:default;transform:none}',
    '.qp-root button.qp-opt.is-locked:not(.is-correct):not(.is-wrong):not(.is-sel){opacity:.85}',
    '.qp-mark{flex:0 0 26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:2px solid var(--qp-mark);',
    'border-radius:50%;background:transparent;color:#fff;font-size:15px;font-weight:900;line-height:1}',
    '.qp-multi .qp-mark{border-radius:7px}',
    '.is-sel .qp-mark{background:var(--qp-brand);border-color:var(--qp-brand)}',
    '.qp-single .is-sel:not(.is-correct):not(.is-wrong) .qp-mark:empty::after,.qp-tf .is-sel:not(.is-correct):not(.is-wrong) .qp-mark:empty::after{content:"";width:9px;height:9px;border-radius:50%;background:#fff}',
    '.is-correct .qp-mark{background:var(--qp-ok);border-color:var(--qp-ok)}',
    '.is-wrong .qp-mark{background:var(--qp-ko);border-color:var(--qp-ko)}',
    '.qp-letter{flex:0 0 auto;min-width:18px;font-weight:900;color:var(--qp-sub)}',
    '.qp-otext{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;white-space:pre-wrap}',

    /* Vrai / Faux : 2 grosses cartes */
    '.qp-tf{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
    '.qp-root button.qp-opt.qp-tfcard{flex-direction:column;justify-content:center;gap:8px;min-height:132px;text-align:center;padding:16px 10px}',
    '.qp-tfcard .qp-tfhead{display:flex;align-items:center;gap:8px}',
    '.qp-tfcard .qp-tflabel{font-size:22px;font-weight:900;letter-spacing:.5px}',

    /* retour */
    '.qp-fb{margin-top:16px;padding:14px 16px;border-radius:16px;border:2px solid;animation:qpIn .25s ease}',
    '.qp-fb.ok{background:var(--qp-ok-bg);border-color:var(--qp-ok-line)}',
    '.qp-fb.ko{background:var(--qp-ko-bg);border-color:var(--qp-ko-line)}',
    '.qp-fb-t{font-size:17px;font-weight:900}',
    '.qp-fb.ok .qp-fb-t{color:var(--qp-ok)}.qp-fb.ko .qp-fb-t{color:var(--qp-ko)}',
    '.qp-fb-x{margin-top:8px;font-size:15px;line-height:1.55;color:var(--qp-ink);white-space:pre-wrap;overflow-wrap:anywhere}',
    '@keyframes qpIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}',

    /* barre du bas */
    '.qp-bar{flex:0 0 auto;background:var(--qp-card);border-top:1px solid var(--qp-line);padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px))}',
    '.qp-bar-in{max-width:720px;margin:0 auto;display:flex;gap:10px}',
    '.qp-root button.qp-btn{flex:1 1 0;min-height:52px;padding:0 18px;border:0;border-radius:14px;font:inherit;font-size:16px;font-weight:800;',
    'cursor:pointer;background:var(--qp-brand);color:#fff;transition:opacity .15s,transform .08s,background-color .15s}',
    '.qp-root button.qp-btn:hover{background:var(--qp-brand-d);color:#fff}',
    'html.dark .qp-root button.qp-btn:hover{background:#059669;color:#fff}',
    '.qp-root button.qp-btn:active{transform:scale(.98)}',
    '.qp-root button.qp-btn:disabled{opacity:.45;cursor:not-allowed;transform:none;background:var(--qp-brand)}',
    '.qp-root button.qp-btn.ghost{background:var(--qp-brand-soft);color:var(--qp-brand-d);flex:0 0 auto;min-width:120px}',
    '.qp-root button.qp-btn.ghost:hover{background:var(--qp-line);color:var(--qp-ink)}',
    '.qp-root button.qp-btn.warn{background:var(--qp-ok)}',

    /* écran final */
    '.qp-final{max-width:520px;margin:4vh auto 0}',
    '.qp-final-card{background:var(--qp-card);border:1px solid var(--qp-line);border-radius:24px;padding:28px 20px;text-align:center;box-shadow:var(--qp-shadow)}',
    '.qp-final-lab{font-size:13px;font-weight:900;letter-spacing:1px;text-transform:uppercase;color:var(--qp-sub);overflow-wrap:anywhere}',
    '.qp-final-score{margin-top:14px;font-size:54px;line-height:1;font-weight:900;color:var(--qp-brand-d)}',
    '.qp-final-pct{margin-top:6px;font-size:30px;font-weight:900;color:var(--qp-brand)}',
    '.qp-final-msg{margin:14px 0 0;font-size:17px;font-weight:700;line-height:1.45}',
    '.qp-final-saved{margin:10px 0 22px;font-size:13.5px;color:var(--qp-sub)}',
    '.qp-final-saved.err{color:var(--qp-ko);font-weight:700}',
    '.qp-final-actions{display:flex;flex-direction:column;gap:10px}',
    '.qp-final-actions .qp-btn{flex:none;width:100%}',

    /* toast */
    '.qp-toast{position:fixed;left:50%;top:calc(14px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:2200;max-width:92vw;',
    'background:#111827;color:#fff;padding:10px 16px;border-radius:12px;font-size:14px;font-weight:700;box-shadow:0 6px 24px rgba(0,0,0,.3)}',

    '@media (min-width:640px){.qp-question{font-size:22px}.qp-card{padding:22px 22px}.qp-scroll{padding:24px 18px 36px}}',
    '@media (prefers-reduced-motion:reduce){.qp-root *{transition:none!important;animation:none!important}}'
  ].join('');

  function injectCss() {
    if (document.getElementById('qpStyle')) return;
    var s = document.createElement('style');
    s.id = 'qpStyle';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* -------------------------------------------------------------- helpers */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isInt(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }
  function firstStr() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
  }
  function fmtTime(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return h > 0 ? h + ':' + p(m) + ':' + p(sec) : p(m) + ':' + p(sec);
  }
  function sameSet(a, b) {
    var x = Array.from(new Set(a || [])).sort(function (p, q) { return p - q; });
    var y = Array.from(new Set(b || [])).sort(function (p, q) { return p - q; });
    return x.length === y.length && x.every(function (v, i) { return v === y[i]; });
  }
  function isTfOptions(opts) {
    if (!Array.isArray(opts) || opts.length !== 2) return false;
    var k = opts.map(function (o) { return String(o).toLowerCase().replace(/[^a-zà-ÿ]/g, ''); }).sort().join('|');
    return k === 'faux|vrai' || k === 'false|true';
  }
  function tfIsTrue(label) { return /^(vrai|true)$/i.test(String(label).toLowerCase().replace(/[^a-zà-ÿ]/g, '')); }

  /* --------------------------------------------- adaptation d'une question */
  // Renvoie null si la question n'est pas gérable par ce joueur.
  function adapt(raw, i) {
    if (!raw || typeof raw !== 'object') return null;
    var t = String(raw.type || '').toLowerCase().replace(/[\s_]+/g, '-');
    if (t === 'short' || t === 'table') return null;

    var options = Array.isArray(raw.options) ? raw.options.map(function (o) { return String(o == null ? '' : o); }) : [];
    if (options.length < 2) return null;

    var c = (raw.correct !== undefined && raw.correct !== null) ? raw.correct : raw.answer;
    var correct = Array.isArray(c) ? c.filter(isInt) : (isInt(c) ? [c] : []);
    correct = Array.from(new Set(correct)).sort(function (a, b) { return a - b; });
    if (!correct.length || correct.some(function (k) { return k < 0 || k >= options.length; })) return null;

    var isMulti = t === 'multiple' || t === 'mcq-multi' || t === 'qcm-multiple' || correct.length > 1;
    var isTf = !isMulti && (t === 'tf' || t === 'vrai-faux' || t === 'vraifaux' || isTfOptions(options));
    var kind = isMulti ? 'multi' : (isTf ? 'tf' : 'single');

    var limit = 0;   // limite de cases cochables (seulement si le sujet en impose une, ex. « 3 réponses maximum »)
    if (kind === 'multi' && isInt(raw.max_select) && raw.max_select >= 2 && raw.max_select < options.length && raw.max_select >= correct.length) limit = raw.max_select;

    var expl = firstStr(raw.explanation, raw.explication);
    if (DEFAULT_EXPL.test(expl)) expl = '';

    var meta = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
    var partie = firstStr(raw.partie, meta.cat, meta.theme);
    var n = isInt(raw.n) ? raw.n : (/^\d+$/.test(String(raw.n || '')) ? parseInt(raw.n, 10) : i + 1);

    return {
      i: i, n: n, partie: partie, kind: kind, limit: limit,
      text: firstStr(raw.text, raw.q, raw.question) || ('Question ' + (i + 1)),
      options: options, correct: correct, explanation: expl
    };
  }

  function adaptAll(quiz) {
    var qs = quiz && Array.isArray(quiz.questions) ? quiz.questions : [];
    var out = [];
    for (var i = 0; i < qs.length; i++) {
      var a = adapt(qs[i], i);
      if (!a) return null;
      out.push(a);
    }
    return out.length ? out : null;
  }

  function canPlay(quiz) {
    if (!quiz || quiz.display_mode === 'QPQ') return false;
    return !!adaptAll(quiz);
  }

  /* ------------------------------------------------------------------ état */
  var ST = null;     // état courant (un seul joueur à la fois)
  var ROOT = null;   // élément racine
  var saveT = null;

  function hasAnswer(i) { return Array.isArray(ST.answers[i]) && ST.answers[i].length > 0; }
  function isOk(i) { return hasAnswer(i) && sameSet(ST.answers[i], ST.items[i].correct); }
  function isLockedItem(i) { return ST.phase === 'review' || (ST.mode === 'training' && !!ST.done[i]); }

  function snapshot() {
    return {
      quizId: ST.quizId, title: ST.title, currentIndex: ST.idx,
      answers: ST.answers, locked: ST.done, mode: ST.mode, timeLeft: ST.timeLeft,
      questions: ST.rawQuestions, blocks: [], blockIndex: 0, blockTimeLeft: 0, globalTimeLeft: 0,
      qpq: false, caseBlocks: [], submitted: false, player: 'qp1'
    };
  }
  function persist(now) {
    if (!ST || !ST.quizId || ST.phase !== 'quiz' || typeof ST.cb.onSave !== 'function') return;
    var go = function () { try { ST.cb.onSave(snapshot()); } catch (e) {} };
    clearTimeout(saveT);
    if (now) go(); else saveT = setTimeout(go, 400);
  }
  /* Fermeture du navigateur / de l'app, changement d'application : le délai de 400 ms ci-dessus ne doit pas faire perdre le dernier clic. */
  function flushNow() { try { if (ST && ST.phase === 'quiz') persist(true); } catch (e) {} }
  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushNow(); });

  function toast(msg) {
    var old = document.getElementById('qpToast'); if (old) old.remove();
    var el = document.createElement('div');
    el.id = 'qpToast'; el.className = 'qp-toast'; el.setAttribute('role', 'status'); el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.remove(); }, 3500);
  }

  /* --------------------------------------------------------------- squelette */
  function buildRoot() {
    injectCss();
    var el = document.createElement('div');
    el.className = 'qp-root';
    el.id = 'qpView';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', ST.title || 'Quiz');
    el.innerHTML =
      '<div class="qp-top">' +
        '<button type="button" class="qp-quit" data-act="quit">← Quitter</button>' +
        '<div class="qp-title">' + esc(ST.title) + '</div>' +
        '<div class="qp-timer" id="qpTimer" hidden>⏱ <span id="qpTimerTxt">00:00</span></div>' +
      '</div>' +
      '<div class="qp-scroll" id="qpScroll"><div class="qp-wrap" id="qpMain"></div></div>' +
      '<div class="qp-bar" id="qpBar"><div class="qp-bar-in" id="qpBarIn"></div></div>';
    document.body.appendChild(el);
    el.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return el;
  }

  /* ------------------------------------------------------------------ rendu */
  function optionHtml(it, j, state) {
    var sel = hasAnswer(it.i) && ST.answers[it.i].indexOf(j) !== -1;
    var isCorrectOpt = it.correct.indexOf(j) !== -1;
    var cls = 'qp-opt';
    var markTxt = '';
    if (state.locked) {
      cls += ' is-locked';
      if (isCorrectOpt) { cls += ' is-correct'; markTxt = '✓'; }
      else if (sel) { cls += ' is-wrong'; markTxt = '✕'; }
    } else if (sel) {
      cls += ' is-sel';
      if (it.kind === 'multi') markTxt = '✓';
    }
    var role = it.kind === 'multi' ? 'checkbox' : 'radio';
    var dis = state.locked ? ' disabled' : '';
    var aria = ' role="' + role + '" aria-checked="' + (sel ? 'true' : 'false') + '"';

    if (it.kind === 'tf') {
      var yes = tfIsTrue(it.options[j]);
      return '<button type="button" class="' + cls + ' qp-tfcard"' + aria + dis + ' data-opt="' + j + '">' +
        '<span class="qp-tfhead"><span class="qp-mark">' + markTxt + '</span><span class="qp-letter">' + LETTERS[j] + '</span></span>' +
        '<span class="qp-tflabel">' + (yes ? 'VRAI 👍' : 'FAUX 👎') + '</span></button>';
    }
    return '<button type="button" class="' + cls + '"' + aria + dis + ' data-opt="' + j + '">' +
      '<span class="qp-mark">' + markTxt + '</span>' +
      '<span class="qp-letter">' + LETTERS[j] + '</span>' +
      '<span class="qp-otext">' + esc(it.options[j]) + '</span></button>';
  }

  function hintText(it) {
    if (it.kind === 'multi') {
      return 'Cochez toutes les bonnes réponses. Plusieurs réponses possibles.' + (it.limit ? ' (maximum ' + it.limit + ')' : '');
    }
    return 'Une seule réponse';
  }

  function feedbackHtml(it) {
    var answered = hasAnswer(it.i);
    var ok = isOk(it.i);
    var title = ok ? '✓ Bonne réponse !' : (answered ? '✕ Pas tout à fait...' : '✕ Question sans réponse');
    return '<div class="qp-fb ' + (ok ? 'ok' : 'ko') + '" role="status" aria-live="polite">' +
      '<div class="qp-fb-t">' + title + '</div>' +
      (it.explanation ? '<div class="qp-fb-x">💡 Explication : ' + esc(it.explanation) + '</div>' : '') +
      '</div>';
  }

  // position visible : en revue on parcourt seulement les erreurs
  function currentItemIndex() {
    return ST.phase === 'review' ? ST.review.list[ST.review.pos] : ST.idx;
  }

  function renderQuestion() {
    var i = currentItemIndex();
    var it = ST.items[i];
    var locked = isLockedItem(i);
    var total = ST.items.length;
    var isReview = ST.phase === 'review';

    var headLeft, headRight, pct;
    if (isReview) {
      headLeft = 'Erreur ' + (ST.review.pos + 1) + ' / ' + ST.review.list.length;
      headRight = 'Question ' + (i + 1) + ' sur ' + total;
      pct = Math.round(((ST.review.pos + 1) / ST.review.list.length) * 100);
    } else {
      headLeft = 'Question ' + (ST.idx + 1) + ' / ' + total;
      pct = Math.round(((ST.idx + 1) / total) * 100);
      headRight = pct + '%';
    }

    var badges = '';
    if (it.partie) badges += '<span class="qp-badge part">' + esc(it.partie) + '</span>';
    badges += '<span class="qp-badge num">Question n°' + esc(it.n) + ' du cours</span>';

    var opts = '';
    for (var j = 0; j < it.options.length; j++) opts += optionHtml(it, j, { locked: locked });
    var groupCls = it.kind === 'tf' ? 'qp-options qp-tf' : ('qp-options ' + (it.kind === 'multi' ? 'qp-multi' : 'qp-single'));
    var groupRole = it.kind === 'multi' ? 'group' : 'radiogroup';

    var html =
      '<div class="qp-prog-head"><span>' + esc(headLeft) + '</span><span>' + esc(headRight) + '</span></div>' +
      '<div class="qp-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="qp-card">' +
        '<div class="qp-badges">' + badges + '</div>' +
        '<h2 class="qp-question">' + esc(it.text) + '</h2>' +
        '<p class="qp-hint">' + esc(hintText(it)) + '</p>' +
      '</div>' +
      '<div class="' + groupCls + '" role="' + groupRole + '" aria-label="Réponses possibles">' + opts + '</div>';

    var showFb = isReview || (ST.mode === 'training' && ST.done[i]);
    if (showFb) html += feedbackHtml(it);

    $main().innerHTML = html;
    renderBar(it, locked);
  }

  function $main() { return document.getElementById('qpMain'); }
  function $bar() { return document.getElementById('qpBarIn'); }

  function renderBar(it, locked) {
    var i = it.i;
    var b = '';
    if (ST.phase === 'review') {
      var lastE = ST.review.pos >= ST.review.list.length - 1;
      if (ST.review.pos > 0) b += '<button type="button" class="qp-btn ghost" data-act="rprev">← Précédent</button>';
      b += '<button type="button" class="qp-btn" data-act="' + (lastE ? 'rend' : 'rnext') + '">' + (lastE ? 'Terminer ✓' : 'Suivant →') + '</button>';
    } else if (ST.mode === 'training') {
      var last = ST.idx >= ST.items.length - 1;
      if (!ST.done[i]) {
        var label = it.kind === 'multi' ? '✓ Valider mes réponses' : '✓ Valider ma réponse';
        b += '<button type="button" class="qp-btn" data-act="validate"' + (hasAnswer(i) ? '' : ' disabled') + '>' + label + '</button>';
      } else {
        b += '<button type="button" class="qp-btn" data-act="' + (last ? 'finish' : 'next') + '">' + (last ? 'Voir mon score →' : 'Suivant →') + '</button>';
      }
    } else {   // examen blanc : pas de Valider, Précédent autorisé
      var lastX = ST.idx >= ST.items.length - 1;
      if (ST.idx > 0) b += '<button type="button" class="qp-btn ghost" data-act="prev">← Précédent</button>';
      b += lastX
        ? '<button type="button" class="qp-btn warn" data-act="finish">Terminer l’examen ✓</button>'
        : '<button type="button" class="qp-btn" data-act="next">Suivant →</button>';
    }
    $bar().innerHTML = b;
  }

  function renderFinal() {
    var total = ST.items.length;
    var okCount = 0;
    for (var i = 0; i < total; i++) if (isOk(i)) okCount++;
    var wrong = total - okCount;
    var pct = total ? Math.round((okCount / total) * 100) : 0;
    var msg = pct >= 80 ? 'Excellent ! Tu maîtrises le cours.'
      : pct >= 60 ? 'Très bien ! Tu es sur la bonne voie.'
      : pct >= 40 ? 'Pas mal ! Revois les points qui te manquent.'
      : 'Courage ! Reprends le cours et réessaie.';

    $main().innerHTML =
      '<div class="qp-final"><div class="qp-final-card">' +
        '<div class="qp-final-lab">Ton score - ' + esc(ST.title) + '</div>' +
        '<div class="qp-final-score">' + okCount + ' / ' + total + '</div>' +
        '<div class="qp-final-pct">' + pct + '%</div>' +
        '<p class="qp-final-msg">' + esc(msg) + '</p>' +
        '<p class="qp-final-saved" id="qpSaved">' + (ST.saveState === 'err' ? '⚠️ Score non enregistré (vérifie ta connexion).' : ST.saveState === 'ok' ? 'Score enregistré dans ton historique.' : 'Enregistrement du score…') + '</p>' +
        '<div class="qp-final-actions">' +
          '<button type="button" class="qp-btn" data-act="restart">⟳ Recommencer</button>' +
          '<button type="button" class="qp-btn ghost" data-act="errors"' + (wrong ? '' : ' disabled') + '>◎ Revoir les erreurs seules (' + wrong + ')</button>' +
        '</div>' +
      '</div></div>';
    $bar().innerHTML = '';
    $bar().parentNode.style.display = 'none';
    var saved = document.getElementById('qpSaved');
    if (saved && ST.saveState === 'err') saved.className = 'qp-final-saved err';
  }

  function render() {
    if (!ST) return;
    $bar().parentNode.style.display = '';
    if (ST.phase === 'final') renderFinal(); else renderQuestion();
  }

  function scrollTop() { var s = document.getElementById('qpScroll'); if (s) s.scrollTop = 0; }

  /* ---------------------------------------------------------------- actions */
  function select(j) {
    if (!ST || ST.phase !== 'quiz') return;
    var i = ST.idx, it = ST.items[i];
    if (isLockedItem(i) || j < 0 || j >= it.options.length) return;
    var cur = Array.isArray(ST.answers[i]) ? ST.answers[i].slice() : [];
    if (it.kind === 'multi') {
      var pos = cur.indexOf(j);
      if (pos !== -1) cur.splice(pos, 1);
      else {
        if (it.limit && cur.length >= it.limit) { toast('Maximum ' + it.limit + ' réponses.'); return; }
        cur.push(j);
      }
      cur.sort(function (a, b) { return a - b; });
    } else {
      cur = [j];
    }
    ST.answers[i] = cur;
    render();
    persist(false);
  }

  function validate() {
    if (!ST || ST.phase !== 'quiz' || ST.mode !== 'training') return;
    var i = ST.idx;
    if (ST.done[i] || !hasAnswer(i)) return;
    ST.done[i] = true;                     // options bloquées
    render();
    persist(true);
    var fb = document.querySelector('#qpMain .qp-fb');
    if (fb && fb.scrollIntoView) { try { fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {} }
  }

  function go(delta) {
    if (!ST || ST.phase !== 'quiz') return;
    var n = ST.idx + delta;
    if (n < 0 || n >= ST.items.length) return;
    ST.idx = n;
    render(); scrollTop(); persist(true);
  }

  function buildRecords() {
    return ST.items.map(function (it, i) {
      return {
        n: it.n, partie: it.partie, question: it.text,
        answer: hasAnswer(i) ? ST.answers[i].slice() : [],
        correct: it.correct.slice(), ok: isOk(i), explication: it.explanation || ''
      };
    });
  }

  function finish(auto) {
    if (!ST || ST.phase !== 'quiz' || ST.finishing) return;
    if (!auto && ST.mode === 'exam') {
      var missing = 0;
      for (var i = 0; i < ST.items.length; i++) if (!hasAnswer(i)) missing++;
      var msg = missing
        ? missing + ' question(s) sans réponse. Terminer et voir le score ?'
        : 'Terminer l’examen et voir le score ?';
      if (!window.confirm(msg)) return;
    }
    ST.finishing = true;
    stopTimer();
    clearTimeout(saveT);
    ST.phase = 'final';
    ST.saveState = 'pending';
    renderFinal();
    scrollTop();

    var total = ST.items.length, okCount = 0;
    for (var k = 0; k < total; k++) if (isOk(k)) okCount++;
    var payload = {
      title: ST.title, quizId: ST.quizId, mode: ST.mode, correct: okCount, total: total,
      percent: total ? Math.round(okCount / total * 100) : 0,
      scoreSur20: total ? okCount / total * 20 : 0,
      date: new Date().toISOString(), records: buildRecords()
    };
    var token = ST;
    Promise.resolve().then(function () {
      return typeof token.cb.onFinish === 'function' ? token.cb.onFinish(payload) : true;
    }).then(function (res) {
      token.saveState = res === false ? 'err' : 'ok';
    }).catch(function (e) {
      console.error('[QuizPlayer] enregistrement du score :', e);
      token.saveState = 'err';
    }).then(function () {
      if (ST === token && token.phase === 'final') renderFinal();
    });
  }

  function startReview() {
    var list = [];
    for (var i = 0; i < ST.items.length; i++) if (!isOk(i)) list.push(i);
    if (!list.length) return;
    ST.review = { list: list, pos: 0 };
    ST.phase = 'review';
    render(); scrollTop();
  }

  function restart() {
    if (!ST) return;
    var cfg = ST.cfg;
    teardown(false);
    start({
      quiz: cfg.quiz, mode: cfg.mode, timeLimitSeconds: cfg.timeLimitSeconds,
      onFinish: cfg.onFinish, onSave: cfg.onSave, onClear: cfg.onClear, onClose: cfg.onClose
    });
  }

  function quit() {
    if (!ST) return;
    if (ST.phase === 'quiz') {
      var msg = ST.mode === 'exam'
        ? '⚠️ Quitter l’examen ? Ta progression est sauvegardée (le chrono sera figé).'
        : 'Quitter ? Ta progression est sauvegardée, tu pourras reprendre plus tard.';
      if (!window.confirm(msg)) return;
      persist(true);
    }
    teardown(true);
  }

  function close() { if (ST) teardown(true); }

  /* ------------------------------------------------------------------ timer */
  function stopTimer() { if (ST && ST.timerId) { clearInterval(ST.timerId); ST.timerId = null; } }
  function paintTimer() {
    var t = document.getElementById('qpTimer'), tx = document.getElementById('qpTimerTxt');
    if (!t || !tx || !ST) return;
    tx.textContent = fmtTime(ST.timeLeft);
    t.classList.toggle('warn', ST.timeLeft <= 60);
  }
  function startTimer() {
    var t = document.getElementById('qpTimer');
    if (!(ST.mode === 'exam' && ST.timeLeft > 0)) { if (t) t.hidden = true; return; }
    if (t) t.hidden = false;
    paintTimer();
    var token = ST;
    ST.timerId = setInterval(function () {
      if (ST !== token || token.phase !== 'quiz') { clearInterval(token.timerId); return; }
      token.timeLeft--;
      paintTimer();
      if (token.timeLeft % 10 === 0) persist(false);
      if (token.timeLeft <= 0) {
        clearInterval(token.timerId); token.timerId = null;
        toast('⏰ Temps écoulé : l’examen est terminé.');
        finish(true);
      }
    }, 1000);
  }

  /* --------------------------------------------------------------- événements */
  function onClick(e) {
    var optBtn = e.target.closest && e.target.closest('[data-opt]');
    if (optBtn && ROOT.contains(optBtn)) { select(parseInt(optBtn.getAttribute('data-opt'), 10)); return; }
    var act = e.target.closest && e.target.closest('[data-act]');
    if (!act || !ROOT.contains(act) || act.disabled) return;
    switch (act.getAttribute('data-act')) {
      case 'validate': validate(); break;
      case 'next': go(1); break;
      case 'prev': go(-1); break;
      case 'finish': finish(false); break;
      case 'restart': restart(); break;
      case 'errors': startReview(); break;
      case 'rnext': if (ST.review.pos < ST.review.list.length - 1) { ST.review.pos++; render(); scrollTop(); } break;
      case 'rprev': if (ST.review.pos > 0) { ST.review.pos--; render(); scrollTop(); } break;
      case 'rend': ST.phase = 'final'; ST.review = null; render(); scrollTop(); break;
      case 'quit': quit(); break;
    }
  }

  function onKey(e) {
    if (!ST || ST.phase !== 'quiz' || e.ctrlKey || e.metaKey || e.altKey) return;
    var tg = e.target && e.target.tagName;
    if (tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT') return;
    var k = (e.key || '').toLowerCase();
    var it = ST.items[ST.idx];
    var idx = -1;
    if (/^[a-j]$/.test(k)) idx = LETTERS.toLowerCase().indexOf(k);
    else if (/^[1-9]$/.test(k)) idx = parseInt(k, 10) - 1;
    if (idx >= 0 && idx < it.options.length) { e.preventDefault(); select(idx); }
  }

  /* ---------------------------------------------------------- démarrage/arrêt */
  function teardown(callClose) {
    if (!ST) return;
    stopTimer();
    clearTimeout(saveT);
    var cb = ST.cb;
    document.removeEventListener('keydown', onKey);
    if (ROOT) { ROOT.removeEventListener('click', onClick); ROOT.remove(); }
    ROOT = null; ST = null;
    var t = document.getElementById('qpToast'); if (t) t.remove();
    if (callClose) {
      document.body.style.overflow = 'auto';
      try { if (cb && typeof cb.onClose === 'function') cb.onClose(); } catch (e) {}
    }
  }

  function start(opts) {
    opts = opts || {};
    var quiz = opts.quiz;
    var items = adaptAll(quiz);
    if (!items) return false;
    if (ST) teardown(false);

    var mode = opts.mode === 'exam' ? 'exam' : 'training';
    var limit = mode === 'exam' ? Math.max(0, Math.floor(Number(opts.timeLimitSeconds) || 0)) : 0;
    var rs = opts.resume && typeof opts.resume === 'object' ? opts.resume : null;

    ST = {
      cfg: { quiz: quiz, mode: mode, timeLimitSeconds: limit, onFinish: opts.onFinish, onSave: opts.onSave, onClear: opts.onClear, onClose: opts.onClose },
      cb: { onFinish: opts.onFinish, onSave: opts.onSave, onClear: opts.onClear, onClose: opts.onClose },
      quizId: quiz.id || null, title: quiz.title || 'Quiz',
      rawQuestions: quiz.questions, items: items, mode: mode,
      answers: new Array(items.length).fill(null),
      done: new Array(items.length).fill(false),
      idx: 0, phase: 'quiz', review: null, finishing: false, saveState: 'pending',
      timeLeft: limit, timerId: null
    };

    if (rs) {   // reprise d'un quiz sauvegardé
      if (Array.isArray(rs.answers)) rs.answers.forEach(function (a, i) {
        if (i < items.length && Array.isArray(a)) ST.answers[i] = a.filter(function (v) { return isInt(v) && v >= 0 && v < items[i].options.length; });
      });
      if (Array.isArray(rs.locked) && mode === 'training') rs.locked.forEach(function (d, i) { if (i < items.length) ST.done[i] = !!d && hasAnswer(i); });
      if (isInt(rs.currentIndex) && rs.currentIndex >= 0 && rs.currentIndex < items.length) ST.idx = rs.currentIndex;
      if (mode === 'exam' && isInt(rs.timeLeft) && rs.timeLeft > 0) ST.timeLeft = rs.timeLeft;
    }

    ROOT = buildRoot();
    document.body.style.overflow = 'hidden';
    render();
    startTimer();
    return true;
  }

  window.QuizPlayer = {
    version: VERSION,
    canPlay: canPlay,
    start: start,
    close: close,
    isActive: function () { return !!ST; },
    _internal: { adapt: adapt, adaptAll: adaptAll, sameSet: sameSet, isTfOptions: isTfOptions }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.QuizPlayer;
})();
