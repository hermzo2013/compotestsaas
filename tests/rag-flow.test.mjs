// Test de bout en bout de askTutor() avec Supabase / Gemini / moteur IA simulés.  Lancer : node tests/rag-flow.test.mjs   (Node ≥ 22.15)
import { registerHooks } from 'node:module'; import assert from 'node:assert/strict';

const stubs = {
  'logger.js': `export const childLogger = () => ({ warn(){}, error(){}, info(){}, debug(){} });`,
  'ai-config.js': `export async function loadAiConfig(){ return { providers: [{ provider_name: 'gemini', enabled: true }] }; }`,
  'index.js': `export function createProvider(){ return { apiKey: 'FAKE', baseUrl: 'https://gemini.test/v1beta' }; }`,
  'ai-router.js': `export async function runTask({ taskName, execute }){ globalThis.__llmCalls++; globalThis.__tasks.push(taskName); return await execute({ chat: async (messages) => ({ content: globalThis.__llm ? await globalThis.__llm(taskName, messages) : globalThis.__llmAnswer }) }, {}); }`
};
registerHooks({ resolve(spec, ctx, next) {
  const hit = Object.keys(stubs).find((k) => /(logger|ai-config|ai-router|providers\/index)\.js$/.test(spec) && spec.endsWith(k === 'index.js' ? 'providers/index.js' : k));
  return hit ? { url: 'data:text/javascript,' + encodeURIComponent(stubs[hit]), shortCircuit: true } : next(spec, ctx);
} });

process.env.SUPABASE_URL = 'https://sb.test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc';
const { askTutor, REFUSAL } = await import('../services/rag/rag-service.js');

let calls, inserted, rpcMode, rpcBodies;
const INSOLATION = [{ id: 'i1', doc_id: 'd3', title: 'Urgences environnementales', content: 'Les risques de l’insolation sont la déshydratation, le coup de chaleur et les troubles de la conscience. L’insolation survient après une exposition prolongée au soleil.', source_url: null, similarity: 0.7, rrf_score: 0.033 }];
const COURS = [{ id: 'c1', doc_id: 'd1', title: 'Ionogramme', content: 'La natrémie normale est comprise entre 135 et 145 mmol/L. Une hyponatrémie correspond à une natrémie basse.', source_url: null, similarity: null, rrf_score: 0.033 },
               { id: 'c2', doc_id: 'd2', title: 'Anatomie', content: 'Le coeur est un muscle creux à quatre cavités.', source_url: null, similarity: 0.52, rrf_score: 0.016 }];
globalThis.fetch = async (url, init = {}) => {
  url = String(url); calls.push(url);
  const json = (b, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(b), json: async () => b });
  if (url.includes('batchEmbedContents')) return json({ embeddings: JSON.parse(init.body).requests.map(() => ({ values: Array(768).fill(0.01) })) });
  if (url.includes('rpc/match_knowledge_base')) rpcBodies.push(JSON.parse(init.body));
  if (url.includes('rpc/match_knowledge_base') && rpcMode === 'ok' && /insolation/i.test(JSON.parse(init.body).query_text)) return json(INSOLATION);
  if (url.includes('rpc/match_knowledge_base')) return rpcMode === 'missing' ? json({ message: 'Could not find the function public.match_knowledge_base', code: 'PGRST202' }, 404) : json(rpcMode === 'empty' ? [] : COURS);
  if (url.includes('rpc/kb_match')) return json([]);
  if (url.includes('rpc/kb_search_fts')) return json([COURS[0]]);
  if (url.includes('unanswered_questions') && init.method === 'POST') { inserted.push(JSON.parse(init.body)); return json(null, 201); }
  if (url.includes('unanswered_questions')) return json([]);
  throw new Error('appel inattendu : ' + url);
};
const reset = (mode = 'ok') => { calls = []; inserted = []; rpcBodies = []; rpcMode = mode; globalThis.__llmCalls = 0; globalThis.__tasks = []; globalThis.__llm = null; };
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('✓', name); };

