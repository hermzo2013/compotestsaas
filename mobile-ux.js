/* mobile-ux.js — Refonte UX mobile : menu Profil, avatar, bouton "+" admin, page Profil, modale "Ajouter un cours".
   Aucune logique métier ici : on s'appuie sur les fonctions/IDs existants (activateTab, isAdmin, addCourse…).
   Chargé en defer, après index.html. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  var APK_KEY = 'revisio_apk_banner_dismissed';

  function adminNow() { try { return typeof isAdmin !== 'undefined' && isAdmin === true; } catch (e) { return false; } }

  /* ---------- État global → classes sur <html> (utilisées par mobile-ux.css) ---------- */
  function syncState() {
    root.classList.toggle('is-admin', adminNow());
    var c = $('tab-courses');
    root.classList.toggle('on-courses', !!c && !c.classList.contains('hide'));
    try { root.classList.toggle('apk-dismissed', localStorage.getItem(APK_KEY) === '1'); } catch (e) {}
    try { if (window.AndroidDownload && window.AndroidDownload.isInstalled()) root.classList.add('app-installed'); } catch (e) {}
    var m = $('pmRole'); if (m) m.textContent = adminNow() ? 'Administrateur' : 'Étudiant';
    syncAvatar();
  }
  function syncAvatar() {
    var l = $('userLabel'), a = $('avatarInitial');
    if (!l || !a) return;
    var name = (l.textContent || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
    a.textContent = (name && name !== 'Non connecté') ? name.charAt(0) : '?';
    var big = $('profileName'); if (big) big.textContent = name || '—';
  }

  /* ---------- Menu déroulant Profil ---------- */
  function setMenu(open) {
    var m = $('profileMenu'), b = $('profileBtn');
    if (!m || !b) return;
    m.hidden = !open;
    root.classList.toggle('pm-open', !!open);   /* header passe au-dessus de la barre du bas / du « + » tant que le menu est ouvert */
    b.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function initMenu() {
    var b = $('profileBtn'), m = $('profileMenu');
    if (!b || !m) return;
    b.addEventListener('click', function (e) { e.stopPropagation(); setMenu(m.hidden); });
    m.addEventListener('click', function (e) { if (e.target.closest('button')) setTimeout(function () { setMenu(false); }, 0); });
    document.addEventListener('click', function (e) { if (!m.hidden && !e.target.closest('.profile-wrap')) setMenu(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setMenu(false); });
    var p = $('pmProfile'); if (p) p.addEventListener('click', function () { if (window.RevisioProfile) { window.RevisioProfile.open(); return; } fillProfileInfo(); goTab('profile'); });
    var n = $('pmInbox'); if (n) n.addEventListener('click', function () { var bell = $('bellBtn'); if (bell) bell.click(); });
  }
  function goTab(name) { try { if (typeof activateTab === 'function') activateTab(name); window.scrollTo(0, 0); } catch (e) {} }

  /* ---------- Page Profil > À propos (+ onglet caché indispensable à activateTab) ---------- */
  function buildProfile() {
    var tabs = document.querySelector('#mainApp > .tabs'), main = $('mainApp');
    if (!tabs || !main || $('tab-profile')) return;
    var btn = document.createElement('button');
    btn.className = 'tab'; btn.setAttribute('data-tab', 'profile'); btn.style.display = 'none';
    btn.setAttribute('aria-hidden', 'true'); btn.tabIndex = -1; btn.type = 'button';
    tabs.appendChild(btn);
    var sec = document.createElement('div');
    sec.id = 'tab-profile'; sec.className = 'tab-content hide';
    sec.innerHTML =
      '<div class="panel">' +
      '<div class="rv-profile-head"><span class="avatar-btn"><span id="avatarInitial2">?</span></span>' +
      '<div><div id="profileName" style="font-weight:800;font-size:18px">—</div><div class="rv-sub" id="pmRole2"></div></div></div>' +
      '<div class="rv-about"><h3>À propos</h3>' +
      '<a href="/confidentialite" target="_blank" rel="noopener">Confidentialité <span>›</span></a>' +
      '<a href="/conditions" target="_blank" rel="noopener">Conditions d’utilisation <span>›</span></a>' +
      '<button type="button" id="aboutCookies">Gérer les cookies <span>›</span></button>' +
      '<div class="rv-credit">Développé par <b>NSC-GROUP</b> ( THC )</div></div></div>';
    main.appendChild(sec);
    buildProfileInfo(sec);
    $('aboutCookies').addEventListener('click', function () { if (window.RevisioConsent) window.RevisioConsent.open(); });
  }

  /* ---------- Bouton central "+" (admin) : feuille d'actions ---------- */
  function sheet() {
    var bg = $('rvSheetBg'), sh = $('rvSheet');
    if (bg) return { bg: bg, sh: sh };
    bg = document.createElement('div'); bg.id = 'rvSheetBg'; bg.className = 'rv-sheet-bg';
    sh = document.createElement('div'); sh.id = 'rvSheet'; sh.className = 'rv-sheet'; sh.setAttribute('role', 'dialog');
    sh.innerHTML =
      '<button type="button" data-go="create">📚 Créer un test</button>' +
      '<button type="button" data-go="import-html">🧩 Importer HTML</button>' +
      '<button type="button" class="rv-sheet-cancel" data-close="1">Annuler</button>';
    document.body.appendChild(bg); document.body.appendChild(sh);
    bg.addEventListener('click', closeSheet);
    sh.addEventListener('click', function (e) {
      var g = e.target.closest('[data-go]');
      if (g) { closeSheet(); goTab(g.getAttribute('data-go')); }
      else if (e.target.closest('[data-close]')) closeSheet();
    });
    return { bg: bg, sh: sh };
  }
  function openSheet() { if (!adminNow()) return; var s = sheet(); s.bg.classList.add('show'); requestAnimationFrame(function () { s.sh.classList.add('show'); }); }
  function closeSheet() { var bg = $('rvSheetBg'), sh = $('rvSheet'); if (sh) sh.classList.remove('show'); if (bg) bg.classList.remove('show'); }
  function buildFab() {
    if ($('fabAdd')) return;
    var f = document.createElement('button');
    f.id = 'fabAdd'; f.type = 'button'; f.setAttribute('aria-label', 'Créer'); f.textContent = '+';
    f.addEventListener('click', openSheet);
    document.body.appendChild(f);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeSheet(); closeCourseForm(); } });
  }

  /* ---------- Page Cours (admin) : "+ Ajouter" → formulaire en feuille modale ---------- */
  function openCourseForm() {
    if (!adminNow()) return;
    var f = $('adminCourseForm'); if (!f) return;
    f.classList.remove('hide'); f.classList.add('rv-open');
    var bg = $('rvSheetBg') || sheet().bg; bg.classList.add('show');
    bg.onclick = closeCourseForm;
  }
  function closeCourseForm() {
    var f = $('adminCourseForm'); if (f) f.classList.remove('rv-open');
    var bg = $('rvSheetBg'); if (bg) { bg.classList.remove('show'); bg.onclick = null; }
  }
  function buildCourseModal() {
    var f = $('adminCourseForm');
    if (f && !f.querySelector('.rv-form-head')) {
      var h = f.querySelector('h3');
      var head = document.createElement('div'); head.className = 'rv-form-head';
      var x = document.createElement('button'); x.type = 'button'; x.className = 'rv-form-close'; x.setAttribute('aria-label', 'Fermer'); x.textContent = '✕';
      x.addEventListener('click', closeCourseForm);
      if (h) { f.insertBefore(head, h); head.appendChild(h); }
      head.appendChild(x);
    }
    if (!$('fabCourse')) {
      var b = document.createElement('button'); b.id = 'fabCourse'; b.type = 'button'; b.textContent = '＋ Ajouter';
      b.addEventListener('click', openCourseForm);
      document.body.appendChild(b);
    }
    /* Après un ajout réussi, addCourse() recharge la liste : on referme la feuille à ce moment-là */
    if (typeof window.loadCourses === 'function' && !window.loadCourses.__rv) {
      var orig = window.loadCourses;
      var wrapped = async function () { var r = await orig.apply(this, arguments); closeCourseForm(); return r; };
      wrapped.__rv = true; window.loadCourses = wrapped;
    }
  }

  /* ---------- Téléchargement : application Capacitor (Filesystem) ou navigateur (fetch + Blob) ---------- */
  function isNativeApp() {
    var C = window.Capacitor;
    if (!C) return false;
    if (typeof C.isNativePlatform === 'function') return C.isNativePlatform();
    return !!C.platform && C.platform !== 'web';
  }
  function blobToBase64(blob) {                         // Blob -> base64 pur (sans le préfixe "data:...;base64,")
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onloadend = function () { var d = String(r.result || ''); resolve(d.slice(d.indexOf(',') + 1)); };
      r.onerror = function () { reject(r.error || new Error('Lecture du fichier impossible')); };
      r.readAsDataURL(blob);
    });
  }
  window.handleDownload = async function handleDownload(url, filename) {
    if (!url) { alert("Fichier introuvable, contacte l'admin"); return; }
    filename = String(filename || String(url).split('?')[0].split('/').pop() || 'cours.pdf')
      .replace(/[\\/:*?"<>|]+/g, '_').replace(/^\.+/, '').trim() || 'cours.pdf';

    if (isNativeApp()) {                                // ===== App Capacitor (Android / iOS) =====
      try {
        var FS = window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
        if (!FS) throw new Error('Plugin Filesystem absent (npm install @capacitor/filesystem puis npx cap sync)');
        var res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var data = await blobToBase64(await res.blob());
        try { await FS.requestPermissions(); } catch (e) { /* Android 11+ : sans objet */ }
        await FS.writeFile({ path: filename, data: data, directory: 'DOCUMENTS' });   // pas d'encoding = base64
        alert('Fichier sauvegardé dans vos Documents !');
      } catch (e) {                                     // écriture refusée / CORS / plugin absent : on ouvre le fichier
        try { console.warn('[download] repli navigateur :', e && e.message || e); } catch (x) {}
        alert("Enregistrement dans Documents impossible : le fichier va s'ouvrir dans le navigateur.");
        window.open(url, '_blank');
      }
      return;
    }
    try {                                               // ===== Navigateur : fetch + Blob + a.click() =====
      var r2 = await fetch(url);
      if (!r2.ok) throw new Error('HTTP ' + r2.status);
      var href = URL.createObjectURL(await r2.blob());
      var a = document.createElement('a');
      a.href = href; a.download = filename; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(href); }, 4000);
    } catch (e) { window.open(url, '_blank', 'noopener'); }
  };

  /* ---------- Page Profil > « Mes informations » ----------
     Nom/prénom et matricule : lecture seule (champs disabled + readonly, jamais envoyés à Supabase).
     Niveau : modifiable → supabaseClient.auth.updateUser({ data: { niveau } }).
     Mot de passe : formulaire intégré → supabaseClient.auth.updateUser({ password }). */
  var NIVEAUX = ['LICENCE 1', 'LICENCE 2', 'LICENCE 3'];
  function sbClient() { try { return typeof supabaseClient !== 'undefined' ? supabaseClient : null; } catch (e) { return null; } }
  function sessionUser() { try { return typeof currentUser !== 'undefined' ? currentUser : null; } catch (e) { return null; } }
  function say(el, kind, text) {                         // kind : 'ok' | 'err' | '' (info)
    if (!el) return;
    el.className = 'notice' + (kind ? ' ' + kind : '');
    el.textContent = text;
  }
  function hideMsg(el) { if (el) { el.className = 'notice hide'; el.textContent = ''; } }

  function fillProfileInfo() {
    var u = sessionUser(); if (!u || !$('profFullName')) return;
    var um = u.user_metadata || {}, am = u.app_metadata || {}, email = String(u.email || '');
    /* app_metadata d'abord (non modifiable par l'utilisateur), puis user_metadata ; le matricule sert aussi d'identifiant e-mail (@comptest.local) */
    var fullName = am.full_name || um.full_name || email.split('@')[0] || '—';
    var matricule = am.matricule || um.matricule || (/@comptest\.local$/i.test(email) ? email.split('@')[0] : '') || '—';
    $('profFullName').value = fullName;
    $('profMatricule').value = matricule;
    var niveau = String(um.niveau || '').trim().toUpperCase();
    var sel = $('profNiveau');
    sel.value = NIVEAUX.indexOf(niveau) >= 0 ? niveau : '';
    sel.setAttribute('data-initial', sel.value);
    hideMsg($('profLevelMsg')); hideMsg($('profPwdMsg'));
  }

  async function saveLevel() {
    var client = sbClient(), u = sessionUser(), sel = $('profNiveau'), msg = $('profLevelMsg'), btn = $('profSaveLevel');
    if (!client || !u) return say(msg, 'err', 'Session expirée : reconnecte-toi.');
    var v = sel.value;
    if (NIVEAUX.indexOf(v) < 0) return say(msg, 'err', 'Choisis un niveau valide.');
    if (v === sel.getAttribute('data-initial')) return say(msg, '', 'Aucun changement à enregistrer.');
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Enregistrement…';
    try {
      /* On n'envoie QUE « niveau » : Supabase fusionne user_metadata, nom et matricule ne sont jamais touchés */
      var res = await client.auth.updateUser({ data: { niveau: v } });
      if (res.error) throw res.error;
      sel.setAttribute('data-initial', v);
      say(msg, 'ok', '✅ Niveau mis à jour : ' + v + '.');
    } catch (e) {
      say(msg, 'err', 'Erreur : ' + ((e && e.message) || 'enregistrement impossible.'));
    } finally { btn.disabled = false; btn.textContent = label; }
  }

  async function savePassword(ev) {
    if (ev) ev.preventDefault();
    var client = sbClient(), msg = $('profPwdMsg'), btn = $('profPwdSave');
    var p1 = $('profPwd1').value, p2 = $('profPwd2').value;
    if (!client || !sessionUser()) return say(msg, 'err', 'Session expirée : reconnecte-toi.');
    if (p1.length < 6) return say(msg, 'err', 'Mot de passe trop court (6 caractères minimum).');
    if (p1 !== p2) return say(msg, 'err', 'Les deux mots de passe ne correspondent pas.');
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Modification…';
    try {
      var res = await client.auth.updateUser({ password: p1 });
      if (res.error) throw res.error;
      $('profPwd1').value = ''; $('profPwd2').value = '';
      say(msg, 'ok', '✅ Mot de passe modifié avec succès.');
    } catch (e) {
      say(msg, 'err', 'Erreur : ' + ((e && e.message) || 'modification impossible.'));
    } finally { btn.disabled = false; btn.textContent = label; }
  }

  function buildProfileInfo(sec) {
    if (!sec || $('profFullName')) return;
    var box = document.createElement('div');
    box.className = 'rv-info';
    box.innerHTML =
      '<h3>Mes informations</h3><div class="rv-info-body">' +
      '<label for="profFullName">Nom et prénom</label>' +
      '<input id="profFullName" type="text" value="—" disabled readonly autocomplete="off">' +
      '<label for="profMatricule">Matricule</label>' +
      '<input id="profMatricule" type="text" value="—" disabled readonly autocomplete="off">' +
      '<label for="profNiveau">Niveau</label>' +
      '<select id="profNiveau"><option value="" disabled>Choisir un niveau</option>' +
      NIVEAUX.map(function (n) { return '<option value="' + n + '">' + n + '</option>'; }).join('') + '</select>' +
      '<button type="button" id="profSaveLevel">Enregistrer</button>' +
      '<div id="profLevelMsg" class="notice hide" role="status" aria-live="polite"></div>' +
      '<hr class="rv-info-sep">' +
      '<button type="button" class="secondary" id="profPwdToggle" aria-expanded="false" aria-controls="profPwdForm">🔑 Modifier le mot de passe</button>' +
      '<form id="profPwdForm" hidden novalidate>' +
      '<label for="profPwd1">Nouveau mot de passe (6 caractères minimum)</label>' +
      '<input id="profPwd1" type="password" autocomplete="new-password">' +
      '<label for="profPwd2">Confirmer le mot de passe</label>' +
      '<input id="profPwd2" type="password" autocomplete="new-password">' +
      '<button type="submit" id="profPwdSave">Valider</button>' +
      '<div id="profPwdMsg" class="notice hide" role="status" aria-live="polite"></div></form></div>';
    var about = sec.querySelector('.rv-about');
    if (about) about.parentNode.insertBefore(box, about); else sec.appendChild(box);
    $('profSaveLevel').addEventListener('click', saveLevel);
    $('profPwdForm').addEventListener('submit', savePassword);
    $('profPwdToggle').addEventListener('click', function () {
      var f = $('profPwdForm'), open = f.hidden;
      f.hidden = !open; this.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) $('profPwd1').focus();
    });
  }

  /* ---------- Init ---------- */
  function init() {
    buildProfile(); buildFab(); buildCourseModal(); initMenu();
    var observe = function (el, opts) { if (el) new MutationObserver(syncState).observe(el, opts); };
    observe($('adminBtn'), { attributes: true, attributeFilter: ['style'] });
    observe($('tab-courses'), { attributes: true, attributeFilter: ['class'] });
    observe($('userLabel'), { childList: true, characterData: true, subtree: true });
    observe($('mainApp'), { attributes: true, attributeFilter: ['style'] });
    var ban = $('apkBanner'); if (ban) ban.addEventListener('click', function (e) { if (e.target.closest('[data-apk-dismiss]')) setTimeout(syncState, 0); });
    syncState();
    /* Le 2e avatar / rôle de la page Profil suivent le menu */
    new MutationObserver(function () { var a = $('avatarInitial'), b = $('avatarInitial2'); if (a && b) b.textContent = a.textContent; var r = $('pmRole'), r2 = $('pmRole2'); if (r && r2) r2.textContent = r.textContent; }).observe($('profileBtn') || document.body, { childList: true, subtree: true, characterData: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.RevisioMobileUX = { syncState: syncState, openCourseForm: openCourseForm, closeCourseForm: closeCourseForm };
})();

/* ===== MODULE 4 — Menu profil : le bouton « Thème » affiche l'état courant ====================================
   « 🌙 Thème (Clair) » ou « ☀️ Thème (Sombre) ».
   Pourquoi un observateur : trois morceaux de code existants (index.html ×2 + dark-mode.js) réécrivent le texte du
   bouton avec un simple emoji à chaque bascule. Le MutationObserver remet le libellé complet juste après,
   sans toucher à leur logique (et sans boucle : on n'écrit que si le texte est différent). */
(function () {
  'use strict';
  function render() {
    var b = document.getElementById('darkModeBtn');
    if (!b) return;
    var dark = document.documentElement.classList.contains('dark');
    var text = dark ? 'Thème (Sombre)' : 'Thème (Clair)', icon = dark ? 'sun' : 'moon';
    var I = window.RevisioIcons;
    if (I && I.make) {
      /* Icône SVG + libellé. On compare l'état réel (icône + texte), pas le texte seul : icons.js et l'ancien code
         (qui réécrit un simple emoji à chaque bascule) peuvent modifier le bouton ; on ne réécrit que si nécessaire → pas de boucle. */
      var first = b.firstElementChild;
      var ok = first && first.getAttribute && first.getAttribute('data-icon') === icon && b.textContent.trim() === text;
      if (!ok) { b.textContent = ''; b.appendChild(I.make(icon)); b.appendChild(document.createTextNode(text)); b.classList.add('has-ico'); }
    } else {
      var label = (dark ? '☀️ ' : '🌙 ') + text;
      if (b.textContent !== label) b.textContent = label;
    }
    var hint = dark ? 'Passer en mode clair' : 'Passer en mode sombre';
    if (b.getAttribute('title') !== hint) b.setAttribute('title', hint);
    /* Le nom accessible = le texte visible : on retire l'aria-label que l'ancien code remet à chaque bascule */
    if (b.hasAttribute('aria-label')) b.removeAttribute('aria-label');
  }
  function init() {
    var b = document.getElementById('darkModeBtn');
    if (!b) return;
    new MutationObserver(render).observe(b, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['aria-label'] });
    new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('revisio:theme', render);
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
