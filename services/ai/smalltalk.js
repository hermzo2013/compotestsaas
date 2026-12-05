/**
 * smalltalk.js — Messages courants (salutation / remerciement / « qui es-tu ? ») de l'assistant pédagogique.
 *
 * À appeler TOUT AU DÉBUT, avant l'embedding et la recherche vectorielle :
 *     const st = detectSmallTalk(question);
 *     if (st) return { answer: st.reply, sources: [], smalltalk: st.type };   // 0 appel d'API, 0 requête en base
 *
 * Principe de sécurité : on ne répond « message courant » que si le message ENTIER est composé de formules de politesse.
 * « Bonjour, c'est quoi la glycolyse ? » contient une vraie question → null → traité par le RAG comme d'habitude.
 * Aucune dépendance. Fonction pure (facile à tester).
 */

export const SMALLTALK_REPLIES = Object.freeze({
  greeting: "Bonjour ! Je suis l'assistant Révisio. Pose-moi une question sur tes cours et je te répondrai en me basant sur les documents officiels.",
  thanks: "Avec plaisir ! N'hésite pas si tu as d'autres questions sur tes cours.",
  identity: "Je suis l'assistant pédagogique de Révisio. Mon rôle est de t'aider à réviser en répondant à tes questions à partir des cours officiels de la plateforme."
});

/** Phrase de refus pour une question de cours introuvable : remplace par TA phrase exacte si elle est plus longue. */
export const NOT_FOUND_REPLY = "Je ne trouve pas cette information dans les cours disponibles.";

