/* =====================================================================
   pdf-export.js — MODULE 2 : export PDF du quiz (« vierge » et « correction »)
   API inchangée : window.PdfExport.exportQuiz(quiz, 'vierge' | 'correction')
   (appelée par les boutons #exportQuizBtn / #exportCorrectionBtn d'index.html)

   POURQUOI ça ne faisait « rien » dans l'APK
   - L'ancienne version terminait par doc.save() : ça marche dans un navigateur, mais la WebView Android
     ignore silencieusement un téléchargement déclenché par Blob / a[download].
   - Le pont natif window.Android.downloadFile(url, nom) n'accepte QUE des URL http(s) (DownloadManager) :
     on ne peut pas lui passer du base64 ni une URL blob: directement.
   - Les erreurs étaient avalées : aucun message, aucun loader.

   COMMENT c'est géré maintenant
   1. Loader « Génération en cours... » pendant tout le travail (toujours retiré, même en cas d'erreur).
   2. PDF construit avec jsPDF (chargé à la demande, aucune dépendance supplémentaire).
   3. Livraison :
        • Navigateur : Blob + a[download]                                   (aucun serveur)
        • APK (pont présent) : PDF converti en base64 → POST /api/pdf-temp → URL à usage limité (5 min)
                               → window.Android.downloadFile(url, nom)       (dossier Téléchargements)
        • APK sans pont : partage natif (Web Share API) si dispo, sinon message clair (plus de silence).
   Aucun plugin Capacitor (Filesystem / FileOpener) n'est requis.
   ===================================================================== */
