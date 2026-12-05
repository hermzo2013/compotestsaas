/**
 * services/rag/followup.js — Questions de suivi : historique + reformulation en question autonome
 *
 * Fonctions pures (aucun réseau). L'appel à l'IA est fait par rag-service.js avec les messages construits ici.
 *
 * Idée : « Et les risques ? » est inutilisable pour une recherche. Avec l'historique (« Qu'est-ce que l'insolation ? »),
 * on obtient « Quels sont les risques de l'insolation ? » → c'est CETTE question qui sert à chercher dans les cours
 * (recherche hybride + reranking). La réponse finale, elle, est écrite avec l'historique complet.
 *
 * Sécurité : l'historique vient du navigateur, donc il est TRONQUÉ, nettoyé, limité à 3 échanges, et il n'est jamais
 * une source d'information (le prompt l'interdit) : seuls les extraits des cours comptent.
 */
import { norm } from './conversation.js';
import { keywordsKeepAccents } from './ranking.js';

export const HISTORY_MAX = 3;

const stripCtl = (s) => String(s || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

/** Valide et nettoie l'historique reçu : ≤ 3 échanges {q, a}, textes tronqués, numéros de sources [1] retirés. */
export function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  const out = [];
  for (const it of history) {
    if (!it || typeof it.q !== 'string' || typeof it.a !== 'string') continue;
    const q = stripCtl(it.q).replace(/\s+/g, ' ').trim().slice(0, 300);
    const a = stripCtl(it.a).replace(/\[\d{1,2}\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 700);
    if (q && a) out.push({ q, a });
  }
  return out.slice(-HISTORY_MAX);
}

/** Historique lisible pour le prompt */
export function formatHistory(history) {
  return history.map((h) => `Utilisateur : ${h.q}\nAssistant : ${h.a}`).join('\n\n');
}

/* ---------------------------------------------------------------------------------------------------------------
   OPTIMISATION 1 — Reformulation LOCALE (JS pur, 0 ms, 0 appel IA) + filet de sécurité
   planRewrite(question, history) décide, sans réseau :
     • pas d'historique                                   → 'none'  (question telle quelle)
     • la question porte déjà son sujet                   → 'none'  ex. « Quels sont les risques de l'insolation ? »
     • question de suivi (pronom, ou ≤ 1 mot-clé)         → 'local' ex. « Et les risques ? » + historique « insolation » → « insolation risques »
     • FILET DE SÉCURITÉ → 'llm' (appel Gemini, avec délai court) seulement si :
         – la question dépasse 15 mots ET contient un pronom de suivi (cas complexe), ou
         – la reformulation locale est trop courte (< LOCAL_MIN_WORDS mots)
   --------------------------------------------------------------------------------------------------------------- */
export const LONG_QUESTION_WORDS = 15;
export const LOCAL_MIN_WORDS = () => Number(process.env.RAG_LOCAL_MIN_WORDS) || 2;

/* Pronoms / références à ce qui précède. (« les risques » seul n'est pas un pronom : il est géré par la règle « ≤ 1 mot-clé ».) */
const FOLLOW_REF = /\b(?:il|elle|ils|elles|ca|cela|ceci|celui|celle|ceux|celles|son|sa|ses|leur|leurs|cette|cet|ces|dernier|derniere|meme|precedent|precedente|ensuite|plus de details|davantage|detaille|developpe|exemple|exemples|resume)\b/;
/* « Qu'est-ce que X ? », « c'est quoi X ? » : la question introduit elle-même son sujet (même avec 1 seul mot-clé). */
const DEFINE = /^(?:qu est ce (?:que|qu)|c est quoi|que signifie|que veut dire|definis|definition|explique(?:z)? moi)(?: |$)/;

const wordCount = (q) => { const n = norm(q); return n ? n.split(' ').length : 0; };
const kwKey = (w) => norm(w).replace(/[sx]$/, '').slice(0, 7);

/** Une question est « autonome » si elle porte son propre sujet. */
export function isStandalone(question) {
  const n = norm(question);
  if (FOLLOW_REF.test(n)) return false;
  return keywordsKeepAccents(question).length >= 2 || DEFINE.test(n);
}

/** Sujet de la conversation = mots-clés de la dernière question AUTONOME de l'historique (à défaut : la dernière question). */
export function topicKeywords(history) {
  let base = null;
  for (let i = history.length - 1; i >= 0; i--) if (isStandalone(history[i].q)) { base = history[i].q; break; }
  if (base === null && history.length) base = history[history.length - 1].q;
  return base === null ? [] : keywordsKeepAccents(base).slice(0, 6);
}

/**
 * @returns {{mode:'none'|'local'|'llm', text:string, topic?:string[]}}
 *   text : la requête de recherche (mode none : la question d'origine ; local : « sujet + mots-clés de la question » ; llm : provisoire, remplacée par la reformulation IA)
 */
export function planRewrite(question, history) {
  const q = String(question || '').trim();
  if (!history || !history.length) return { mode: 'none', text: q };

  const n = norm(q), words = wordCount(q), hasRef = FOLLOW_REF.test(n);
  const qKw = keywordsKeepAccents(q);
  const topic = topicKeywords(history);
  const topicKeys = new Set(topic.map(kwKey));

  if (words > LONG_QUESTION_WORDS) return hasRef ? { mode: 'llm', text: q, topic } : { mode: 'none', text: q };   // longue : sujet clair → telle quelle ; pronom → filet
  if (qKw.some((w) => topicKeys.has(kwKey(w)))) return { mode: 'none', text: q };                                  // cite déjà le sujet : « Et les risques de l'insolation ? »
  if (!hasRef && (DEFINE.test(n) || qKw.length >= 2)) return { mode: 'none', text: q };                           // porte son propre sujet

  const text = [...topic, ...qKw.filter((w) => !topic.includes(w))].join(' ');                                    // « insolation risques »
  if (text.split(' ').filter(Boolean).length < LOCAL_MIN_WORDS()) return { mode: 'llm', text: text || q, topic };    // filet : reformulation locale trop pauvre
  return { mode: 'local', text, topic };
}

export const REWRITE_SYSTEM =
  "Tu es un module de reformulation pour un moteur de recherche dans des cours. " +
  "À partir de l'historique d'une conversation et d'une question de suivi, écris UNE question autonome qui reprend le sujet sous-entendu par l'historique. " +
  "Règles : réponds UNIQUEMENT par la question reformulée, en français, sur une seule ligne, sans guillemets ni commentaire. " +
  "Ne réponds JAMAIS à la question. N'ajoute aucune information qui ne figure pas dans l'historique. " +
  "Si la question est déjà compréhensible seule (nouveau sujet), recopie-la à l'identique. " +
  "Exemple : historique « Qu'est-ce que l'insolation ? » + question de suivi « Et les risques ? » → Quels sont les risques de l'insolation ?";

export function buildRewriteMessages(question, history) {
  const hist = history.map((h, i) => `Q${i + 1} : ${h.q}\nR${i + 1} : ${h.a.slice(0, 300)}`).join('\n\n');
  return [
    { role: 'system', content: REWRITE_SYSTEM },
    { role: 'user', content: `Historique :\n${hist}\n\nQuestion de suivi : ${String(question).trim()}\n\nQuestion autonome :` }
  ];
}

/** Nettoie la sortie de l'IA ; renvoie null si elle est inutilisable (alors on passe à l'heuristique). */
export function cleanRewrite(output) {
  let t = String(output || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  t = t.replace(/^(?:question(?: autonome| reformulée)?\s*:\s*)/i, '').replace(/^["«“'\s]+|["»”'\s]+$/g, '').trim();
  if (t.length < 3 || t.length > 300) return null;
  if (/je ne trouve pas cette information/i.test(t)) return null;
  return t;
}

/** Repli sans IA si le filet (appel Gemini) échoue ou dépasse son délai : sujet de la conversation + question. */
export function fallbackRewrite(question, history) {
  const topic = topicKeywords(history || []);
  return topic.length ? `${topic.join(' ')} ${String(question).trim()}` : String(question).trim();
}