await t('« bonjour » → réponse polie, AUCUN appel réseau ni IA', async () => {
  reset(); const r = await askTutor({ question: 'Bonjour !', userId: 'u1' });
  assert.match(r.answer, /^Bonjour ! Je suis l.assistant Révisio/); assert.equal(r.mode, 'conversation'); assert.equal(calls.length, 0); assert.equal(globalThis.__llmCalls, 0); assert.equal(inserted.length, 0);
});
await t('« merci » et « qui es-tu ? » → réponses prévues, aucun appel', async () => {
  reset(); const a = await askTutor({ question: 'merci beaucoup', userId: 'u1' }), b = await askTutor({ question: 'Qui es-tu ?', userId: 'u1' });
  assert.match(a.answer, /^Avec plaisir/); assert.match(b.answer, /assistant pédagogique de Révisio/); assert.equal(calls.length, 0);
});
await t('terme exact (« natrémie ») → trouvé, passage hors-sujet écarté, source citée', async () => {
  reset(); globalThis.__llmAnswer = 'La natrémie normale est de 135 à 145 mmol/L [1].';
  const r = await askTutor({ question: 'Bonjour, quelle est la natrémie normale ?', userId: 'u1' });
  assert.equal(r.refused, false); assert.equal(r.mode, 'hybrid'); assert.deepEqual(r.sources.map((s) => s.title), ['Ionogramme']); assert.equal(globalThis.__llmCalls, 1);
});
await t('hors-sujet → refus exact + question enregistrée, IA non appelée', async () => {
  reset('empty'); const r = await askTutor({ question: 'Quelle est la capitale du Japon ?', userId: 'u1' });
  assert.equal(r.answer, REFUSAL); assert.equal(r.refused, true); assert.equal(globalThis.__llmCalls, 0); assert.equal(inserted.length, 1); assert.equal(inserted[0].question, 'Quelle est la capitale du Japon ?');
});
await t('hors-sujet qui passe le filtre → l’IA refuse → refus exact + enregistrée', async () => {
  reset(); globalThis.__llmAnswer = REFUSAL; const r = await askTutor({ question: 'Quelle est la natrémie du Japon ?', userId: 'u2' });
  assert.equal(r.answer, REFUSAL); assert.equal(r.refused, true); assert.equal(inserted.length, 1);
});
await t('SQL hybride pas encore exécuté → repli RRF côté serveur, ça marche quand même', async () => {
  reset('missing'); globalThis.__llmAnswer = 'Entre 135 et 145 mmol/L [1].';
  const r = await askTutor({ question: 'natrémie normale', userId: 'u1' });
  assert.equal(r.mode, 'hybrid-js'); assert.equal(r.refused, false);
});
await t('l’IA répond par une politesse → pas de « source » attachée', async () => {
  reset(); globalThis.__llmAnswer = 'Avec plaisir ! N’hésite pas si tu as d’autres questions sur tes cours.';
  const r = await askTutor({ question: 'natrémie normale ok ?', userId: 'u1' }); assert.deepEqual(r.sources, []);
});

/* ================= Questions de suivi : historique + reformulation ================= */
const HIST = [{ q: 'Qu’est-ce que l’insolation ?', a: 'L’insolation est un malaise dû à une exposition prolongée au soleil [1].' }];
const REWRITTEN = 'Quels sont les risques de l’insolation ?';

