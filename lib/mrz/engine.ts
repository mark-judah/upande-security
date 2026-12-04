import { checkDigit, OLD_KENYAN, parseMrz } from '../utils/mrz';
import { LINE_H, LINE_W, readLine, warmUp } from './crnn';
import { findMrz, lineCrop, resizeGray, turned, type Gray } from './detect';

/**
 * Photo (grayscale) in, the three MRZ lines out - only when they pass every
 * check the gate already applies (lib/utils/mrz.ts parseMrz), each exactly
 * 30 characters. Tries the three best-looking candidates, each also turned 180
 * degrees for a card held upside down, and - when nothing MRZ-like shows
 * level - the photo turned a quarter each way for a card held sideways. A refusal means "scan again", never a guess.
 *
 * The old (KYA) card's name line is in a typeface the recognizer was not
 * trained on and reads wrong, so it is left blank for the guard to type; its
 * ID number and dates are on lines 1-2, which read correctly and are checked. Runs inside a WebView (engineWeb.ts) for its JIT; plain TS so the
 * same code is tested in Node against the Python original.
 */

export type EngineResult = {
  lines: string[] | null;
  reason: 'ok' | 'no MRZ found' | 'did not check out';
  ms: number;
};

const MAX_SIDE = 1600;

/** Line 1's own check digit - a cheap way to skip a wrong candidate or the
 * wrong way up after reading one line instead of three. */
function line1Ok(l: string): boolean {
  return l.length === 30 && /\d/.test(l[14]) && checkDigit(l.slice(5, 14)) === Number(l[14]);
}

/** The photo turned a quarter: clockwise, or anticlockwise when `ccw`. */
function quarterTurn(img: Gray, ccw: boolean): Gray {
  const { w, h, data } = img;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Clockwise: (x, y) -> (h-1-y, x); anticlockwise: (x, y) -> (y, w-1-x).
      const o = ccw ? (w - 1 - x) * h + y : x * h + (h - 1 - y);
      out[o] = data[y * w + x];
    }
  }
  return { data: out, w: h, h: w };
}

/** One orientation of the photo: the MRZ lines, or why not. */
function readUpright(img: Gray): string[] | 'no MRZ found' | 'did not check out' {
  const candidates = findMrz(img, 3);
  if (!candidates.length) return 'no MRZ found';
  const read = (q: Parameters<typeof lineCrop>[1]) => readLine(lineCrop(img, q, LINE_W, LINE_H));
  for (const quads of candidates) {
    for (const q of [quads, turned(quads)]) {
      const l1 = read(q[0]);
      if (!line1Ok(l1)) continue;
      const l3 = l1.slice(2, 5) === OLD_KENYAN ? '<'.repeat(30) : read(q[2]);
      const lines = [l1, read(q[1]), l3];
      if (lines.every((l) => l.length === 30) && parseMrz(lines.join('\n'))) return lines;
    }
  }
  return 'did not check out';
}

export function readMrz(photo: Gray): EngineResult {
  const t0 = Date.now();
  const long = Math.max(photo.w, photo.h);
  const img = long > MAX_SIDE ? resizeGray(photo, MAX_SIDE / long) : photo;
  let r = readUpright(img);
  // Sideways only when nothing MRZ-like was found level, so a level card
  // that misread costs one pass, not three.
  if (r === 'no MRZ found') r = readUpright(quarterTurn(img, false));
  if (r === 'no MRZ found') r = readUpright(quarterTurn(img, true));
  if (Array.isArray(r)) return { lines: r, reason: 'ok', ms: Date.now() - t0 };
  return { lines: null, reason: r, ms: Date.now() - t0 };
}

export { warmUp };
