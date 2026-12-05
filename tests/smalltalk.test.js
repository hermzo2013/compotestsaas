import { describe, it, expect } from 'vitest';
import { detectSmallTalk, SMALLTALK_REPLIES, normalize, buildRagSystemPrompt, SMALLTALK_PROMPT_RULES } from '../services/ai/smalltalk.js';

const type = (t) => (detectSmallTalk(t) || {}).type || null;

describe('detectSmallTalk — messages courants (traités AVANT la recherche vectorielle)', () => {
  it.each([
    'Bonjour', 'bonjour !', 'Salut', 'Bonsoir', 'coucou', 'Hello', 'Bonjouuur 😊', 'salut tout le monde', 'Bonsoir assistant',
    'Salam aleykoum', 'ça va ?', 'Bonjour, comment ça va ?', 'slt', 'bjr', 'Bonne journée', 'Salut, ça va bien ?', 'hey!!!', 'Bonjour Révisio'
  ])('salutation : « %s »', (m) => { expect(type(m)).toBe('greeting'); });

  it.each([
    'Merci', 'merci beaucoup !', "C'est clair", 'Super', 'Super, merci !', 'Parfait merci', 'Ok merci', "d'accord", 'Je te remercie',
    'Merci pour ton aide', 'Génial', 'top', 'thanks', 'ok', 'Merci, bonne continuation'
  ])('remerciement : « %s »', (m) => { expect(type(m)).toBe('thanks'); });

  it.each([
    'qui es-tu ?', 'Qui es-tu', 'Tu es qui ?', 'Que fais-tu ?', 'tu fais quoi', 'Salut, qui es-tu ?', 'à quoi tu sers ?',
    'Quel est ton rôle ?', 'présente-toi', "peux-tu m'aider ?", "Qu'est-ce que tu fais ?", 'Bonjour ! Qui es-tu ?', 'who are you'
  ])('identité : « %s »', (m) => { expect(type(m)).toBe('identity'); });

  it('renvoie exactement les 3 réponses demandées', () => {
    expect(detectSmallTalk('Bonjour').reply).toBe("Bonjour ! Je suis l'assistant Révisio. Pose-moi une question sur tes cours et je te répondrai en me basant sur les documents officiels.");
    expect(detectSmallTalk('Merci').reply).toBe("Avec plaisir ! N'hésite pas si tu as d'autres questions sur tes cours.");
    expect(detectSmallTalk('Qui es-tu ?').reply).toBe("Je suis l'assistant pédagogique de Révisio. Mon rôle est de t'aider à réviser en répondant à tes questions à partir des cours officiels de la plateforme.");
  });

  // Le plus important : une vraie question de cours ne doit JAMAIS être avalée → null → recherche RAG normale.
  it.each([
    "Bonjour, c'est quoi la glycolyse ?", "merci de m'expliquer la glycolyse", "Super, mais explique-moi la mitose", 'Qui est Claude Bernard ?',
    'Que fait le foie ?', 'Quel est le rôle du foie ?', "c'est quoi le rôle de l'insuline", 'Qui a découvert la pénicilline ?',
    "bonjour peux-tu m'expliquer la loi de Starling", 'Quel temps fait-il aujourd’hui ?', 'à quoi sert le rein ?',
    'aide-moi à comprendre la glycolyse', "peux-tu m'aider à réviser l'anatomie", "ça va pas, le cours de physio est trop dur",
    'parfait, donne-moi un exemple', 'Tu es qui pour dire ça', 'Quelle est la différence entre artère et veine ?',
    'Merci '.repeat(30), '', '   ', '?', '👋'
  ])('vraie question / message vide → null : « %s »', (m) => { expect(detectSmallTalk(m)).toBeNull(); });

  it('tolère null / undefined / nombres', () => {
    expect(detectSmallTalk(null)).toBeNull(); expect(detectSmallTalk(undefined)).toBeNull(); expect(detectSmallTalk(42)).toBeNull();
  });
  it('normalize : accents, ponctuation, emojis, lettres répétées', () => {
    expect(normalize("  C'EST   clair !! 😊 ")).toBe('c est clair');
    expect(normalize('Bonjouuur')).toBe('bonjour');
  });
});

describe('prompt système', () => {
  it('contient les 3 réponses, la règle stricte et les extraits', () => {
    const p = buildRagSystemPrompt('EXTRAIT-1');
    for (const r of Object.values(SMALLTALK_REPLIES)) expect(p).toContain(r);
    expect(p).toContain('Je ne trouve pas cette information dans les cours disponibles.');
    expect(p).toContain('EXTRAIT-1');
    expect(SMALLTALK_PROMPT_RULES).toContain('AVANT toute recherche');
  });
});
