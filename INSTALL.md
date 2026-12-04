# Correctifs : téléchargement de cours (APK) + reprise de quiz
Fichiers à copier dans le projet (mêmes chemins, en écrasant) :
  index.html (+51 octets : une balise <script>), server.js, sw.js, mobile-ux.css, resume-quiz.js, course-download.js (NOUVEAU)
Aucun script SQL pour ce correctif. Redéployer sur Render (sw.js passe en revisio-v13), puis fermer complètement l'APK et la rouvrir une fois.

## Test 1 — Téléchargement
- Navigateur : Cours > PDF > Télécharger → barre de progression, fichier « Nom.pdf » dans Téléchargements.
- APK : Cours > PDF > Télécharger. Le message affiché dit quelle méthode a servi :
    « Téléchargement lancé (pont Android) … » → OK : notification de progression, fichier dans Téléchargements, lisible hors-ligne.
    « Cette version de l'application ne sait pas enregistrer les fichiers … » → ton APK installé est ANCIEN (sans le pont Java) : il faut le reconstruire (voir le guide).

## Test 2 — Progression
1. Lancer un quiz, répondre à la question 1, cliquer « Quitter » → le bandeau « Quiz en cours » apparaît tout de suite.
2. Historique : la section « ⏸️ En cours » avec « ▶ Continuer ».
3. Bibliothèque > relancer ce quiz > choisir le mode → « Reprendre où j'en étais / Recommencer à zéro / Annuler ».
4. Terminer le quiz → bandeau et section « En cours » disparaissent.
