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

/* Heuristique « cette question dépend-elle de ce qui précède ? » : évite un appel IA pour une question déjà complète. */
const FOLLOW_START = /^(?:et|mais|alors|donc|aussi|ensuite|sinon|qu en est il|y a t il|c est a dire|ca veut dire)(?: |$)/;
const FOLLOW_REF = /\b(?:il|elle|ils|elles|ca|cela|ceci|celui|celle|ceux|celles|son|sa|ses|leur|leurs|cette|cet|ces|dernier|derniere|meme|precedent|precedente|plus de details|davantage|detaille|developpe|exemple|exemples|resume)\b/;
export function needsRewrite(question) {
  const n = norm(question);
  if (!n) return false;
  return n.split(' ').length <= 8 || FOLLOW_START.test(n) || FOLLOW_REF.test(n);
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

/** Repli sans IA (quota, panne) : on rattache le sujet de la dernière question → la recherche par mots-clés fait le reste. */
export function fallbackRewrite(question, history) {
  const last = history[history.length - 1];
  return last ? `${String(question).trim()} (à propos de : ${last.q})` : String(question).trim();
}
