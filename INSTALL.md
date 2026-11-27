# Installation (4 étapes)
1. **Supabase > SQL Editor** : exécuter `supabase-profile-edit-codes.sql`.
2. **Copier dans le projet** (mêmes chemins, écrase les fichiers existants) : `index.html`, `mobile-ux.js`, `mobile-ux.css`, `server.js`, `sw.js`, `profile.js` (nouveau), `routes/profile-codes.routes.js` (nouveau).
3. **Redéployer sur Render** (l'APK charge https://compotestsaas.onrender.com via `server.url` : tant que Render n'est pas redéployé, l'APK montre l'ancienne version). `sw.js` passe en `revisio-v8` pour purger l'ancien cache.
4. Facultatif : variable Render `PROFILE_EDIT_SECRET` (sinon la clé service_role sert de secret de signature).

# Test
1. Admin : Admin > Utilisateurs > bouton « 🔑 Code » sur la ligne d'un étudiant → un code à 6 chiffres s'affiche (compte à rebours 5:00).
2. Étudiant (autre session) : avatar > « Mon profil » > « Déverrouiller la modification » > saisir le code > « Valider ».
   → « Code valide. Vous pouvez maintenant modifier vos informations. » ; Nom et Matricule deviennent éditables.
3. Modifier > « Enregistrer mes informations » → succès, champs re-verrouillés.
4. Re-saisir le même code → « Code invalide, expiré ou déjà utilisé. » ; attendre 5 min → même message.
5. Niveau : changer dans la liste > « Enregistrer le niveau » (sans code).
6. Bibliothèque : s'ouvre avec tous les quiz ; filtres Tous / L1 / L2 / L3 + recherche fonctionnent.
