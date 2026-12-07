/* =====================================================================
   first-login.js — Première connexion avec le mot de passe par défaut (123456)
   Chargé en defer depuis index.html (1 ligne). Tout le reste vit ici : index.html ne grossit pas.

   1) CONNEXION  — intercepte le formulaire pour un matricule (pas pour un e-mail : les comptes admin gardent le comportement d'origine) :
        • mot de passe 123456  → le SERVEUR crée le compte s'il n'existe pas (et autorise le matricule), puis connexion normale
        • autre mot de passe   → connexion normale ; si elle échoue, message précis (compte inexistant / mot de passe incorrect)
   2) ONBOARDING — si user_metadata.is_first_login === true (ou app_metadata.must_onboard === true, qui FAIT FOI) : modale #onboardingModal
        sans bouton de fermeture, qui bloque l'application. Validation = POST /api/auth/complete-onboarding (le serveur impose les règles :
        « 123456 interdit », 6 caractères minimum…, et change le mot de passe + les indicateurs en une seule opération).
   3) ADMIN      — badge « En attente », bouton Supprimer sur chaque compte, filtre « comptes en attente », compteur de matricules autorisés.

   Honnêteté sur la sécurité : une modale est de l'interface. Ce qui rend l'onboarding réellement obligatoire, c'est le serveur
   (server.js refuse toute l'API avec 403 ONBOARDING_REQUIRED tant que app_metadata.must_onboard vaut true).
   ===================================================================== */
