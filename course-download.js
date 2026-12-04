/* course-download.js — Bouton « Télécharger » des cours (navigateur ET APK). Chargé en defer, après mobile-ux.js : il remplace window.handleDownload.
   Ordre des méthodes :
   1) APK avec le pont natif  → window.Android.downloadFile(url, nom)   (DownloadManager d'Android : dossier Téléchargements + notification de progression)
   2) APK avec le plugin Capacitor Filesystem, s'il est présent (non requis)
   3) Navigateur              → fetch + Blob + a[download], avec barre de progression
   4) APK sans pont natif     → impossible d'enregistrer : on ouvre le fichier et on explique pourquoi (au lieu d'un message trompeur)
   Aucune dépendance. Le message affiché indique quelle méthode a servi : pratique pour vérifier le comportement dans l'APK. */
(function () {
  'use strict';

  function bridge() { try { var A = window.Android; return A && A.downloadFile ? A : null; } catch (e) { return null; } }
  function native() {
    try { var C = window.Capacitor; if (!C) return false; return typeof C.isNativePlatform === 'function' ? C.isNativePlatform() : (!!C.platform && C.platform !== 'web'); } catch (e) { return false; }
  }
  function fsPlugin() { try { return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem) || null; } catch (e) { return null; } }

  /* ---------- petit message avec barre de progression ---------- */
  var hideT = null;
  function toast(text, pct, sticky) {
    var el = document.getElementById('rvDlToast');
    if (!el) {
      el = document.createElement('div'); el.id = 'rvDlToast'; el.className = 'rv-dl-toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      el.innerHTML = '<span class="rv-dl-text"></span><span class="rv-dl-bar"><i></i></span>';
      document.body.appendChild(el);
    }
    el.querySelector('.rv-dl-text').textContent = text;
    var bar = el.querySelector('.rv-dl-bar');
    bar.style.display = typeof pct === 'number' ? 'block' : 'none';
    if (typeof pct === 'number') bar.firstChild.style.width = Math.max(0, Math.min(100, pct)) + '%';
    el.classList.add('show'); clearTimeout(hideT);
    if (!sticky) hideT = setTimeout(function () { el.classList.remove('show'); }, 5500);
  }

  function cleanName(url, filename) {
    var fromUrl = ''; try { fromUrl = decodeURIComponent(String(url).split('?')[0].split('#')[0].split('/').pop() || ''); } catch (e) {}
    var name = String(filename || fromUrl || 'cours.pdf').replace(/[\\/:*?"<>|]+/g, '_').replace(/^\.+/, '').trim() || 'cours.pdf';
    var ext = (fromUrl.match(/\.[a-z0-9]{2,5}$/i) || [''])[0];
    if (ext && !/\.[a-z0-9]{2,5}$/i.test(name)) name += ext;           // « Anatomie » → « Anatomie.pdf »
    return name;
  }
  function blobToBase64(blob) {
    return new Promise(function (ok, ko) { var r = new FileReader(); r.onloadend = function () { var d = String(r.result || ''); ok(d.slice(d.indexOf(',') + 1)); }; r.onerror = function () { ko(r.error); }; r.readAsDataURL(blob); });
  }
  /* fetch avec progression : renvoie un Blob */
  async function fetchBlob(url, onPct) {
    var res = await fetch(url); if (!res.ok) throw new Error('HTTP ' + res.status);
    var total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !res.body.getReader || !total) { var b = await res.blob(); onPct(100); return b; }
    var reader = res.body.getReader(), chunks = [], got = 0;
    for (;;) { var r = await reader.read(); if (r.done) break; chunks.push(r.value); got += r.value.length; onPct(Math.round(got * 100 / total)); }
    return new Blob(chunks, { type: res.headers.get('content-type') || 'application/octet-stream' });
  }

  async function handleDownload(url, filename) {
    if (!url) { alert("Fichier introuvable, contacte l'admin"); return; }
    var abs; try { abs = new URL(String(url), location.href).href; } catch (e) { alert("Lien du fichier invalide, contacte l'admin"); return; }   // le pont Java n'accepte que des URL http(s) absolues
    var name = cleanName(abs, filename), A = bridge(), isApp = native(), FS = fsPlugin();
    console.log('[download] window.Android =', typeof window.Android, '| pont downloadFile =', !!A, '| app native =', isApp, '| plugin Filesystem =', !!FS, '|', name);

    /* 1) Pont natif Android (DownloadManager) */
    if (A) {
      try {
        A.downloadFile(abs, name);
        toast('⬇️ Téléchargement lancé (pont Android) : « ' + name + ' ». Progression dans la barre de notifications ; le fichier ira dans Téléchargements.');
        return;
      } catch (e) { console.warn('[download] pont Android en échec, essai suivant :', e && e.message || e); }
    }
    /* 2) Plugin Capacitor Filesystem, s'il est installé (facultatif) */
    if (isApp && FS) {
      try {
        toast('Téléchargement…', 0, true);
        var data = await blobToBase64(await fetchBlob(abs, function (p) { toast('Téléchargement… ' + p + ' %', p, true); }));
        try { await FS.requestPermissions(); } catch (e) {}
        await FS.writeFile({ path: name, data: data, directory: 'DOCUMENTS' });
        toast('✅ « ' + name + ' » enregistré dans Documents.');
        return;
      } catch (e) { console.warn('[download] Filesystem en échec :', e && e.message || e); }
    }
    /* 4) APK sans pont natif ni plugin : un téléchargement par a[download]/Blob n'est pas géré par la WebView */
    if (isApp) {
      toast("⚠️ Cette version de l'application ne sait pas enregistrer les fichiers : le cours s'ouvre à la place. Installe la dernière version de l'APK pour pouvoir le télécharger.", undefined, true);
      setTimeout(function () { try { window.open(abs, '_blank'); } catch (e) {} }, 400);
      return;
    }
    /* 3) Navigateur : fetch + Blob + a[download] avec progression */
    try {
      toast('Téléchargement… 0 %', 0, true);
      var blob = await fetchBlob(abs, function (p) { toast('Téléchargement… ' + p + ' %', p, true); });
      var href = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = href; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(href); }, 4000);
      toast('✅ « ' + name + ' » téléchargé.');
    } catch (e) {
      console.warn('[download] repli : ouverture du fichier —', e && e.message || e);
      toast('Téléchargement impossible : le fichier s\u2019ouvre dans un nouvel onglet.');
      try { window.open(abs, '_blank', 'noopener'); } catch (x) {}
    }
  }

  function install() { window.handleDownload = handleDownload; }
  install();
  document.addEventListener('DOMContentLoaded', install);          // au cas où mobile-ux.js s'exécuterait après
  window.addEventListener('load', install);
  window.RevisioDownload = { diagnose: function () { return { androidBridge: !!bridge(), nativeApp: native(), filesystemPlugin: !!fsPlugin() }; } };
})();
