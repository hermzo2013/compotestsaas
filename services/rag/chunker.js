/**
 * services/rag/chunker.js — PARTIE 2.3 : découpage intelligent d'un document en blocs (chunks)
 *
 * Fonction pure, sans dépendance. Règles :
 *   1. On découpe d'abord par PARAGRAPHES (lignes vides). Un paragraphe n'est coupé qu'en dernier recours.
 *   2. Taille cible ≈ 512 tokens (≈ 4 caractères/token en français → ~2 048 caractères), plafond dur 1,5× la cible.
 *   3. Chevauchement (overlap) de 10 à 15 % : on reprend en tête du bloc suivant la fin du bloc précédent
 *      (paragraphes entiers si possible, sinon les dernières phrases). Jamais au milieu d'une liste ou d'un tableau.
 *   4. LISTES et TABLEAUX sont atomiques : jamais coupés au milieu. S'ils dépassent le plafond (rare), on coupe
 *      entre deux lignes seulement, et l'en-tête du tableau est répété dans chaque morceau.
 *   5. Un titre (ligne courte sans point final, « Chapitre 3 », « 1.2 Définition »…) reste collé au paragraphe qui le suit,
 *      de même qu'une phrase d'introduction qui finit par « : ».
 */

export const TARGET_TOKENS = 512;
const CHARS_PER_TOKEN = 4;
export const estimateTokens = (s) => Math.ceil(String(s || '').length / CHARS_PER_TOKEN);

const BULLET = /^\s*(?:[-•*–—·▪●◦►✓]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)])\s+\S/;
const TABLE_LINE = (l) => /\t/.test(l) || /\S {3,}\S/.test(l) || (l.match(/\|/g) || []).length >= 2;
const HEADING = /^(?:chapitre|partie|section|titre|cours|module|annexe|unite|séance|seance|tp|td)\s+[\wIVXivx.\-]+|^\d+(?:\.\d+)*[.)]?\s+\S/i;

const SENT_SPLIT = /(?<=[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ0-9«"(\[])/u;

function cleanText(raw) {
  return String(raw || '')
    .replace(/\r\n?/g, '\n').replace(/\u0000/g, '').replace(/\f/g, '\n\n')
    .replace(/[\u00A0\u202F]/g, ' ')
    .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2')          // « cardio-\nvasculaire » → « cardiovasculaire »
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Transforme le texte en unités : { text, kind: 'prose'|'list'|'table'|'heading', keepNext } */
function toUnits(text) {
  const units = [];
  for (const para of text.split(/\n[ \t]*\n/)) {
    const lines = para.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
    if (!lines.length) continue;
    const tableLines = lines.filter(TABLE_LINE).length;
    const bulletLines = lines.filter((l) => BULLET.test(l)).length;
    if (lines.length >= 2 && tableLines >= 2) {
      const rows = lines.map((l) => (TABLE_LINE(l) ? l.trim().replace(/\t+| {3,}/g, ' | ') : l.trim()));
      units.push({ text: rows.join('\n'), kind: 'table', lines: rows });
    } else if (lines.length >= 2 && bulletLines >= 2) {
      const rows = lines.map((l) => l.trim().replace(/[ \t]{2,}/g, ' '));
      units.push({ text: rows.join('\n'), kind: 'list', lines: rows, keepNext: false });
    } else {
      const joined = lines.map((l) => l.trim()).join(' ').replace(/[ \t]{2,}/g, ' ');
      const isHeading = lines.length === 1 && joined.length <= 90 && !/[.;,!?]$/.test(joined) && (HEADING.test(joined) || joined.split(' ').length <= 10);
      units.push({ text: joined, kind: isHeading ? 'heading' : 'prose', keepNext: isHeading || /:$/.test(joined) });
    }
  }
  return units;
}

/** Colle chaque titre / phrase d'introduction au bloc qui le suit */
function mergeKeepNext(units) {
  const out = [];
  for (let i = 0; i < units.length; i++) {
    let u = units[i];
    while (u.keepNext && i + 1 < units.length) {
      const nx = units[i + 1];
      u = { text: u.text + '\n' + nx.text, kind: nx.kind === 'heading' ? 'heading' : nx.kind, lines: nx.lines ? [u.text, ...nx.lines] : undefined, keepNext: nx.keepNext };
      i++;
    }
    out.push(u);
  }
  return out;
}

function splitWords(text, max) {
  const out = []; let cur = '';
  for (const w of text.split(' ')) {
    if (cur && (cur + ' ' + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) out.push(cur);
  return out;
}
function splitSentences(text, max) {
  const out = []; let cur = '';
  for (const s of text.split(SENT_SPLIT)) {
    if (s.length > max) { if (cur) { out.push(cur); cur = ''; } out.push(...splitWords(s, max)); continue; }
    if (cur && (cur + ' ' + s).length > max) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
  }
  if (cur) out.push(cur);
  return out;
}

/** Un bloc plus grand que le plafond est coupé : prose → phrases ; liste/tableau → entre deux lignes (en-tête de tableau répété). */
function splitOversized(u, target) {
  if (u.kind === 'list' || u.kind === 'table' || (u.lines && u.lines.length > 1)) {
    const lines = u.lines || u.text.split('\n');
    const header = u.kind === 'table' ? lines[0] : null;
    const out = []; let cur = [];
    const size = (arr) => arr.join('\n').length;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].length > target) { /* ligne géante : on la découpe par mots */
        if (cur.length) { out.push(cur); cur = []; }
        splitWords(lines[i], target).forEach((p) => out.push([p]));
        continue;
      }
      const candidate = cur.length ? [...cur, lines[i]] : (header && out.length ? [header, lines[i]] : [lines[i]]);
      if (cur.length && size(candidate) > target) { out.push(cur); cur = header ? [header, lines[i]] : [lines[i]]; } else cur = candidate;
    }
    if (cur.length) out.push(cur);
    return out.map((arr) => ({ text: arr.join('\n'), kind: u.kind, lines: arr }));
  }
  return splitSentences(u.text, target).map((t) => ({ text: t, kind: 'prose' }));
}

/** Fin du bloc précédent à reprendre en tête du suivant (≈ 12 %, jamais > 15 %), uniquement de la prose. */
function overlapTail(units, target) {
  const maxChars = Math.round(target * 0.15), wantChars = Math.round(target * 0.12);
  const tail = []; let len = 0;
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i];
    if (u.kind !== 'prose') break;
    if (len + u.text.length + 2 <= maxChars) { tail.unshift(u); len += u.text.length + 2; if (len >= wantChars) break; continue; }
    if (!tail.length) {                                   // dernier paragraphe trop long : on ne garde que ses dernières phrases
      const sents = u.text.split(SENT_SPLIT); let s = '';
      for (let j = sents.length - 1; j >= 0; j--) {
        if ((sents[j] + (s ? ' ' + s : '')).length > maxChars) break;
        s = sents[j] + (s ? ' ' + s : '');
        if (s.length >= wantChars) break;
      }
      if (s) tail.unshift({ text: s, kind: 'prose' });
    }
    break;
  }
  return tail;
}

