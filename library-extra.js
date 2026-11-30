/* library-extra.js — Bibliothèque : bouton « Actualiser », rafraîchissement automatique, quiz désactivés (admin).
   Ne remplace rien : lit libraryCache / libraryState / isAdmin d'index.html et appelle loadLibrary(), fetchLibraryPage(), fetchWithAuth()
   et renderLibraryList() existants. Chargé en defer, après index.html. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var AUTO_MS = 30000;                         // rafraîchissement automatique (bibliothèque visible uniquement)
  var busy = false, lastOk = 0;

  function admin() { try { return typeof isAdmin !== 'undefined' && isAdmin === true; } catch (e) { return false; } }
  function logged() { try { return typeof currentUser !== 'undefined' && !!currentUser; } catch (e) { return false; } }
  function cache() { try { return libraryCache || []; } catch (e) { return []; } }
  function pageSize() { try { return LIBRARY_PAGE_SIZE; } catch (e) { return 20; } }
  function libVisible() { var t = $('tab-library'); return !!t && !t.classList.contains('hide'); }
  function hhmm(d) { return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

  /* ================= Actualiser ================= */
  function setStatus(text, spin) {
    var s = $('rvLibStatus'), b = $('rvLibRefresh');
    if (s) { s.textContent = text; s.classList.toggle('busy', !!spin); }
    if (b) { b.disabled = !!spin; b.classList.toggle('spin', !!spin); }
  }
  function sig(list) {                          // empreinte de la 1re page : id, actif, nb de questions, titre
    return (list || []).map(function (q) { return [q.id, q.is_active === false ? 0 : 1, (q.questions || []).length, q.title].join('|'); }).join('§');
  }
  async function refresh(manual) {
    if (busy || !logged()) return;
    busy = true; setStatus('Mise à jour…', true);
    try {
      if (!navigator.onLine) throw new Error('offline');
      window.__quizzesDirty = true;             // ajoute un paramètre anti-cache à la requête
      if (manual) {
        await loadLibrary();
      } else {                                  // automatique : on ne touche à l'écran QUE si quelque chose a changé
        var data = await fetchLibraryPage(1);
        var before = sig(cache().slice(0, pageSize()));
        var after = sig(data.quizzes);
        var total = Number(data.total || (data.quizzes || []).length);
        if (before !== after || total !== Number(libraryState.total)) { window.__quizzesDirty = true; await loadLibrary(); }
      }
      lastOk = Date.now(); setStatus('À jour · ' + hhmm(new Date()), false);
    } catch (e) {
      setStatus(!navigator.onLine ? 'Hors ligne' : 'Échec de la mise à jour', false);
    } finally { busy = false; var b = $('rvLibRefresh'); if (b) b.disabled = false; }
  }
  function mountBar() {
    var panel = $('tab-library') && $('tab-library').querySelector('.panel'), before = $('libraryFilters');
    if (!panel || !before || $('rvLibBar')) return;
    var bar = document.createElement('div'); bar.id = 'rvLibBar'; bar.className = 'rv-lib-bar';
    bar.innerHTML = '<button type="button" id="rvLibRefresh" class="rv-lib-refresh" aria-label="Actualiser la bibliothèque"><span class="rv-spin" aria-hidden="true">🔄</span> Actualiser</button>' +
      '<span id="rvLibStatus" class="rv-lib-status" role="status" aria-live="polite"></span>';
    panel.insertBefore(bar, before);
    $('rvLibRefresh').addEventListener('click', function () { refresh(true); });
  }

  /* ================= Désactiver / Réactiver (admin) ================= */
  var toggling = {};
  async function toggle(id) {
    if (toggling[id]) return;
    var q = cache().filter(function (x) { return x.id === id; })[0]; if (!q) return;
    var next = q.is_active === false;           // masqué → on réactive ; sinon on désactive
    if (!next && !confirm('Désactiver « ' + (q.title || 'ce quiz') + ' » ?\nIl disparaît de la bibliothèque des étudiants, sans être supprimé. Tu pourras le réactiver ici.')) return;
    toggling[id] = true;
    try {
      await fetchWithAuth('/api/quizzes/' + encodeURIComponent(id) + '/active', { is_active: next }, 'PATCH');
      q.is_active = next; window.__quizzesDirty = true;
      renderLibraryList();
    } catch (e) { alert('❌ ' + (e && e.message ? e.message : 'Action impossible.')); }
    finally { delete toggling[id]; }
  }
  var decorating = false;
  function decorate() {
    if (!admin() || decorating) return;
    var list = $('libraryList'); if (!list) return;
    decorating = true;
    try {
      Array.prototype.forEach.call(list.querySelectorAll('.quiz-select-checkbox[data-quiz-id]'), function (cb) {
        var id = cb.getAttribute('data-quiz-id'), item = cb.closest('.rv-card, .library-item'); if (!item) return;
        var q = cache().filter(function (x) { return x.id === id; })[0]; if (!q) return;
        var off = q.is_active === false;
        item.classList.toggle('rv-inactive', off);
        var title = item.querySelector('.rv-title') || item.querySelector('div[style*="font-weight:700"]');
        var badge = item.querySelector('.rv-hidden-badge');
        if (off && title && !badge) { badge = document.createElement('span'); badge.className = 'rv-hidden-badge'; badge.textContent = 'Masqué'; badge.title = 'Invisible pour les étudiants'; title.appendChild(badge); }
        else if (!off && badge) badge.remove();
        var btn = item.querySelector('.rv-active-btn');
        if (!btn) {
          var menu = item.querySelector('.rv-more-menu'), legacy = !menu;
          btn = document.createElement('button'); btn.type = 'button'; btn.className = 'rv-active-btn' + (legacy ? ' btn-icon' : '');
          btn.addEventListener('click', function (e) { e.stopPropagation(); toggle(id); });
          if (menu) menu.insertBefore(btn, menu.querySelector('.danger') || null);
          else { var acts = item.querySelector('div[style*="display:flex"]'); (acts || item).appendChild(btn); }
        }
        btn.textContent = off ? '✅ Réactiver' : '🚫 Désactiver';
        btn.title = off ? 'Rendre ce quiz visible aux étudiants' : 'Masquer ce quiz aux étudiants (sans le supprimer)';
      });
    } finally { decorating = false; }
  }

  /* ================= Init ================= */
  function init() {
    mountBar();
    var list = $('libraryList');
    if (list) {
      var mo = new MutationObserver(function () { mo.disconnect(); decorate(); mo.observe(list, { childList: true, subtree: true }); });
      mo.observe(list, { childList: true, subtree: true });
    }
    setInterval(function () { if (document.visibilityState === 'visible' && libVisible() && logged()) refresh(false); }, AUTO_MS);
    document.addEventListener('visibilitychange', function () {       // retour dans l'app (APK, autre onglet) : rattrapage immédiat
      if (document.visibilityState === 'visible' && libVisible() && logged() && Date.now() - lastOk > 10000) refresh(false);
    });
    window.addEventListener('online', function () { if (libVisible() && logged()) refresh(false); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.RevisioLibrary = { refresh: refresh, decorate: decorate };
})();
