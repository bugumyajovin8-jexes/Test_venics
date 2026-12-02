/**
 * How people's names are shown (2026-11-30, the owner's rules).
 *
 * Names stay stored exactly as typed; these only shape what is shown.
 *
 *  - shortName: for talking TO someone ("Habari Juma") or ABOUT them in a
 *    sentence or a tight row ("Juma ameuza…", the V Smart staff card, a
 *    receipt's MUUZAJI). The first name, with the title the person uses:
 *    "Mr. Juma", "Bi. Rehema", "Mama Neema", "Mr Juma" (no dot, as typed).
 *  - fullName: for lists and records where a person is picked or identified
 *    (staff lists, the profile, the activity log, stock records). Every name.
 *
 * Both start each word with a capital: "juma ali" and "JUMA ALI" both show as
 * "Juma Ali". A name typed with mixed capitals ("McDonald") is left as it is.
 *
 * Customers' names (Madeni, receipts' MTEJA) are not people with accounts and
 * are shown as typed.
 */

// Words people put before their name. "Mama Neema" and "Baba Asha" are what
// people are called ("Neema's mother"), so the title always keeps the next word.
const TITLES = new Set([
  'mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'eng', 'rev', 'fr', 'sir', 'hon', 'madam', 'pastor',
  'bi', 'bw', 'bwana', 'bibi', 'mama', 'baba', 'mzee', 'dada', 'kaka', 'babu', 'shangazi', 'mjomba',
  'sheikh', 'shekhe', 'ustadh', 'ustaadh', 'mwalimu', 'mwl', 'mch', 'mchungaji', 'padri',
  'dkt', 'dk', 'daktari', 'mhe', 'mheshimiwa', 'haji', 'hajji', 'alhaj', 'alhaji',
]);

/** "JUMA" and "juma" become "Juma"; a word with mixed capitals keeps them. */
function fixWord(word: string): string {
  const letters = word.replace(/[^\p{L}]/gu, '');
  const plain = letters === letters.toLowerCase() || letters === letters.toUpperCase();
  const base = plain ? word.toLowerCase() : word;
  // A capital at the start and after a hyphen: "mary-jane" → "Mary-Jane".
  return base.replace(/(^|-)(\p{L})/gu, (_m, before: string, ch: string) => before + ch.toUpperCase());
}

function wordsOf(raw: unknown): string[] {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return [];
  // "Mr.Juma" → "Mr. Juma"
  const spaced = text.replace(/^(\p{L}{1,10})\.(?=\p{L})/u, '$1. ');
  return spaced.split(' ').filter(Boolean).map(fixWord);
}

/** Every name, each starting with a capital. '' when there is none. */
export function fullName(raw: unknown): string {
  return wordsOf(raw).join(' ');
}

/** The first name, with its title or initial kept: "Mr. Juma", "Mama Neema", "J. Mwakyusa". '' when there is none. */
export function shortName(raw: unknown): string {
  const words = wordsOf(raw);
  if (!words.length) return '';
  const first = words[0].replace(/\.$/, '').toLowerCase();
  const isTitle = TITLES.has(first);
  const isInitial = /^\p{L}$/u.test(first);
  return (isTitle || isInitial) && words.length > 1 ? `${words[0]} ${words[1]}` : words[0];
}

/**
 * Short names for a shop's people, by id. Two people who would get the same
 * short name (two Jumas) both get their full names instead, so a sentence
 * never leaves the owner guessing which one.
 */
export function shortNamesOf(users: Array<{ id: string; name?: string | null }>): Map<string, string> {
  const short = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const u of users) {
    const s = shortName(u.name);
    short.set(u.id, s);
    if (s) seen.set(s.toLowerCase(), (seen.get(s.toLowerCase()) ?? 0) + 1);
  }
  for (const u of users) {
    const s = short.get(u.id) ?? '';
    if (s && (seen.get(s.toLowerCase()) ?? 0) > 1) short.set(u.id, fullName(u.name));
  }
  return short;
}