await t('SUIVI « Et les risques ? » après « insolation » → reformulée, recherchée, répondue avec l’historique', async () => {
  reset(); let tutorMsgs;
  globalThis.__llm = async (task, msgs) => { if (task === 'rag_rewrite') return REWRITTEN; tutorMsgs = msgs; return 'Les risques sont la déshydratation et le coup de chaleur [1].'; };
  const r = await askTutor({ question: 'Et les risques ?', userId: 'u1', history: HIST });
  assert.deepEqual(globalThis.__tasks, ['rag_rewrite', 'rag_tutor']);
  assert.equal(rpcBodies.length, 1); assert.equal(rpcBodies[0].query_text, REWRITTEN);            // la RECHERCHE reçoit la question autonome
  assert.equal(r.refused, false); assert.equal(r.rewritten, REWRITTEN); assert.deepEqual(r.sources.map((x) => x.title), ['Urgences environnementales']);
  const sys = tutorMsgs[0].content, usr = tutorMsgs[1].content;                                   // la RÉPONSE reçoit l'historique
  assert.match(usr, /Voici les derniers échanges :/); assert.match(usr, /Qu’est-ce que l’insolation \?/); assert.match(usr, /Question actuelle de l'utilisateur : Et les risques \?/);
  assert.match(usr, /Réponds en te basant sur les cours, en tenant compte du contexte\./);
  assert.match(sys, /UNIQUEMENT à comprendre de quoi parle la question/); assert.ok(sys.includes(REFUSAL));
});
await t('MÊME question SANS historique → refus (comportement d’avant), pas de reformulation', async () => {
  reset(); globalThis.__llmAnswer = 'x'; const r = await askTutor({ question: 'Et les risques ?', userId: 'u1' });
  assert.equal(r.refused, true); assert.deepEqual(globalThis.__tasks, []); assert.equal(rpcBodies[0].query_text, 'Et les risques ?');
});
await t('IA de reformulation en panne → repli heuristique (sujet de la dernière question rattaché), ça répond quand même', async () => {
  reset(); globalThis.__llm = async (task) => { if (task === 'rag_rewrite') throw new Error('quota'); return 'Coup de chaleur et déshydratation [1].'; };
  const r = await askTutor({ question: 'Et les risques ?', userId: 'u1', history: HIST });
  assert.match(rpcBodies[0].query_text, /insolation/); assert.equal(r.refused, false);
});
await t('reformulation inutilisable (l’IA renvoie le refus) → repli heuristique', async () => {
  reset(); globalThis.__llm = async (task) => task === 'rag_rewrite' ? REFUSAL : 'Réponse [1].';
  await askTutor({ question: 'Et les risques ?', userId: 'u1', history: HIST }); assert.match(rpcBodies[0].query_text, /insolation/);
});
await t('question déjà complète (nouveau sujet) avec historique → AUCUN appel de reformulation', async () => {
  reset(); globalThis.__llm = async () => 'La natrémie normale est de 135 à 145 mmol/L [1].';
  await askTutor({ question: 'Donne la valeur de la natrémie normale en mmol par litre de sang', userId: 'u1', history: HIST });
  assert.deepEqual(globalThis.__tasks, ['rag_tutor']);
});
await t('suivi sans réponse dans les cours → refus exact ; l’admin reçoit la question COMPLÈTE', async () => {
  reset('empty'); const r = await askTutor({ question: 'Et les traitements ?', userId: 'u1', history: HIST });
  globalThis.__llm = null;
  assert.equal(r.refused, true); assert.equal(r.answer, REFUSAL); assert.match(inserted[0].question, /insolation/);
});
await t('politesse en cours de conversation → réponse immédiate, aucun appel', async () => {
  reset(); const r = await askTutor({ question: 'merci !', userId: 'u1', history: HIST }); assert.equal(r.mode, 'conversation'); assert.equal(calls.length, 0);
});
await t('historique falsifié / énorme → nettoyé (3 échanges max, textes tronqués, types invalides ignorés)', async () => {
  const { sanitizeHistory } = await import('../services/rag/followup.js');
  const big = Array.from({ length: 10 }, (_, i) => ({ q: 'q' + i + 'x'.repeat(900), a: 'a'.repeat(5000) + ' [1]' }));
  const h = sanitizeHistory([...big, null, { q: 5, a: 'x' }, 'zzz']);
  assert.equal(h.length, 3); assert.ok(h.every((x) => x.q.length <= 300 && x.a.length <= 700)); assert.equal(sanitizeHistory('nope').length, 0);
});
console.log(n + ' tests de flux OK');
