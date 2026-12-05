/**
 * services/rag/ranking.js — PARTIES 2.1 (fusion RRF côté JS) et 2.2 (reranking heuristique)
 * Fonctions pures, sans dépendance.
 */
import { norm } from './conversation.js';

const STOP = new Set(('alors aussi avec cela cette ceci chez comme dans donc elle elles entre est etre fait faire leur leurs mais meme nous pour pourquoi quel quelle quelles quels quoi sans sont sous sur tout tous tres une des les qui que quand comment dont ainsi peut peuvent plus moins vers ' +
  'explique expliquer expliquez dis moi donne donner definis definir definition parle parler cours sujet question reponse repondre veux voudrais peux pouvez savoir sais connais est ce que qu il ils elle ca cet ces mon ton son ses mes tes notre votre vos nos par aux du de la le l d un en et ou au a y se sa si ne pas non oui bien tres quoi comment pourquoi').split(' '));

/** Mots-clés d'une question : sans accents, sans mots vides ; les nombres (« chapitre 3 ») sont conservés. */
export function extractKeywords(question) {
  const toks = norm(question).split(' ').filter(Boolean);
  const out = [];
  for (const t of toks) {
    if (/^\d+$/.test(t)) { out.push(t); continue; }
    if (t.length < 3 || STOP.has(t)) continue;
    out.push(t);
  }
  return [...new Set(out)];
}

/** Mots-clés en minuscules, ACCENTS CONSERVÉS (pour construire une requête de recherche plein texte). */
export function keywordsKeepAccents(question) {
  const toks = String(question || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const out = [];
  for (const t of toks) {
    const n = norm(t);
    if (/^\d+$/.test(n)) { out.push(t); continue; }
    if (n.length < 3 || STOP.has(n)) continue;
    out.push(t);
  }
  return [...new Set(out)];
}

/** « natrémies » → « natremie » : retire le pluriel ; sert de radical pour la comparaison */
export function stem(t) {
  if (/^\d+$/.test(t)) return t;
  let s = t;
  if (s.length > 4 && /[sx]$/.test(s)) s = s.slice(0, -1);
  return s.length > 8 ? s.slice(0, 8) : s;
}

function hasStem(paddedText, st) {
  if (/^\d+$/.test(st)) return paddedText.includes(' ' + st + ' ');
  if (st.length >= 5) return paddedText.includes(st);          // « natremi » est aussi dans « hyponatremie »
  return paddedText.includes(' ' + st);                         // radicaux courts : début de mot (évite « sang » dans « passage »)
}

/**
 * Fusion RRF (Reciprocal Rank Fusion) de plusieurs listes classées : score(d) = Σ 1 / (k + rang(d)).
 * @param {Array<Array<{id:string}>>} lists listes déjà triées de la meilleure à la moins bonne
 * @returns {Array} éléments fusionnés (dernier objet vu pour chaque id, enrichi de rrf_score), triés par score décroissant
 */
export function rrfFuse(lists, k = 60) {
  const map = new Map();
  for (const list of lists) {
    (list || []).forEach((item, idx) => {
      const prev = map.get(item.id) || { ...item, rrf_score: 0 };
      prev.rrf_score += 1 / (k + idx + 1);
      map.set(item.id, { ...prev, ...item, rrf_score: prev.rrf_score, similarity: item.similarity ?? prev.similarity });
    });
  }
  return [...map.values()].sort((a, b) => b.rrf_score - a.rrf_score);
}

/**
 * PARTIE 2.2 — Reranking : réordonne les candidats (≈ 10) et ne garde que les 3-4 plus pertinents.
 * Score = 0,45 couverture des mots-clés + 0,15 mots-clés consécutifs + 0,10 mots-clés dans le titre + 0,15 rang RRF + 0,15 similarité sémantique.
 * Filtre de pertinence : un passage doit couvrir ≥ 34 % des mots-clés de la question OU avoir une similarité ≥ minSimilarity.
 *   → une question hors-sujet ne remonte aucun passage → refus + enregistrement dans unanswered_questions.
 * @param {string} question
 * @param {Array<{id:string,title?:string,content:string,similarity?:number|null,rrf_score?:number}>} candidates
 * @param {{top?:number, minSimilarity?:number}} [opts]
 */
export function rerank(question, candidates, opts = {}) {
  const top = Math.min(Math.max(opts.top || 4, 3), 4);
  const minSim = opts.minSimilarity ?? 0.6;
  const kws = extractKeywords(question);
  const stems = kws.map(stem);
  const maxRrf = Math.max(1e-9, ...candidates.map((c) => c.rrf_score || 0));

  const scored = candidates.map((c) => {
    const text = ' ' + norm(c.content) + ' ', title = ' ' + norm(c.title) + ' ';
    const hit = stems.map((s) => hasStem(text, s));
    const coverage = stems.length ? hit.filter(Boolean).length / stems.length : 0;
    let pairs = 0;
    for (let i = 0; i + 1 < kws.length; i++) {
      if (new RegExp(kws[i].slice(0, 8).replace(/[^a-z0-9]/g, '') + '\\w*(?: \\w+)?\\s' + kws[i + 1].slice(0, 8).replace(/[^a-z0-9]/g, '')).test(text)) pairs++;
    }
    const bigram = kws.length > 1 ? pairs / (kws.length - 1) : (coverage > 0 ? 1 : 0);
    const inTitle = stems.length ? stems.filter((s) => hasStem(title, s)).length / stems.length : 0;
    const sim = typeof c.similarity === 'number' ? c.similarity : null;
    const simNorm = sim === null ? 0 : Math.min(1, Math.max(0, (sim - 0.5) / 0.5));
    const rrfNorm = (c.rrf_score || 0) / maxRrf;
    const score = 0.45 * coverage + 0.15 * bigram + 0.10 * inTitle + 0.15 * rrfNorm + 0.15 * simNorm;
    const relevant = coverage >= 0.34 || (sim !== null && sim >= minSim);
    return { ...c, coverage, rerank_score: Number(score.toFixed(4)), _relevant: relevant };
  }).filter((c) => c._relevant).sort((a, b) => b.rerank_score - a.rerank_score);

  if (!scored.length) return [];
  const best = scored[0].rerank_score;
  // Les 3 premiers sont gardés s'ils ne sont pas franchement faibles (≥ 30 % du meilleur) ; le 4e doit atteindre 60 % du meilleur.
  return scored.filter((c, i) => (i < 3 && c.rerank_score >= 0.3 * best) || (i === 3 && top === 4 && c.rerank_score >= 0.6 * best)).map(({ _relevant, ...c }) => c);
}
