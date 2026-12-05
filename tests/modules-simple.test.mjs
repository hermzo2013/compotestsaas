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

// Module 1 : découpage intelligent (services/rag/chunker.js) — voir aussi tests/rag-flow.test.mjs
const { chunkText } = await import('../services/rag/chunker.js');
const { detectConversational } = await import('../services/rag/conversation.js');
const { rerank, rrfFuse } = await import('../services/rag/ranking.js');
ok('M1 chunker : court/vide', () => { assert.equal(JSON.stringify(chunkText('court')), '["court"]'); assert.equal(JSON.stringify(chunkText('   ')), '[]'); });
ok('M1 chunker : liste et tableau jamais coupés, titre collé, taille ≤ plafond', () => {
  const para = (i) => `Paragraphe ${i}. ` + Array.from({ length: 9 }, (_, k) => `Le coeur possède quatre cavités et la phrase ${i}-${k} décrit la circulation du sang.`).join(' ');
  const list = ['Les symptômes sont :', ...Array.from({ length: 12 }, (_, i) => `- symptôme numéro ${i} avec une description assez longue pour occuper de la place`)].join('\n');
  const table = ['Ion   Valeur   Unité', ...Array.from({ length: 15 }, (_, i) => `Ion${i}   ${130 + i}   mmol/L`)].join('\n');
  const ch = chunkText(['Chapitre 3', para(1), para(2), list, para(3), table, para(4)].join('\n\n'));
  assert.ok(ch.length > 2); assert.ok(ch.every((c) => c.length <= 3072));
  const holders = (re) => ch.filter((c) => re.test(c)).length;
  assert.equal(holders(/symptôme numéro 0 /), 1); assert.ok(ch.find((c) => /symptôme numéro 0 /.test(c)).includes('symptôme numéro 11'));
  assert.ok(ch.find((c) => /^Ion0 \| /m.test(c)).includes('Ion14 | 144'));
  assert.ok(/^Chapitre 3\nParagraphe 1\./.test(ch[0]));
});
ok('M1 Partie 1 : politesse détectée sans accent/casse, vraie question non interceptée', () => {
  assert.equal(detectConversational('BONJOUR !').intent, 'greeting'); assert.equal(detectConversational('c’est clair').intent, 'thanks'); assert.equal(detectConversational('Qu’es-tu ?').intent, 'identity');
  assert.equal(detectConversational('merci mais c’est quoi la natrémie ?').intent, null);
  assert.equal(detectConversational('Bonjour, c’est quoi la natrémie ?').question, 'c’est quoi la natrémie ?');
});
ok('M1 Partie 2 : RRF et reranking', () => {
  assert.equal(rrfFuse([[{ id: 'x' }, { id: 'y' }], [{ id: 'y' }, { id: 'z' }]])[0].id, 'y');
  const c = [{ id: 'a', title: 'Anatomie', content: 'Le coeur est un muscle.', similarity: 0.66, rrf_score: 0.03 }, { id: 'b', title: 'Ionogramme', content: 'La natrémie normale est entre 135 et 145.', similarity: 0.52, rrf_score: 0.028 }];
  assert.equal(rerank('Quelle est la natrémie normale ?', c)[0].id, 'b'); assert.equal(rerank('Capitale du Japon ?', c.map((x) => ({ ...x, similarity: 0.3 }))).length, 0);
});
ok('M1 admin : extraction PDF garde paragraphes et colonnes', () => {
  const win = { addEventListener() {}, matchMedia() { return {}; } };
  vm.runInNewContext(read('ai-tutor.js'), { window: win, document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }, console });
  const it = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y], height: 10, width: str.length * 5 });
  const txt = win.AiTutor._pageToText([it('Ligne un', 10, 700), it('suite', 60, 700), it('Ligne deux', 10, 688), it('Nouveau paragraphe', 10, 660), it('Na', 10, 648), it('135-145', 200, 648)]);
  assert.equal(txt, 'Ligne un suite\nLigne deux\n\nNouveau paragraphe\nNa   135-145');
});
ok('Suivi : l’interface garde les 3 derniers échanges réussis (ni refus ni politesse) et affiche « L’assistant réfléchit... »', () => {
  const win = { addEventListener() {}, matchMedia() { return {}; } };
  vm.runInNewContext(read('ai-tutor.js'), { window: win, document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }, console });
  const T = win.AiTutor; for (let i = 1; i <= 5; i++) T._remember('q' + i, { answer: 'a' + i, refused: false, mode: 'hybrid' });
  T._remember('hors cours', { answer: 'Je ne trouve pas…', refused: true }); T._remember('merci', { answer: 'Avec plaisir', refused: false, mode: 'conversation' });
  assert.equal(JSON.stringify(T._chat.history.map((h) => h.q)), '["q3","q4","q5"]');
  const src = read('ai-tutor.js'); assert.ok(src.includes('réfléchit...')); assert.ok(src.includes('history: chat.history.slice(-HISTORY_MAX)'));
});
console.log(n + ' tests OK');
