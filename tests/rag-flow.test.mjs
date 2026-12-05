// Test de bout en bout de askTutor() avec Supabase / Gemini / moteur IA simulés.  Lancer : node tests/rag-flow.test.mjs   (Node ≥ 22.15)
import { registerHooks } from 'node:module'; import assert from 'node:assert/strict';

const stubs = {
  'logger.js': `export const childLogger = () => ({ warn(){}, error(){}, info(){}, debug(){} });`,
  'ai-config.js': `export async function loadAiConfig(){ return { providers: [{ provider_name: 'gemini', enabled: true }] }; }`,
  'index.js': `export function createProvider(){ return { apiKey: 'FAKE', baseUrl: 'https://gemini.test/v1beta' }; }`,
  'ai-router.js': `export async function runTask({ execute }){ globalThis.__llmCalls++; return await execute({ chat: async () => ({ content: globalThis.__llmAnswer }) }, {}); }`
};
registerHooks({ resolve(spec, ctx, next) {
  const hit = Object.keys(stubs).find((k) => /(logger|ai-config|ai-router|providers\/index)\.js$/.test(spec) && spec.endsWith(k === 'index.js' ? 'providers/index.js' : k));
  return hit ? { url: 'data:text/javascript,' + encodeURIComponent(stubs[hit]), shortCircuit: true } : next(spec, ctx);
} });

process.env.SUPABASE_URL = 'https://sb.test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc';
const { askTutor, REFUSAL } = await import('../services/rag/rag-service.js');

let calls, inserted, rpcMode;
const COURS = [{ id: 'c1', doc_id: 'd1', title: 'Ionogramme', content: 'La natrémie normale est comprise entre 135 et 145 mmol/L. Une hyponatrémie correspond à une natrémie basse.', source_url: null, similarity: null, rrf_score: 0.033 },
               { id: 'c2', doc_id: 'd2', title: 'Anatomie', content: 'Le coeur est un muscle creux à quatre cavités.', source_url: null, similarity: 0.52, rrf_score: 0.016 }];
globalThis.fetch = async (url, init = {}) => {
  url = String(url); calls.push(url);
  const json = (b, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(b), json: async () => b });
  if (url.includes('batchEmbedContents')) return json({ embeddings: JSON.parse(init.body).requests.map(() => ({ values: Array(768).fill(0.01) })) });
  if (url.includes('rpc/match_knowledge_base')) return rpcMode === 'missing' ? json({ message: 'Could not find the function public.match_knowledge_base', code: 'PGRST202' }, 404) : json(rpcMode === 'empty' ? [] : COURS);
  if (url.includes('rpc/kb_match')) return json([]);
  if (url.includes('rpc/kb_search_fts')) return json([COURS[0]]);
  if (url.includes('unanswered_questions') && init.method === 'POST') { inserted.push(JSON.parse(init.body)); return json(null, 201); }
  if (url.includes('unanswered_questions')) return json([]);
  throw new Error('appel inattendu : ' + url);
};
const reset = (mode = 'ok') => { calls = []; inserted = []; rpcMode = mode; globalThis.__llmCalls = 0; };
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
console.log(n + ' tests de flux OK');
