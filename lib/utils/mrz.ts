import type { ParsedIdCard } from './idCard';

/**
 * TD1-format MRZ parser (ICAO 9303) — the 3-line × 30-character machine
 * readable zone printed on national ID cards (Kenya's "Maisha Namba" and the
 * older second-generation card both), as opposed to TD3 (2×44, passports).
 *
 * Why this is worth having alongside the existing full-text regex parser in
 * idCard.ts: an MRZ is a fixed-width field layout with check digits baked
 * in, so once three MRZ-shaped lines are found, extraction is instant and
 * — critically — verifiable. idCard.ts's regex heuristics are a best-effort
 * guess with no way to confirm they picked the right line; a passing MRZ
 * check digit means the read is *known* correct, not just plausible. This is
 * additive, not a replacement — callers try this first and only fall back
 * to the old parser when no valid MRZ is present.
 */

const MRZ_CHARSET_RE = /^[A-Z0-9<]+$/;
const WEIGHTS = [7, 3, 1];

function charValue(c: string): number {
  if (c === '<') return 0;
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55; // A=10 ... Z=35
  return 0;
}

/** Standard ICAO 9303 check-digit algorithm: weights 7,3,1 repeating, mod 10. */
export function checkDigit(data: string): number {
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    sum += charValue(data[i]) * WEIGHTS[i % 3];
  }
  return sum % 10;
}

function isCheckDigitChar(c: string): boolean {
  return c >= '0' && c <= '9';
}

/**
 * Scans OCR'd text for three consecutive MRZ-shaped lines (mostly
 * A-Z/0-9/< characters, close to 30 chars). Lenient here on purpose — OCR
 * commonly drops or adds a stray character — actual correctness is proven
 * by check-digit validation afterwards, not by how strictly we detect
 * candidate lines up front.
 */
function findMrzLines(rawText: string): [string, string, string] | null {
  const lines = rawText
    .split('\n')
    .map((l) => l.trim().toUpperCase().replace(/\s+/g, ''))
    .filter(Boolean);

  for (let i = 0; i + 2 < lines.length; i++) {
    const candidate = [lines[i], lines[i + 1], lines[i + 2]];
    // An MRZ is padded with `<`, which a normal OCR'd sentence won't
    // satisfy along with the charset - but not every line has one: line 2
    // of a Maisha card can be all letters and digits
    // ('0402280M3511048KEN706310244027'), so the filler is required across
    // the three lines, not in each.
    const looksLikeMrz =
      candidate.every((l) => l.length >= 28 && l.length <= 32 && MRZ_CHARSET_RE.test(l)) &&
      candidate.some((l) => l.includes('<'));
    if (looksLikeMrz) return candidate as [string, string, string];
  }
  return null;
}

function pad30(line: string): string {
  return line.length >= 30 ? line.slice(0, 30) : line.padEnd(30, '<');
}

