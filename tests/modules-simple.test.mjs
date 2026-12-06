// Tests simples (Node ≥ 18, sans dépendance) : node tests/modules-simple.test.mjs
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
let n = 0; const ok = async (name, fn) => { await fn(); n++; console.log('✓', name); };

// Module 3 : le quiz lancé garde son id (sans lui, aucune sauvegarde n'est possible)
await ok('M3 quizForExam conserve id', () => assert.match(read('index.html'), /return \{\s*id: q\.id, title: q\.title, questions: q\.questions/));

// Module 4 : libellés explicites
await ok('M4 libellés du menu', () => {
  const h = read('index.html');
  for (const t of ['🔍 Recherche globale', '🌙 Thème (Clair)', '⚙️ Panneau Admin', '🔑 Changer de mot de passe', "📥 Télécharger l'application", '📬 Mes notifications']) assert.ok(h.includes(t), t);
});

// Module 2 : nettoyage du texte pour le PDF (exécute pdf-export.js dans un bac à sable)
await ok('M2 nettoyage Latin-1', () => {
  const win = {}; vm.runInNewContext(read('pdf-export.js'), { window: win, document: {}, console });
  const c = win.PdfExport._clean;
  assert.equal(c('L’œil – « ok » ✓ 😀 β≥2'), "L'oeil - « ok » v beta>=2");
  assert.equal(c('<b>gras</b><br>ligne'), 'gras\nligne');
});

// Module 1 : découpage intelligent (services/rag/chunker.js) — voir aussi tests/rag-flow.test.mjs
const { chunkText } = await import('../services/rag/chunker.js');
const { detectConversational } = await import('../services/rag/conversation.js');
const { rerank, rrfFuse } = await import('../services/rag/ranking.js');
await ok('M1 chunker : court/vide', () => { assert.equal(JSON.stringify(chunkText('court')), '["court"]'); assert.equal(JSON.stringify(chunkText('   ')), '[]'); });
await ok('M1 chunker : liste et tableau jamais coupés, titre collé, taille ≤ plafond', () => {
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
await ok('M1 Partie 1 : politesse détectée sans accent/casse, vraie question non interceptée', () => {
  assert.equal(detectConversational('BONJOUR !').intent, 'greeting'); assert.equal(detectConversational('c’est clair').intent, 'thanks'); assert.equal(detectConversational('Qu’es-tu ?').intent, 'identity');
  assert.equal(detectConversational('merci mais c’est quoi la natrémie ?').intent, null);
  assert.equal(detectConversational('Bonjour, c’est quoi la natrémie ?').question, 'c’est quoi la natrémie ?');
});
await ok('M1 Partie 2 : RRF et reranking', () => {
  assert.equal(rrfFuse([[{ id: 'x' }, { id: 'y' }], [{ id: 'y' }, { id: 'z' }]])[0].id, 'y');
  const c = [{ id: 'a', title: 'Anatomie', content: 'Le coeur est un muscle.', similarity: 0.66, rrf_score: 0.03 }, { id: 'b', title: 'Ionogramme', content: 'La natrémie normale est entre 135 et 145.', similarity: 0.52, rrf_score: 0.028 }];
  assert.equal(rerank('Quelle est la natrémie normale ?', c)[0].id, 'b'); assert.equal(rerank('Capitale du Japon ?', c.map((x) => ({ ...x, similarity: 0.3 }))).length, 0);
});
await ok('M1 admin : extraction PDF garde paragraphes et colonnes', () => {
  const win = { addEventListener() {}, matchMedia() { return {}; } };
  vm.runInNewContext(read('ai-tutor.js'), { window: win, document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }, console });
  const it = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y], height: 10, width: str.length * 5 });
  const txt = win.AiTutor._pageToText([it('Ligne un', 10, 700), it('suite', 60, 700), it('Ligne deux', 10, 688), it('Nouveau paragraphe', 10, 660), it('Na', 10, 648), it('135-145', 200, 648)]);
  assert.equal(txt, 'Ligne un suite\nLigne deux\n\nNouveau paragraphe\nNa   135-145');
});
await ok('Suivi : l’interface garde les 3 derniers échanges réussis (ni refus ni politesse) et affiche « L’assistant réfléchit... »', () => {
  const win = { addEventListener() {}, matchMedia() { return {}; } };
  vm.runInNewContext(read('ai-tutor.js'), { window: win, document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }, console });
  const T = win.AiTutor; for (let i = 1; i <= 5; i++) T._remember('q' + i, { answer: 'a' + i, refused: false, mode: 'hybrid' });
  T._remember('hors cours', { answer: 'Je ne trouve pas…', refused: true }); T._remember('merci', { answer: 'Avec plaisir', refused: false, mode: 'conversation' });
  assert.equal(JSON.stringify(T._chat.history.map((h) => h.q)), '["q3","q4","q5"]');
  const src = read('ai-tutor.js'); assert.ok(src.includes('réfléchit...')); assert.ok(src.includes('chat.history.slice(-HISTORY_MAX)') && src.includes('JSON.stringify({ question: q, history: hist'));
});