(function () {
  'use strict';

  var DEFAULT_PWD = '123456';
  var MSG_WRONG = 'Mot de passe incorrect. Si c\u2019est votre première connexion, utilisez le mot de passe 123456. Sinon, vérifiez vos coordonnées.';
  var MSG_MISSING = 'Ce compte n\u2019existe pas. Utilisez le mot de passe 123456 pour créer votre compte.';
  var MSG_CLOSED = 'Ce compte n\u2019existe pas. Les inscriptions automatiques sont fermées : contacte l\u2019administration.';

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function client() { try { return typeof supabaseClient !== 'undefined' ? supabaseClient : null; } catch (e) { return null; } }
  function apiBase() { try { return typeof API_BASE !== 'undefined' ? API_BASE : ''; } catch (e) { return ''; } }

  async function post(path, body, token) {
    var headers = { 'Content-Type': 'application/json' }; if (token) headers['Authorization'] = 'Bearer ' + token;
    var res = await fetch(apiBase() + path, { method: 'POST', headers: headers, body: JSON.stringify(body) });
    var data = await res.json().catch(function () { return {}; });
    return { ok: res.ok, status: res.status, data: data };
  }
  function toast(msg, ms) {
    var old = $('flToast'); if (old) old.remove();
    var t = document.createElement('div'); t.id = 'flToast'; t.setAttribute('role', 'status'); t.textContent = msg;
    t.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:2147483600;max-width:min(92vw,420px);padding:12px 16px;border-radius:12px;background:#065F46;color:#fff;font:600 14px system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.4);text-align:center';
    document.body.appendChild(t); setTimeout(function () { if (t.parentNode) t.remove(); }, ms || 5000);
  }

  /* ====================== 1) CONNEXION ====================== */
  async function runLogin(raw, pwd) {
    var errEl = $('loginError'), btn = $('loginSubmitBtn');
    errEl.textContent = ''; btn.disabled = true; btn.textContent = 'Connexion...';
    try {
      var email = raw.toLowerCase().replace(/\s+/g, '') + '@comptest.local';          // même règle que l'inscription et que la création serveur
      var accountKnown = false;
      if (pwd === DEFAULT_PWD) {
        // Cas « 123456 » : le serveur crée le compte s'il n'existe pas (+ ajoute le matricule aux autorisés) ; s'il existe déjà, il n'y touche pas.
        var d = await post('/api/auth/default-account', { matricule: raw });
        if (!d.ok) { errEl.textContent = d.data.error || 'Connexion impossible pour l\u2019instant. Réessaie.'; return; }
        accountKnown = true;
      }
      var r = await client().auth.signInWithPassword({ email: email, password: pwd });
      if (!r.error) return;                                                           // succès : le code existant (onAuthStateChange) affiche l'application
      if (!/invalid (login )?credentials|invalid login/i.test(r.error.message || '')) { errEl.textContent = r.error.message; return; }
      // Identifiants refusés : « mauvais mot de passe » ou « compte inexistant » ?
      if (!accountKnown) {
        var st = await post('/api/auth/account-status', { matricule: raw });
        if (st.ok && st.data.exists === false) { errEl.textContent = st.data.registration_open === false ? MSG_CLOSED : MSG_MISSING; return; }
      }
      errEl.textContent = MSG_WRONG;
    } catch (err) { errEl.textContent = 'Erreur réseau : ' + err.message; }
    finally { btn.disabled = false; btn.textContent = 'Se connecter'; }
  }

  function onLoginSubmit(e) {
    var idEl = $('loginEmail'), pwEl = $('loginPassword');
    if (!idEl || !pwEl) return;
    var raw = idEl.value.trim(), pwd = pwEl.value;
    if (!raw || !pwd || raw.indexOf('@') !== -1 || !client()) return;                 // e-mail (admin), champ vide, Supabase pas prêt : on laisse le gestionnaire d'origine
    e.preventDefault(); e.stopImmediatePropagation();
    runLogin(raw, pwd);
  }

  /* ====================== 2) ONBOARDING ====================== */
  var state = { required: false, user: null };
  var FILIERES = ['IDE', 'SFM', 'TSS IM', 'TSS BM', 'TSS PGP', 'TSS HA'], NIVEAUX = ['LICENCE 1', 'LICENCE 2', 'LICENCE 3'];

  /** L'indicateur serveur (app_metadata) fait foi : l'utilisateur peut modifier le sien (user_metadata) mais pas celui-là. */
  function needs(user) {
    return !!user && ((user.app_metadata && user.app_metadata.must_onboard === true) || (user.user_metadata && user.user_metadata.is_first_login === true));
  }

  function optionsFrom(selectId, fallback) {                                          // mêmes listes que le formulaire d'inscription existant (une seule source)
    var out = [], sel = $(selectId);
    if (sel) for (var i = 0; i < sel.options.length; i++) { var o = sel.options[i]; if (o.value && !o.disabled) out.push(o.value); }
    return out.length ? out : fallback;
  }

  function injectStyles() {
    if ($('flStyle')) return;
    var st = document.createElement('style'); st.id = 'flStyle';
    st.textContent =
      '.ob-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.78);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);overflow:auto}' +
      '.ob-card{width:min(440px,100%);max-height:calc(100vh - 32px);overflow:auto;background:var(--rv-card,#fff);color:var(--rv-ink,#0F172A);border-radius:20px;padding:22px 20px;box-shadow:0 24px 64px rgba(0,0,0,.45)}' +
      '.ob-card h2{margin:0 0 6px;font-size:20px}.ob-card p{margin:0 0 14px;line-height:1.45;font-size:14px}' +
      '.ob-card label{display:block;margin:12px 0 4px;font-size:13px;font-weight:700}' +
      '.ob-card input,.ob-card select{width:100%;box-sizing:border-box;min-height:46px;padding:10px 12px;border-radius:12px;border:1px solid var(--line,#CBD5E1);background:transparent;color:inherit;font:inherit;font-size:16px}' +
      '.ob-card input[aria-invalid="true"],.ob-card select[aria-invalid="true"]{border-color:#DC2626}' +
      '.ob-pwd{display:flex;gap:8px}.ob-pwd input{flex:1}.ob-pwd button{min-width:84px;border-radius:12px;border:1px solid var(--line,#CBD5E1);background:transparent;color:inherit;font-weight:700;cursor:pointer}' +
      '.ob-hint{margin:6px 0 0 !important;font-size:12px !important;color:var(--rv-sub,#64748B)}' +
      '.ob-error{min-height:20px;margin:12px 0 0 !important;color:#DC2626;font-weight:600;font-size:13px !important}' +
      '.ob-submit{width:100%;min-height:48px;margin-top:8px;border:0;border-radius:14px;background:#047857;color:#fff;font-weight:800;font-size:16px;cursor:pointer}.ob-submit:disabled{opacity:.6;cursor:wait}' +
      '.ob-link{display:block;margin:12px auto 0;background:none;border:0;color:var(--rv-sub,#64748B);font-size:13px;text-decoration:underline;cursor:pointer}' +
      'html.dark .ob-card{background:#1E293B;color:#F1F5F9}html.dark .ob-error{color:#FCA5A5}' +
      '.badge-pending{display:inline-block;margin-left:4px;padding:1px 8px;border-radius:999px;background:#FEF3C7;color:#92400E;font-size:11px;font-weight:800;white-space:nowrap}' +
      'html.dark .badge-pending{background:rgba(251,191,36,.18);color:#FCD34D}';
    document.head.appendChild(st);
  }

  function optionHtml(list, placeholder) { return '<option value="" disabled selected>' + esc(placeholder) + '</option>' + list.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + '</option>'; }).join(''); }

  function buildModal() {
    injectStyles();
    var o = document.createElement('div');
    o.id = 'onboardingModal'; o.className = 'ob-overlay'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-labelledby', 'obTitle'); o.setAttribute('aria-describedby', 'obIntro');
    /* Pas de bouton de fermeture : voulu. */
    o.innerHTML =
      '<form class="ob-card" id="obForm" novalidate autocomplete="off">' +
        '<h2 id="obTitle">Première connexion</h2>' +
        '<p id="obIntro">Bienvenue sur Révisio ! C\u2019est ta première connexion. Complète ton profil et choisis un mot de passe sécurisé.</p>' +
        '<label for="obName">Nom et Prénom *</label><input id="obName" type="text" maxlength="80" required autocomplete="name">' +
        '<label for="obFiliere">Filière *</label><select id="obFiliere" required>' + optionHtml(optionsFrom('regFiliere', FILIERES), 'Choisir une filière') + '</select>' +
        '<label for="obNiveau">Niveau *</label><select id="obNiveau" required>' + optionHtml(optionsFrom('regNiveau', NIVEAUX), 'Choisir un niveau') + '</select>' +
        '<label for="obPwd">Nouveau mot de passe *</label>' +
        '<div class="ob-pwd"><input id="obPwd" type="password" minlength="6" maxlength="72" required autocomplete="new-password"><button type="button" id="obEye" aria-pressed="false">Afficher</button></div>' +
        '<p class="ob-hint">6 caractères minimum. Le mot de passe par défaut (123456) est interdit.</p>' +
        '<p id="obError" class="ob-error" role="alert"></p>' +
        '<button type="submit" id="obSubmit" class="ob-submit">Valider mon profil</button>' +
        '<button type="button" id="obLogout" class="ob-link">Ce n\u2019est pas moi : se déconnecter</button>' +
      '</form>';
    return o;
  }

  var inerted = [];
  function lockPage(on) {
    if (on) {
      inerted = [];
      for (var i = 0; i < document.body.children.length; i++) {
        var el = document.body.children[i];
        if (el.id === 'onboardingModal' || /^(SCRIPT|STYLE|LINK)$/.test(el.tagName) || el.hasAttribute('inert')) continue;
        el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true'); inerted.push(el);
      }
    } else { inerted.forEach(function (el) { el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); }); inerted = []; }
  }

  function setError(msg, field) {
    var e = $('obError'); if (e) e.textContent = msg || '';
    ['obName', 'obFiliere', 'obNiveau', 'obPwd'].forEach(function (id) { var el = $(id); if (el) el.setAttribute('aria-invalid', 'false'); });
    var map = { full_name: 'obName', filiere: 'obFiliere', niveau: 'obNiveau', new_password: 'obPwd' };
    var f = field && $(map[field]); if (f) { f.setAttribute('aria-invalid', 'true'); f.focus(); }
  }

  /** Mêmes règles que le serveur (qui, lui, a le dernier mot) : retour immédiat à l'étudiant sans aller-retour réseau. */
  function validateLocal(v) {
    if (v.full_name.replace(/\s+/g, ' ').trim().length < 2) return ['Indique ton nom et prénom.', 'full_name'];
    if (!v.filiere) return ['Choisis ta filière.', 'filiere'];
    if (!v.niveau) return ['Choisis ton niveau.', 'niveau'];
    if (v.new_password.length < 6) return ['Le mot de passe doit contenir au moins 6 caractères.', 'new_password'];
    if (v.new_password === DEFAULT_PWD) return ['Tu ne peux pas garder le mot de passe par défaut (123456). Choisis-en un autre.', 'new_password'];
    return null;
  }

  async function submitOnboarding(ev) {
    ev.preventDefault();
    var btn = $('obSubmit'), c = client();
    var v = { full_name: $('obName').value, filiere: $('obFiliere').value, niveau: $('obNiveau').value, new_password: $('obPwd').value };
    var bad = validateLocal(v); if (bad) return setError(bad[0], bad[1]);
    setError('');
    btn.disabled = true; btn.textContent = 'Validation...';
    try {
      var s = await c.auth.getSession(), token = s && s.data && s.data.session && s.data.session.access_token;
      if (!token) throw new Error('Session expirée. Reconnecte-toi.');
      var r = await post('/api/auth/complete-onboarding', v, token);
      if (!r.ok && r.status !== 409) { setError(r.data.error || 'Validation impossible pour l\u2019instant.', r.data.field); return; }
      // Succès (ou déjà fait ailleurs) : on récupère une session à jour ; si le renouvellement échoue, reconnexion avec le NOUVEAU mot de passe.
      var email = state.user && state.user.email, ref = await c.auth.refreshSession().catch(function () { return { error: true }; });
      if ((ref && ref.error) && email && r.ok) await c.auth.signInWithPassword({ email: email, password: v.new_password }).catch(function () {});
      state.required = false; hide();
      toast(r.ok ? '✅ Profil validé ! Bienvenue sur Révisio.' : 'Ton profil est déjà complété.');
      setTimeout(function () { window.location.reload(); }, 1100);                     // l'application relit le nom, la filière et le niveau
    } catch (err) { setError(err.message || 'Erreur réseau. Réessaie.'); }
    finally { if ($('obSubmit')) { $('obSubmit').disabled = false; $('obSubmit').textContent = 'Valider mon profil'; } }
  }

  function show(user) {
    state.required = true; state.user = user || state.user;
    if ($('onboardingModal')) return;
    var m = buildModal(); document.body.appendChild(m); lockPage(true);
    $('obForm').addEventListener('submit', submitOnboarding);
    $('obEye').addEventListener('click', function () { var p = $('obPwd'), on = p.type === 'password'; p.type = on ? 'text' : 'password'; this.textContent = on ? 'Masquer' : 'Afficher'; this.setAttribute('aria-pressed', String(on)); });
    $('obLogout').addEventListener('click', function () { var c = client(); state.required = false; hide(); (c ? c.auth.signOut() : Promise.resolve()).catch(function () {}).then(function () { window.location.reload(); }); });
    m.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return; }     // Échap ne ferme pas la modale
      if (e.key !== 'Tab') return;                                                     // le focus reste dans la modale
      var f = m.querySelectorAll('input,select,button'); if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    m.addEventListener('mousedown', function (e) { if (e.target === m) e.preventDefault(); });   // clic à côté : ne ferme rien
    setTimeout(function () { var n = $('obName'); if (n) n.focus(); }, 50);
  }
  function hide() { var m = $('onboardingModal'); if (m) m.remove(); lockPage(false); }

  /* Si la modale est retirée du DOM alors qu'elle est encore requise (ex. outils de développement), elle est remise aussitôt. */
  function guard() {
    if (typeof MutationObserver === 'undefined') return;
    new MutationObserver(function () { if (state.required && !$('onboardingModal')) { show(state.user); } }).observe(document.body, { childList: true });
  }

  async function check(session) {
    var user = session && session.user;
    if (!needs(user)) { if (state.required) { state.required = false; hide(); } return; }
    state.user = user; show(user);
    // Les métadonnées locales peuvent être périmées (profil complété sur un autre appareil) : on confirme auprès du serveur.
    try {
      var g = await client().auth.getUser();
      if (g && g.data && g.data.user && !needs(g.data.user)) { state.required = false; hide(); }
    } catch (e) { /* hors ligne : on garde la modale, c'est le choix le plus sûr */ }
  }

  /* ====================== 3) ADMIN : comptes en attente ====================== */
  var myId = null;
  function enhanceAdmin() {
    var list = $('adminUsersList'); if (!list) return;
    var rows = list.querySelectorAll('tbody tr');
    for (var i = 0; i < rows.length; i++) {
      var tr = rows[i], codeBtn = tr.querySelector('[data-edit-code]');
      if (!codeBtn || tr.querySelector('[data-del-user]')) continue;
      if (tr.querySelector('.badge-admin') || codeBtn.getAttribute('data-edit-code') === myId) continue;   // jamais de suppression d'un admin ni de soi-même
      var cell = codeBtn.parentNode, b = document.createElement('button');
      b.type = 'button'; b.className = 'btn-icon'; b.setAttribute('data-del-user', codeBtn.getAttribute('data-edit-code')); b.setAttribute('data-name', codeBtn.getAttribute('data-name') || '');
      b.title = 'Supprimer ce compte'; b.textContent = '🗑️'; b.setAttribute('aria-label', 'Supprimer ce compte');   // icons.js remplace l'emoji par l'icône SVG
      cell.appendChild(document.createTextNode(' ')); cell.appendChild(b);
    }
    var banned = $('adminUserBannedOnly');
    if (banned && !$('adminUserPendingOnly')) {
      var lab = document.createElement('label'); lab.style.cssText = 'display:flex;gap:6px;align-items:center;font-size:13px';
      lab.innerHTML = '<input type="checkbox" id="adminUserPendingOnly" style="width:auto"> Afficher seulement les comptes en attente (<span id="adminPendingCount">0</span>)';
      banned.parentNode.parentNode.insertBefore(lab, banned.parentNode.nextSibling);
      $('adminUserPendingOnly').addEventListener('change', function () { if (window.AdminExtras) window.AdminExtras.applyUserFilter(); });
    }
    var pc = $('adminPendingCount'); if (pc) pc.textContent = list.querySelectorAll('tbody tr[data-pending="1"]').length;
  }

  async function loadAuthorizedCount() {
    var c = client(); if (!c || $('adminAuthCount') === null && !$('adminUsersList')) return;
    try {
      var s = await c.auth.getSession(), t = s && s.data && s.data.session && s.data.session.access_token; if (!t) return;
      var res = await fetch(apiBase() + '/api/admin/authorized-matricules', { headers: { Authorization: 'Bearer ' + t } }), d = await res.json();
      var el = $('adminAuthCount');
      if (!el) { el = document.createElement('div'); el.id = 'adminAuthCount'; el.style.cssText = 'font-size:13px;margin:6px 0;color:var(--muted,#64748B)'; var l = $('adminUsersList'); if (l) l.parentNode.insertBefore(el, l); }
      el.textContent = res.ok ? ('📋 Matricules autorisés : ' + d.count + (d.count >= 500 ? '+' : '')) : ('⚠️ Liste des matricules autorisés illisible : ' + (d.error || res.status));
    } catch (e) { /* silencieux */ }
  }

  function initAdmin() {
    var list = $('adminUsersList'); if (!list) return;
    if (typeof MutationObserver !== 'undefined') new MutationObserver(function () { enhanceAdmin(); }).observe(list, { childList: true, subtree: true });
    list.addEventListener('click', async function (e) {
      var b = e.target.closest && e.target.closest('[data-del-user]'); if (!b) return;
      var id = b.getAttribute('data-del-user'), name = b.getAttribute('data-name') || 'ce compte';
      if (!window.confirm('Supprimer définitivement le compte « ' + name + ' » ?\n\nL\u2019utilisateur ne pourra plus se connecter. Cette action est irréversible.')) return;
      b.disabled = true;
      try {
        var s = await client().auth.getSession(), t = s.data.session.access_token;
        var res = await fetch(apiBase() + '/api/admin/users/' + encodeURIComponent(id), { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } }), d = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error(d.error || ('Erreur ' + res.status));
        var tr = b.closest('tr'); if (tr) tr.remove();
        if (window.AdminExtras) window.AdminExtras.applyUserFilter();
        enhanceAdmin(); toast('Compte supprimé.');
      } catch (err) { b.disabled = false; window.alert('Suppression impossible : ' + err.message); }
    });
    var tabBtn = document.querySelector('[data-atab="users"]'); if (tabBtn) tabBtn.addEventListener('click', function () { setTimeout(loadAuthorizedCount, 400); });
    enhanceAdmin();
  }

  /* ====================== Démarrage ====================== */
  function boot() {
    var form = $('loginForm');
    if (form) form.addEventListener('submit', onLoginSubmit, true);                    // phase de capture : passe AVANT le gestionnaire d'origine
    initAdmin(); guard();
    var tries = 0, timer = setInterval(function () {                                   // supabaseClient est créé un peu plus tard par index.html
      var c = client(); tries++;
      if (!c) { if (tries > 200) clearInterval(timer); return; }
      clearInterval(timer);
      c.auth.getSession().then(function (r) { var s = r && r.data && r.data.session; if (s) myId = s.user && s.user.id; check(s); }).catch(function () {});
      c.auth.onAuthStateChange(function (ev, session) { if (session && session.user) myId = session.user.id; setTimeout(function () { check(session); }, 0); });
    }, 150);
  }

  window.FirstLogin = { needs: needs, show: show, hide: hide, state: state, _runLogin: runLogin, _messages: { wrong: MSG_WRONG, missing: MSG_MISSING, closed: MSG_CLOSED } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
