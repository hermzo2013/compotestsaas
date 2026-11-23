// table-quiz.js — Nettoyage et préparation des tableaux HTML pour l'import de quiz
(function (root) {
  'use strict';

  /**
   * Nettoie un élément HTML contenant un tableau à remplir.
   * - Supprime les classes et styles inutiles.
   * - Remplace les <input> par une version propre, avec un id stable.
   * - Supprime les boutons, scripts, etc.
   * 
   * @param {HTMLElement} element - L'élément DOM à nettoyer
   * @param {Object} options - { inputHandler, keepValue }
   * @returns {String} Le HTML nettoyé
   */
  function sanitize(element, options) {
    if (!element) return '';
    var clone = element.cloneNode(true);

    // 1. Supprimer les éléments inutiles
    var removeSelectors = 'script, style, noscript, button, .btn, .no-print, .corrige, .solution, .feedback';
    clone.querySelectorAll(removeSelectors).forEach(function (el) {
      if (el.parentNode) el.parentNode.removeChild(el);
    });

    // 2. Gérer les inputs
    if (options && typeof options.inputHandler === 'function') {
      clone.querySelectorAll('input').forEach(function (inp) {
        var type = (inp.getAttribute('type') || 'text').toLowerCase();
        // On ne garde que les inputs de type text, number, etc. (pas les radio/checkbox)
        if (type !== 'radio' && type !== 'checkbox') {
          var newId = options.inputHandler(inp);
          if (newId) {
            inp.setAttribute('data-input-id', newId);
            inp.removeAttribute('id');
            inp.removeAttribute('name');
            inp.removeAttribute('value'); // On ne garde pas la valeur par défaut
            inp.setAttribute('type', 'text');
            inp.setAttribute('placeholder', '?');
          } else {
            // Si l'input n'a pas de réponse associée, on le retire
            if (inp.parentNode) inp.parentNode.removeChild(inp);
          }
        }
      });
    }

    // 3. Supprimer les attributs de style et de classe (sauf sur le tableau)
    clone.querySelectorAll('*').forEach(function (el) {
      el.removeAttribute('style');
      // On garde les classes sur les tableaux et cellules pour le style, mais on les nettoie
      if (el.tagName.toLowerCase() !== 'table' && el.tagName.toLowerCase() !== 'td' && el.tagName.toLowerCase() !== 'th') {
        el.removeAttribute('class');
      }
    });

    return clone.innerHTML;
  }

  // Exposer l'API
  root.TableQuiz = {
    sanitize: sanitize,
    version: '1.0.0'
  };

})(typeof window !== 'undefined' ? window : this);