/* ================= Optimisations de vitesse ================= */
const { planRewrite } = await import('../services/rag/followup.js');
const { startKeepAlive, isSleepHourUTC } = await import('../services/keepalive.js');
const H = [{ q: 'Qu’est-ce que l’insolation ?', a: 'Un malaise.' }];
await ok('OPT1 reformulation locale : exemples du cahier des charges', () => {
  assert.deepEqual(planRewrite('Et les risques ?', H), { mode: 'local', text: 'insolation risques', topic: ['insolation'] });      // → « insolation risques »
  assert.equal(planRewrite('Quels sont les risques de l’insolation ?', H).mode, 'none');                                           // sujet clair → telle quelle
  assert.equal(planRewrite('Et les risques ?', []).mode, 'none');                                                                  // pas d'historique → telle quelle
  assert.equal(planRewrite('Qu’est-ce que la natrémie ?', H).mode, 'none');                                                        // nouveau sujet défini
  assert.equal(planRewrite('Et les risques de l’insolation ?', H).mode, 'none');                                                   // cite déjà le sujet
  assert.equal(planRewrite('Comment il se soigne ?', H).text, 'insolation soigne');                                                // pronom → sujet rattaché
  assert.equal(planRewrite('Et les traitements ?', [...H, { q: 'Et les risques ?', a: 'Chaleur.' }]).text, 'insolation traitements'); // chaîne de suivis : le sujet reste « insolation »
});
await ok('OPT1 filet de sécurité : > 15 mots avec pronom, ou reformulation locale trop courte → IA ; > 15 mots sans pronom → telle quelle', () => {
  assert.equal(planRewrite('Peux-tu m’expliquer en détail comment il évolue dans le temps quand on ne fait rien pour le soigner correctement ?', H).mode, 'llm');
  assert.equal(planRewrite('Quels sont les mécanismes de la déshydratation chez les nourrissons et les personnes âgées lors des fortes chaleurs en été', H).mode, 'none');
  assert.equal(planRewrite('Pourquoi ?', H).mode, 'llm');
});
await ok('OPT6 keep-alive : ping /api/health, jamais entre 00h et 04h UTC, désactivable', async () => {
  const urls = []; const fakeFetch = async (u) => { urls.push(u); return { status: 200 }; };
  const at = (h) => () => new Date(Date.UTC(2026, 11, 5, h, 0, 0));
  const k = startKeepAlive({ env: { RENDER_EXTERNAL_URL: 'https://app.onrender.com/' }, fetchImpl: fakeFetch, now: at(10) });
  await k.ping(); assert.deepEqual(urls, ['https://app.onrender.com/api/health']); k.stop();
  const k2 = startKeepAlive({ env: { RENDER_EXTERNAL_URL: 'https://app.onrender.com' }, fetchImpl: fakeFetch, now: at(2) }); await k2.ping(); assert.equal(urls.length, 1); k2.stop();
  assert.equal(isSleepHourUTC(at(3)()), true); assert.equal(isSleepHourUTC(at(4)()), false);
  assert.equal(startKeepAlive({ env: {}, fetchImpl: fakeFetch }), null); assert.equal(startKeepAlive({ env: { KEEPALIVE: 'off', RENDER_EXTERNAL_URL: 'https://x' }, fetchImpl: fakeFetch }), null);
  assert.match(read('.github/workflows/keepalive.yml'), /\*\/10 4-23/);
});
await ok('OPT6 server.js démarre le keep-alive en production', () => { const sv = read('server.js'); assert.match(sv, /startKeepAlive\(\{ logger \}\)/); assert.match(sv, /NODE_ENV === 'production'\) startKeepAlive/); });