// ---------------------------------------------------------------------------------------------------------------------
// Normalisation : minuscules, sans accents, sans ponctuation ni emoji, apostrophes → espace, lettres répétées réduites.
// « Bonjouuur !! 😊 » → « bonjour » ; « C'est clair, merci. » → « c est clair merci »
// ---------------------------------------------------------------------------------------------------------------------
export function normalize(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
    .replace(/[’'`´]/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/([a-z0-9])\1{2,}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------------------------------------------------
// Vocabulaire (texte normalisé). Chaque entrée est une expression régulière SANS ancres : le message doit être
// entièrement « consommé » par ces blocs, dans n'importe quel ordre (« bonjour merci », « salut qui es tu »…).
// Les expressions les plus longues d'abord, pour que « bonne journee » passe avant « bonne ».
// ---------------------------------------------------------------------------------------------------------------------
const CHUNKS = [
  // ----- identité / rôle (type 'identity') -----
  ['identity', '(?:dis moi |dis |et toi )?(?:qui es tu|qui etes vous|tu es qui|vous etes qui|tu es quoi|qui tu es|qui est tu)(?: exactement| au juste| alors| donc)?'],
  ['identity', '(?:dis moi |dis |et toi )?(?:que fais tu|que faites vous|tu fais quoi|vous faites quoi|qu est ce que tu fais|qu est ce que tu es|qu est ce que tu sais faire|que sais tu faire|que peux tu faire|tu peux faire quoi|tu sers a quoi|a quoi tu sers|a quoi sers tu|a quoi tu sert)(?: exactement| au juste| alors| donc)?'],
  ['identity', '(?:c est quoi ton role|quel est ton role|quel est ton nom|comment tu t appelles|tu t appelles comment|comment t appelles tu|comment tu t appelle|presente toi|presentez vous|peux tu te presenter|tu peux te presenter|tu es un robot|tu es une ia)'],
  ['identity', '(?:peux tu m aider|tu peux m aider|pouvez vous m aider|vous pouvez m aider|aide moi|j ai besoin d aide|j ai besoin de ton aide)'],
  ['identity', '(?:who are you|what do you do)'],
  // ----- remerciements / accusés de réception (type 'thanks') -----
  ['thanks', '(?:je te remercie|je vous remercie|un grand merci|un enorme merci|mille merci|merci infiniment|merci beaucoup|merci bien|merci a toi|merci a vous|merci)'],
  ['thanks', '(?:thank you|thanks|thx|tks)'],
  ['thanks', '(?:pour ton aide|pour votre aide|pour l aide|pour les explications|pour ta reponse|pour votre reponse|pour tout)'],
  ['thanks', '(?:c est clair|j ai compris|bien recu|ca marche|tres bien|d accord|okay|ok|clair|compris|super|parfait|genial|top|nickel|excellent|cool|bravo|impeccable)'],
  ['thanks', '(?:bonne continuation|bonne suite|bonne fin de journee)'],
  // ----- salutations (type 'greeting') -----
  ['greeting', '(?:assalamou alaykoum|assalam alaykoum|salam aleykoum|salam alaykoum|salam|bonne journee|bonne soiree|good morning|good evening|bonjours|bonjour|bonsoir|bon matin|salut|slt|coucou|hello|hey|hola|allo|bjr|bsr|yo|cc|hi)'],
  ['greeting', '(?:a tous|a toutes|tout le monde|l assistant|assistant|revisio|docteur|professeur|prof|monsieur|madame|mon ami|mes amis|cher assistant)'],
  ['greeting', '(?:comment ca va|comment vas tu|comment tu vas|comment allez vous|comment va|ca va(?: tres)?(?: bien)?|tu vas bien|vous allez bien|et toi|et vous|la forme)']
].map(([type, src]) => [type, new RegExp('^(?:' + src + ')(?= |$)')]);

/** Découpe le message en blocs connus. Renvoie l'ensemble des types rencontrés, ou null si un seul mot est inconnu. */
function parse(s) {
  const types = new Set();
  let rest = s;
  let guard = 0;
  while (rest && guard++ < 12) {
    let hit = null;
    for (const [type, re] of CHUNKS) {
      const m = re.exec(rest);
      if (m && (!hit || m[0].length > hit.len)) hit = { type, len: m[0].length };   // le bloc le plus long gagne
    }
    if (!hit) return null;
    types.add(hit.type);
    rest = rest.slice(hit.len).trim();
  }
  return rest ? null : types;
}

/**
 * @param {string} text message brut de l'utilisateur
 * @returns {{type:'greeting'|'thanks'|'identity', reply:string}|null} null = vraie question → suivre le RAG normal
 */
export function detectSmallTalk(text) {
  const raw = String(text == null ? '' : text);
  if (!raw.trim() || raw.length > 80) return null;        // un vrai message de cours est presque toujours plus long
  const s = normalize(raw);
  if (!s) return null;
  const types = parse(s);
  if (!types) return null;
  const type = types.has('identity') ? 'identity' : types.has('thanks') ? 'thanks' : 'greeting';
  return { type, reply: SMALLTALK_REPLIES[type] };
}

// ---------------------------------------------------------------------------------------------------------------------
// PROMPT SYSTÈME
// ---------------------------------------------------------------------------------------------------------------------
/** Bloc de règles « messages courants » : filet de sécurité si une formule échappe à la détection ci-dessus. */
export const SMALLTALK_PROMPT_RULES = `MESSAGES COURANTS (à traiter AVANT toute recherche dans les cours) :
- Si l'utilisateur envoie UNIQUEMENT une salutation (bonjour, salut, bonsoir, coucou, hello…), réponds exactement : "${SMALLTALK_REPLIES.greeting}"
- Si l'utilisateur envoie UNIQUEMENT un remerciement ou un accusé de réception (merci, c'est clair, super, parfait…), réponds exactement : "${SMALLTALK_REPLIES.thanks}"
- Si l'utilisateur demande qui tu es ou ce que tu fais (« qui es-tu ? », « que fais-tu ? »), réponds exactement : "${SMALLTALK_REPLIES.identity}"
- Si le message mélange une salutation ET une question de cours (« Bonjour, c'est quoi la glycolyse ? »), ne traite pas la salutation comme un message courant : réponds à la question de cours en appliquant tes règles habituelles pour les questions de cours (tu peux commencer par « Bonjour ! »).`;

/**
 * Prompt système complet d'un assistant RAG strict (à adapter à ton service RAG).
 * @param {string} contextText extraits de cours retrouvés par la recherche vectorielle
 */
export function buildRagSystemPrompt(contextText = '', notFoundReply = NOT_FOUND_REPLY) {
  return `Tu es l'assistant pédagogique de Révisio, pour des étudiants en santé. Tu réponds en FRANÇAIS, de façon claire et structurée.

${SMALLTALK_PROMPT_RULES}

QUESTIONS DE COURS — RÈGLE STRICTE :
- Réponds UNIQUEMENT à partir des extraits de cours fournis ci-dessous, sans rien ajouter de ta propre connaissance.
- Si l'information ne figure pas dans ces extraits, réponds exactement : "${notFoundReply}"
- Toute question sans rapport avec les cours (actualité, sport, divertissement, etc.) reçoit cette même réponse : tu ne réponds pas à une question hors-sujet.
- N'invente JAMAIS de cours, de chapitre ou de référence.

EXTRAITS DE COURS :
${String(contextText || '(aucun extrait trouvé)').slice(0, 8000)}`;
}
