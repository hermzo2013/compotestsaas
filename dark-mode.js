/* ============================================================================
   dark-mode.js — Mode sombre / jour de Révisio (v2, compatible)
   ----------------------------------------------------------------------------
   Depuis cette version, la logique du thème est définie EN LIGNE dans index.html
   (<head>) : elle ne dépend plus d'un import dynamique qui pouvait échouer
   (hors ligne, cache du service worker, réseau instable) et faire « planter »
   le bouton. Ce fichier reste fourni pour compatibilité : il ne fait QUE définir
   window.DarkMode si index.html ne l'a pas déjà fait.

   API : init() · toggle() · enable() · disable() · isDark()
   Persistance : localStorage['revisio_theme'] = 'dark' | 'light'
   Sans choix explicite, on suit le thème du téléphone / de l'ordinateur.
   ============================================================================ */
(function () {
  'use strict';
  if (window.DarkMode) return;

  var KEY = 'revisio_theme', root = document.documentElement;
  function saved() { try { var v = localStorage.getItem(KEY); if (v === 'dark' || v === 'light') return v; } catch (e) {} return null; }
  function system() { try { return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; } catch (e) { return 'light'; } }
  function current() { return saved() || system(); }
  function apply(t) {
    var dark = (t === 'dark');
    root.classList.toggle('dark', dark);
    root.setAttribute('data-theme', t);
    root.style.colorScheme = t;
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', dark ? '#0F172A' : '#064E3B');
    var b = document.getElementById('darkModeBtn');
    if (b) {
      b.textContent = dark ? '☀️' : '🌙';
      b.setAttribute('aria-pressed', dark ? 'true' : 'false');
      b.setAttribute('aria-label', dark ? 'Désactiver le mode sombre' : 'Activer le mode sombre');
    }
    try { window.dispatchEvent(new CustomEvent('revisio:theme', { detail: t })); } catch (e) {}
  }
  function set(t) { try { localStorage.setItem(KEY, t); } catch (e) {} apply(t); }

  window.DarkMode = {
    init: function () { apply(current()); },
    enable: function () { set('dark'); },
    disable: function () { set('light'); },
    toggle: function () { set(root.classList.contains('dark') ? 'light' : 'dark'); },
    isDark: function () { return root.classList.contains('dark'); }
  };
  apply(current());
})();
