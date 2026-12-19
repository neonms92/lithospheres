// Per-layer levels: a black point (lo) and white point (hi), in luma 0..1, and a midtone (mid, where
// between them the output is middle gray: 0.5 leaves midtones alone, higher darkens them), applied to
// a cut-out or the background image before it lands on the design. A layer without its own levels
// uses auto levels (its clip share of pixels may go to pure black, the same to pure white, midtones
// alone) while Auto contrast is on, and is left as it is while Auto contrast is off.

const auto = { on: true, clip: 0.005 };
export const NO_LEVELS = Object.freeze({ lo: 0, hi: 1, mid: 0.5 });

/** The app's Auto contrast setting, which layers without their own levels follow. Returns whether it changed. */
export function setAutoLevels(on, clip) {
  const changed = auto.on !== !!on || auto.clip !== clip;
  auto.on = !!on;
  auto.clip = clip;
  return changed;
}

export const luma = (d, i) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
const opaque = (d) => (i) => d[i + 3] === 255;

/** Luma histogram (256 bins) of the pixels `use(i)` picks (default: fully opaque ones). */
export function histogram(d, use = opaque(d)) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) if (use(i)) hist[Math.min(255, Math.round(luma(d, i) * 255))]++;
  return hist;
}

/**
 * Auto levels from a histogram: the luma below which `clip` of the pixels lie (lo) and above which
 * `clip` lie (hi), midtones alone. A nearly flat image gets none.
 */
export function autoLevels(hist, clip = auto.clip) {
  let n = 0;
  for (const v of hist) n += v;
  if (!n) return NO_LEVELS;
  const c = Math.min(Math.max(clip, 0), 0.25) * n;
  let lo = 0, hi = 255;
  for (let acc = 0; lo < 255 && (acc += hist[lo]) <= c; ) lo++;
  for (let acc = 0; hi > 0 && (acc += hist[hi]) <= c; ) hi--;
  return hi - lo < 13 ? NO_LEVELS : { lo: lo / 255, hi: hi / 255, mid: 0.5 };
}

/** Whether `l` is a layer's own levels (set by hand) rather than none/auto. */
export const ownLevels = (l) => !!l && Number.isFinite(l.lo) && Number.isFinite(l.hi);

/**
 * The levels a layer uses: its own (set in the Levels panel), else auto levels from `hist()` while
 * Auto contrast is on, else none.
 */
export function levelsFor(own, hist) {
  if (ownLevels(own)) return { mid: 0.5, ...own };
  return auto.on ? autoLevels(hist()) : NO_LEVELS;
}

const isNone = (l) => l.lo <= 0 && l.hi >= 1 && Math.abs(l.mid - 0.5) < 1e-3;

/** The gamma the midtone marker gives: the output is 0.5 at `mid` of the way from lo to hi. */
export const midGamma = (mid) => Math.log(0.5) / Math.log(Math.min(Math.max(mid, 0.02), 0.98));

/** Map a luma 0..1 through levels. */
export function levelValue(v, l) {
  const s = Math.min(Math.max((v - l.lo) / Math.max(l.hi - l.lo, 1e-3), 0), 1);
  return Math.pow(s, midGamma(l.mid));
}

/** Apply levels to RGBA pixels in place (each channel alike). */
export function applyLevels(d, l) {
  if (isNone(l)) return;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(levelValue(v / 255, l) * 255);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]];
  }
}

/** Longest side the background image is levelled at (the design is 2048 px wide). */
const BG_MAX = 2048;
let bgCache = null;

function bgPixels(img) {
  if (bgCache?.img === img) return bgCache;
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const k = Math.min(1, BG_MAX / Math.max(iw, ih));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(iw * k)); c.height = Math.max(1, Math.round(ih * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  bgCache = { img, canvas: c, data, hist: histogram(data.data), key: null, out: null };
  return bgCache;
}

/** The background image's luma histogram. */
export const backgroundHistogram = (img) => bgPixels(img).hist;

/** The levels the background image is drawn with. */
export const backgroundLevels = (img, own) => levelsFor(own, () => bgPixels(img).hist);

/** The background image with its levels applied (the image itself when they change nothing). Cached. */
export function levelledBackground(img, own) {
  const b = bgPixels(img);
  const l = backgroundLevels(img, own);
  const key = `${l.lo},${l.hi},${l.mid}`;
  if (b.key === key) return b.out;
  b.key = key;
  if (isNone(l)) { b.out = img; return img; }
  const copy = new ImageData(new Uint8ClampedArray(b.data.data), b.data.width, b.data.height);
  applyLevels(copy.data, l);
  const out = document.createElement('canvas');
  out.width = copy.width; out.height = copy.height;
  out.getContext('2d').putImageData(copy, 0, 0);
  b.out = out;
  return out;
}
