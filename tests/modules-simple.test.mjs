// Tests simples (Node ≥ 18, sans dépendance) : node tests/modules-simple.test.mjs
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('✓', name); };

// Module 3 : le quiz lancé garde son id (sans lui, aucune sauvegarde n'est possible)
ok('M3 quizForExam conserve id', () => assert.match(read('index.html'), /return \{\s*id: q\.id, title: q\.title, questions: q\.questions/));

// Module 4 : libellés explicites
ok('M4 libellés du menu', () => {
  const h = read('index.html');
  for (const t of ['🔍 Recherche globale', '🌙 Thème (Clair)', '⚙️ Panneau Admin', '🔑 Changer de mot de passe', "📥 Télécharger l'application", '📬 Mes notifications']) assert.ok(h.includes(t), t);
});

// Module 2 : nettoyage du texte pour le PDF (exécute pdf-export.js dans un bac à sable)
ok('M2 nettoyage Latin-1', () => {
  const win = {}; vm.runInNewContext(read('pdf-export.js'), { window: win, document: {}, console });
  const c = win.PdfExport._clean;
  assert.equal(c('L’œil – « ok » ✓ 😀 β≥2'), "L'oeil - « ok » v beta>=2");
  assert.equal(c('<b>gras</b><br>ligne'), 'gras\nligne');
});

// Module 1 : découpage en morceaux (fonction extraite telle quelle du service)
ok('M1 chunkText', () => {
  const src = read('services/rag/rag-service.js');
  const body = src.slice(src.indexOf('export function chunkText'), src.indexOf('/* ---------------- Embeddings'));
  const chunkText = vm.runInNewContext('(' + body.replace('export function', 'function') + ')', { CHUNK_SIZE: 900, CHUNK_OVERLAP: 150 });
  const text = Array.from({ length: 60 }, (_, i) => `Phrase numero ${i} sur le coeur et les valves.`).join(' ');
  const ch = chunkText(text);
  assert.ok(ch.length > 2); assert.ok(ch.every((c) => c.length <= 900));
  assert.equal(JSON.stringify(chunkText('court')), '["court"]'); assert.equal(JSON.stringify(chunkText('   ')), '[]');
});
console.log(n + ' tests OK');