/* --- Interface : cache localStorage, flux d'état --- */
const mkWin = (store = {}) => {
  const win = { addEventListener() {}, matchMedia() { return {}; }, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } } };
  vm.runInNewContext(read('ai-tutor.js'), { window: win, document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }, console }); return win.AiTutor;
};
await ok('OPT2 cache : identique / très similaire → hit ; question de suivi liée au sujet ; refus jamais mis en cache ; 20 max', () => {
  const T = mkWin(), C = T._cache;
  C.store('Qu’est-ce que l’insolation ?', [], { answer: 'Un malaise [1].', sources: [{ n: 1, title: 'Urgences' }], mode: 'hybrid' });
  assert.equal(C.lookup('qu est-ce que l insolation', []).a, 'Un malaise [1].');                 // accents, casse, ponctuation ignorés
  assert.equal(C.lookup('Insolation, c’est quoi ?', []).a, 'Un malaise [1].');                    // mêmes mots-clés
  assert.equal(C.lookup('Quels sont les risques de l’insolation ?', []), null);                   // autre question
  const h1 = [{ q: 'Qu’est-ce que l’insolation ?', a: 'x' }], h2 = [{ q: 'Qu’est-ce que la natrémie ?', a: 'y' }];
  C.store('Et les risques ?', h1, { answer: 'Risques de l’insolation', mode: 'hybrid' });
  assert.equal(C.lookup('Et les risques ?', h1).a, 'Risques de l’insolation');                   // même contexte → hit
  assert.equal(C.lookup('Et les risques ?', h2), null);                                           // autre sujet → PAS la réponse de l’insolation
  C.store('Question hors cours', [], { answer: 'Je ne trouve pas…', refused: true }); assert.equal(C.lookup('Question hors cours', []), null);
  C.store('Merci beaucoup', [], { answer: 'Avec plaisir', mode: 'conversation' }); assert.equal(C.lookup('Merci beaucoup', []), null);
  for (let i = 0; i < 25; i++) C.store('Sujet unique numero' + 'abcdefghijklmnopqrstuvwxy'[i] + ' alpha' + i + 'zz', [], { answer: 'r' + i, mode: 'hybrid' });
});
await ok('OPT2 cache : 20 entrées max, durée de vie 24 h, bouton « Rafraîchir la réponse » présent', () => {
  const store = {}, T = mkWin(store), C = T._cache;
  for (let i = 0; i < 30; i++) C.store('terme' + String.fromCharCode(97 + (i % 26)) + i + ' specifique' + i, [], { answer: 'r' + i, mode: 'hybrid' });
  assert.equal(JSON.parse(store.revisio_tutor_cache_v1).length, 20);
  const old = JSON.parse(store.revisio_tutor_cache_v1); old[0].t = Date.now() - 25 * 3600 * 1000; store.revisio_tutor_cache_v1 = JSON.stringify(old);
  assert.equal(C.lookup(old[0].q, []), null);                                                     // expiré
  const src = read('ai-tutor.js'); assert.ok(src.includes('Rafraîchir la réponse')); assert.ok(src.includes('Réponse enregistrée sur cet appareil'));
});
await ok('OPT5 flux : phases réelles (réfléchit → recherche → écrit) lues même si une ligne arrive coupée en deux ; repli JSON classique', async () => {
  const phases = [], enc = new TextEncoder();
  const lines = ['{"event":"status","phase":"thinking"}\n', '{"event":"status","phase":"searching"}\n{"event":"status","pha', 'se":"writing"}\n{"event":"done","answer":"OK [1]","refused":false,"sources":[],"mode":"hybrid"}\n'];
  const mkRes = (ct, body) => ({ ok: true, status: 200, headers: { get: () => ct }, body, json: async () => ({ answer: 'JSON', refused: false }) });
  const reader = (() => { let i = 0; return { read: async () => (i < lines.length ? { done: false, value: enc.encode(lines[i++]) } : { done: true }) }; })();
  const ctx = { window: { addEventListener() {}, matchMedia() { return {}; } }, document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }, console, TextDecoder, AbortController, setTimeout, clearTimeout,
    supabaseClient: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } };
  let sent; ctx.fetch = async (u, init) => { sent = { u, init }; return mkRes('application/x-ndjson; charset=utf-8', { getReader: () => reader }); };
  vm.runInNewContext(read('ai-tutor.js'), ctx);
  const r = await ctx.window.AiTutor._askServer('Et les risques ?', [{ q: 'a', a: 'b' }], false, (p) => phases.push(p));
  assert.deepEqual(phases, ['thinking', 'searching', 'writing']); assert.equal(r.answer, 'OK [1]');
  assert.match(sent.init.headers.Accept, /x-ndjson/); assert.equal(JSON.parse(sent.init.body).history.length, 1); assert.match(sent.u, /\/api\/tutor\/ask$/);
  ctx.fetch = async () => mkRes('application/json', null); assert.equal((await ctx.window.AiTutor._askServer('q', [], false)).answer, 'JSON');   // ancien serveur
});
await ok('OPT5/6 interface : « L’assistant réfléchit... / écrit... », préchauffage /api/health', () => {
  const src = read('ai-tutor.js'); for (const t of ['L\\u2019assistant réfléchit...', 'L\\u2019assistant écrit...', 'Recherche dans les cours...', "'/api/health'", 'application/x-ndjson']) assert.ok(src.includes(t), t);
});

