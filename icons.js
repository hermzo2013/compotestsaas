/* =====================================================================
   icons.js — Icônes SVG fines (style Feather / Lucide) à la place des emojis
   Chargé en defer depuis index.html (1 ligne) : le reste vit ici, index.html ne grossit pas.

   CE QUE FAIT CE FICHIER
   1. Contient le jeu d'icônes (trait fin 2 px, currentColor : suit la couleur du texte, clair/sombre, actif/inactif).
   2. Remplace l'emoji placé EN TÊTE d'un bouton / onglet / lien-bouton par l'icône SVG correspondante
      (« 🗑️ Supprimer » → [icône corbeille] Supprimer), y compris pour les boutons créés plus tard par les gabarits JS
      (observateur de mutations). Un emoji sans icône associée reste tel quel : rien ne casse.
   3. Met une icône dans les 4 onglets du menu du bas (<i class="tab-ico">), en gardant l'ancien rendu en secours si ce script ne charge pas.
   4. Expose window.RevisioIcons { svg(name), make(name), upgrade(racine), parse(texte) } pour les futurs gabarits.

   CE QUI N'EST JAMAIS TOUCHÉ
   - Le contenu des quiz (#examBody, .exam-options, textes d'options en édition) : un « ✓ » ou un emoji y est du CONTENU, pas de l'interface.
   - Tout élément portant data-no-icons (ou son contenu), et tout ce qui n'est pas un contrôle (titres, paragraphes, messages…).
   ===================================================================== */
