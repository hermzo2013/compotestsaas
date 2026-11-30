# Progression, quiz masqués, actualisation — installation
ORDRE : 1) SQL  2) fichiers  3) redéploiement Render.
1. Supabase > SQL Editor : exécuter supabase-quizzes-active.sql, puis supabase-resume-quiz.sql.
   (Le bloc « politique restrictive » de supabase-quizzes-active.sql est commenté : à activer après avoir vérifié que ton compte admin voit tous les quiz.)
2. Copier dans le projet (mêmes chemins, en écrasant) : index.html, server.js, sw.js, mobile-ux.css, resume-quiz.js, quiz-player.js + nouveau library-extra.js
3. Redéployer sur Render (sw.js passe en revisio-v12). Fichiers cumulatifs : ils contiennent aussi les correctifs précédents (profil, chat, avatars).

# Test
- Progression : lancer un quiz, répondre à 2 questions, fermer l'onglet/l'app, rouvrir → bandeau « Quiz en cours » → Reprendre (même question, mêmes réponses).
  « Ignorer » dans le bandeau supprime la sauvegarde. Terminer le quiz la supprime aussi. Autre appareil : même compte → le bandeau apparaît aussi (table resume_quiz).
- Masquer : admin > Bibliothèque > ⋯ (ou icônes) > « 🚫 Désactiver » → badge « Masqué » côté admin ; le quiz disparaît chez les étudiants (après leur prochaine actualisation). « ✅ Réactiver » le remet.
- Actualiser : bouton « 🔄 Actualiser » en haut de la bibliothèque ; sinon mise à jour automatique toutes les 30 s (seulement si la bibliothèque est affichée et qu'il y a un changement).
