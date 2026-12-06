// Test de bout en bout de askTutor() — Supabase / Gemini / moteur IA SIMULÉS (avec latences simulées).
// Lancer : node tests/rag-flow.test.mjs      (Node ≥ 22.15, aucune dépendance)
import { registerHooks } from 'node:module'; import assert from 'node:assert/strict';

const stubs = {
  'logger.js': `export const childLogger = () => ({ warn(){}, error(){}, info(){}, debug(){} });`,
  'ai-config.js': `export async function loadAiConfig(){ return { providers: [{ provider_name: 'gemini', enabled: true }] }; }`,
  'index.js': `export function createProvider(){ return { apiKey: 'FAKE', baseUrl: 'https://gemini.test/v1beta', name: 'gemini', chat: async (messages, options) => { const out = await globalThis.__chat(messages, options); return typeof out === 'string' ? { content: out } : out; } }; }`,
  // runTask simulé : comme le vrai, il appelle execute(provider) et remonte l'erreur si elle échoue
  'ai-router.js': `export async function runTask({ taskName, execute, useCache }){ globalThis.__tasks.push(taskName); globalThis.__useCache.push(useCache); globalThis.__current = taskName; const provider = (await import('data:text/javascript,' + encodeURIComponent(${JSON.stringify("export const p = { name: 'gemini', chat: async (m, o) => { const out = await globalThis.__chat(m, o); return typeof out === 'string' ? { content: out } : out; } };")}))).p; return await execute(provider, {}); }`
};
registerHooks({ resolve(spec, ctx, next) {
  const hit = Object.keys(stubs).find((k) => /(logger|ai-config|ai-router|providers\/index)\.js$/.test(spec) && spec.endsWith(k === 'index.js' ? 'providers/index.js' : k));
  return hit ? { url: 'data:text/javascript,' + encodeURIComponent(stubs[hit]), shortCircuit: true } : next(spec, ctx);
} });

process.env.SUPABASE_URL = 'https://sb.test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc';
const { askTutor, retrieve, REFUSAL, isWebSearchEnabled, setWebSearchEnabled, sanitizeWebAnswer, resetWebSettingsCache, WEB_DISCLAIMER } = await import('../services/rag/rag-service.js');

/* ---------- Données ---------- */
const COURS = [{ id: 'c1', doc_id: 'd1', title: 'Ionogramme', content: 'La natrémie normale est comprise entre 135 et 145 mmol/L. Une hyponatrémie correspond à une natrémie basse.', source_url: null }];
const INSOLATION = [{ id: 'i1', doc_id: 'd3', title: 'Urgences environnementales', content: 'Les risques de l’insolation sont la déshydratation, le coup de chaleur et les troubles de la conscience. L’insolation survient après une exposition prolongée au soleil.', source_url: null }];
const topicRows = (text) => /zygomatique/i.test(text) ? [] : /insolation/i.test(text) ? INSOLATION : /natr/i.test(text) ? COURS : [];

