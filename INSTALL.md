# Avatars (inscription, caméra/fichier, chat) — installation
1. Supabase > SQL Editor : (si pas encore fait) supabase-photos.sql, PUIS supabase-avatars-public.sql.
2. Copier dans le projet (mêmes chemins, en écrasant) : index.html, mobile-ux.css, profile.js, photos.js, sw.js
   + nouveau dossier public/avatars/ (4 SVG : preset-1.svg … preset-4.svg).
   (server.js, mobile-ux.js, community-page.js, routes/ : inchangés, fournis pour que le dossier soit cumulatif.)
3. Redéployer sur Render. sw.js passe en revisio-v11.

## Caméra dans l'APK (à faire côté Android, une seule fois)
- Sans rien changer : le bouton « Prendre une photo » utilise <input capture="user|environment">. Sur Android cela exige la permission CAMERA
  dans android/app/src/main/AndroidManifest.xml (elle n'y est pas aujourd'hui) :
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
- Option « plugin Capacitor Camera » (meilleure expérience) : npm i @capacitor/camera && npx cap sync android, puis reconstruire l'APK.
  photos.js l'utilise automatiquement s'il est présent, sinon il retombe sur l'attribut HTML.
- Il faut reconstruire l'APK dans les deux cas (le manifeste est dans l'APK, pas sur Render).

## Test
1. Inscription : choisir un avatar par défaut → aperçu ; recliquer = désélectionner. Ou 📷 / 🖼️ → aperçu de la photo recadrée.
2. S'inscrire : avatar par défaut → enregistré dans user_metadata.avatar_url ; photo → envoyée dans avatars/{id}/avatar.jpg
   (immédiatement si une session s'ouvre, sinon à la première connexion).
3. Chat : chaque bulle d'un autre membre affiche son avatar rond 28 px (ou l'initiale dans un cercle de couleur) ; 📷 à côté de 📎 sur mobile.
4. Header : ta photo remplace l'initiale.