/**
 * @param {string} raw      texte brut extrait du PDF/TXT
 * @param {{targetTokens?:number}} [opts]
 * @returns {string[]} blocs prêts à être embeddés
 */
export function chunkText(raw, opts = {}) {
  const text = cleanText(raw);
  if (!text) return [];
  const target = (opts.targetTokens || TARGET_TOKENS) * CHARS_PER_TOKEN;
  const hardMax = Math.round(target * 1.5);
  if (text.length <= target) return [text];

  let units = mergeKeepNext(toUnits(text));
  units = units.flatMap((u) => (u.text.length > hardMax ? splitOversized(u, target) : [u]));

  const chunks = [];                                      // { units:[…], fresh:[…] }
  let cur = { units: [], fresh: [] }, len = 0;
  const flush = () => {
    if (!cur.fresh.length) return;
    chunks.push(cur);
  };
  for (const u of units) {
    const add = u.text.length + (cur.units.length ? 2 : 0);
    if (cur.fresh.length && len + add > target) {
      const carry = overlapTail(cur.units, target);
      flush();
      cur = { units: [...carry], fresh: [] };
      len = carry.reduce((n, c) => n + c.text.length + 2, 0);
      if (len + u.text.length > hardMax) { cur = { units: [], fresh: [] }; len = 0; }   // overlap + bloc trop gros : on renonce à l'overlap
    }
    cur.units.push(u); cur.fresh.push(u);
    len += u.text.length + (cur.units.length > 1 ? 2 : 0);
  }
  flush();

  // Dernier bloc minuscule (< 15 % de la cible) : rattaché au précédent si le plafond le permet
  if (chunks.length > 1) {
    const last = chunks[chunks.length - 1], prev = chunks[chunks.length - 2];
    const freshLen = last.fresh.reduce((n, c) => n + c.text.length + 2, 0);
    const prevLen = prev.units.reduce((n, c) => n + c.text.length + 2, 0);
    if (freshLen < target * 0.15 && prevLen + freshLen <= hardMax) { prev.units.push(...last.fresh); chunks.pop(); }
  }
  return chunks.map((c) => c.units.map((u) => u.text).join('\n\n')).filter((t) => t.trim().length > 0);
}

export function chunkStats(chunks) {
  const sizes = chunks.map((c) => c.length);
  return { count: chunks.length, avgChars: sizes.length ? Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length) : 0, maxChars: sizes.length ? Math.max(...sizes) : 0 };
}
