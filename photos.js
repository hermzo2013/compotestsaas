/* photos.js — Photo de profil + images du chat (Supabase Storage). Chargé en defer, après index.html / mobile-ux.js / profile.js.
   1) Avatar : bucket public « avatars », fichier {user_id}/avatar.jpg (écrasé à chaque changement), URL dans user_metadata.avatar_url,
      affichée dans le header, la page Profil et la modale « Mon profil ».
   2) Chat : on ne touche PAS à l'envoi existant (bucket « community_attachments »). On ajoute seulement
      (a) la réduction automatique des grosses photos avant l'envoi (limite actuelle : 5 Mo, or une photo de téléphone dépasse souvent 5 Mo)
      (b) un agrandissement dans l'app (window.open('_blank') ne fonctionne pas bien dans l'APK). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var BUCKET = 'avatars';
  var PUBLIC_RE = /^https:\/\/[^\s"'<>]+\/storage\/v1\/object\/public\/avatars\/[^\s"'<>]+$/;   // on n'affiche que nos propres URLs Storage

  function sb() { try { return typeof supabaseClient !== 'undefined' ? supabaseClient : null; } catch (e) { return null; } }
  function usr() { try { return typeof currentUser !== 'undefined' ? currentUser : null; } catch (e) { return null; } }

  /* ---------- Image → JPEG redimensionné (fonctionne navigateur + WebView Android) ---------- */
  function loadBitmap(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return viaImg(file); });
    }
    return viaImg(file);
  }
  function viaImg(file) {
    return new Promise(function (ok, ko) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); ok(im); };
      im.onerror = function () { URL.revokeObjectURL(url); ko(new Error('Image illisible.')); };
      im.src = url;
    });
  }
  function toJpeg(src, w, h, sx, sy, sw, sh, quality) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);   // fond blanc (PNG transparents)
    g.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    return new Promise(function (ok, ko) { c.toBlob(function (b) { b ? ok(b) : ko(new Error('Conversion impossible.')); }, 'image/jpeg', quality); });
  }
  async function squareAvatar(file, size) {                     // recadrage carré centré
    var bmp = await loadBitmap(file), w = bmp.width, h = bmp.height, s = Math.min(w, h);
    return toJpeg(bmp, size, size, (w - s) / 2, (h - s) / 2, s, s, 0.86);
  }
  async function shrink(file, maxSide, quality) {               // même cadrage, côté max limité
    var bmp = await loadBitmap(file), w = bmp.width, h = bmp.height, k = Math.min(1, maxSide / Math.max(w, h));
    return toJpeg(bmp, Math.round(w * k), Math.round(h * k), 0, 0, w, h, quality);
  }

  /* ---------- Affichage de l'avatar (header, page Profil, modale) ---------- */
  function targets() {
    var list = [$('profileBtn'), $('pfAvatar')];
    Array.prototype.forEach.call(document.querySelectorAll('.rv-profile-head .avatar-btn'), function (e) { list.push(e); });
    return list.filter(Boolean);
  }
  function paint(el, url) {
    var img = el.querySelector('img.av-img');
    if (!url) { if (img) img.remove(); el.classList.remove('has-photo'); return; }
    if (!img) { img = document.createElement('img'); img.className = 'av-img'; img.alt = ''; img.decoding = 'async'; el.appendChild(img); }
    if (img.getAttribute('src') !== url) img.src = url;
    img.onerror = function () { img.remove(); el.classList.remove('has-photo'); };   // URL cassée → on retombe sur l'initiale
    el.classList.add('has-photo');
  }
  function currentUrl() {
    var u = usr(), url = u && u.user_metadata && u.user_metadata.avatar_url;
    return (typeof url === 'string' && PUBLIC_RE.test(url)) ? url : '';
  }
  function refresh() { var url = currentUrl(); targets().forEach(function (el) { paint(el, url); }); }

  /* ---------- Changer ma photo ---------- */
  function msg(kind, text) { var el = $('pfPhotoMsg'); if (!el) return; el.className = 'notice' + (kind ? ' ' + kind : ''); el.textContent = text; }
  async function onPick(input) {
    var file = input.files && input.files[0]; input.value = '';
    if (!file) return;
    var c = sb(), u = usr(), btn = $('pfPhotoBtn');
    if (!c || !u) return msg('err', 'Session expirée : reconnecte-toi.');
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) return msg('err', 'Choisis une image (JPG, PNG, WebP).');
    if (file.size > 15 * 1024 * 1024) return msg('err', 'Image trop lourde (15 Mo maximum).');
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Envoi…'; msg('', 'Traitement de la photo…');
    try {
      var blob = await squareAvatar(file, 384);
      var path = u.id + '/avatar.jpg';                          // règle RLS : 1er dossier = id de l'utilisateur ; même chemin = ancienne photo écrasée
      var up = await c.storage.from(BUCKET).upload(path, blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' });
      if (up.error) throw up.error;
      var pub = c.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
      var url = pub + '?v=' + Date.now();                       // même chemin → on change le paramètre pour contourner le cache
      var r = await c.auth.updateUser({ data: { avatar_url: url } });   // fusionne user_metadata : nom, matricule, niveau intacts
      if (r.error) throw r.error;
      if (r.data && r.data.user) { try { currentUser = r.data.user; } catch (e) {} }
      refresh(); msg('ok', '✅ Photo mise à jour.');
    } catch (e) {
      msg('err', 'Erreur : ' + ((e && e.message) || 'envoi impossible.') + (/row-level|policy|not found|bucket/i.test((e && e.message) || '') ? ' (vérifie le script SQL du bucket « avatars »)' : ''));
    } finally { btn.disabled = false; btn.textContent = label; }
  }
  function bind() {                                              // appelé par profile.js à chaque ouverture de la modale
    var btn = $('pfPhotoBtn'), inp = $('pfPhotoInput');
    if (!btn || !inp || btn.dataset.bound) { refresh(); return; }
    btn.dataset.bound = '1';
    btn.addEventListener('click', function () { inp.click(); });
    inp.addEventListener('change', function () { onPick(inp); });
    refresh();
  }

  /* ---------- Chat : réduction des grosses photos avant envoi (l'envoi lui-même reste celui d'index.html) ---------- */
  function wrapAttach() {
    var orig = window.onAttachmentSelected;
    if (typeof orig !== 'function' || orig.__rvWrapped) return;
    var wrapped = async function (input) {
      try {
        var f = input && input.files && input.files[0];
        if (f && /^image\//.test(f.type) && f.type !== 'image/gif' && f.size > 1.2 * 1024 * 1024 && window.DataTransfer) {
          var blob = await shrink(f, 1600, 0.82);
          if (blob && blob.size < f.size) {
            var dt = new DataTransfer();
            dt.items.add(new File([blob], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: Date.now() }));
            input.files = dt.files;
          }
        }
      } catch (e) { /* en cas de souci on garde le fichier d'origine */ }
      return orig.call(this, input);
    };
    wrapped.__rvWrapped = true; window.onAttachmentSelected = wrapped;
  }

  /* ---------- Chat : agrandir une image dans l'app (remplace window.open('_blank'), peu fiable dans l'APK) ---------- */
  function closeBox() { var b = $('rvLightbox'); if (b) b.remove(); }
  function openBox(src) {
    closeBox();
    var b = document.createElement('div'); b.id = 'rvLightbox'; b.className = 'rv-lightbox'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', 'Image agrandie');
    b.innerHTML = '<button type="button" class="rv-lb-x" aria-label="Fermer">✕</button><img alt="Image agrandie">';
    b.querySelector('img').src = src;
    b.addEventListener('click', function (e) { if (e.target.tagName !== 'IMG') closeBox(); });
    document.body.appendChild(b);
  }
  document.addEventListener('click', function (e) {
    var img = e.target.closest && e.target.closest('.chat-attachment img');
    if (!img) return;
    e.stopPropagation(); e.preventDefault();                    // phase de capture : l'ancien onclick (window.open) ne s'exécute plus
    openBox(img.currentSrc || img.src);
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeBox(); });

  /* ---------- Init ---------- */
  function init() {
    wrapAttach(); refresh();
    var l = $('userLabel');                                      // change à la connexion / déconnexion
    if (l) new MutationObserver(refresh).observe(l, { childList: true, characterData: true, subtree: true });
    var s = 0, t = setInterval(function () { refresh(); if (++s > 10) clearInterval(t); }, 1000);   // filet : session chargée après coup
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.RevisioPhotos = { bind: bind, refresh: refresh };
})();