function formatMrzDate(yymmdd: string): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined;
  const yy = parseInt(yymmdd.slice(0, 2), 10);
  // No century pivot data is available on the card itself — MRZ dates are
  // always 2-digit years by spec. A person alive today with a birth year
  // that would put them over ~100 is far less likely than the alternative,
  // so pivot at 30 (never wrong for expiry dates within any card's validity
  // window either).
  const century = yy > 30 ? 1900 : 2000;
  return `${century + yy}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
}

function formatMrzName(nameField: string): string | undefined {
  const cleaned = nameField.replace(/<+$/g, '');
  if (!cleaned) return undefined;
  const [surname, given] = cleaned.split('<<');
  const surnamePart = (surname || '').replace(/</g, ' ').trim();
  const givenPart = (given || '').replace(/</g, ' ').trim();
  const full = [givenPart, surnamePart].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return full || undefined;
}

export type MrzResult = ParsedIdCard & { mrzValid: boolean };

/**
 * Parses a TD1 MRZ if one is present and its check digits all validate.
 * Returns null if no MRZ-shaped lines were found, or if found but any
 * check digit fails — in either case the caller should fall back to
 * idCard.ts's full-text parser rather than trust a bad read.
 */
export function parseMrz(rawText: string): MrzResult | null {
  const lines = findMrzLines(rawText);
  if (!lines) return null;

  const [l1, l2, l3] = lines.map(pad30) as [string, string, string];

  // Line 1: doc type(2) + country(3) + doc number(9) + doc number check(1) + optional(15)
  const docNumberRaw = l1.slice(5, 14);
  const docNumberCheck = l1[14];
  const docNumber = docNumberRaw.replace(/</g, '');

  // Line 2: birth date(6) + check(1) + sex(1) + expiry date(6) + check(1) + nationality(3) + optional(11) + composite check(1)
  const birthDateRaw = l2.slice(0, 6);
  const birthDateCheck = l2[6];
  const expiryDateRaw = l2.slice(8, 14);
  const expiryDateCheck = l2[14];

  if (![docNumberCheck, birthDateCheck, expiryDateCheck].every(isCheckDigitChar)) {
    return null; // OCR garbled a check-digit position — can't validate, don't guess
  }

  const docNumberOk = checkDigit(docNumberRaw) === Number(docNumberCheck);
  const birthDateOk = checkDigit(birthDateRaw) === Number(birthDateCheck);
  const expiryDateOk = checkDigit(expiryDateRaw) === Number(expiryDateCheck);

  // The document number, birth and expiry digits must pass - any single wrong
  // digit means a misread.
  if (!(docNumberOk && birthDateOk && expiryDateOk)) return null;

  let personalId: string | undefined;
  const issuer = l1.slice(2, 5);
  if (issuer === OLD_KENYAN) {
    // Kenya: a failed composite means part of the read is wrong - reject it
    // rather than trust the rest. It is also a second check on the ID number.
    const old = oldKenyanId(l2);
    if (!old) return null;
    personalId = old;
  } else if (ID_IN_DOC_NUMBER.includes(issuer)) {
    if (!compositeOk(l1, l2)) return null;
    // Digits only: the document check digit misses some multi-character misreads.
    if (!/^\d{7,9}$/.test(docNumber)) return null;
    personalId = docNumber;
  }

  return {
    idNumber: personalId || docNumber || undefined,
    name: formatMrzName(l3),
    mrzValid: true,
  };
}

// Where the personal ID number sits on Kenyan cards. Maisha card (KEN): the
// document number IS the ID number, and line 1's optional data holds short
// unrelated groups ('<301<4712').
const ID_IN_DOC_NUMBER = ['KEN'];

// Older (second generation) card, KYA - checked against a real card:
//   IDKYA2468942368<<4021<<<<<4732   card serial 246894236 + its check digit
//   7204151M1802083<B011031458F<<5   ID number 11031458, zero-padded to 9
//   GILBERT<OUMA<MAKOKHA<<<<<<<<<<   names in order, no '<<' surname break
// Line 2 has no nationality, and its last digit checks line 2 alone
// (positions 1-29), not ICAO's line 1 + line 2 composite.
export const OLD_KENYAN = 'KYA';

/** ICAO 9303 TD1 composite: line 1 positions 6-30, line 2 positions 1-7,
 * 9-15 and 19-29. */
function compositeOk(l1: string, l2: string): boolean {
  const data = l1.slice(5, 30) + l2.slice(0, 7) + l2.slice(8, 15) + l2.slice(18, 29);
  return /\d/.test(l2[29]) && checkDigit(data) === Number(l2[29]);
}

/** The ID number on an old card's line 2 ('<B011031458F'), once line 2's own
 * check digit passes; undefined otherwise. The recognizer can read the B as
 * an 8, which the check digit then catches - so an 8 there is read as B. */
function oldKenyanId(l2: string): string | undefined {
  const fixed = l2[16] === '8' ? l2.slice(0, 16) + 'B' + l2.slice(17) : l2;
  if (!/\d/.test(fixed[29]) || checkDigit(fixed.slice(0, 29)) !== Number(fixed[29])) return undefined;
  const m = /^<[A-Z](\d{9})/.exec(fixed.slice(15, 26));
  const id = m?.[1].replace(/^0+/, '');
  return id && id.length >= 6 ? id : undefined;
}

/** Why an MRZ the scanner saw was not accepted - for the scan screen. */
export function mrzRejectionReason(raw: string): string | null {
  const compact = (raw || '').toUpperCase().replace(/[^A-Z0-9<\n]/g, '').replace(/\n/g, '');
  if (compact.length < 90) return 'Only part of the MRZ was read';
  const l1 = compact.slice(0, 30);
  const l2 = compact.slice(30, 60);
  if (checkDigit(l1.slice(5, 14)) !== Number(l1[14])) return 'Document number check digit failed';
  if (checkDigit(l2.slice(0, 6)) !== Number(l2[6])) return 'Birth date check digit failed';
  if (checkDigit(l2.slice(8, 14)) !== Number(l2[14])) return 'Expiry date check digit failed';
  const issuer = l1.slice(2, 5);
  if (issuer === OLD_KENYAN) {
    if (!oldKenyanId(l2)) return 'ID number did not read clearly';
  } else if (ID_IN_DOC_NUMBER.includes(issuer)) {
    if (!compositeOk(l1, l2) || !/^\d{7,9}$/.test(l1.slice(5, 14).replace(/</g, ''))) {
      return 'ID number did not read clearly';
    }
  }
  return null;
}

/** Convenience for callers that just want "birth/expiry date, if a valid MRZ was read". */
export function parseMrzDates(rawText: string): { birthDate?: string; expiryDate?: string } {
  const lines = findMrzLines(rawText);
  if (!lines) return {};
  const l2 = pad30(lines[1]);
  return {
    birthDate: formatMrzDate(l2.slice(0, 6)),
    expiryDate: formatMrzDate(l2.slice(8, 14)),
  };
}

/**
 * For a dedicated MRZ scanner's output (react-native-mrz-reader): the raw
 * zone, with or without line breaks. A TD1 zone is 90 characters - split it
 * into its three 30-character lines, then validate with parseMrz (every
 * check digit, composite included).
 */
export function parseMrzString(raw: string): MrzResult | null {
  const compact = (raw || '').toUpperCase().replace(/[^A-Z0-9<\n]/g, '');
  if (compact.includes('\n')) return parseMrz(compact);
  if (compact.length < 90) return null;
  const zone = compact.slice(0, 90);
  return parseMrz([zone.slice(0, 30), zone.slice(30, 60), zone.slice(60, 90)].join('\n'));
}
