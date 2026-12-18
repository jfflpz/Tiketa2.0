const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

const TWO_WORD_SURNAME_PREFIXES = new Set(['de la', 'de las', 'de lo', 'de los']);

const ONE_WORD_SURNAME_PREFIXES = new Set([
  'de',
  'del',
  'dela',
  'delos',
  'delas',
  'san',
  'santa',
  'santo',
  'sta',
  'sto',
]);

const PLACEHOLDER_PREFIXES = [
  'unspecified',
  'unknown',
  'anonymous',
  'employee #',
  'unassigned',
  'n/a',
];

function stripToken(token: string): string {
  return token.replace(/\.+$/, '').toLowerCase();
}

/**
 * Normalize an unformatted full name to "Last, First Middle/MI".
 * - Preserves strings already containing a comma (trimmed spacing).
 * - Leaves single words, system placeholders, and strings with digits or slashes/parens intact.
 * - Preserves trailing suffixes (Jr., Sr., II, III, IV, V) and compound PH/Spanish surnames.
 */
export function formatPersonNameLastFirst(rawName?: string | null): string {
  if (rawName == null) return '';
  const cleaned = rawName.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  const commaIdx = cleaned.indexOf(',');
  if (commaIdx !== -1) {
    const left = cleaned.slice(0, commaIdx).trim();
    const right = cleaned.slice(commaIdx + 1).trim();
    return right ? `${left}, ${right}` : left;
  }

  const lowered = cleaned.toLowerCase();
  if (PLACEHOLDER_PREFIXES.some((prefix) => lowered === prefix || lowered.startsWith(prefix))) {
    return cleaned;
  }
  if (/[0-9/()]/.test(cleaned)) {
    return cleaned;
  }

  const parts = cleaned.split(' ');
  if (parts.length < 2) {
    return cleaned;
  }

  let suffix: string | null = null;
  if (parts.length >= 3 && SUFFIXES.has(stripToken(parts[parts.length - 1]))) {
    suffix = parts.pop() ?? null;
  }

  if (parts.length < 2) {
    return cleaned;
  }

  let lastStart = parts.length - 1;
  if (
    parts.length >= 4 &&
    TWO_WORD_SURNAME_PREFIXES.has(
      `${stripToken(parts[parts.length - 3])} ${stripToken(parts[parts.length - 2])}`
    )
  ) {
    lastStart = parts.length - 3;
  } else if (parts.length >= 3 && ONE_WORD_SURNAME_PREFIXES.has(stripToken(parts[parts.length - 2]))) {
    lastStart = parts.length - 2;
  }

  const firstTokens = parts.slice(0, lastStart);
  const lastTokens = parts.slice(lastStart);
  if (firstTokens.length === 0 || lastTokens.length === 0) {
    return cleaned;
  }

  const firstPart = firstTokens.join(' ');
  const lastPart = lastTokens.join(' ');
  return suffix ? `${lastPart}, ${firstPart} ${suffix}` : `${lastPart}, ${firstPart}`;
}
