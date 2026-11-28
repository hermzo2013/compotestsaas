/* profile.js — Modale « Mon profil » + codes temporaires de modification (Révisio)
   - Niveau : modifiable directement.  - Nom / matricule : verrouillés, déverrouillés par un code admin (6 chiffres, 5 min, usage unique).
   - La vérification du code et l'enregistrement se font CÔTÉ SERVEUR (routes/profile-codes.routes.js) : rien n'est décidé ici.
   - Admin : bouton « Générer un code » dans l'onglet Utilisateurs (délégation d'événement sur #adminUsersList).
   Chargé en defer, après index.html et mobile-ux.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var NIVEAUX = ['LICENCE 1', 'LICENCE 2', 'LICENCE 3'];
  var grant = null, grantTimer = null;           // { token, exp } après un code valide

  function sb() { try { return typeof supabaseClient !== 'undefined' ? supabaseClient : null; } catch (e) { return null; } }
  function usr() { try { return typeof currentUser !== 'undefined' ? currentUser : null; } catch (e) { return null; } }
  function apiBase() { try { return typeof API_BASE !== 'undefined' ? API_BASE : ''; } catch (e) { return ''; } }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  async function call(path, body) {
    var c = sb(); if (!c) throw new Error('Session expirée : reconnecte-toi.');
    var s = await c.auth.getSession(); var t = s && s.data && s.data.session && s.data.session.access_token;
    if (!t) throw new Error('Session expirée : reconnecte-toi.');
    var r = await fetch(apiBase() + path, { method: 'POST', headers: { 'Authorization': 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    var d = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(d.error || ('Erreur ' + r.status));
    return d;
  }
  function say(id, kind, text) { var el = $(id); if (!el) return; el.className = 'notice' + (kind ? ' ' + kind : ''); el.textContent = text; }
  function hide(id) { var el = $(id); if (el) { el.className = 'notice hide'; el.textContent = ''; } }

  /* ============ MODALE PROFIL ============ */
  var HTML =
    '<div class="pf-box" role="dialog" aria-modal="true" aria-labelledby="pfTitle">' +
    '<div class="pf-head"><h3 id="pfTitle">👤 Mon profil</h3><button type="button" class="pf-x" id="pfClose" aria-label="Fermer">✕</button></div>' +
    '<div class="pf-body">' +
    '<div class="pf-avatar-row"><span id="pfAvatar" class="avatar-btn pf-avatar"><span id="pfAvatarInitial">?</span></span>' +
    '<div class="pf-avatar-actions"><button type="button" class="secondary" id="pfCamBtn">📷 Prendre une photo</button>' +
    '<button type="button" class="secondary" id="pfFileBtn">🖼️ Choisir un fichier</button></div></div>' +
    '<div id="pfPhotoMsg" class="notice hide" role="status" aria-live="polite"></div>' +
    '<label for="pfName">Nom et prénom</label><input id="pfName" type="text" disabled readonly autocomplete="off">' +
    '<label for="pfMat">Matricule</label><input id="pfMat" type="text" disabled readonly autocomplete="off">' +
    '<div id="pfLockHint" class="pf-hint">🔒 Ces informations sont verrouillées. Pour les modifier, demande un code temporaire à l’administrateur.</div>' +
    '<button type="button" class="secondary" id="pfUnlockBtn">🔓 Déverrouiller la modification</button>' +
    '<div id="pfCodeBox" class="pf-codebox" hidden>' +
    '<label for="pfCode">Code à 6 chiffres (valable 5 minutes, usage unique)</label>' +
    '<input id="pfCode" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" placeholder="••••••">' +
    '<button type="button" id="pfCodeOk">Valider le code</button></div>' +
    '<button type="button" id="pfSaveId" hidden>💾 Enregistrer mes informations</button>' +
    '<div id="pfIdMsg" class="notice hide" role="status" aria-live="polite"></div>' +
    '<hr class="pf-sep">' +
    '<label for="pfLevel">Niveau</label>' +
    '<select id="pfLevel"><option value="" disabled>Choisir un niveau</option>' + NIVEAUX.map(function (n) { return '<option value="' + n + '">' + n + '</option>'; }).join('') + '</select>' +
    '<button type="button" id="pfSaveLevel">Enregistrer le niveau</button>' +
    '<div id="pfLvMsg" class="notice hide" role="status" aria-live="polite"></div>' +
    '<hr class="pf-sep">' +
    '<button type="button" class="secondary" id="pfPwdBtn" aria-expanded="false">🔑 Modifier le mot de passe</button>' +
    '<form id="pfPwdForm" hidden novalidate>' +
    '<label for="pfPwd1">Nouveau mot de passe (6 caractères minimum)</label><input id="pfPwd1" type="password" autocomplete="new-password">' +
    '<label for="pfPwd2">Confirmer</label><input id="pfPwd2" type="password" autocomplete="new-password">' +
    '<button type="submit" id="pfPwdOk">Valider</button><div id="pfPwdMsg" class="notice hide" role="status" aria-live="polite"></div></form>' +
    '<button type="button" class="ghost" id="pfAbout">ℹ️ À propos · Confidentialité</button>' +
    '</div></div>';

  function build() {
    if ($('profileModal')) return;
    var m = document.createElement('div');
    m.id = 'profileModal'; m.className = 'pf-overlay'; m.hidden = true; m.innerHTML = HTML;
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) closeModal(); });
    $('pfClose').addEventListener('click', closeModal);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeModal(); closeCodeModal(); } });
    $('pfUnlockBtn').addEventListener('click', function () { var b = $('pfCodeBox'); b.hidden = !b.hidden; if (!b.hidden) $('pfCode').focus(); });
    $('pfCode').addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 6); });
    $('pfCodeOk').addEventListener('click', submitCode);
    $('pfCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submitCode(); } });
    $('pfSaveId').addEventListener('click', saveIdentity);
    $('pfSaveLevel').addEventListener('click', saveLevel);
    $('pfPwdBtn').addEventListener('click', function () { var f = $('pfPwdForm'); f.hidden = !f.hidden; this.setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) $('pfPwd1').focus(); });
    $('pfPwdForm').addEventListener('submit', savePassword);
    $('pfAbout').addEventListener('click', function () { closeModal(); try { if (typeof activateTab === 'function') activateTab('profile'); window.scrollTo(0, 0); } catch (e) {} });
  }

  function fill() {
    var u = usr() || {}, um = u.user_metadata || {}, am = u.app_metadata || {}, email = String(u.email || '');
    $('pfName').value = am.full_name || um.full_name || email.split('@')[0] || '';
    $('pfMat').value = am.matricule || um.matricule || (/@comptest\.local$/i.test(email) ? email.split('@')[0] : '') || '';
    var n = String(um.niveau || '').trim().toUpperCase();
    $('pfLevel').value = NIVEAUX.indexOf(n) >= 0 ? n : '';
    $('pfLevel').setAttribute('data-initial', $('pfLevel').value);
    var ini = $('pfAvatarInitial'); if (ini) ini.textContent = ($('pfName').value.trim().charAt(0) || '?');
  }

  function lock() {
    grant = null; clearTimeout(grantTimer);
    ['pfName', 'pfMat'].forEach(function (id) { var el = $(id); if (el) { el.disabled = true; el.readOnly = true; } });
    if ($('pfSaveId')) $('pfSaveId').hidden = true;
    if ($('pfUnlockBtn')) $('pfUnlockBtn').hidden = false;
    if ($('pfLockHint')) $('pfLockHint').hidden = false;
    if ($('pfCodeBox')) { $('pfCodeBox').hidden = true; $('pfCode').value = ''; }
  }
  function unlock(g) {
    grant = g;
    ['pfName', 'pfMat'].forEach(function (id) { var el = $(id); el.disabled = false; el.readOnly = false; });
    $('pfSaveId').hidden = false; $('pfUnlockBtn').hidden = true; $('pfLockHint').hidden = true; $('pfCodeBox').hidden = true; $('pfCode').value = '';
    clearTimeout(grantTimer);
    grantTimer = setTimeout(function () { lock(); fill(); say('pfIdMsg', 'err', 'Délai dépassé : les champs sont de nouveau verrouillés. Demande un nouveau code.'); }, Math.max(1000, g.exp - Date.now()));
  }

  function openModal() {
    build(); fill(); lock(); hide('pfPhotoMsg'); if (window.RevisioPhotos) window.RevisioPhotos.bind(); hide('pfIdMsg'); hide('pfLvMsg'); hide('pfPwdMsg');
    $('pfPwdForm').hidden = true; $('pfPwdBtn').setAttribute('aria-expanded', 'false');
    $('profileModal').hidden = false; document.documentElement.classList.add('pf-open');
    setTimeout(function () { var c = $('pfClose'); if (c) c.focus(); }, 0);
  }
  function closeModal() { var m = $('profileModal'); if (!m || m.hidden) return; m.hidden = true; lock(); document.documentElement.classList.remove('pf-open'); }

  async function submitCode() {
    var code = $('pfCode').value.trim(), btn = $('pfCodeOk');
    if (!/^\d{6}$/.test(code)) return say('pfIdMsg', 'err', 'Saisis le code à 6 chiffres.');
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Vérification…';
    try {
      var d = await call('/api/profile/unlock', { code: code });          // le serveur vérifie ET marque le code « utilisé »
      unlock({ token: d.token, exp: new Date(d.expires_at).getTime() });
      say('pfIdMsg', 'ok', 'Code valide. Vous pouvez maintenant modifier vos informations.');
    } catch (e) { say('pfIdMsg', 'err', e.message); $('pfCode').value = ''; }
    finally { btn.disabled = false; btn.textContent = label; }
  }

  async function saveIdentity() {
    if (!grant) return say('pfIdMsg', 'err', 'Champs verrouillés : saisis d’abord un code.');
    var btn = $('pfSaveId'), label = btn.textContent; btn.disabled = true; btn.textContent = 'Enregistrement…';
    try {
      var d = await call('/api/profile/identity', { token: grant.token, full_name: $('pfName').value, matricule: $('pfMat').value });
      $('pfName').value = d.full_name; $('pfMat').value = d.matricule;
      lock();
      say('pfIdMsg', 'ok', '✅ Informations mises à jour. Les champs sont de nouveau verrouillés.');
      try { await sb().auth.refreshSession(); } catch (e) {}
      try { if (window.RevisioMobileUX) window.RevisioMobileUX.syncState(); } catch (e) {}
    } catch (e) { say('pfIdMsg', 'err', e.message); }
    finally { btn.disabled = false; btn.textContent = label; }
  }

  async function saveLevel() {
    var c = sb(), sel = $('pfLevel'), btn = $('pfSaveLevel'), v = sel.value;
    if (!c || !usr()) return say('pfLvMsg', 'err', 'Session expirée : reconnecte-toi.');
    if (NIVEAUX.indexOf(v) < 0) return say('pfLvMsg', 'err', 'Choisis un niveau valide.');
    if (v === sel.getAttribute('data-initial')) return say('pfLvMsg', '', 'Aucun changement à enregistrer.');
    btn.disabled = true;
    try {
      var r = await c.auth.updateUser({ data: { niveau: v } });                 // identique au comportement existant : seul « niveau » est envoyé
      if (r.error) throw r.error;
      sel.setAttribute('data-initial', v); say('pfLvMsg', 'ok', '✅ Niveau mis à jour : ' + v + '.');
    } catch (e) { say('pfLvMsg', 'err', 'Erreur : ' + ((e && e.message) || 'enregistrement impossible.')); }
    finally { btn.disabled = false; }
  }

  async function savePassword(ev) {
    ev.preventDefault();
    var c = sb(), p1 = $('pfPwd1').value, p2 = $('pfPwd2').value, btn = $('pfPwdOk');
    if (!c || !usr()) return say('pfPwdMsg', 'err', 'Session expirée : reconnecte-toi.');
    if (p1.length < 6) return say('pfPwdMsg', 'err', 'Mot de passe trop court (6 caractères minimum).');
    if (p1 !== p2) return say('pfPwdMsg', 'err', 'Les deux mots de passe ne correspondent pas.');
    btn.disabled = true;
    try {
      var r = await c.auth.updateUser({ password: p1 }); if (r.error) throw r.error;
      $('pfPwd1').value = ''; $('pfPwd2').value = ''; say('pfPwdMsg', 'ok', '✅ Mot de passe modifié avec succès.');
    } catch (e) { say('pfPwdMsg', 'err', 'Erreur : ' + ((e && e.message) || 'modification impossible.')); }
    finally { btn.disabled = false; }
  }

  /* ============ ADMIN : générer un code ============ */
  var codeTimer = null;
  function closeCodeModal() { var m = $('pfCodeModal'); if (m) m.remove(); clearInterval(codeTimer); }
  function showCode(name, d) {
    closeCodeModal();
    var m = document.createElement('div'); m.id = 'pfCodeModal'; m.className = 'pf-overlay';
    m.innerHTML = '<div class="pf-box pf-small" role="dialog" aria-modal="true"><div class="pf-head"><h3>🔑 Code de modification</h3><button type="button" class="pf-x" aria-label="Fermer" data-x>✕</button></div>' +
      '<div class="pf-body" style="text-align:center"><p>Pour <b>' + esc(name) + '</b> — à transmettre à l’étudiant :</p>' +
      '<div class="pf-code" id="pfCodeVal">' + esc(d.code) + '</div>' +
      '<p id="pfCodeLeft" class="pf-hint"></p>' +
      '<button type="button" id="pfCopy">📋 Copier le code</button></div></div>';
    document.body.appendChild(m);
    var end = new Date(d.expires_at).getTime(), left = m.querySelector('#pfCodeLeft');
    function tick() { var s = Math.max(0, Math.round((end - Date.now()) / 1000)); left.textContent = s > 0 ? 'Valable encore ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' · usage unique' : '⛔ Code expiré : génère-en un nouveau.'; if (!s) { clearInterval(codeTimer); m.querySelector('#pfCodeVal').classList.add('pf-expired'); } }
    tick(); codeTimer = setInterval(tick, 1000);
    m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-x]')) closeCodeModal(); });
    m.querySelector('#pfCopy').addEventListener('click', function () { try { navigator.clipboard.writeText(d.code); this.textContent = '✅ Copié'; } catch (e) { this.textContent = 'Copie impossible'; } });
  }
  document.addEventListener('click', async function (e) {
    var b = e.target.closest('[data-edit-code]'); if (!b) return;
    var id = b.getAttribute('data-edit-code'), name = b.getAttribute('data-name') || 'l’utilisateur', label = b.textContent;
    b.disabled = true; b.textContent = '…';
    try { showCode(name, await call('/api/admin/users/' + encodeURIComponent(id) + '/edit-code')); }
    catch (err) { alert('Génération impossible : ' + err.message); }
    finally { b.disabled = false; b.textContent = label; }
  });

  window.RevisioProfile = { open: openModal, close: closeModal };
})();
