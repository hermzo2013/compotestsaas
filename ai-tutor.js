/* =====================================================================
   ai-tutor.js — MODULE 1 : assistant IA « cours uniquement » (client)
   Chargé en defer depuis index.html. Aucune clé IA ici : tout passe par le serveur (/api/tutor/ask, /api/admin/kb/*).

   1) Communauté : bouton « 🤖 Poser une question à l'assistant » + fenêtre de discussion (réponse + sources).
   2) Admin     : onglet « 📚 Cours IA » → envoi de PDF/TXT (texte extrait dans le navigateur), liste/suppression
                  des documents, liste des questions restées sans réponse.
   Tout le DOM est injecté par ce fichier : index.html ne grossit pas.
   ===================================================================== */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  var PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  var PART_CHARS = 40000;            // le texte est envoyé par parties (≤ 80 000 caractères côté serveur)

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function apiBase() { try { return typeof API_BASE !== 'undefined' ? API_BASE : ''; } catch (e) { return ''; } }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  }
  async function api(path, opts) {
    opts = opts || {};
    var s = await supabaseClient.auth.getSession();
    var token = s && s.data && s.data.session && s.data.session.access_token;
    if (!token) throw new Error('Session expirée. Reconnecte-toi.');
    var headers = { 'Authorization': 'Bearer ' + token };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    var res = await fetch(apiBase() + path, { method: opts.method || 'GET', headers: headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || ('Erreur ' + res.status));
    return data;
  }

  /* ---------------- Styles (thème clair/sombre via les variables existantes) ---------------- */
  function injectStyles() {
    if ($('rvTutorStyle')) return;
    var st = document.createElement('style'); st.id = 'rvTutorStyle';
    st.textContent =
      '.rv-tutor-bar{padding:8px 12px;border-bottom:1px solid var(--line,#E5E7EB);background:var(--rv-card,#fff)}' +
      '.rv-tutor-open{width:100%;min-height:44px;border-radius:12px;border:1px solid #059669;background:rgba(5,150,105,.10);color:var(--rv-ink,#111);font-weight:700;font-size:14px;cursor:pointer}' +
      'html.dark .rv-tutor-open{background:rgba(52,211,153,.14);border-color:#34D399;color:#F1F5F9}' +
      '.rv-tutor-ov{position:fixed;inset:0;z-index:100002;background:rgba(15,23,42,.6);display:flex;align-items:flex-end;justify-content:center}' +
      '.rv-tutor-box{width:min(640px,100%);height:min(88vh,720px);display:flex;flex-direction:column;background:var(--rv-card,#fff);color:var(--rv-ink,#111);border-radius:18px 18px 0 0;box-shadow:0 -8px 40px rgba(0,0,0,.35)}' +
      '@media(min-width:700px){.rv-tutor-ov{align-items:center}.rv-tutor-box{border-radius:18px}}' +
      '.rv-tutor-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--line,#E5E7EB)}' +
      '.rv-tutor-head h3{margin:0;flex:1;font-size:16px}' +
      '.rv-tutor-x{min-width:44px;min-height:44px;border:0;background:transparent;color:inherit;font-size:18px;cursor:pointer}' +
      '.rv-tutor-msgs{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px}' +
      '.rv-tutor-m{max-width:88%;padding:10px 12px;border-radius:14px;white-space:pre-wrap;word-wrap:break-word;font-size:14px;line-height:1.45}' +
      '.rv-tutor-m.u{align-self:flex-end;background:#059669;color:#fff}' +
      '.rv-tutor-m.a{align-self:flex-start;background:rgba(128,128,128,.14)}' +
      '.rv-tutor-m.refused{border:1px solid #F59E0B}' +
      '.rv-tutor-m.web{border:1px solid #2563EB}' +
      '.rv-tutor-badge-web{display:inline-block;margin-bottom:8px;padding:3px 10px;border-radius:999px;background:#DBEAFE;color:#1E3A8A;font-size:12px;font-weight:800}' +
      'html.dark .rv-tutor-badge-web{background:rgba(96,165,250,.22);color:#BFDBFE}' +
      '.rv-tutor-src.web a{word-break:break-all}' +
      '.rv-kb-web{display:flex;gap:8px;align-items:flex-start;margin:10px 0;padding:10px;border:1px solid var(--line,#CBD5E1);border-radius:10px;cursor:pointer}' +
      '.rv-tutor-note{margin-top:8px;font-size:12px;color:var(--rv-sub,#6B7280)}' +
      '.rv-tutor-refresh{margin-left:6px;min-height:32px;padding:2px 10px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;font-size:12px;cursor:pointer}' +
      '.rv-tutor-m.thinking{font-style:italic;animation:rvTutorPulse 1.2s ease-in-out infinite}' +
      '@keyframes rvTutorPulse{0%,100%{opacity:.45}50%{opacity:1}}' +
      '.rv-tutor-src{margin-top:8px;padding-top:6px;border-top:1px solid rgba(128,128,128,.35);font-size:12px;color:var(--rv-sub,#6B7280);white-space:normal}' +
      '.rv-tutor-src a{color:inherit;text-decoration:underline}' +
      '.rv-tutor-form{display:flex;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--line,#E5E7EB)}' +
      '.rv-tutor-form textarea{flex:1;min-height:44px;max-height:120px;resize:none;border-radius:12px;padding:10px;border:1px solid var(--line,#CBD5E1);background:transparent;color:inherit;font:inherit}' +
      '.rv-tutor-form button{min-width:56px;border:0;border-radius:12px;background:#059669;color:#fff;font-weight:800;cursor:pointer}' +
      '.rv-tutor-form button:disabled{opacity:.5}' +
      '.rv-kb h4{margin:18px 0 8px}' +
      '.rv-kb input[type=text],.rv-kb input[type=url]{width:100%;margin:4px 0 8px;padding:10px;border-radius:8px;border:1px solid var(--line,#CBD5E1);background:transparent;color:inherit}' +
      '.rv-kb-row{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid rgba(128,128,128,.25)}' +
      '.rv-kb-row .t{flex:1;min-width:0;word-wrap:break-word}' +
      '.rv-kb-row small{display:block;color:var(--muted,#6B7280)}' +
      '.rv-kb-msg{margin-top:8px;font-size:13px}';
    document.head.appendChild(st);
  }

  /* ====================== 1) COMMUNAUTÉ ====================== */
  var HISTORY_MAX = 3;                       // derniers échanges gardés en mémoire et renvoyés avec chaque question
  var chat = { busy: false, history: [] };   // history : [{ q: question de l'étudiant, a: réponse de l'assistant }]
  var PHASE = { thinking: 'L\u2019assistant réfléchit...', searching: 'Recherche dans les cours...', writing: 'L\u2019assistant écrit...', searching_web: 'Pas dans les cours : recherche sur le web...' };
  var ASK_TIMEOUT_MS = 70000;                // au-delà, message clair au lieu d'une attente sans fin

  /* Mémorise un échange réussi. On ignore les refus et les politesses : ils n'apprennent rien sur le sujet en cours
     (un « Je ne trouve pas… » comme contexte ferait croire au serveur que le sujet est inconnu). Mémoire = cette fenêtre de chat seulement. */
  function rememberExchange(q, r) {
    if (!r || r.refused || r.mode === 'conversation' || !r.answer) return;
    var last = chat.history[chat.history.length - 1];
    if (last && last.q === q) last.a = r.answer;            // même question reposée / rafraîchie : on remplace, on n'empile pas
    else chat.history.push({ q: q, a: r.answer });
    while (chat.history.length > HISTORY_MAX) chat.history.shift();
  }

  /* ====== OPTIMISATION 2 — Cache local des 20 dernières réponses (localStorage) ======
     Une question « identique ou très similaire » = mêmes mots-clés (similarité de Jaccard ≥ 0,85 sur les radicaux, accents/casse/mots vides ignorés).
     Une question de SUIVI (« Et les risques ? ») dépend de la conversation : sa clé inclut le sujet de la dernière question, sinon « Et les risques ? »
     renverrait la réponse sur un tout autre sujet.
     On ne met JAMAIS en cache : les refus (le cours peut être ajouté ensuite), les politesses. Durée de vie : 24 h. Bouton « Rafraîchir la réponse » pour forcer. */
  var CACHE_KEY = 'revisio_tutor_cache_v1', CACHE_MAX = 20, CACHE_TTL_MS = 24 * 3600 * 1000, SIM_MIN = 0.85;
  var WEB_TTL_MS = 2 * 3600 * 1000;          // une réponse WEB périme vite : l'admin peut ajouter le cours entre-temps (les cours reprennent alors la priorité)
  function ttlOf(e) { return e && e.o === 'web' ? WEB_TTL_MS : CACHE_TTL_MS; }
  var STOPWORDS = {}; ('alors aussi avec cela cette ceci chez comme dans donc elle elles entre est etre fait faire leur leurs mais meme nous pour pourquoi quel quelle quelles quels quoi sans sont sous sur tout tous tres une des les qui que quand comment dont ainsi peut peuvent plus moins vers explique expliquer expliquez dis moi donne donner definis definir definition parle parler cours sujet question reponse repondre veux voudrais peux pouvez savoir sais connais ils ces mon ton ses mes tes notre votre vos nos par aux du de la le un en et ou au se sa si ne pas non oui bien')
    .split(' ').forEach(function (w) { STOPWORDS[w] = 1; });
  var FOLLOW_REF = /\b(?:il|elle|ils|elles|ca|cela|ceci|celui|celle|ceux|celles|son|sa|ses|leur|leurs|cette|cet|ces|dernier|derniere|meme|precedent|precedente|ensuite|plus de details|davantage|detaille|developpe|exemple|exemples|resume)\b/;
  var DEFINE = /^(?:qu est ce (?:que|qu)|c est quoi|que signifie|que veut dire|definis|definition|explique(?:z)? moi)(?: |$)/;

  function normTxt(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019'`\u00B4]/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function keyStems(q) {
    var out = [];
    normTxt(q).split(' ').forEach(function (t) {
      if (!t) return;
      if (!/^\d+$/.test(t)) { if (t.length < 3 || STOPWORDS[t]) return; t = t.replace(/[sx]$/, '').slice(0, 7); }
      if (out.indexOf(t) < 0) out.push(t);
    });
    return out.sort();
  }
  /* Contexte de la clé : vide pour une question qui porte son sujet, sinon les mots-clés de la dernière question de l'historique */
  function ctxOf(q, hist) {
    if (!hist || !hist.length) return '';
    var n = normTxt(q), st = keyStems(q);
    var dependent = FOLLOW_REF.test(n) || (st.length <= 1 && !DEFINE.test(n));
    return dependent ? keyStems(hist[hist.length - 1].q).join(',') : '';
  }
  function cacheLoad() { try { var a = JSON.parse(window.localStorage.getItem(CACHE_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function cacheSave(list) { try { window.localStorage.setItem(CACHE_KEY, JSON.stringify(list)); } catch (e) { /* stockage plein ou bloqué : on s'en passe */ } }
  function jaccard(a, b) {
    var inter = a.filter(function (x) { return b.indexOf(x) >= 0; }).length, union = a.length + b.length - inter;
    return union ? inter / union : 0;
  }
  function cacheLookup(q, hist) {
    var st = keyStems(q); if (!st.length) return null;
    var ctx = ctxOf(q, hist), now = Date.now();
    var list = cacheLoad();
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || now - e.t > ttlOf(e) || e.c !== ctx || !Array.isArray(e.s)) continue;
      if (jaccard(st, e.s) >= SIM_MIN) return e;
    }
    return null;
  }
  function cacheStore(q, hist, r) {
    if (!r || r.refused || r.mode === 'conversation' || !r.answer) return;
    var st = keyStems(q); if (!st.length) return;
    var ctx = ctxOf(q, hist), now = Date.now();
    var list = cacheLoad().filter(function (e) { return e && now - e.t <= ttlOf(e) && !(e.c === ctx && jaccard(st, e.s || []) >= SIM_MIN); });
    list.unshift({ s: st, c: ctx, q: q, a: r.answer, src: r.sources || [], o: r.origin === 'web' ? 'web' : 'course', w: r.origin === 'web' ? (r.web_sources || []) : [], t: now });
    cacheSave(list.slice(0, CACHE_MAX));
  }

  function addMsg(kind, text, extra) {
    var list = $('rvTutorMsgs'); if (!list) return null;
    var m = document.createElement('div'); m.className = 'rv-tutor-m ' + kind + (extra && extra.refused ? ' refused' : '') + (extra && extra.thinking ? ' thinking' : '') + (extra && extra.isWeb ? ' web' : '');
    if (extra && extra.thinking) m.setAttribute('role', 'status');
    if (extra && extra.isWeb) {                             // réponse issue d'internet : badge bien visible AVANT le texte
      var badge = document.createElement('div'); badge.className = 'rv-tutor-badge-web'; badge.textContent = '🌐 Source externe (hors cours)';
      m.appendChild(badge); m.appendChild(document.createTextNode(text));
    } else m.textContent = text;                            // textContent : jamais de HTML injecté
    if (extra && extra.sources && extra.sources.length) {
      var s = document.createElement('div'); s.className = 'rv-tutor-src';
      s.appendChild(document.createTextNode('📚 Source' + (extra.sources.length > 1 ? 's' : '') + ' : '));
      extra.sources.forEach(function (src, i) {
        if (i) s.appendChild(document.createTextNode(' · '));
        var label = '[' + src.n + '] ' + src.title;
        if (src.source_url && /^https?:\/\//i.test(src.source_url)) {
          var a = document.createElement('a'); a.href = src.source_url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = label; s.appendChild(a);
        } else s.appendChild(document.createTextNode(label));
      });
      m.appendChild(s);
    }
    if (extra && extra.isWeb) {                             // liens des sources web (fournis par la recherche Google, pour que l'étudiant puisse vérifier)
      var w = document.createElement('div'); w.className = 'rv-tutor-src web';
      var links = (extra.web || []).filter(function (x) { return x && /^https:\/\//i.test(x.url || ''); });
      if (links.length) {
        w.appendChild(document.createTextNode('🌐 Source' + (links.length > 1 ? 's' : '') + ' web : '));
        links.forEach(function (x, i) {
          if (i) w.appendChild(document.createTextNode(' · '));
          var a = document.createElement('a'); a.href = x.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = '[' + (i + 1) + '] ' + (x.title || 'source'); w.appendChild(a);
        });
      }
      var wn = document.createElement('div'); wn.className = 'rv-tutor-note'; wn.textContent = '⚠️ Cette réponse ne vient pas des cours officiels : vérifie les sources avant de t\u2019y fier.';
      w.appendChild(wn); m.appendChild(w);
    }
    if (extra && extra.cached) {                            // réponse servie depuis l'appareil : on le dit, et on permet de forcer une nouvelle recherche
      var n = document.createElement('div'); n.className = 'rv-tutor-note';
      n.appendChild(document.createTextNode('⚡ Réponse enregistrée sur cet appareil '));
      var rb = document.createElement('button'); rb.type = 'button'; rb.className = 'rv-tutor-refresh'; rb.textContent = '🔄 Rafraîchir la réponse';
      rb.addEventListener('click', function () { refreshAnswer(m, extra.cached.q, extra.cached.hist); });
      n.appendChild(rb); m.appendChild(n);
    }
    list.appendChild(m); list.scrollTop = list.scrollHeight;
    return m;
  }

  function closeChat() { chat.history = []; var o = $('rvTutorOv'); if (o) o.remove(); document.removeEventListener('keydown', onEsc); }
  function onEsc(e) { if (e.key === 'Escape') closeChat(); }

  /* ====== Appel serveur en FLUX : le serveur envoie la vraie phase en cours (réfléchit → recherche → écrit) puis la réponse ======
     Le texte de la réponse n'est pas envoyé mot à mot (le moteur IA multi-fournisseurs répond en un bloc) : on affiche l'état réel, pas une animation factice.
     Compatible navigateur et APK ; si le serveur ou la WebView ne gère pas le flux, repli automatique sur le JSON classique. */
  async function askServer(q, hist, refresh, onPhase) {
    var s = await supabaseClient.auth.getSession();
    var token = s && s.data && s.data.session && s.data.session.access_token;
    if (!token) throw new Error('Session expirée. Reconnecte-toi.');
    var ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ac ? setTimeout(function () { ac.abort(); }, ASK_TIMEOUT_MS) : null;
    try {
      var res = await fetch(apiBase() + '/api/tutor/ask', {
        method: 'POST', signal: ac ? ac.signal : undefined,
        headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json', 'Accept': 'application/x-ndjson, application/json' },
        body: JSON.stringify({ question: q, history: hist, refresh: !!refresh })
      });
      if (!/ndjson/i.test(res.headers.get('content-type') || '')) {
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error(data.error || ('Erreur ' + res.status));
        return data;
      }
      return await readStream(res, onPhase);
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('L\u2019assistant met trop de temps à répondre. Réessaie dans un instant.');
      throw e;
    } finally { if (timer) clearTimeout(timer); }
  }
  async function readStream(res, onPhase) {
    var final = null, buffer = '';
    function handle(line) {
      line = line.trim(); if (!line) return;
      var ev; try { ev = JSON.parse(line); } catch (e) { return; }
      if (ev.event === 'status') { if (onPhase) onPhase(ev.phase); }
      else if (ev.event === 'done') final = ev;
      else if (ev.event === 'error') throw new Error(ev.error || 'Erreur');
    }
    if (res.body && res.body.getReader && typeof TextDecoder !== 'undefined') {
      var reader = res.body.getReader(), dec = new TextDecoder();
      for (;;) {
        var c = await reader.read(); if (c.done) break;
        buffer += dec.decode(c.value, { stream: true });
        var idx; while ((idx = buffer.indexOf('\n')) >= 0) { handle(buffer.slice(0, idx)); buffer = buffer.slice(idx + 1); }
      }
      handle(buffer);
    } else (await res.text()).split('\n').forEach(handle);
    if (!final) throw new Error('Réponse incomplète du serveur. Réessaie.');
    return final;
  }

  function renderAnswer(q, hist, r, cached) {
    return addMsg('a', r.answer, { sources: r.sources, refused: r.refused, isWeb: r.origin === 'web', web: r.web_sources || [], cached: cached ? { q: q, hist: hist } : null });
  }

  async function ask(q, opt) {
    opt = opt || {};
    var hist = opt.history || chat.history.slice(-HISTORY_MAX);          // historique AVANT l'échange en cours
    if (!opt.refresh) {
      var hit = cacheLookup(q, hist);
      if (hit) { rememberExchange(q, { answer: hit.a, refused: false, mode: 'cache' }); renderAnswer(q, hist, { answer: hit.a, sources: hit.src, refused: false, origin: hit.o, web_sources: hit.w }, true); return; }   // instantané : aucun appel serveur
    }
    var wait = addMsg('a', PHASE.thinking, { thinking: true });
    try {
      var r = await askServer(q, hist, !!opt.refresh, function (ph) { if (wait && PHASE[ph]) wait.textContent = PHASE[ph]; });
      if (wait) wait.remove();
      cacheStore(q, hist, r); rememberExchange(q, r);
      renderAnswer(q, hist, r, false);
    } catch (e) {
      if (wait) wait.remove();
      addMsg('a', '⚠️ ' + (e.message || 'Erreur'));
    }
  }

  async function refreshAnswer(node, q, hist) {
    if (chat.busy) return;
    chat.busy = true; var btn = $('rvTutorSend'); if (btn) btn.disabled = true;
    if (node && node.remove) node.remove();
    try { await ask(q, { refresh: true, history: hist }); }
    finally { chat.busy = false; if (btn) btn.disabled = false; }
  }

  async function send() {
    var input = $('rvTutorInput'), btn = $('rvTutorSend');
    if (!input || chat.busy) return;
    var q = input.value.trim(); if (q.length < 3) return;
    chat.busy = true; btn.disabled = true; input.value = '';
    addMsg('u', q);
    try { await ask(q); } finally { chat.busy = false; btn.disabled = false; input.focus(); }
  }

  /* ====== OPTIMISATION 6 (côté interface) : à l'ouverture de l'assistant, on « réveille » le serveur Render en avance ======
     Pendant que l'étudiant tape sa question, /api/health sort le serveur de veille (sans ça, le 1er message attend 30–60 s). Au plus 1 fois / 5 min. */
  var lastWarm = 0;
  function warmUp() {
    if (Date.now() - lastWarm < 5 * 60 * 1000) return;
    lastWarm = Date.now();
    try { fetch(apiBase() + '/api/health', { cache: 'no-store' }).catch(function () {}); } catch (e) { /* ignoré */ }
  }

  function openChat() {
    if ($('rvTutorOv')) return;
    injectStyles();
    warmUp();
    var o = document.createElement('div'); o.id = 'rvTutorOv'; o.className = 'rv-tutor-ov'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'Assistant pédagogique');
    o.innerHTML =
      '<div class="rv-tutor-box">' +
        '<div class="rv-tutor-head"><h3>🤖 Assistant pédagogique</h3><button type="button" class="rv-tutor-x" aria-label="Fermer">✖</button></div>' +
        '<div id="rvTutorMsgs" class="rv-tutor-msgs" aria-live="polite"></div>' +
        '<div class="rv-tutor-form"><textarea id="rvTutorInput" rows="1" maxlength="1000" placeholder="Pose ta question sur un cours…"></textarea><button type="button" id="rvTutorSend">Envoyer</button></div>' +
      '</div>';
    document.body.appendChild(o);
    o.addEventListener('click', function (e) { if (e.target === o || e.target.closest('.rv-tutor-x')) closeChat(); });
    $('rvTutorSend').addEventListener('click', send);
    $('rvTutorInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(hover:hover) and (pointer:fine)').matches) { e.preventDefault(); send(); }
    });
    document.addEventListener('keydown', onEsc);
    addMsg('a', 'Bonjour ! Je réponds uniquement à partir des cours publiés sur Révisio. Si l\u2019information n\u2019y est pas, je te le dirai.');
    $('rvTutorInput').focus();
  }

  function injectCommunityButton() {
    var page = $('communityPopup');
    if (!page || $('aiTutorBtn')) return;
    injectStyles();
    var bar = document.createElement('div'); bar.className = 'rv-tutor-bar';
    bar.innerHTML = '<button type="button" id="aiTutorBtn" class="rv-tutor-open">🤖 Poser une question à l\u2019assistant</button>';
    var head = page.querySelector('.cp-header');
    if (head && head.parentNode) head.parentNode.insertBefore(bar, head.nextSibling); else page.insertBefore(bar, page.firstChild);
    $('aiTutorBtn').addEventListener('click', openChat);
  }

  /* ====================== 2) ADMIN : base de cours ====================== */
  var pdfPromise = null;
  function loadPdfJs() {
    if (window.pdfjsLib) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; return Promise.resolve(window.pdfjsLib); }
    if (pdfPromise) return pdfPromise;
    pdfPromise = new Promise(function (ok, ko) {
      var s = document.createElement('script'); s.src = PDFJS;
      s.onload = function () { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; ok(window.pdfjsLib); };
      s.onerror = function () { pdfPromise = null; ko(new Error('Impossible de charger pdf.js (connexion ?)')); };
      document.head.appendChild(s);
    });
    return pdfPromise;
  }
  /* Reconstruit le texte d'une page en gardant la STRUCTURE dont le découpage a besoin :
     - saut de ligne quand l'ordonnée change ;
     - ligne vide (= nouveau paragraphe) quand l'interligne dépasse 1,6× l'interligne habituel ;
     - 3 espaces quand deux morceaux d'une même ligne sont très éloignés (colonnes d'un tableau). */
  function pageToText(items) {
    var lines = [], cur = null, prevEnd = 0;
    items.forEach(function (it) {
      if (!it.str || !it.str.trim()) return;
      var y = it.transform ? it.transform[5] : 0, x = it.transform ? it.transform[4] : 0, h = it.height || 10;
      if (!cur || Math.abs(y - cur.y) > Math.max(2, h * 0.3)) { cur = { y: y, t: '' }; lines.push(cur); prevEnd = x; }
      var gap = x - prevEnd;
      cur.t += (cur.t ? (gap > h * 1.5 ? '   ' : (/\s$/.test(cur.t) || /^\s/.test(it.str) ? '' : ' ')) : '') + it.str;
      prevEnd = x + (it.width || 0);
    });
    var gaps = [];
    for (var i = 1; i < lines.length; i++) gaps.push(Math.abs(lines[i - 1].y - lines[i].y));
    var sorted = gaps.slice().sort(function (a, b) { return a - b; }), median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
    return lines.map(function (l, i) { return (i && median && gaps[i - 1] > median * 1.6 ? '\n' : '') + (i ? '\n' : '') + l.t.replace(/[ \t]+$/, ''); }).join('');
  }
  async function extractText(file, onProgress) {
    var name = (file.name || '').toLowerCase();
    if (/\.(txt|md)$/.test(name) || file.type === 'text/plain') return await file.text();
    if (/\.pdf$/.test(name) || file.type === 'application/pdf') {
      var lib = await loadPdfJs();
      var pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
      var out = [];
      for (var p = 1; p <= pdf.numPages; p++) {
        var page = await pdf.getPage(p), content = await page.getTextContent();
        out.push(pageToText(content.items));
        if (onProgress) onProgress(p, pdf.numPages);
      }
      return out.join('\n\n');
    }
    throw new Error('Format non pris en charge (PDF ou TXT uniquement).');
  }
  function splitParts(text) {
    var parts = [], i = 0;
    while (i < text.length) {
      var end = Math.min(i + PART_CHARS, text.length);
      if (end < text.length) { var cut = text.lastIndexOf('\n\n', end); if (cut <= i + PART_CHARS * 0.5) cut = text.lastIndexOf('\n', end); if (cut > i + PART_CHARS * 0.5) end = cut; }
      parts.push(text.slice(i, end)); i = end;
    }
    return parts;
  }
  function fmtDate(iso) { try { return new Date(iso).toLocaleDateString('fr-FR'); } catch (e) { return ''; } }

  function buildAdminTab() {
    var tabs = document.querySelector('#adminModal .admin-tabs');
    var ref = $('atab-ai');
    if (!tabs || !ref || $('atab-kb')) return;
    injectStyles();
    var btn = document.createElement('button');
    btn.className = 'admin-tab-btn'; btn.type = 'button'; btn.setAttribute('data-atab', 'kb'); btn.textContent = '📚 Cours IA';
    tabs.appendChild(btn);
    var sec = document.createElement('div'); sec.id = 'atab-kb'; sec.className = 'atab-content hide rv-kb';
    sec.innerHTML =
      '<h3 style="margin:0">📚 Base de cours de l\u2019assistant</h3>' +
      '<p style="font-size:13px;color:var(--muted)">L\u2019assistant ne répond qu\u2019à partir de ces documents. Envoie un PDF (avec texte sélectionnable) ou un fichier TXT.</p>' +
      '<label class="rv-kb-web"><input type="checkbox" id="kbWeb" checked> <span>🌐 <b>Recherche web de secours</b> : quand les cours n\u2019ont pas la réponse, l\u2019assistant cherche sur Google et l\u2019indique comme « Source externe ».</span></label><div id="kbWebMsg" class="rv-kb-msg" role="status"></div>' +
      '<label>Titre du cours<input type="text" id="kbTitle" maxlength="200" placeholder="Ex. Anatomie — Le cœur"></label>' +
      '<label>Lien du document d\u2019origine (facultatif)<input type="url" id="kbUrl" maxlength="500" placeholder="https://…"></label>' +
      '<input type="file" id="kbFile" accept=".pdf,.txt,.md,application/pdf,text/plain"> ' +
      '<button type="button" id="kbAdd">➕ Ajouter à la base</button>' +
      '<div id="kbMsg" class="rv-kb-msg" role="status"></div>' +
      '<h4>Documents (<span id="kbCount">0</span>)</h4><div id="kbDocs"></div>' +
      '<h4>❓ Questions sans réponse (<span id="kbUqCount">0</span>)</h4>' +
      '<p style="font-size:12px;color:var(--muted);margin:0 0 6px">Cours manquants : ajoute le document, puis marque la question comme traitée.</p><div id="kbUq"></div>';
    ref.parentNode.insertBefore(sec, ref.nextSibling);

    btn.addEventListener('click', function () {      // même logique que les autres onglets admin d'index.html
      document.querySelectorAll('.admin-tab-btn').forEach(function (b) { b.classList.remove('active'); });
      document.querySelectorAll('.atab-content').forEach(function (c) { c.classList.add('hide'); });
      btn.classList.add('active'); sec.classList.remove('hide');
      refreshKb();
    });
    $('kbAdd').addEventListener('click', addDocument);
    sec.addEventListener('click', onKbClick);
    sec.addEventListener('change', onKbChange);
  }

  function kbMsg(t, bad) { var m = $('kbMsg'); if (m) { m.textContent = t; m.style.color = bad ? 'var(--red,#DC2626)' : 'inherit'; } }

  async function addDocument() {
    var file = $('kbFile').files[0], title = $('kbTitle').value.trim(), url = $('kbUrl').value.trim(), btn = $('kbAdd');
    if (!file) return kbMsg('Choisis un fichier PDF ou TXT.', true);
    if (!title) title = file.name.replace(/\.[^.]+$/, '');
    if (url && !/^https?:\/\/\S+$/i.test(url)) return kbMsg('Le lien doit commencer par http(s)://', true);
    btn.disabled = true;
    try {
      kbMsg('Lecture du fichier…');
      var text = (await extractText(file, function (p, n) { kbMsg('Lecture du PDF : page ' + p + '/' + n + '…'); })).replace(/\u0000/g, '').trim();
      if (text.length < 20) throw new Error('Aucun texte trouvé (PDF scanné ? il faut un PDF avec texte sélectionnable).');
      var parts = splitParts(text), docId = uuid(), chunks = 0, embedded = 0, avg = 0;
      for (var i = 0; i < parts.length; i++) {
        kbMsg('Indexation… partie ' + (i + 1) + '/' + parts.length);
        var r = await api('/api/admin/kb/ingest', { method: 'POST', body: { doc_id: docId, title: title, text: parts[i], source_url: url || null } });
        chunks += r.chunks; embedded += r.embedded; avg = r.stats ? r.stats.avgChars : avg;
      }
      kbMsg('✅ « ' + title + ' » ajouté : ' + chunks + ' blocs (≈ ' + avg + ' caractères en moyenne)' + (embedded < chunks ? ' (recherche par mots-clés : embeddings indisponibles)' : '') + '.');
      $('kbFile').value = ''; $('kbTitle').value = ''; $('kbUrl').value = '';
      refreshKb();
    } catch (e) { kbMsg('⚠️ ' + e.message, true); }
    finally { btn.disabled = false; }
  }

  async function refreshKb() {
    loadWebSetting();
    try {
      var d = await api('/api/admin/kb/docs'), docs = d.docs || [];
      $('kbCount').textContent = docs.length;
      $('kbDocs').innerHTML = docs.length ? docs.map(function (x) {
        return '<div class="rv-kb-row"><div class="t"><b>' + esc(x.title) + '</b><small>' + x.chunks + ' passages · ' + esc(fmtDate(x.created_at)) + '</small></div>' +
          '<button type="button" class="ghost" data-kb-del="' + esc(x.doc_id) + '" aria-label="Supprimer ' + esc(x.title) + '">🗑️</button></div>';
      }).join('') : '<p style="color:var(--muted)">Aucun document pour l\u2019instant.</p>';
    } catch (e) { kbMsg('⚠️ ' + e.message, true); }
    try {
      var u = await api('/api/admin/kb/unanswered?status=open'), qs = u.questions || [];
      $('kbUqCount').textContent = qs.length;
      $('kbUq').innerHTML = qs.length ? qs.map(function (x) {
        return '<div class="rv-kb-row"><div class="t">' + esc(x.question) + '<small>' + esc(fmtDate(x.created_at)) + '</small></div>' +
          '<button type="button" class="ghost" data-kb-done="' + esc(x.id) + '" title="Marquer comme traitée">✅</button>' +
          '<button type="button" class="ghost" data-kb-uqdel="' + esc(x.id) + '" aria-label="Supprimer la question">🗑️</button></div>';
      }).join('') : '<p style="color:var(--muted)">Aucune question en attente.</p>';
    } catch (e) { /* la liste des documents a déjà affiché l'erreur */ }
  }

  async function loadWebSetting() {
    var cb = $('kbWeb'); if (!cb) return;
    try { var r = await api('/api/admin/kb/web-search'); cb.checked = r.enabled !== false; } catch (e) { /* on garde l'état affiché */ }
  }
  async function onKbChange(e) {
    if (!e.target || e.target.id !== 'kbWeb') return;
    var cb = e.target, msg = $('kbWebMsg'), want = cb.checked;
    try {
      await api('/api/admin/kb/web-search', { method: 'PUT', body: { enabled: want } });
      if (msg) { msg.style.color = 'inherit'; msg.textContent = want ? '✅ Recherche web de secours activée.' : '⛔ Recherche web de secours désactivée : l\u2019assistant ne répondra qu\u2019à partir des cours.'; }
    } catch (err) { cb.checked = !want; if (msg) { msg.style.color = 'var(--red,#DC2626)'; msg.textContent = '⚠️ ' + err.message; } }
  }

  async function onKbClick(e) {
    var del = e.target.closest('[data-kb-del]'), done = e.target.closest('[data-kb-done]'), uq = e.target.closest('[data-kb-uqdel]');
    try {
      if (del) { if (!window.confirm('Supprimer ce document de la base de l\u2019assistant ?')) return; await api('/api/admin/kb/docs/' + encodeURIComponent(del.getAttribute('data-kb-del')), { method: 'DELETE' }); }
      else if (done) await api('/api/admin/kb/unanswered/' + encodeURIComponent(done.getAttribute('data-kb-done')), { method: 'PATCH', body: { status: 'resolved' } });
      else if (uq) await api('/api/admin/kb/unanswered/' + encodeURIComponent(uq.getAttribute('data-kb-uqdel')), { method: 'DELETE' });
      else return;
      refreshKb();
    } catch (err) { kbMsg('⚠️ ' + err.message, true); }
  }

  /* ====================== Démarrage ====================== */
  function init() { injectCommunityButton(); buildAdminTab(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.AiTutor = { open: openChat, refreshKb: refreshKb, _chunk: splitParts, _pageToText: pageToText, _chat: chat, _remember: rememberExchange, _cache: { lookup: cacheLookup, store: cacheStore, stems: keyStems }, _askServer: askServer, _renderAnswer: renderAnswer };
})();