(function () {
  'use strict';

  var JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';

  /* ---------- Environnement ---------- */
  function bridge() { try { var A = window.Android; return A && typeof A.downloadFile === 'function' ? A : null; } catch (e) { return null; } }
  function isNativeApp() {
    try { var C = window.Capacitor; if (!C) return false; return typeof C.isNativePlatform === 'function' ? C.isNativePlatform() : (!!C.platform && C.platform !== 'web'); } catch (e) { return false; }
  }
  function apiBase() { try { return typeof API_BASE !== 'undefined' ? API_BASE : ''; } catch (e) { return ''; } }
  async function authToken() {
    try {
      var s = await supabaseClient.auth.getSession();   // « supabaseClient » est une variable globale (let) d'index.html
      return s && s.data && s.data.session && s.data.session.access_token || null;
    } catch (e) { return null; }
  }

  /* ---------- Loader « Génération en cours... » ---------- */
  function showLoader(text) {
    hideLoader();
    if (!document.getElementById('rvPdfLoaderStyle')) {
      var st = document.createElement('style'); st.id = 'rvPdfLoaderStyle';
      st.textContent =
        '.rv-pdf-loader{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.55)}' +
        '.rv-pdf-box{display:flex;align-items:center;gap:14px;padding:18px 22px;border-radius:14px;background:#fff;color:#0F172A;font:600 15px system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.35)}' +
        'html.dark .rv-pdf-box{background:#1E293B;color:#F1F5F9}' +
        '.rv-pdf-spin{width:22px;height:22px;border-radius:50%;border:3px solid #A7F3D0;border-top-color:#059669;animation:rvPdfSpin .8s linear infinite}' +
        '@keyframes rvPdfSpin{to{transform:rotate(360deg)}}' +
        '.rv-pdf-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:100001;max-width:min(92vw,420px);padding:12px 16px;border-radius:12px;background:#0F172A;color:#fff;font:600 14px system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.4);text-align:center}';
      document.head.appendChild(st);
    }
    var o = document.createElement('div');
    o.id = 'rvPdfLoader'; o.className = 'rv-pdf-loader'; o.setAttribute('role', 'status'); o.setAttribute('aria-live', 'polite');
    o.innerHTML = '<div class="rv-pdf-box"><span class="rv-pdf-spin" aria-hidden="true"></span><span></span></div>';
    o.querySelector('span:last-child').textContent = text || 'Génération en cours...';
    document.body.appendChild(o);
  }
  function hideLoader() { var o = document.getElementById('rvPdfLoader'); if (o) o.remove(); }
  function toast(msg, ms) {
    var old = document.getElementById('rvPdfToast'); if (old) old.remove();
    var t = document.createElement('div'); t.id = 'rvPdfToast'; t.className = 'rv-pdf-toast'; t.setAttribute('role', 'status');
    t.textContent = msg; document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.remove(); }, ms || 6000);
  }

  /* ---------- jsPDF à la demande ---------- */
  var jsPdfPromise = null;
  function loadJsPdf() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (jsPdfPromise) return jsPdfPromise;
    jsPdfPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      var timer = setTimeout(function () { jsPdfPromise = null; reject(new Error('Chargement de jsPDF trop long (connexion ?)')); }, 20000);
      s.src = JSPDF_URL;
      s.onload = function () { clearTimeout(timer); if (window.jspdf && window.jspdf.jsPDF) resolve(window.jspdf.jsPDF); else { jsPdfPromise = null; reject(new Error('jsPDF indisponible')); } };
      s.onerror = function () { clearTimeout(timer); jsPdfPromise = null; reject(new Error('Impossible de charger jsPDF (vérifie ta connexion)')); };
      document.head.appendChild(s);
    });
    return jsPdfPromise;
  }

  /* ---------- Texte compatible avec les polices PDF standard (Latin-1) ----------
     helvetica ne sait pas dessiner ’ “ ” – … œ ✓ α β ≥ ni les emojis : sans ce nettoyage ils sortent en caractères illisibles. */
  var MAP = { '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u0153': 'oe', '\u0152': 'OE',
    '\u2265': '>=', '\u2264': '<=', '\u2192': '->', '\u2190': '<-', '\u202F': ' ', '\u2009': ' ', '\u2022': '-', '\u2713': 'v', '\u2714': 'v',
    '\u03B1': 'alpha', '\u03B2': 'beta', '\u03B3': 'gamma', '\u03B4': 'delta', '\u03BC': '\u00B5', '\u0394': 'Delta', '\u2212': '-', '\u2260': '!=', '\u2248': '~' };
  function clean(v) {
    var s = String(v == null ? '' : v).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
    var out = '';
    for (var ch of s) {
      if (MAP[ch] !== undefined) out += MAP[ch];
      else if (ch === '\n') out += ch;
      else if (ch === '\t' || ch === '\u00A0') out += ' ';
      else if (ch.codePointAt(0) < 256) out += ch;
      /* sinon (emoji, symboles) : ignoré */
    }
    return out.replace(/ {2,}/g, ' ').trim();
  }
  function fileSafe(s) { return clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'quiz'; }
  function asArray(c) { return Array.isArray(c) ? c : (c === undefined || c === null || c === '' ? [] : [c]); }

  /* ---------- Construction du PDF ---------- */
  async function buildPdf(quiz, mode) {
    var jsPDF = await loadJsPdf();
    var doc = new jsPDF({ unit: 'mm', format: 'a4' });
    var W = 210, M = 15, BOTTOM = 280, TEXTW = W - M * 2;
    var y = 0, correction = (mode === 'correction');

    function ensure(h) { if (y + h > BOTTOM) { doc.addPage(); y = 20; } }
    function lines(text, width, size, style) {
      doc.setFont('helvetica', style || 'normal'); doc.setFontSize(size);
      return doc.splitTextToSize(clean(text), width);
    }

    /* bandeau */
    doc.setFillColor(6, 78, 59); doc.rect(0, 0, W, 20, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text('Revisio', M, 13);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(correction ? 'Correction' : 'Quiz vierge', W - M, 13, { align: 'right' });
    doc.setTextColor(0, 0, 0);
    y = 31;

    /* titre */
    lines(quiz.title || 'Quiz', TEXTW, 16, 'bold').forEach(function (l) { doc.text(l, M, y); y += 7; });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(100, 100, 100);
    doc.text(quiz.questions.length + ' question(s)  -  genere le ' + new Date().toLocaleDateString('fr-FR'), M, y); y += 7;
    if (!correction) { doc.text('Nom : ______________________________        Date : ______________', M, y); y += 8; }
    doc.setTextColor(0, 0, 0); y += 2;

    quiz.questions.forEach(function (q, i) {
      var opts = Array.isArray(q.options) ? q.options : [];
      var correct = asArray(q.correct);

      /* énoncé */
      var ql = lines('Q' + (i + 1) + '. ' + (q.text || q.question || ''), TEXTW, 11, 'bold');
      ensure(ql.length * 5 + 14);          // évite un énoncé orphelin en bas de page
      ql.forEach(function (l) { ensure(6); doc.text(l, M, y); y += 5; });
      y += 2;

      if (q.type === 'table') {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(10); doc.setTextColor(100, 100, 100);
        ensure(6); doc.text('(Question a tableau : a completer dans l\'application)', M + 3, y); y += 6;
        doc.setTextColor(0, 0, 0);
      } else if (opts.length) {
        opts.forEach(function (opt, j) {
          var ok = correction && correct.indexOf(j) !== -1;
          var ol = lines(String.fromCharCode(65 + j) + '. ' + opt, TEXTW - 8, 10, ok ? 'bold' : 'normal');
          ensure(ol.length * 4.6 + 2);
          if (ok) { doc.setFillColor(209, 250, 229); doc.rect(M - 1, y - 4, TEXTW + 2, ol.length * 4.6 + 1, 'F'); doc.setTextColor(6, 95, 70); }
          else doc.setTextColor(30, 41, 59);
          ol.forEach(function (l) { doc.text(l, M + 3, y); y += 4.6; });
          doc.setTextColor(0, 0, 0);
          y += 0.8;
        });
        if (correction && correct.length) {   // lettres de la/les bonne(s) réponse(s) : lisible même sans couleur (impression N&B)
          ensure(6); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(6, 95, 70);
          doc.text('Bonne(s) reponse(s) : ' + correct.map(function (c) { return typeof c === 'number' ? String.fromCharCode(65 + c) : clean(c); }).join(', '), M + 3, y);
          doc.setTextColor(0, 0, 0); y += 5;
        }
      } else {                                // réponse courte
        if (correction) {
          var ans = lines('Reponse : ' + (correct.length ? correct.join(' / ') : (q.answer || '-')), TEXTW - 8, 10, 'bold');
          doc.setTextColor(6, 95, 70); ans.forEach(function (l) { ensure(5); doc.text(l, M + 3, y); y += 4.6; }); doc.setTextColor(0, 0, 0);
        } else {
          ensure(10); doc.setDrawColor(160, 160, 160); doc.line(M + 3, y + 4, W - M, y + 4); y += 10;
        }
      }

      if (correction && q.explanation) {
        var el = lines('Explication : ' + q.explanation, TEXTW - 8, 9, 'normal');
        ensure(el.length * 4.2 + 6);
        doc.setFillColor(243, 244, 246); doc.rect(M, y - 3, TEXTW, el.length * 4.2 + 4, 'F');
        doc.setTextColor(75, 85, 99);
        el.forEach(function (l) { doc.text(l, M + 4, y); y += 4.2; });
        doc.setTextColor(0, 0, 0); y += 3;
      }
      y += 5;
    });

    /* pied de page : numéros */
    var n = doc.getNumberOfPages();
    for (var p = 1; p <= n; p++) {
      doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(140, 140, 140);
      doc.text('Revisio  -  page ' + p + ' / ' + n, W / 2, 292, { align: 'center' });
    }
    doc.setTextColor(0, 0, 0);
    return doc.output('blob');
  }

  /* ---------- Livraison ---------- */
  function blobToBase64(blob) {
    return new Promise(function (ok, ko) {
      var r = new FileReader();
      r.onloadend = function () { var d = String(r.result || ''); ok(d.slice(d.indexOf(',') + 1)); };
      r.onerror = function () { ko(r.error || new Error('Lecture du PDF impossible')); };
      r.readAsDataURL(blob);
    });
  }

  /* APK : le PDF (base64) est déposé sur le serveur pour 5 min ; le pont Android télécharge l'URL obtenue. */
  async function deliverViaBridge(A, blob, fname) {
    var token = await authToken();
    if (!token) throw new Error('Session expirée. Reconnecte-toi.');
    var res = await fetch(apiBase() + '/api/pdf-temp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ name: fname, data: await blobToBase64(blob) })
    });
    var json = await res.json().catch(function () { return {}; });
    if (!res.ok || !json.token) throw new Error(json.error || ('Serveur : erreur ' + res.status));
    var url = apiBase() + '/dl/' + encodeURIComponent(json.token) + '/' + encodeURIComponent(fname);
    A.downloadFile(url, fname);          // DownloadManager : notification + dossier Téléchargements
    return 'bridge';
  }

  function deliverViaBrowser(blob, fname) {
    var href = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = href; a.download = fname; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(href); }, 10000);
    return 'browser';
  }

  async function deliver(blob, fname) {
    var A = bridge();
    if (A) return deliverViaBridge(A, blob, fname);
    if (isNativeApp()) {                 // APK ancien (sans pont) : partage natif si possible
      try {
        var file = new File([blob], fname, { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: fname }); return 'share'; }
      } catch (e) { if (e && e.name === 'AbortError') return 'share'; }
      throw new Error("Cette version de l'application ne peut pas enregistrer de fichier. Installe la dernière version de l'APK.");
    }
    return deliverViaBrowser(blob, fname);
  }

  /* ---------- Point d'entrée ---------- */
  var busy = false;
  async function exportQuiz(quiz, mode) {
    if (busy) return;
    if (!quiz || !Array.isArray(quiz.questions) || !quiz.questions.length) { toast('Aucun quiz à exporter.'); return; }
    mode = mode === 'correction' ? 'correction' : 'vierge';
    busy = true;
    showLoader('Génération en cours...');
    try {
      var blob = await buildPdf(quiz, mode);
      var fname = 'Revisio_' + fileSafe(quiz.title) + '_' + (mode === 'correction' ? 'correction' : 'vierge') + '.pdf';
      var how = await deliver(blob, fname);
      toast(how === 'bridge' ? '⬇️ Téléchargement lancé : « ' + fname + ' » (dossier Téléchargements).'
          : how === 'share' ? '📄 PDF prêt.' : '✅ « ' + fname + ' » téléchargé.');
    } catch (e) {
      console.error('[PdfExport]', e);
      toast('Export PDF impossible : ' + (e && e.message ? e.message : 'erreur inconnue'), 8000);
    } finally {
      hideLoader();
      busy = false;
    }
  }

  window.PdfExport = { exportQuiz: exportQuiz, _clean: clean, _buildPdf: buildPdf };
})();
