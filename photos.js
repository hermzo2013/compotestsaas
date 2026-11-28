/* photos.js — Photos de profil + images du chat (Supabase Storage). Chargé en defer, après index.html / mobile-ux.js / profile.js.
   - Avatar : bucket public « avatars », fichier {user_id}/avatar.jpg (écrasé), URL dans user_metadata.avatar_url
   - Inscription : sélecteur (4 avatars par défaut + « Prendre une photo » + « Choisir un fichier »)
   - Caméra / fichier : plugin Capacitor Camera s'il est présent dans l'APK, sinon <input capture> (HTML)
   - Chat : avatar rond de l'auteur dans les bulles (table publique profiles_public), 📷 en plus du 📎, réduction des grosses photos, agrandissement dans l'app */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var BUCKET = 'avatars', PENDING_KEY = 'rv_pending_avatar';
  /* On n'affiche que nos propres URLs : Storage « avatars » ou avatars par défaut /public/avatars/preset-N.svg */
  var URL_OK = [/^https:\/\/[^\s"'<>\/]+\/storage\/v1\/object\/public\/avatars\/[^\s"'<>]+$/, /^https:\/\/[^\s"'<>\/]+\/public\/avatars\/preset-[1-9]\.svg$/];
  var PRESETS = [1, 2, 3, 4];

  function sb() { try { return typeof supabaseClient !== 'undefined' ? supabaseClient : null; } catch (e) { return null; } }
  function usr() { try { return typeof currentUser !== 'undefined' ? currentUser : null; } catch (e) { return null; } }
  function apiBase() { try { return typeof API_BASE !== 'undefined' && API_BASE ? API_BASE : location.origin; } catch (e) { return location.origin; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function okUrl(u) { return typeof u === 'string' && URL_OK.some(function (r) { return r.test(u); }); }
  function presetUrl(n) { return apiBase().replace(/\/$/, '') + '/public/avatars/preset-' + n + '.svg'; }

  /* ================= Image → JPEG (navigateur + WebView) ================= */
  function viaImg(file) {
    return new Promise(function (ok, ko) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); ok(im); };
      im.onerror = function () { URL.revokeObjectURL(url); ko(new Error('Image illisible.')); };
      im.src = url;
    });
  }
  function loadBitmap(file) {
    return window.createImageBitmap ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return viaImg(file); }) : viaImg(file);
  }
  function toJpeg(src, w, h, sx, sy, sw, sh, q) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    return new Promise(function (ok, ko) { c.toBlob(function (b) { b ? ok(b) : ko(new Error('Conversion impossible.')); }, 'image/jpeg', q); });
  }
  async function squareAvatar(file, size) { var b = await loadBitmap(file), w = b.width, h = b.height, s = Math.min(w, h); return toJpeg(b, size, size, (w - s) / 2, (h - s) / 2, s, s, 0.86); }
  async function shrink(file, maxSide, q) { var b = await loadBitmap(file), w = b.width, h = b.height, k = Math.min(1, maxSide / Math.max(w, h)); return toJpeg(b, Math.round(w * k), Math.round(h * k), 0, 0, w, h, q); }
  function dataUrlToBlob(d) { var p = d.split(','), m = /data:([^;]+)/.exec(p[0]); var bin = atob(p[1]), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: m ? m[1] : 'image/jpeg' }); }
  function blobToDataUrl(b) { return new Promise(function (ok, ko) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = ko; r.readAsDataURL(b); }); }

  /* ================= Caméra / fichier =================
     Caméra : plugin Capacitor Camera (si l'APK l'embarque), sinon <input type=file capture> (« user » = frontale, « environment » = arrière).
     Fichier : <input type=file accept="image/*"> sans capture (galerie / explorateur). Sur ordinateur, « capture » est ignoré par les navigateurs :
     le bouton caméra n'y est donc pas affiché. */
  function capPlugin() {
    try { var C = window.Capacitor; return (C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.Camera) || null; } catch (e) { return null; }
  }
  function hasCamera() { try { return !!capPlugin() || window.matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } }
  function htmlPick(capture, done) {
    var i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; if (capture) i.setAttribute('capture', capture);
    i.style.cssText = 'position:fixed;left:-9999px;opacity:0'; document.body.appendChild(i);
    var fin = function (f) { i.remove(); done(f || null); };
    i.addEventListener('change', function () { fin(i.files && i.files[0]); });
    i.addEventListener('cancel', function () { fin(null); });
    i.click();
  }
  function pickImage(source, facing) {                     // source : 'camera' | 'file' ; facing : 'user' | 'environment'
    return new Promise(function (resolve) {
      var cam = source === 'camera' ? capPlugin() : null;
      if (!cam) return htmlPick(source === 'camera' ? (facing || 'user') : '', resolve);
      cam.getPhoto({ quality: 85, resultType: 'dataUrl', source: 'CAMERA', direction: facing === 'environment' ? 'REAR' : 'FRONT', width: 1280, correctOrientation: true })
        .then(function (r) { resolve(r && r.dataUrl ? dataUrlToBlob(r.dataUrl) : null); })
        .catch(function (e) { if (/cancel/i.test(String((e && e.message) || e))) resolve(null); else htmlPick(facing || 'user', resolve); });
    });
  }

  /* ================= Enregistrer l'avatar (Storage + user_metadata) ================= */
  async function saveAvatarFor(uid, file) {
    var c = sb(); if (!c) throw new Error('Session expirée : reconnecte-toi.');
    var blob = await squareAvatar(file, 384), path = uid + '/avatar.jpg';        // 1er dossier = id utilisateur (politique RLS)
    var up = await c.storage.from(BUCKET).upload(path, blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' });
    if (up.error) throw up.error;
    var url = c.storage.from(BUCKET).getPublicUrl(path).data.publicUrl + '?v=' + Date.now();   // ?v= : contourne le cache (même chemin)
    var r = await c.auth.updateUser({ data: { avatar_url: url } });
    if (r.error) throw r.error;
    if (r.data && r.data.user) { try { currentUser = r.data.user; } catch (e) {} }
    return url;
  }

  /* ================= Affichage de l'avatar (header, page Profil, modale) ================= */
  function targets() {
    var l = [$('profileBtn'), $('pfAvatar')];
    Array.prototype.forEach.call(document.querySelectorAll('.rv-profile-head .avatar-btn'), function (e) { l.push(e); });
    return l.filter(Boolean);
  }
  function paint(el, url) {
    var img = el.querySelector('img.av-img');
    if (!url) { if (img) img.remove(); el.classList.remove('has-photo'); return; }
    if (!img) { img = document.createElement('img'); img.className = 'av-img'; img.alt = ''; img.decoding = 'async'; el.appendChild(img); }
    if (img.getAttribute('src') !== url) img.src = url;
    img.onerror = function () { img.remove(); el.classList.remove('has-photo'); };
    el.classList.add('has-photo');
  }
  function currentUrl() { var u = usr(), v = u && u.user_metadata && u.user_metadata.avatar_url; return okUrl(v) ? v : ''; }
  function refresh() { var url = currentUrl(); targets().forEach(function (el) { paint(el, url); }); flushPending(); }

  /* ================= Modale profil : Prendre une photo / Choisir un fichier ================= */
  function msg(kind, text) { var el = $('pfPhotoMsg'); if (!el) return; el.className = 'notice' + (kind ? ' ' + kind : ''); el.textContent = text; }
  async function changePhoto(source, btn) {
    var u = usr(); if (!sb() || !u) return msg('err', 'Session expirée : reconnecte-toi.');
    var file = await pickImage(source, 'user'); if (!file) return;
    if (file.size > 15 * 1024 * 1024) return msg('err', 'Image trop lourde (15 Mo maximum).');
    var all = [$('pfCamBtn'), $('pfFileBtn')].filter(Boolean); all.forEach(function (b) { b.disabled = true; }); msg('', 'Envoi de la photo…');
    try { await saveAvatarFor(u.id, file); refresh(); msg('ok', '✅ Photo mise à jour.'); }
    catch (e) { msg('err', 'Erreur : ' + ((e && e.message) || 'envoi impossible.') + (/row-level|policy|not found|bucket/i.test((e && e.message) || '') ? ' (vérifie le script SQL du bucket « avatars »)' : '')); }
    finally { all.forEach(function (b) { b.disabled = false; }); }
  }
  function bind() {                                        // appelé par profile.js à chaque ouverture de la modale
    var cam = $('pfCamBtn'), fil = $('pfFileBtn');
    if (cam && !cam.dataset.bound) {
      cam.dataset.bound = '1'; cam.hidden = !hasCamera();
      cam.addEventListener('click', function () { changePhoto('camera', cam); });
    }
    if (fil && !fil.dataset.bound) { fil.dataset.bound = '1'; fil.addEventListener('click', function () { changePhoto('file', fil); }); }
    refresh();
  }

  /* ================= Inscription ================= */
  var choice = null;                                       // { kind:'preset', n } | { kind:'file', blob, preview }
  function pickerHtml() {
    return '<div class="rav-preview" id="ravPreview"><span id="ravInitial">?</span></div>' +
      '<div class="rav-title">Choisis ton avatar <small>(facultatif)</small></div>' +
      '<div class="rav-presets" role="radiogroup" aria-label="Avatars par défaut">' +
      PRESETS.map(function (n) { return '<button type="button" class="rav-preset" role="radio" aria-checked="false" data-n="' + n + '" aria-label="Avatar ' + n + '"><img src="' + esc(presetUrl(n)) + '" alt="" width="52" height="52" loading="lazy"></button>'; }).join('') +
      '</div><div class="rav-actions"><button type="button" class="rav-btn" id="ravCam">📷 Prendre une photo</button><button type="button" class="rav-btn" id="ravFile">🖼️ Choisir un fichier</button></div>';
  }
  function showPreview() {
    var p = $('ravPreview'); if (!p) return;
    var old = p.querySelector('img'); if (old) old.remove();
    var src = !choice ? '' : choice.kind === 'preset' ? presetUrl(choice.n) : choice.preview;
    if (src) { var im = document.createElement('img'); im.alt = 'Aperçu de ton avatar'; im.src = src; p.appendChild(im); }
    p.classList.toggle('has-photo', !!src);
    Array.prototype.forEach.call(document.querySelectorAll('.rav-preset'), function (b) {
      var on = !!choice && choice.kind === 'preset' && String(choice.n) === b.dataset.n; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
    });
  }
  function setChoice(c) { if (choice && choice.preview) { try { URL.revokeObjectURL(choice.preview); } catch (e) {} } choice = c; showPreview(); }
  async function pickForSignup(source) {
    var f = await pickImage(source, 'user'); if (!f) return;
    if (f.size > 15 * 1024 * 1024) return alert('Image trop lourde (15 Mo maximum).');
    try { var blob = await squareAvatar(f, 384); setChoice({ kind: 'file', blob: blob, preview: URL.createObjectURL(blob) }); }
    catch (e) { alert('Image illisible : choisis une autre photo.'); }
  }
  function mountSignup() {
    var host = $('regAvatarPicker'); if (!host || host.dataset.ready) return; host.dataset.ready = '1';
    host.innerHTML = pickerHtml();
    host.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.classList.contains('rav-preset')) { var n = Number(b.dataset.n); setChoice(choice && choice.kind === 'preset' && choice.n === n ? null : { kind: 'preset', n: n }); }
      else if (b.id === 'ravCam') pickForSignup('camera');
      else if (b.id === 'ravFile') pickForSignup('file');
    });
    if (!hasCamera()) $('ravCam').hidden = true;
    var fn = $('regFirstName'); if (fn) fn.addEventListener('input', function () { $('ravInitial').textContent = fn.value.trim().charAt(0).toUpperCase() || '?'; });
    var form = $('registerForm'); if (form) form.addEventListener('reset', function () { setTimeout(function () { setChoice(null); $('ravInitial').textContent = '?'; }, 0); });
  }
  /* Appelés par le gestionnaire d'inscription d'index.html (2 lignes) */
  function signupData() { return choice && choice.kind === 'preset' ? { avatar_url: presetUrl(choice.n) } : {}; }
  async function afterSignUp(data, email) {
    var c = choice; if (!c || c.kind !== 'file') return;      // (choice est lu AVANT le reset() du formulaire)
    try {
      if (data && data.session && data.user) { await saveAvatarFor(data.user.id, c.blob); refresh(); return; }   // session ouverte : envoi immédiat
      localStorage.setItem(PENDING_KEY, JSON.stringify({ email: String(email || '').toLowerCase(), dataUrl: await blobToDataUrl(c.blob), t: Date.now() }));  // sinon : à la 1re connexion
    } catch (e) { try { localStorage.setItem(PENDING_KEY, JSON.stringify({ email: String(email || '').toLowerCase(), dataUrl: await blobToDataUrl(c.blob), t: Date.now() })); } catch (e2) {} }
  }
  var flushing = false;
  async function flushPending() {
    var u = usr(); if (flushing || !u || !sb()) return;
    var raw; try { raw = localStorage.getItem(PENDING_KEY); } catch (e) { return; }
    if (!raw) return;
    var p; try { p = JSON.parse(raw); } catch (e) { try { localStorage.removeItem(PENDING_KEY); } catch (e2) {} return; }
    if (!p || Date.now() - (p.t || 0) > 7 * 864e5) { try { localStorage.removeItem(PENDING_KEY); } catch (e) {} return; }
    if (String(u.email || '').toLowerCase() !== p.email) return;
    flushing = true;
    try { await saveAvatarFor(u.id, dataUrlToBlob(p.dataUrl)); localStorage.removeItem(PENDING_KEY); refresh(); } catch (e) { /* on réessaiera à la prochaine connexion */ } finally { flushing = false; }
  }

  /* ================= Chat : avatar de l'auteur dans les bulles ================= */
  var avCache = {}, avErrAt = 0, PALETTE = ['#059669', '#2563EB', '#D97706', '#7C3AED', '#DB2777', '#0891B2'];
  async function loadAvatars(posts) {
    var ids = []; (posts || []).forEach(function (p) { if (p.user_id && ids.indexOf(p.user_id) < 0) ids.push(p.user_id); });
    var now = Date.now(), c = sb(), need = ids.filter(function (id) { return !avCache[id] || now - avCache[id].t > 300000; });
    if (c && need.length && now - avErrAt > 60000) {
      try {
        var r = await c.from('profiles_public').select('user_id,avatar_url').in('user_id', need);
        if (r.error) avErrAt = now;                                    // table absente / droits : initiales seulement, on réessaie dans 1 min
        else { (r.data || []).forEach(function (row) { avCache[row.user_id] = { url: row.avatar_url || '', t: now }; }); need.forEach(function (id) { if (!avCache[id]) avCache[id] = { url: '', t: now }; }); }
      } catch (e) { avErrAt = now; }
    }
    var out = {}; ids.forEach(function (id) { out[id] = avCache[id] ? avCache[id].url : ''; }); return out;
  }
  function avatarHtml(uid, name, map) {
    var url = map && map[uid], h = 0, s = String(uid || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    var ini = String(name || '?').trim().charAt(0).toUpperCase() || '?';
    return '<span class="chat-av" style="background:' + PALETTE[h % PALETTE.length] + '" aria-hidden="true">' + esc(ini) +
      (okUrl(url) ? '<img src="' + esc(url) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">' : '') + '</span>';
  }

  /* ================= Chat : 📷 + réduction des grosses photos + agrandissement ================= */
  function sendToAttachInput(file) {
    var inp = $('communityFileInput'); if (!inp || !window.DataTransfer || typeof window.onAttachmentSelected !== 'function') return;
    var f = file instanceof File ? file : new File([file], 'photo-' + Date.now() + '.jpg', { type: file.type || 'image/jpeg' });
    var dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; window.onAttachmentSelected(inp);
  }
  function addChatCamera() {
    var bar = $('attachmentToolbar'), clip = bar && bar.querySelector('.chat-attach-btn');
    if (!bar || !clip || $('chatCamBtn') || !hasCamera()) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'chatCamBtn'; b.className = 'chat-attach-btn chat-cam-btn';
    b.title = 'Prendre une photo'; b.setAttribute('aria-label', 'Prendre une photo'); b.textContent = '📷';
    b.addEventListener('click', async function () { var f = await pickImage('camera', 'environment'); if (f) sendToAttachInput(f); });
    clip.insertAdjacentElement('afterend', b);
  }
  function wrapAttach() {
    var orig = window.onAttachmentSelected; if (typeof orig !== 'function' || orig.__rvWrapped) return;
    var wrapped = async function (input) {
      try {
        var f = input && input.files && input.files[0];
        if (f && /^image\//.test(f.type) && f.type !== 'image/gif' && f.size > 1.2 * 1024 * 1024 && window.DataTransfer) {
          var blob = await shrink(f, 1600, 0.82);
          if (blob && blob.size < f.size) { var dt = new DataTransfer(); dt.items.add(new File([blob], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: Date.now() })); input.files = dt.files; }
        }
      } catch (e) { /* on garde le fichier d'origine */ }
      return orig.call(this, input);
    };
    wrapped.__rvWrapped = true; window.onAttachmentSelected = wrapped;
  }
  function closeBox() { var b = $('rvLightbox'); if (b) b.remove(); }
  function openBox(src) {
    closeBox();
    var b = document.createElement('div'); b.id = 'rvLightbox'; b.className = 'rv-lightbox'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', 'Image agrandie');
    b.innerHTML = '<button type="button" class="rv-lb-x" aria-label="Fermer">✕</button><img alt="Image agrandie">'; b.querySelector('img').src = src;
    b.addEventListener('click', function (e) { if (e.target.tagName !== 'IMG') closeBox(); }); document.body.appendChild(b);
  }
  document.addEventListener('click', function (e) {
    var img = e.target.closest && e.target.closest('.chat-attachment img'); if (!img) return;
    e.stopPropagation(); e.preventDefault(); openBox(img.currentSrc || img.src);        // capture : remplace l'ancien window.open('_blank')
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeBox(); });

  /* ================= Init ================= */
  function init() {
    wrapAttach(); addChatCamera(); mountSignup(); refresh();
    var l = $('userLabel'); if (l) new MutationObserver(refresh).observe(l, { childList: true, characterData: true, subtree: true });
    var n = 0, t = setInterval(function () { refresh(); if (++n > 10) clearInterval(t); }, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.RevisioPhotos = { bind: bind, refresh: refresh, loadAvatars: loadAvatars, avatarHtml: avatarHtml, signupData: signupData, afterSignUp: afterSignUp, _pick: pickImage };
})();
