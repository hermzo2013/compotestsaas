/**
 * services/rag/conversation.js — PARTIE 1 : messages de politesse traités SANS recherche documentaire ni appel IA.
 *
 * Fonction pure (aucune dépendance, aucun réseau) : détecte salutation / remerciement / identité / au revoir.
 * Insensible à la casse, aux accents et à la ponctuation ("Bonjour !!", "BONSOIR", "Qu'es-tu ?", "c’est clair").
 *
 * Sécurité : on ne court-circuite QUE les messages entièrement composés de formules de politesse.
 *   « merci, mais c'est quoi la natrémie ? » contient autre chose → il va au RAG normalement.
 *   « bonjour, c'est quoi la natrémie ? » → la salutation est retirée, la question restante part au RAG.
 */

export const REPLIES = Object.freeze({
  greeting: 'Bonjour ! Je suis l\u2019assistant Révisio. Pose-moi une question sur tes cours et je te répondrai en me basant sur les documents officiels.',
  thanks: 'Avec plaisir ! N\u2019hésite pas si tu as d\u2019autres questions sur tes cours.',
  identity: 'Je suis l\u2019assistant pédagogique de Révisio. Mon rôle est de t\u2019aider à réviser en répondant à tes questions à partir des cours officiels de la plateforme.',
  bye: 'À bientôt et bonnes révisions !'
});

/** minuscules, sans accents, apostrophes → espace, ponctuation → espace */
export function norm(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'`´]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const GREET_WORD = /^\s*(?:bonjour|bonsoir|salut|coucou|hello|hey|hi|slt|bjr|bsr|salam|yo)\b[\s,!.;:?\-–]*/i;
/** Retire les salutations en tête (jusqu'à 3) : « Bonjour, salut ! Qu'est-ce que… » → « Qu'est-ce que… » */
export function stripGreeting(original) {
  let rest = String(original || ''), had = false;
  for (let i = 0; i < 3; i++) {
    const m = rest.match(GREET_WORD);
    if (!m) break;
    had = true; rest = rest.slice(m[0].length);
  }
  return { rest: rest.trim(), had };
}

/* Ce qui peut suivre une salutation sans constituer une vraie question */
const GREET_FILLER = /^(?:a tous|a toutes|a tous et a toutes|a toutes et a tous|tout le monde|l assistant|assistant|revisio|monsieur|madame|docteur|ca va|ca va bien|comment ca va|comment vas tu|comment allez vous|tu vas bien|vous allez bien|la forme|bonne journee|bonne soiree|et toi|et vous|ca roule)(?: .*)?$/;
const GREET_FILLER_STRICT = /^(?:(?:a tous|a toutes|tout le monde|l assistant|assistant|revisio|monsieur|madame|docteur|ca va|ca va bien|comment ca va|comment vas tu|comment allez vous|tu vas bien|vous allez bien|la forme|bonne journee|bonne soiree|et toi|et vous|ca roule|et)(?: |$))+$/;

/* Identité : message ENTIER (≤ ~8 mots), jamais « à quoi ça sert » (ça peut porter sur une notion de cours) */
const IDENTITY = [
  /^(?:et )?(?:alors )?(?:qui es tu|qui etes vous|tu es qui|vous etes qui|tu es quoi|qu es tu|qu etes vous)(?: au juste| exactement| donc)?$/,
  /^(?:et )?(?:que fais tu|que faites vous|tu fais quoi|vous faites quoi|que sais tu faire|que peux tu faire|que peux tu m apporter|qu est ce que tu fais|qu est ce que tu sais faire)(?: au juste| exactement| donc| ici)?$/,
  /^(?:a quoi sers tu|a quoi servez vous|tu sers a quoi|a quoi tu sers|vous servez a quoi)(?: au juste| exactement| donc)?$/,
  /^(?:quel est ton role|c est quoi ton role|c est quoi ta fonction|quel est ton but|quelle est ta mission|presente toi|presentez vous|tu peux te presenter|peux tu te presenter)$/,
  /^(?:comment t appelles tu|tu t appelles comment|quel est ton nom|c est quoi ton nom|comment tu t appelles|tu as un nom)$/,
  /^(?:es tu|tu es|etes vous|vous etes)(?: vraiment)? (?:une ia|un robot|un bot|une intelligence artificielle|humain|un humain|une personne)$/
];

/* Remerciements / acquiescements : TOUS les mots doivent appartenir au vocabulaire, avec au moins un mot-clé de remerciement */
const THANKS_KEY = new Set(['merci', 'mercii', 'merciii', 'thanks', 'thx', 'thank', 'clair', 'genial', 'super', 'parfait', 'top', 'excellent', 'nickel', 'cool', 'bravo', 'impeccable', 'formidable', 'compris', 'accord', 'marche', 'recu', 'topissime', 'extra', 'ok', 'okay', 'dac']);
const THANKS_GLUE = new Set(['beaucoup', 'mille', 'fois', 'bien', 'vraiment', 'tres', 'c', 'est', 'j', 'ai', 'ca', 'pour', 'ton', 'votre', 'l', 'aide', 'reponse', 'explication', 'explications', 'a', 'toi', 'vous', 'd', 'un', 'grand', 'infiniment', 'encore', 'tout', 'ok', 'oui', 'you', 'very', 'much', 'bonne', 'journee', 'soiree', 'la', 'le', 'ça']);

const BYE = /^(?:au revoir|a bientot|a plus|a plus tard|a demain|bye|bye bye|ciao|bonne nuit|bonne journee|bonne soiree|a la prochaine|salut a plus)$/;

/**
 * @param {string} question message brut de l'étudiant
 * @returns {{intent:'greeting'|'thanks'|'identity'|'bye', reply:string} | {intent:null, question:string}}
 *   intent === null  → pas de politesse pure : poursuivre avec `question` (salutation éventuelle retirée).
 */
export function detectConversational(question) {
  const original = String(question || '').trim();
  const { rest, had } = stripGreeting(original);
  const n = norm(rest);
  const words = n ? n.split(' ') : [];

  if (!n) return had ? { intent: 'greeting', reply: REPLIES.greeting } : { intent: null, question: original };
  if (words.length > 10) return { intent: null, question: had ? rest : original };

  if (had && GREET_FILLER_STRICT.test(n)) return { intent: 'greeting', reply: REPLIES.greeting };
  if (!had && /^(?:ca va|comment ca va|comment vas tu|comment allez vous|tu vas bien|la forme|ca roule|quoi de neuf)$/.test(n)) return { intent: 'greeting', reply: REPLIES.greeting };

  if (IDENTITY.some((re) => re.test(n))) return { intent: 'identity', reply: REPLIES.identity };
  if (BYE.test(n)) return { intent: 'bye', reply: REPLIES.bye };

  if (words.some((w) => THANKS_KEY.has(w)) && words.every((w) => THANKS_KEY.has(w) || THANKS_GLUE.has(w))) {
    return { intent: 'thanks', reply: REPLIES.thanks };
  }
  return { intent: null, question: had ? rest : original };
}

/** Vrai si `text` est (à peu près) l'une des réponses toutes faites : sert à ne pas lui attacher de « source » quand l'IA les reprend d'elle-même. */
export function isCannedReply(text) {
  const n = norm(text);
  return Object.values(REPLIES).some((r) => { const rn = norm(r); return n === rn || (n.length > 20 && rn.startsWith(n.slice(0, Math.min(40, n.length)))); });
}