/* ================= Recherche web de secours : interface ================= */
const mkFakeDom = () => {
  const el = (tag) => ({ tag, kids: [], attrs: {}, className: '', href: '', _t: null, set textContent(v) { this._t = v; this.kids = []; }, get textContent() { return this._t; },
    setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.kids.push(c); return c; }, addEventListener() {}, remove() {}, scrollTop: 0, scrollHeight: 0 });
  const list = el('div');
  const document = { readyState: 'complete', getElementById: (id) => (id === 'rvTutorMsgs' ? list : null), createElement: el, createTextNode: (t) => ({ text: t }), querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  const flat = (n) => (n.text !== undefined ? n.text : (n._t || '') + (n.kids || []).map(flat).join(''));
  const links = (n) => (n.kids ? [...(n.tag === 'a' ? [n] : []), ...n.kids.flatMap(links)] : []);
  return { document, list, flat, links };
};
await ok('WEB interface : badge « 🌐 Source externe (hors cours) », liens https des sources, avertissement ; liens non-https ignorés', () => {
  const d = mkFakeDom(), win = { addEventListener() {}, matchMedia() { return {}; }, localStorage: { getItem: () => null, setItem() {} } };
  vm.runInNewContext(read('ai-tutor.js'), { window: win, document: d.document, console });
  win.AiTutor._renderAnswer('Quelle est la capitale de la Côte d’Ivoire ?', [], { answer: 'Yamoussoukro est la capitale.', refused: false, sources: [], origin: 'web',
    web_sources: [{ url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', title: 'wikipedia.org' }, { url: 'javascript:alert(1)', title: 'evil' }, { url: 'http://insecure.example', title: 'http' }] }, false);
  const m = d.list.kids[0], txt = d.flat(m);
  assert.ok(m.className.includes('web')); assert.ok(txt.includes('🌐 Source externe (hors cours)')); assert.ok(txt.includes('Yamoussoukro est la capitale.')); assert.ok(txt.includes('ne vient pas des cours officiels'));
  const a = d.links(m); assert.equal(a.length, 1); assert.equal(a[0].textContent, '[1] wikipedia.org'); assert.match(a[0].href, /^https:\/\/vertexaisearch/); assert.equal(a[0].rel, 'noopener noreferrer'); assert.equal(a[0].target, '_blank');
  // réponse issue des cours : AUCUN badge externe
  win.AiTutor._renderAnswer('natrémie ?', [], { answer: 'Entre 135 et 145 [1].', refused: false, origin: 'course', sources: [{ n: 1, title: 'Ionogramme' }] }, false);
  const c = d.list.kids[1], ct = d.flat(c); assert.ok(!ct.includes('Source externe')); assert.ok(!c.className.includes('web')); assert.ok(ct.includes('Ionogramme'));
  // refus : ni badge ni lien web
  win.AiTutor._renderAnswer('x ?', [], { answer: 'Je ne trouve pas cette information dans les cours disponibles sur Révisio.', refused: true, sources: [] }, false);
  assert.ok(!d.flat(d.list.kids[2]).includes('Source externe'));
});
await ok('WEB cache : l’origine « web » et les sources sont conservées ; une réponse web expire en 2 h (les cours, en 24 h)', () => {
  const store = {}, win = { addEventListener() {}, matchMedia() { return {}; }, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } } };
  vm.runInNewContext(read('ai-tutor.js'), { window: win, document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }, console });
  const C = win.AiTutor._cache, W = [{ url: 'https://vertexaisearch.cloud.google.com/x', title: 'wikipedia.org' }];
  C.store('Capitale de la Côte d’Ivoire ?', [], { answer: 'Yamoussoukro', origin: 'web', web_sources: W, mode: 'web' }); C.store('Qu’est-ce que la natrémie ?', [], { answer: 'Le sodium', origin: 'course', mode: 'hybrid' });
  const hit = C.lookup('capitale de la cote d ivoire', []); assert.equal(hit.o, 'web'); assert.equal(hit.w[0].title, 'wikipedia.org');
  const list = JSON.parse(store.revisio_tutor_cache_v1); list.forEach((e) => { e.t = Date.now() - 3 * 3600 * 1000; }); store.revisio_tutor_cache_v1 = JSON.stringify(list);
  assert.equal(C.lookup('capitale de la cote d ivoire', []), null); assert.equal(C.lookup('Qu’est-ce que la natrémie ?', []).a, 'Le sodium');
});
await ok('WEB admin : interrupteur dans l’onglet « 📚 Cours IA » (GET/PUT /api/admin/kb/web-search) et phase « recherche sur le web »', () => {
  const src = read('ai-tutor.js'); for (const t of ['id="kbWeb"', "/api/admin/kb/web-search", "method: 'PUT'", 'searching_web', 'Recherche web de secours']) assert.ok(src.includes(t), t);
  const sv = read('services/rag/rag-service.js'); assert.ok(sv.includes('googleSearch: true')); assert.ok(read('services/ai/providers/gemini.provider.js').includes('config.tools = [{ googleSearch: {} }]'));
});

/* ================= Design premium : icônes SVG ================= */
await ok('DESIGN icônes : chaque emoji mappé pointe vers une icône qui existe ; analyse « emoji + texte » ; pas de contenu modifié si inconnu', () => {
  const win = {}; vm.runInNewContext(read('icons.js'), { window: win, document: { createElement: () => ({}), documentElement: { classList: { add() {} } }, body: null, addEventListener() {} }, console });
  const I = win.RevisioIcons; assert.ok(I.names.length >= 55);
  for (const [e, name] of Object.entries(I._emoji)) assert.ok(I._icons[name], e + ' → ' + name);
  assert.equal(JSON.stringify(I.parse('🗑️ Supprimer')), '{"name":"trash","rest":"Supprimer"}'); assert.equal(I.parse('▶ Reprendre').name, 'play');
  assert.equal(I.parse('🥳 inconnu'), null); assert.equal(I.parse('Supprimer 🗑️'), null);                // l'emoji doit être EN TÊTE
  for (const [name, inner] of Object.entries(I._icons)) assert.equal((inner.match(/</g) || []).length, (inner.match(/>/g) || []).length, name);
  assert.ok(!/<script|onerror|javascript:/i.test(JSON.stringify(I._icons)));                              // jeu d'icônes statique, aucun script
});
await ok('DESIGN CSS : pastille de l’onglet actif, transition 0.2 s, .icon conforme au cahier des charges, menu profil, survol souris', () => {
  const css = read('mobile-ux.css');
  for (const t of ['.icon{', 'stroke:currentColor;stroke-width:2;fill:none', 'stroke-linecap:round;stroke-linejoin:round', 'transition:color .2s ease', '.tab.active .icon{stroke:var(--blue-btn)}',
    'rgba(4,120,87,.13)', '@media (hover:hover) and (pointer:fine)', '#profileMenu button > .icon', 'prefers-reduced-motion']) assert.ok(css.includes(t), t);
  const h = read('index.html'); assert.ok(h.includes('<script src="/icons.js" defer></script>')); assert.ok(read('server.js').includes("'icons.js'"));
});

await Promise.resolve(); console.log(n + ' tests OK');