/* ---------- Faux réseau ---------- */
let embedTexts_, rpcCalls, inserted, delays, failFts, webEnabled, settingsPatches, settingsError, chatCalls;
const sleep = (ms, signal) => new Promise((ok, ko) => { if (!ms) return ok(); const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); ko(Object.assign(new Error('aborted'), { name: 'AbortError' })); }); });
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  const json = (b, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(b), json: async () => b });
  if (url.includes('batchEmbedContents')) {
    const reqs = JSON.parse(init.body).requests; embedTexts_.push(reqs[0].content.parts[0].text);
    await sleep(delays.embed, init.signal);
    return json({ embeddings: reqs.map(() => ({ values: Array(768).fill(0.01) })) });
  }
  if (url.includes('rpc/kb_match')) {
    const b = JSON.parse(init.body); rpcCalls.push({ fn: 'kb_match', body: b }); await sleep(delays.vec);
    return json(topicRows(embedTexts_[embedTexts_.length - 1] || '').map((r) => ({ ...r, similarity: 0.75 })));
  }
  if (url.includes('rpc/kb_search_fts')) {
    const b = JSON.parse(init.body); rpcCalls.push({ fn: 'kb_search_fts', body: b }); await sleep(delays.fts);
    if (failFts) return json({ message: 'boom' }, 500);
    if (b.query_text === '__many__') return json(Array.from({ length: 8 }, (_, i) => ({ id: 'm' + i, title: 'Ionogramme', content: 'natrémie normale valeur ' + i, rank: 0.3 })));
    return json(topicRows(b.query_text).map((r) => ({ ...r, rank: 0.3 })));
  }
  if (url.includes('ai_settings')) {
    if (init.method === 'PATCH') { settingsPatches.push(JSON.parse(init.body)); return json(null, 204); }
    return settingsError ? json({ message: 'column ai_settings.web_search_enabled does not exist' }, 400) : json([{ web_search_enabled: webEnabled }]);
  }
  if (url.includes('unanswered_questions') && init.method === 'POST') { inserted.push(JSON.parse(init.body)); return json(null, 201); }
  if (url.includes('unanswered_questions')) return json([]);
  throw new Error('appel inattendu : ' + url);
};
globalThis.__chat = async () => 'Réponse [1].';
const reset = () => {
  embedTexts_ = []; rpcCalls = []; inserted = []; delays = { embed: 0, vec: 0, fts: 0, llm: 0 }; failFts = false;
  globalThis.__tasks = []; globalThis.__useCache = [];
  globalThis.__chat = async () => 'Réponse [1].';
  webEnabled = false; settingsPatches = []; settingsError = false; chatCalls = []; resetWebSettingsCache();   // par défaut les tests historiques tournent SANS secours web
  for (const k of ['RAG_EMBED_TIMEOUT_MS', 'RAG_LLM_TIMEOUT_MS', 'RAG_REWRITE_TIMEOUT_MS', 'RAG_WEB_PER_USER_DAY', 'WEB_FALLBACK']) delete process.env[k];
};
const sqlCalls = (fn) => rpcCalls.filter((c) => c.fn === fn);
let n = 0; const t = async (name, fn) => { reset(); await fn(); n++; console.log('✓', name); };
const HIST = [{ q: 'Qu’est-ce que l’insolation ?', a: 'L’insolation est un malaise dû à une exposition prolongée au soleil [1].' }];

/* ================= Comportements existants (non régression) ================= */
await t('« bonjour » → réponse polie, AUCUN appel réseau ni IA', async () => {
  const r = await askTutor({ question: 'Bonjour !', userId: 'u1' });
  assert.match(r.answer, /^Bonjour ! Je suis l.assistant Révisio/); assert.equal(r.mode, 'conversation'); assert.equal(rpcCalls.length + embedTexts_.length, 0); assert.deepEqual(globalThis.__tasks, []);
});
await t('« merci » et « qui es-tu ? » → réponses prévues, aucun appel', async () => {
  const a = await askTutor({ question: 'merci beaucoup', userId: 'u1' }), b = await askTutor({ question: 'Qui es-tu ?', userId: 'u1' });
  assert.match(a.answer, /^Avec plaisir/); assert.match(b.answer, /assistant pédagogique de Révisio/); assert.deepEqual(globalThis.__tasks, []);
});
await t('terme exact (« natrémie ») → trouvé en recherche hybride, source citée', async () => {
  globalThis.__chat = async () => 'La natrémie normale est de 135 à 145 mmol/L [1].';
  const r = await askTutor({ question: 'Bonjour, quelle est la natrémie normale ?', userId: 'u1' });
  assert.equal(r.refused, false); assert.equal(r.mode, 'hybrid'); assert.deepEqual(r.sources.map((s) => s.title), ['Ionogramme']);
});
await t('hors-sujet → refus exact + question enregistrée, IA non appelée', async () => {
  const r = await askTutor({ question: 'Quelle est la capitale du Japon ?', userId: 'u1' });
  assert.equal(r.answer, REFUSAL); assert.equal(r.refused, true); assert.deepEqual(globalThis.__tasks, []); assert.equal(inserted.length, 1);
});
await t('l’IA répond par le refus → refus exact + enregistrée', async () => {
  globalThis.__chat = async () => REFUSAL; const r = await askTutor({ question: 'natrémie normale ?', userId: 'u2' });
  assert.equal(r.answer, REFUSAL); assert.equal(inserted.length, 1);
});
await t('une branche de recherche en panne → l’autre répond', async () => {
  failFts = true; const r = await askTutor({ question: 'natrémie normale ?', userId: 'u1' }); assert.equal(r.refused, false); assert.equal(r.mode, 'vector');
});

