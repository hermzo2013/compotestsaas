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
