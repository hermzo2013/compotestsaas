# Photos (profil + chat) — installation
1. Supabase > SQL Editor : exécuter supabase-photos.sql (bucket « avatars » + politiques). Le bloc 3 (chat) reste commenté : ne l'activer que si l'envoi d'images échoue déjà.
2. Copier dans le projet (mêmes chemins, en écrasant) : index.html, mobile-ux.css, mobile-ux.js, profile.js, server.js, sw.js + nouveau photos.js
   (ce dossier contient la version cumulée : profil/codes + chat plein écran + photos ; community-page.js et routes/profile-codes.routes.js sont inchangés).
3. Redéployer sur Render (l'APK charge le site en ligne). sw.js passe en revisio-v10.

# Test
1. Avatar > Mon profil > « 📷 Changer ma photo » > choisir une image → « Photo mise à jour », la photo remplace l'initiale dans le header et la modale.
2. Se déconnecter / reconnecter : la photo reste (user_metadata.avatar_url).
3. Chat : 📎 > grosse photo (> 5 Mo) → réduite automatiquement puis envoyée ; toucher l'image dans une bulle → agrandissement dans l'app, ✕ pour fermer.