/* ================= OPTIMISATION 1 : reformulation locale ================= */
await t('SUIVI « Et les risques ? » → reformulation LOCALE (0 appel IA de reformulation) → « insolation risques »', async () => {
  let msgs; globalThis.__chat = async (m) => { msgs = m; return 'Les risques sont la déshydratation et le coup de chaleur [1].'; };
  const r = await askTutor({ question: 'Et les risques ?', userId: 'u1', history: HIST });
  assert.deepEqual(globalThis.__tasks, ['rag_tutor']);                                        // aucun appel « rag_rewrite »
  assert.equal(r.rewritten, 'insolation risques'); assert.equal(embedTexts_[0], 'insolation risques');
  assert.match(sqlCalls('kb_search_fts')[0].body.query_text, /insolation/); assert.match(sqlCalls('kb_search_fts')[0].body.query_text, /risques/);
  assert.equal(r.refused, false); assert.deepEqual(r.sources.map((s) => s.title), ['Urgences environnementales']);
  assert.match(msgs[1].content, /Voici les derniers échanges :/); assert.match(msgs[1].content, /Question actuelle de l'utilisateur : Et les risques \?/); assert.match(msgs[1].content, /Sujet de la conversation : insolation/);
  assert.match(msgs[0].content, /UNIQUEMENT à comprendre de quoi parle la question/);
});
await t('MÊME question SANS historique → refus (comme avant), aucune reformulation', async () => {
  const r = await askTutor({ question: 'Et les risques ?', userId: 'u1' }); assert.equal(r.refused, true); assert.deepEqual(globalThis.__tasks, []);
});
await t('question qui porte déjà son sujet → telle quelle, aucun appel de reformulation', async () => {
  const r = await askTutor({ question: 'Quels sont les risques de l’insolation ?', userId: 'u1', history: HIST });
  assert.deepEqual(globalThis.__tasks, ['rag_tutor']); assert.equal(r.rewritten, undefined); assert.equal(embedTexts_[0], 'Quels sont les risques de l’insolation ?');
});
await t('FILET : > 15 mots avec pronom de suivi → UN appel de reformulation Gemini, sa sortie sert à chercher', async () => {
  globalThis.__chat = async (m) => (/module de reformulation/.test(m[0].content) ? 'Comment évolue l’insolation dans le temps sans traitement ?' : 'Réponse [1].');
  await askTutor({ question: 'Peux-tu m’expliquer en détail comment il évolue dans le temps quand on ne fait rien pour le soigner correctement ?', userId: 'u1', history: HIST });
  assert.deepEqual(globalThis.__tasks, ['rag_rewrite', 'rag_tutor']); assert.equal(embedTexts_[0], 'Comment évolue l’insolation dans le temps sans traitement ?');
});
await t('FILET : reformulation locale trop pauvre (« Pourquoi ? ») → appel IA ; s’il échoue → repli local, pas d’erreur', async () => {
  globalThis.__chat = async (m) => { if (/module de reformulation/.test(m[0].content)) throw new Error('quota'); return 'Réponse [1].'; };
  const r = await askTutor({ question: 'Pourquoi ?', userId: 'u1', history: HIST });
  assert.equal(globalThis.__tasks[0], 'rag_rewrite'); assert.match(embedTexts_[0], /insolation/); assert.ok(r.answer);
});
await t('reformulation locale qui ne trouve rien → on retente avec la question d’origine (« Et la natrémie ? » après un autre sujet)', async () => {
  const H2 = [{ q: 'Qu’est-ce que le zygomatique ?', a: 'Un os de la face.' }];
  const r = await askTutor({ question: 'Et la natrémie ?', userId: 'u1', history: H2 });
  assert.equal(sqlCalls('kb_search_fts').length, 2); assert.match(sqlCalls('kb_search_fts')[0].body.query_text, /zygomatique/); assert.equal(r.refused, false);
});
await t('suivi sans réponse dans les cours → refus exact ; l’admin reçoit la question COMPLÈTE', async () => {
  const H2 = [{ q: 'Qu’est-ce que le zygomatique ?', a: 'Un os de la face.' }];
  const r = await askTutor({ question: 'Et les fractures ?', userId: 'u1', history: H2 });
  assert.equal(r.refused, true); assert.match(inserted[0].question, /zygomatique/); assert.match(inserted[0].question, /fractures/);
});
await t('politesse en conversation → réponse immédiate, aucun appel', async () => {
  const r = await askTutor({ question: 'merci !', userId: 'u1', history: HIST }); assert.equal(r.mode, 'conversation'); assert.equal(rpcCalls.length, 0);
});
await t('historique falsifié / énorme → nettoyé (3 échanges max, textes tronqués)', async () => {
  const { sanitizeHistory } = await import('../services/rag/followup.js');
  const h = sanitizeHistory([...Array.from({ length: 10 }, (_, i) => ({ q: 'q' + i + 'x'.repeat(900), a: 'a'.repeat(5000) + ' [1]' })), null, { q: 5, a: 'x' }]);
  assert.equal(h.length, 3); assert.ok(h.every((x) => x.q.length <= 300 && x.a.length <= 700)); assert.equal(sanitizeHistory('nope').length, 0);
});

/* ================= OPTIMISATIONS 3 & 4 : parallèle, 5 candidats ================= */
await t('PARALLÈLE : embedding+vecteur (400+200 ms) et plein texte (500 ms) démarrent ensemble → ~600 ms, pas 1 100 ms', async () => {
  delays = { embed: 400, vec: 200, fts: 500, llm: 0 };
  const r = await askTutor({ question: 'natrémie normale ?', userId: 'u1' });
  assert.ok(r.timings.search_ms >= 550 && r.timings.search_ms < 900, 'search_ms=' + r.timings.search_ms);
  assert.equal(r.mode, 'hybrid');
});
await t('5 CANDIDATS au lieu de 10 : kb_match / kb_search_fts demandent 5 lignes, le reranking en reçoit ≤ 5', async () => {
  const r = await retrieve('__many__');
  assert.equal(sqlCalls('kb_search_fts')[0].body.match_count, 5); assert.ok(r.candidates <= 5);
});
await t('embedding lent (3 s) → abandonné après le délai, la recherche plein texte répond seule (pas d’attente)', async () => {
  process.env.RAG_EMBED_TIMEOUT_MS = '200'; delays = { embed: 3000, vec: 0, fts: 0, llm: 0 };
  const r = await askTutor({ question: 'natrémie normale ?', userId: 'u1' });
  assert.equal(r.refused, false); assert.equal(r.mode, 'fulltext'); assert.ok(r.timings.search_ms < 1000, 'search_ms=' + r.timings.search_ms);
});

/* ================= Délais d'attente & budget de temps ================= */
await t('BUDGET : question complète (embedding 400 + recherche + IA 1,2 s simulées) → réponse en < 5 s', async () => {
  delays = { embed: 400, vec: 200, fts: 300, llm: 1200 }; globalThis.__chat = async () => { await sleep(1200); return 'La natrémie normale est de 135 à 145 mmol/L [1].'; };
  const t0 = Date.now(); const r = await askTutor({ question: 'Quelle est la natrémie normale ?', userId: 'u1' });
  assert.ok(Date.now() - t0 < 5000, 'total=' + (Date.now() - t0)); assert.ok(r.timings.total_ms < 3000); assert.ok(r.timings.llm_ms >= 1100);
});
await t('BUDGET suivi : « Et les risques ? » → 0 appel de reformulation, réponse en < 5 s, pertinente', async () => {
  delays = { embed: 400, vec: 200, fts: 300, llm: 0 }; globalThis.__chat = async () => { await sleep(1200); return 'Déshydratation et coup de chaleur [1].'; };
  const t0 = Date.now(); const r = await askTutor({ question: 'Et les risques ?', userId: 'u1', history: HIST });
  assert.ok(Date.now() - t0 < 5000); assert.deepEqual(globalThis.__tasks, ['rag_tutor']); assert.equal(r.timings.rewrite_ms < 20, true); assert.match(r.answer, /chaleur/);
});
await t('IA qui ne répond jamais → coupée après le délai (au lieu de bloquer des minutes)', async () => {
  process.env.RAG_LLM_TIMEOUT_MS = '300'; globalThis.__chat = () => new Promise(() => {});
  const t0 = Date.now(); await assert.rejects(askTutor({ question: 'natrémie normale ?', userId: 'u1' }), /timeout/);
  assert.ok(Date.now() - t0 < 1500);
});
await t('« Rafraîchir » → le cache serveur de la réponse est ignoré (useCache=false) ; sinon activé', async () => {
  await askTutor({ question: 'natrémie normale ?', userId: 'u1' }); await askTutor({ question: 'natrémie normale ?', userId: 'u1', refresh: true });
  assert.deepEqual(globalThis.__useCache, [true, false]);
});
await t('réponse enrichie de timings {rewrite_ms, search_ms, llm_ms, total_ms}', async () => {
  const r = await askTutor({ question: 'natrémie normale ?', userId: 'u1' });
  for (const k of ['rewrite_ms', 'search_ms', 'llm_ms', 'total_ms']) assert.ok(Number.isFinite(r.timings[k]), k);
});

/* ================= RECHERCHE WEB DE SECOURS ================= */
const WEBSRC = { sources: [{ url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', title: 'wikipedia.org' }], queries: ['capitale Côte d’Ivoire'] };
const webChat = (content, grounding = WEBSRC, courseAnswer = 'Réponse [1].') => async (m, o) => { chatCalls.push({ m, o }); return o && o.googleSearch ? { content, grounding } : courseAnswer; };
const CI = 'Selon internet, la capitale politique de la Côte d’Ivoire est Yamoussoukro (https://fr.wikipedia.org/wiki/Yamoussoukro) ; Abidjan en est la capitale économique. Voir aussi https://faux-site.example/page.';

await t('WEB : « Quelle est la capitale de la Côte d’Ivoire ? » (pas dans les cours) → recherche Google, réponse + sources, marquée EXTERNE', async () => {
  webEnabled = true; globalThis.__chat = webChat(CI);
  const r = await askTutor({ question: 'Quelle est la capitale de la Côte d’Ivoire ?', userId: 'w1' });
  assert.equal(r.origin, 'web'); assert.equal(r.mode, 'web'); assert.equal(r.refused, false); assert.deepEqual(globalThis.__tasks, ['rag_web']);
  assert.equal(r.web_sources.length, 1); assert.match(r.web_sources[0].url, /^https:\/\/vertexaisearch/); assert.equal(r.web_sources[0].title, 'wikipedia.org');
  assert.match(r.answer, /Yamoussoukro/); assert.ok(r.answer.includes('https://fr.wikipedia.org/wiki/Yamoussoukro'));       // URL cohérente avec une source réelle : gardée
  assert.ok(!r.answer.includes('faux-site'));                                                                              // URL inventée : retirée
  assert.equal(chatCalls[0].o.googleSearch, true);                                                                         // outil Google Search activé
  assert.match(chatCalls[0].m[0].content, /L'information n'a pas été trouvée dans les cours officiels de Révisio\. Utilise la recherche Google pour trouver une réponse fiable\. Tu dois citer tes sources web \(URL\) dans ta réponse\. Précise bien à l'utilisateur que cette information provient d'internet et non des cours officiels\./);
  assert.equal(inserted.length, 1);                                                                                         // l'admin voit que le cours manque
});
await t('WEB : PRIORITÉ AUX COURS — si les cours répondent, la recherche web n’est JAMAIS lancée', async () => {
  webEnabled = true; globalThis.__chat = webChat(CI, WEBSRC, 'La natrémie normale est de 135 à 145 mmol/L [1].');
  const r = await askTutor({ question: 'Quelle est la natrémie normale ?', userId: 'w2' });
  assert.equal(r.origin, 'course'); assert.deepEqual(globalThis.__tasks, ['rag_tutor']); assert.ok(chatCalls.every((c) => !c.o.googleSearch)); assert.equal(r.web_sources, undefined);
});
await t('WEB : cours trouvés mais l’IA conclut « pas dans les extraits » → secours web', async () => {
  webEnabled = true; globalThis.__chat = webChat(CI, WEBSRC, REFUSAL);
  const r = await askTutor({ question: 'natrémie normale ?', userId: 'w3' });
  assert.deepEqual(globalThis.__tasks, ['rag_tutor', 'rag_web']); assert.equal(r.origin, 'web');
});
await t('WEB : le modèle oublie de dire que ça vient d’internet → mention ajoutée par le serveur', async () => {
  webEnabled = true; globalThis.__chat = webChat('Yamoussoukro est la capitale politique de la Côte d’Ivoire.');
  const r = await askTutor({ question: 'Quelle est la capitale de la Côte d’Ivoire ?', userId: 'w4' }); assert.ok(r.answer.startsWith(WEB_DISCLAIMER));
});
await t('WEB : refus exact si la recherche web échoue aussi (aucune source / refus du modèle / panne / délai)', async () => {
  webEnabled = true; const ask = (u) => askTutor({ question: 'Quelle est la capitale de la Côte d’Ivoire ?', userId: u });
  globalThis.__chat = webChat(CI, { sources: [], queries: [] }); let r = await ask('w5a'); assert.equal(r.answer, REFUSAL); assert.equal(r.refused, true);      // réponse sans source vérifiable : rejetée
  globalThis.__chat = webChat(CI, null); r = await ask('w5b'); assert.equal(r.refused, true);
  globalThis.__chat = webChat(REFUSAL); r = await ask('w5c'); assert.equal(r.refused, true);                                                                      // le modèle ne trouve rien
  globalThis.__chat = async (m, o) => { if (o && o.googleSearch) throw new Error('503 indisponible'); return 'x'; }; r = await ask('w5d'); assert.equal(r.answer, REFUSAL);   // panne : pas d'erreur visible
  process.env.RAG_WEB_TIMEOUT_MS = '200'; globalThis.__chat = async (m, o) => (o && o.googleSearch ? new Promise(() => {}) : 'x');
  const t0 = Date.now(); r = await ask('w5e'); delete process.env.RAG_WEB_TIMEOUT_MS; assert.equal(r.refused, true); assert.ok(Date.now() - t0 < 1500);
});
await t('WEB : désactivé (réglage admin ou WEB_FALLBACK=off) → refus immédiat, Gemini non appelé', async () => {
  webEnabled = false; globalThis.__chat = webChat(CI);
  let r = await askTutor({ question: 'Quelle est la capitale de la Côte d’Ivoire ?', userId: 'w6' }); assert.equal(r.answer, REFUSAL); assert.deepEqual(globalThis.__tasks, []);
  webEnabled = true; resetWebSettingsCache(); process.env.WEB_FALLBACK = 'off';
  r = await askTutor({ question: 'Quelle est la capitale de la Côte d’Ivoire ?', userId: 'w6' }); assert.equal(r.refused, true); assert.deepEqual(globalThis.__tasks, []);
});
await t('WEB : colonne de réglage absente (SQL pas exécuté) → actif par défaut', async () => { settingsError = true; assert.equal(await isWebSearchEnabled(), true); });
await t('WEB : interrupteur admin → PATCH ai_settings.web_search_enabled', async () => {
  await setWebSearchEnabled(false); assert.deepEqual(settingsPatches, [{ web_search_enabled: false }]); assert.equal(await isWebSearchEnabled(), false);
});
await t('WEB : plafond par utilisateur et par jour → au-delà, refus sans appel', async () => {
  webEnabled = true; process.env.RAG_WEB_PER_USER_DAY = '1'; globalThis.__chat = webChat(CI);
  const a = await askTutor({ question: 'Quelle est la capitale de la Côte d’Ivoire ?', userId: 'cap1' }), b = await askTutor({ question: 'Quelle est la capitale du Ghana ?', userId: 'cap1' });
  assert.equal(a.origin, 'web'); assert.equal(b.refused, true); assert.equal(globalThis.__tasks.filter((x) => x === 'rag_web').length, 1);
});
await t('WEB : assainissement des URL (garde les sites réellement consultés, retire le reste)', async () => {
  const src = [{ url: 'https://vertexaisearch.cloud.google.com/x', title: 'who.int' }, { url: 'https://vertexaisearch.cloud.google.com/y', title: 'wikipedia.org' }];
  assert.equal(sanitizeWebAnswer('Voir https://www.who.int/fr/news. Et (https://evil.example/a) puis https://fr.wikipedia.org/wiki/X.', src), 'Voir https://www.who.int/fr/news. Et puis https://fr.wikipedia.org/wiki/X.');
  assert.equal(sanitizeWebAnswer('Aucune URL ici.', src), 'Aucune URL ici.');
});
console.log(n + ' tests de flux OK');
