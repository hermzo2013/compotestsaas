# Révisio — mise à jour (4 modules)

Copie ces fichiers dans ton projet en **respectant les dossiers** (ils remplacent/ajoutent), puis redéploie le serveur.

## Fichiers
| Fichier | Module | Statut |
|---|---|---|
| index.html | 3, 4, 1 | modifié : `id: q.id` (reprise), libellés du menu, balise `<script src="/ai-tutor.js">` (+101 octets au total, 337 715 → 337 816) |
| mobile-ux.css / mobile-ux.js | 4 | ajout de blocs en fin de fichier |
| resume-quiz.js | 3 | 1 ligne ajoutée (filet de sécurité) |
| pdf-export.js | 2 | réécrit |
| routes/pdf-temp.routes.js | 2 | nouveau (URL temporaire 5 min pour l'APK) |
| ai-tutor.js | 1 | nouveau (bouton communauté + onglet admin « 📚 Cours IA ») |
| routes/rag.routes.js, services/rag/rag-service.js | 1 | nouveaux |
| supabase-ai-tutor.sql | 1 | à exécuter dans Supabase > SQL Editor |
| server.js | 1, 2 | imports, routes, liste blanche `ai-tutor.js` |
| sw.js | – | `APP_VERSION` revisio-v13 → v14 (force le rechargement) |
| tests/modules-simple.test.mjs | tous | `node tests/modules-simple.test.mjs` |

## Étapes
1. Exécuter `supabase-ai-tutor.sql` (une seule fois).
2. Déployer (git push / Render). L'APK charge le site à distance : pas besoin de le reconstruire.
3. Pour l'assistant : une clé **Gemini activée** dans Admin > Intelligence Artificielle (embeddings + réponses). Sans elle, la recherche passe en mots-clés.
4. Réglages facultatifs (.env) : `RAG_MIN_SIMILARITY` (défaut 0.6), `RAG_EMBED_MODEL` (défaut gemini-embedding-001).

## Tests manuels (par module)
- **M4** : ouvrir le menu profil → libellés complets, traits de séparation, bascule thème = « Thème (Clair/Sombre) », lisible en sombre.
- **M3** : lancer un quiz, répondre à 2 questions, quitter → bandeau « Reprendre » ; relancer ce quiz → fenêtre Reprendre / Recommencer ; finir le quiz → sauvegarde supprimée (`localStorage.getItem('revisio_pending_quiz_<id>')` = null).
- **M2** : navigateur → le PDF se télécharge ; APK → notification de téléchargement ; test mauvaise connexion → message d'erreur (plus de silence).
- **M1** : admin > 📚 Cours IA → envoyer un PDF ; communauté → 🤖 → question présente dans le cours (réponse + source) puis question hors cours (phrase de refus exacte + ligne dans « Questions sans réponse »).

## Non vérifié (aucun accès réseau ici)
Appel réel à Gemini (nom du modèle, seuil de similarité), pgvector sur ton projet Supabase, rendu dans l'APK. Seuls la syntaxe et 4 tests unitaires ont été exécutés.

---
# Mise à jour 2 — Assistant : conversation + recherche avancée

## Nouveaux / modifiés
| Fichier | Rôle |
|---|---|
| services/rag/conversation.js | Partie 1 : salutations / remerciements / identité (+ « au revoir »), sans accents ni casse, **sans appel réseau ni IA** |
| services/rag/chunker.js | Partie 2.3 : découpage par paragraphes, ~512 tokens, overlap ≤ 15 %, listes et tableaux jamais coupés |
| services/rag/ranking.js | Partie 2.1 (fusion RRF côté JS) et 2.2 (reranking : 3–4 passages gardés) |
| services/rag/rag-service.js | Orchestration : politesse → recherche hybride → reranking → IA (nouveau prompt) |
| routes/rag.routes.js | + `POST /api/admin/kb/preview-chunks` (aperçu du découpage, rien n'est stocké) |
| supabase-ai-tutor-hybrid.sql | **À exécuter** : fonction RPC `match_knowledge_base` (vectoriel + plein texte + RRF) |
| ai-tutor.js | Extraction PDF qui conserve paragraphes et colonnes de tableau |
| sw.js | APP_VERSION → revisio-v15 |

## À faire
1. Exécuter `supabase-ai-tutor-hybrid.sql` dans Supabase > SQL Editor. (Sans lui, le serveur utilise un repli équivalent : l'assistant ne tombe pas en panne.)
2. Redéployer.
3. **Ré-uploader les cours déjà ajoutés** : ils ont été découpés avec l'ancien découpage (900 caractères) ; le nouveau ne s'applique qu'aux nouveaux uploads.

## Réglages .env (facultatifs)
`RAG_MIN_SIMILARITY` (0.6, seuil final), `RAG_CANDIDATE_MIN_SIMILARITY` (0.5, candidats), `RAG_RERANK_TOP` (3 ou 4, défaut 4).

## Tests
`node tests/modules-simple.test.mjs` et `node tests/rag-flow.test.mjs` (Node ≥ 22.15).
Manuel : (1) « bonjour » → réponse polie, aucune ligne dans « Questions sans réponse » ; (2) question avec un terme exact d'un cours (ex. « natrémie ») ; (3) admin → ajouter un PDF contenant un tableau ou une liste : le message indique le nombre de blocs.

---
# Mise à jour 3 — Suivi de conversation (« Et les risques ? »)

| Fichier | Changement |
|---|---|
| ai-tutor.js | mémorise les 3 derniers échanges réussis (ni refus, ni politesse), les envoie avec chaque question ; indicateur « L'assistant réfléchit... » ; mémoire effacée à la fermeture de la fenêtre |
| routes/rag.routes.js | `POST /api/tutor/ask` accepte `history` (facultatif : l'ancienne interface continue de fonctionner) |
| services/rag/followup.js | nouveau : nettoyage de l'historique, détection des questions de suivi, prompt de reformulation, repli sans IA |
| services/rag/rag-service.js | reformulation → recherche hybride + reranking sur la question autonome → réponse avec l'historique |
| supabase-ai-tutor-followup.sql | facultatif : routage Gemini→Groq pour la tâche `rag_rewrite` |
| sw.js | APP_VERSION → revisio-v16 |

Aucune migration obligatoire. Redéployer suffit. `node tests/rag-flow.test.mjs` (15 tests, dont insolation → risques).
Test manuel : « Qu'est-ce que l'insolation ? » puis « Et les risques ? » (le cours doit contenir les deux informations).

---
# Mise à jour 4 — Vitesse de l'assistant (objectif < 5 s)

## Pourquoi c'était lent (constaté dans ton code)
1. **Aucun délai d'attente** sur les appels IA : un fournisseur lent ou en panne bloquait la réponse des minutes.
2. **Gemini 2.5 Flash « réfléchit » par défaut** (thinking) : plusieurs secondes de plus par appel.
3. **Un appel IA de reformulation avant chaque suivi**, avant même la recherche.
4. **Render gratuit en veille** : 30–60 s au premier message.

## Ce qui a changé
| # | Optimisation | Où |
|---|---|---|
| 1 | Reformulation **locale** (« Et les risques ? » → `insolation risques`), IA seulement en filet de sécurité | services/rag/followup.js, rag-service.js |
| 6 | Keep-alive Render : auto-ping /api/health toutes les 10 min + workflow GitHub | services/keepalive.js, server.js, .github/workflows/keepalive.yml |
| 3 | Embedding+recherche vectorielle **en parallèle** de la recherche plein texte (`Promise.all`), fusion RRF | rag-service.js |
| 4 | 5 candidats au lieu de 10 | rag-service.js (`RAG_CANDIDATES`) |
| 2 | Cache navigateur (20 questions, 24 h) + bouton « 🔄 Rafraîchir la réponse » | ai-tutor.js |
| 5 | Flux d'état réel : « L'assistant réfléchit... » → « Recherche dans les cours... » → « L'assistant écrit... » | rag.routes.js, ai-tutor.js |
| + | **Délais d'attente** (IA 15 s, reformulation 5 s, embedding 4 s, base 10 s) et **thinking Gemini coupé** | rag-service.js, services/ai/providers/gemini.provider.js |
| + | `timings` dans chaque réponse + en-tête `Server-Timing` : on voit où part le temps | rag.routes.js |

## À faire
1. Redéployer. Aucune migration SQL (supabase-ai-tutor-hybrid.sql n'est plus appelé ; kb_match et kb_search_fts du premier script suffisent).
2. **Keep-alive** : rien à faire sur Render (RENDER_EXTERNAL_URL est fourni automatiquement). Pour un filet externe : GitHub > Settings > Secrets > `RENDER_URL` = `https://TON-SERVICE.onrender.com`, ou UptimeRobot / cron-job.org sur `/api/health` toutes les 5–10 min.
3. Mesurer : dans le navigateur, onglet Réseau → requête `ask` → en-tête `Server-Timing` (rewrite / search / llm / total).

## Réglages .env (facultatifs)
`RAG_CANDIDATES` (5) · `RAG_LLM_TIMEOUT_MS` (15000) · `RAG_REWRITE_TIMEOUT_MS` (5000) · `RAG_EMBED_TIMEOUT_MS` (4000) · `RAG_DB_TIMEOUT_MS` (10000) · `RAG_LOCAL_MIN_WORDS` (2) · `KEEPALIVE=off` · `KEEPALIVE_URL` · `KEEPALIVE_INTERVAL_MIN` (10)

## Tests
`node tests/rag-flow.test.mjs` (23) et `node tests/modules-simple.test.mjs` (17). Manuel : question complète (chronomètre) puis « Et les risques ? » ; reposer la même question → réponse instantanée « ⚡ enregistrée sur cet appareil » ; 🔄 pour forcer.

---
# Mise à jour 5 — Recherche web de secours (Gemini + Google Search)

## Fonctionnement
1. Les **cours de l'admin passent TOUJOURS en premier** (recherche hybride + reranking + prompt strict, inchangés).
2. Le web n'est tenté que si les cours n'ont rien de pertinent, ou si l'IA des cours conclut « pas dans les extraits ».
3. Appel Gemini avec l'outil Google Search (`tools: [{ googleSearch: {} }]`) et le prompt demandé.
4. Réponse acceptée **seulement si Google a fourni au moins une source** ; sinon refus habituel (« Je ne trouve pas cette information… »).
5. Interface : badge « 🌐 Source externe (hors cours) », liens des sources, avertissement « ne vient pas des cours officiels ».
6. La question est quand même enregistrée dans « Questions sans réponse » : l'admin voit quels cours manquent.

## Sécurité / fiabilité
- Liens affichés = sources du **grounding Google** (pas le texte du modèle). Dans le texte, une URL n'est gardée que si son site correspond à une source réellement consultée ; sinon elle est retirée.
- Mention « provient d'internet » garantie (ajoutée par le serveur si le modèle l'oublie).
- Plafonds : `RAG_WEB_PER_USER_DAY` (20) et `RAG_WEB_DAILY_MAX` (200) par jour UTC, délai `RAG_WEB_TIMEOUT_MS` (25000).
- Réponses web mises en cache **2 h** seulement côté appareil (au lieu de 24 h), pour que l'ajout d'un cours reprenne la priorité.
- Interrupteur : Admin > 📚 Cours IA > « 🌐 Recherche web de secours » (nécessite `supabase-ai-tutor-websearch.sql`), ou variable `WEB_FALLBACK=off`.

## À faire
1. Exécuter `supabase-ai-tutor-websearch.sql` (facultatif : sans lui la recherche web est active et seul `WEB_FALLBACK=off` la coupe).
2. Vérifier que ta clé Gemini est active et que ton offre autorise la recherche Google (le « grounding » a son propre quota gratuit puis un tarif par requête).
3. Redéployer. Tests : `node tests/rag-flow.test.mjs` (33) et `node tests/modules-simple.test.mjs` (20).
4. Test manuel : « Quelle est la capitale de la Côte d'Ivoire ? » → badge bleu + lien ; une question qui est dans un cours → AUCUN badge.

---
# Mise à jour 6 — Design « premium » : icônes SVG, navigation, menu profil, boutons

Aperçus réels (captures d'un vrai navigateur) : dossier `apercus/`.

## Constat avant de commencer
- Le menu du bas utilisait **déjà** des icônes SVG (masques CSS) : seul l'effet « pastille » manquait.
- Il reste 63 emojis différents dans 142 boutons/onglets, générés à la fois dans index.html et par les gabarits JS (bibliothèque, pagination, profil…).
  Les remplacer à la main aurait alourdi index.html et se serait défait à chaque réaffichage → **icons.js** le fait automatiquement.

## Fichiers
| Fichier | Rôle |
|---|---|
| icons.js (nouveau) | 59 icônes SVG fines (style Feather/Lucide), correspondance des 63 emojis, remplacement automatique (y compris boutons créés plus tard) |
| mobile-ux.css | bloc « MODULE 5 » : style `.icon`, pastille de l'onglet actif, menu profil, survol des boutons d'action |
| mobile-ux.js | le bouton Thème affiche « icône lune/soleil + Thème (Clair/Sombre) » |
| index.html | **+1 ligne** : `<script src="/icons.js" defer>` (337 816 → 337 857 octets) |
| server.js, sw.js | liste blanche `icons.js` ; APP_VERSION → revisio-v19 |
| tests/icons-browser.test.mjs | test dans un vrai Chromium (10 vérifications) |

## HTML du menu du bas (après remplacement ; le HTML source n'a pas changé)
```html
<div class="tabs">
  <button class="tab active" data-tab="courses">
    <i class="tab-ico"><svg class="icon" data-icon="book-open" viewBox="0 0 24 24" …>…</svg></i>
    <span class="tab-lbl">Cours</span>
  </button>
  <!-- idem : library (grid), history (clock), progress (trending-up) -->
</div>
```
Inactif : icône + texte gris. Actif : icône + texte verts (`var(--blue-btn)`, vert clair en mode sombre) sur une pastille `rgba(4,120,87,.13)`, transition `color .2s`.

## Ce qui n'a PAS été remplacé (volontairement)
- Le **contenu des quiz** (réponses, ✓ …) : jamais modifié (#examBody protégé).
- Les emojis qui ne sont pas dans un bouton/onglet (titres comme « 🌍 Bibliothèque Publique », messages, bandeaux 📱 🍪) : étape suivante possible.
- Un emoji sans icône associée reste tel quel.

## À faire
Redéployer (APP_VERSION change : les anciens fichiers sont purgés). Test : `node tests/modules-simple.test.mjs` (22) et, avec Playwright installé, `node tests/icons-browser.test.mjs` (10).

---
# Mise à jour 7 — Première connexion avec le mot de passe par défaut (123456)

## ⚠️ À lire avant de déployer : ce que cette fonction change pour la sécurité
Avant : seul un matricule de la liste pouvait s'inscrire. Maintenant : **n'importe qui, n'importe quel matricule, avec un mot de passe public (123456)**. La liste des autorisés ne filtre plus rien.
- **Usurpation de matricule** : un inconnu peut créer le compte d'un camarade avant lui et choisir son mot de passe ; l'étudiant légitime verra « Mot de passe incorrect ». Tant qu'un compte « En attente » n'est pas complété, **n'importe qui connaissant le matricule peut le prendre** (le mot de passe est public).
- **Accès au contenu et aux quotas IA** (Gemini, recherche web) ouverts à tout internaute.
- **Messages précis demandés** (« compte inexistant » / « mot de passe incorrect ») = on peut deviner quels matricules ont un compte.
Mesures incluses : création faite par le **serveur** (jamais depuis le navigateur), limites par IP (minute et heure) et plafond quotidien de créations, **interrupteur d'urgence `OPEN_REGISTRATION=off`**, liste admin des comptes « En attente » avec suppression.
Recommandé : activer l'inscription seulement pendant la rentrée puis la couper (`OPEN_REGISTRATION=off`), purger régulièrement les comptes « En attente », ou pré-charger la vraie liste des matricules.

## Ce qui est « obligatoire » et où c'est imposé
- Modale (#onboardingModal) : interface seulement.
- **Serveur** : `app_metadata.must_onboard` (que seul le serveur écrit) → toute l'API répond `403 ONBOARDING_REQUIRED` sauf `/api/auth/complete-onboarding`. Le mot de passe « 123456 » est refusé et changé **par le serveur** (une règle écrite seulement dans la modale se contourne en une ligne dans la console).
- Limite honnête : les lectures faites directement sur Supabase par le navigateur ne sont pas bloquées (elles dépendent des règles RLS, que ce chantier ne modifie pas).

## Fichiers
| Fichier | Rôle |
|---|---|
| services/first-login.js (nouveau) | création du compte, ajout aux autorisés, validation de l'onboarding, liste admin |
| routes/first-login.routes.js (nouveau) | `POST /api/auth/default-account`, `POST /api/auth/account-status` (publiques, limitées), `POST /api/auth/complete-onboarding`, `GET /api/admin/authorized-matricules` |
| first-login.js (nouveau, client) | interception de la connexion, modale d'onboarding, outils admin |
| server.js | montage des routes, **verrou d'onboarding** dans `authenticate`, `pending` dans la liste des utilisateurs |
| index.html | +1 balise script, +2 insertions dans le gabarit du tableau des utilisateurs (`data-pending`, badge) : 337 715 → 338 008 octets au total depuis le début des mises à jour |
| admin-extras.js | filtre « comptes en attente » |
| supabase-open-registration.sql | table `authorized_matricules` (si absente) + fonction `rv_account_exists` |
| tests/ | first-login.test.mjs (15), first-login-browser.test.mjs (22, Chromium) |

## À faire
1. Exécuter `supabase-open-registration.sql`.
2. **Ta table de matricules existante** : le dépôt ne contient pas ton déclencheur « matricule non autorisé ». Si ta liste porte un autre nom ou une autre colonne : `MATRICULES_TABLE=...` et `MATRICULES_COLUMN=...` dans l'environnement du serveur. Le matricule est ajouté AVANT la création du compte, donc le déclencheur existant l'accepte.
3. **Réglage Supabase** : Authentication > Providers > Email : désactiver « Prevent use of leaked passwords » (le mot de passe 123456 est connu des listes de mots de passe compromis et serait refusé) et garder la longueur minimale à 6.
4. Variables facultatives : `OPEN_REGISTRATION` (on/off), `OPEN_REG_DAILY_MAX` (500), `OPEN_REG_PER_IP_HOUR` (80 : une école entière peut partager une IP).
5. Redéployer. Test : `node tests/first-login.test.mjs` et `node tests/first-login-browser.test.mjs`.

## Test manuel demandé
1. Matricule neuf + 123456 → modale. 2. Remplir (123456 refusé) → Valider. 3. Reconnexion : 123456 refusé, nouveau mot de passe accepté.
4. Vérifier la liste : `select * from public.authorized_matricules order by added_at desc limit 20;` (ou Admin > Utilisateurs : « 📋 Matricules autorisés : N »).
5. Admin > Utilisateurs : badge « En attente », filtre, bouton Supprimer.

## Non vérifié (pas d'accès à ton Supabase)
Les tests utilisent un Supabase simulé. Non testé en conditions réelles : ton déclencheur de liste, la politique de mots de passe de ton projet, le renouvellement de session après changement de mot de passe côté serveur, l'APK.
