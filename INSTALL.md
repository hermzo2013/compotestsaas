# Communauté en chat plein écran — installation
Copier dans le projet (mêmes chemins, en écrasant) : index.html, mobile-ux.css, mobile-ux.js, server.js, sw.js, community-page.js (nouveau).
⚠ Ces fichiers contiennent aussi le correctif précédent (profil / codes) : si tu as déjà déployé revisio-patch, ils le remplacent sans le casser.
Redéployer sur Render (l'APK charge le site en ligne). sw.js passe en revisio-v9 pour purger le cache.

# Test rapide
1. Bouton 💬 → l'écran plein s'ouvre (le bouton flottant disparaît pendant ce temps, badge conservé à la fermeture).
2. Texte : taper → le micro devient ➤ ; envoyer → la bulle verte apparaît à droite avec l'heure.
3. 📎 : choisir une image/PDF → ➤ apparaît ; envoyer.
4. 🎤 : enregistrer → ⏹️ Arrêter → aperçu ▶️/🗑️ → ➤ envoie la note vocale.
5. « ↩️ Répondre » sur le message d'un autre → le champ se remplit de @nom.
6. ← (ou bouton retour Android) → ferme le chat.