(function () {
  'use strict';

  /* ---------------- 1) Jeu d'icônes : contenu interne d'un <svg viewBox="0 0 24 24"> ---------------- */
  var ICONS = {
    'play': '<polygon points="5 3 19 12 5 21 5 3"/>',
    'stop': '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    'edit': '<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>',
    'trash': '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
    'user': '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    'bell': '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    'inbox': '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    'mail': '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
    'search': '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    'moon': '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    'sun': '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
    'sliders': '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    'key': '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
    'lock': '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    'unlock': '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    'upload': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    'log-out': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    'plus': '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    'check': '<polyline points="20 6 9 17 4 12"/>',
    'check-circle': '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
    'x': '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    'refresh': '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
    'undo': '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
    'save': '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
    'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    'clipboard': '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/>',
    'book-open': '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    'layers': '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    'code': '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    'folder': '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    'flask': '<path d="M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2"/><path d="M8.5 2h7"/><path d="M7 16h10"/>',
    'bar-chart': '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    'trending-up': '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
    'crown': '<path d="M2 4l3 12h14l3-12-6 5-4-6-4 6-6-5z"/><path d="M5 20h14"/>',
    'bot': '<path d="M12 8V4H8"/><rect x="4" y="8" width="16" height="12" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
    'help-circle': '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    'smartphone': '<rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
    'record': '<circle cx="12" cy="12" r="6" fill="currentColor"/>',
    'paperclip': '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    'mic': '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>',
    'megaphone': '<path d="M3 11l18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    'plug': '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"/>',
    'target': '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    'home': '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    'lightbulb': '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/>',
    'star': '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    'alert-triangle': '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    'camera': '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
    'award': '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
    'thumbs-up': '<path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/>',
    'send': '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    'arrow-left': '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    'arrow-right': '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    'arrow-up': '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
    'grid': '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
    'clock': '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    'globe': '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    'message-circle': '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>'
  };

  /* ---------------- 2) Emoji (ou symbole) → icône. Les clés sont écrites sans le sélecteur de variante U+FE0F. ---------------- */
  var EMOJI = {
    '🗑': 'trash', '✖': 'x', '✕': 'x', '❌': 'x', '🔄': 'refresh', '↻': 'refresh', '♻': 'refresh', '💾': 'save', '🔑': 'key', '🔓': 'unlock', '🔒': 'lock',
    '←': 'arrow-left', '➡': 'arrow-right', '➤': 'send', '↩': 'undo', '↑': 'arrow-up', '⬇': 'download', '📥': 'download', '📤': 'upload',
    '📄': 'file-text', '📝': 'file-text', '📋': 'clipboard', '▶': 'play', '⏹': 'stop', '✅': 'check-circle', '✓': 'check', '➕': 'plus',
    '📬': 'inbox', '📩': 'mail', '✉': 'mail', '🔍': 'search', '⚙': 'sliders', '📚': 'layers', '🧩': 'code', '📂': 'folder', '🧪': 'flask', '📊': 'bar-chart',
    '👑': 'crown', '🤖': 'bot', '👤': 'user', '🔔': 'bell', '🌙': 'moon', '☀': 'sun', '❓': 'help-circle', '📱': 'smartphone', '🔴': 'record', '📎': 'paperclip',
    '🎤': 'mic', '📢': 'megaphone', '📣': 'megaphone', '🔌': 'plug', '🎯': 'target', '🏠': 'home', '💡': 'lightbulb', '⭐': 'star', '⚠': 'alert-triangle',
    '📷': 'camera', '🏆': 'award', '👍': 'thumbs-up', '✏': 'edit', '🌐': 'globe', '💬': 'message-circle', '🚪': 'log-out'
  };
  var EMOJI_RE = new RegExp('^\\s*(' + Object.keys(EMOJI).map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')\uFE0F?\\s*', 'u');

  /* Icône posée devant le texte d'un contrôle repéré par son id (quand il n'avait pas d'emoji) */
  var BY_ID = { logoutBtn: 'log-out' };
  /* Onglets du menu du bas : nom de l'icône par data-tab */
  var TAB = { library: 'grid', courses: 'book-open', history: 'clock', progress: 'trending-up', create: 'layers', 'import-html': 'code', profile: 'user' };

  /* Contrôles traités / zones protégées */
  var CONTROL = 'button, summary, .tab, .admin-tab-btn, .level-filter, [role="button"], a[class*="btn"]';
  var EXCLUDE = '[data-no-icons], #examBody, .exam-options, .edit-opt-text, textarea, input';

  /* ---------------- 3) Fabrication des SVG ---------------- */
  var tpl = document.createElement('template');
  function markup(name, cls) {
    var inner = ICONS[name]; if (!inner) return '';
    return '<svg class="' + (cls || 'icon') + '" data-icon="' + name + '" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + inner + '</svg>';
  }
  function make(name, cls) { tpl.innerHTML = markup(name, cls); return tpl.content.firstChild; }

  /** « 🗑️ Supprimer » → { name:'trash', rest:'Supprimer' } ; null si le texte ne commence pas par un emoji connu. */
  function parse(text) {
    var m = EMOJI_RE.exec(String(text || '')); if (!m) return null;
    var key = m[1].replace(/\uFE0F/g, '');
    return EMOJI[key] ? { name: EMOJI[key], rest: String(text).slice(m[0].length) } : null;
  }

  /* ---------------- 4) Remplacement dans un contrôle ---------------- */
  function firstMeaningfulText(el) {
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 8) continue;                                   // commentaire
      if (n.nodeType === 3) { if (/\S/.test(n.nodeValue)) return n; continue; }
      return null;                                                      // un élément en premier : on ne touche pas
    }
    return null;
  }
  function hasOwnIcon(el) { for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.getAttribute && n.getAttribute('data-icon')) return true; return false; }

  function upgradeControl(el) {
    if (!el || el.nodeType !== 1 || !el.matches || (el.closest && el.closest(EXCLUDE))) return;

    // Onglets du menu du bas : l'icône va DANS <i class="tab-ico"> (le masque CSS d'origine reste en secours)
    if (el.classList.contains('tab') && el.parentNode && el.parentNode.classList.contains('tabs')) {
      var holder = el.querySelector('.tab-ico'), tn = TAB[el.getAttribute('data-tab')];
      if (holder && tn && !holder.firstChild) holder.appendChild(make(tn));
    }

    var t = firstMeaningfulText(el);
    var p = t && parse(t.nodeValue);
    if (p) {
      t.nodeValue = p.rest;
      el.insertBefore(make(p.name), t);
      el.classList.add('has-ico');
      if (!/\S/.test(el.textContent) && !el.getAttribute('aria-label') && el.getAttribute('title')) el.setAttribute('aria-label', el.getAttribute('title'));   // bouton icône seule : nom accessible
      return;
    }
    var id = el.id && BY_ID[el.id];
    if (id && !hasOwnIcon(el)) { el.insertBefore(make(id), el.firstChild); el.classList.add('has-ico'); }
    var di = el.getAttribute && el.getAttribute('data-icon');                  // déclaratif : <button data-icon="plus">Ajouter</button>
    if (di && ICONS[di] && !hasOwnIcon(el)) { el.insertBefore(make(di), el.firstChild); el.classList.add('has-ico'); }
  }

  function upgradeTree(root) {
    if (root && root.nodeType === 3) root = root.parentElement;
    if (!root || root.nodeType !== 1) return;
    if (root.closest) { var c = root.closest(CONTROL); if (c) upgradeControl(c); }
    var list = root.querySelectorAll ? root.querySelectorAll(CONTROL) : [];
    for (var i = 0; i < list.length; i++) upgradeControl(list[i]);
  }

  /* ---------------- 5) Observateur : boutons créés / réécrits plus tard ---------------- */
  var queue = [], scheduled = false;
  function schedule() {
    if (scheduled) return; scheduled = true;
    (window.requestAnimationFrame || setTimeout)(function () { scheduled = false; var items = queue; queue = []; for (var i = 0; i < items.length; i++) upgradeTree(items[i]); });
  }
  function start() {
    document.documentElement.classList.add('rv-icons');                 // le CSS n'enlève les anciens masques qu'à partir d'ici
    upgradeTree(document.body);
    if (typeof MutationObserver === 'undefined') return;
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'childList') { for (var j = 0; j < m.addedNodes.length; j++) queue.push(m.addedNodes[j]); }
        else queue.push(m.target);
      }
      schedule();
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  window.RevisioIcons = { svg: markup, make: make, upgrade: upgradeTree, parse: parse, names: Object.keys(ICONS), emojis: Object.keys(EMOJI), _icons: ICONS, _emoji: EMOJI };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
