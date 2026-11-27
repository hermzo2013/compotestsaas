/* community-page.js — Communauté en écran plein (chat). Aucune logique métier : loadCommunity, postMessage, pièces jointes,
   notes vocales, réponses et badge restent ceux d'index.html / community-voice.js. Ce fichier ne fait que :
   - afficher l'heure (HH:mm) dans les bulles           - remplacer 🎤 par ➤ quand il y a quelque chose à envoyer
   - agrandir le champ de saisie                         - bouton « retour » Android / navigateur, statut en ligne / hors ligne
   Chargé en defer, après index.html. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  function pad(n) { return String(n).padStart(2, '0'); }

  /* Heure de la bulle : « 14:45 » aujourd'hui, « 26/11 14:45 » sinon (utilisé par le gabarit de loadCommunity) */
  window.rvChatTime = function (iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    var t = pad(d.getHours()) + ':' + pad(d.getMinutes());
    return d.toDateString() === new Date().toDateString() ? t : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + t;
  };

  function init() {
    var page = $('communityPopup'); if (!page) return;
    var input = $('communityInput'), list = $('communityList');

    /* ➤ visible s'il y a du texte, une pièce jointe ou une note vocale prête ; 🎤 sinon (et pendant l'enregistrement) */
    function sync() {
      var rec = $('voiceRecorder'), pv = $('voicePreview'), att = $('attachmentPreview');
      var recording = !!rec && rec.style.display === 'flex';
      var has = !recording && ((input && input.value.trim().length > 0) ||
        (!!att && att.style.display !== '' && att.style.display !== 'none') || (!!pv && pv.style.display === 'flex'));
      page.classList.toggle('has-content', has);
      if (input) { input.style.height = 'auto'; input.style.height = Math.min(Math.max(input.scrollHeight, 44), 120) + 'px'; }
    }
    if (input) {
      ['input', 'focus', 'change'].forEach(function (ev) { input.addEventListener(ev, sync); });
      /* Clavier physique (ordinateur) : Entrée envoie, Maj+Entrée = nouvelle ligne. Sur mobile Entrée = nouvelle ligne. */
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(hover:hover) and (pointer:fine)').matches) {
          e.preventDefault(); if (typeof window.postMessage === 'function' && page.classList.contains('has-content')) window.postMessage();
        }
      });
    }
    var mo = new MutationObserver(sync);
    ['attachmentPreview', 'voiceRecorder', 'voicePreview'].forEach(function (id) { var el = $(id); if (el) mo.observe(el, { attributes: true, attributeFilter: ['style'] }); });
    if (list) mo.observe(list, { childList: true });                     // après un envoi, loadCommunity() re-rend la liste (champ vidé par le code existant)
    page.addEventListener('click', function () { setTimeout(sync, 0); setTimeout(sync, 400); });

    /* Statut du header (réel : état du réseau) */
    function net() { var s = $('cpStatus'); if (!s) return; var on = navigator.onLine !== false; s.textContent = on ? 'en ligne' : 'hors ligne'; s.classList.toggle('off', !on); }
    window.addEventListener('online', net); window.addEventListener('offline', net); net();

    /* Ouverture / fermeture : on observe la classe .show posée par toggleCommunityPopup() (aucune modification de cette fonction) */
    var wasOpen = false, pushed = false;
    new MutationObserver(function () {
      var open = page.classList.contains('show');
      if (open === wasOpen) return; wasOpen = open;
      root.classList.toggle('cp-open', open);
      if (open) { sync(); net(); try { history.pushState({ rvCommunity: 1 }, ''); pushed = true; } catch (e) {} }
      else if (pushed) { pushed = false; try { if (history.state && history.state.rvCommunity) history.back(); } catch (e) {} }
    }).observe(page, { attributes: true, attributeFilter: ['class'] });

    /* Bouton « retour » d'Android / du navigateur : ferme le chat au lieu de quitter l'app */
    window.addEventListener('popstate', function () {
      if (page.classList.contains('show')) { pushed = false; if (typeof window.toggleCommunityPopup === 'function') window.toggleCommunityPopup(); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && page.classList.contains('show') && typeof window.toggleCommunityPopup === 'function') window.toggleCommunityPopup();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
