// Test models: spheres whose wall thickness is set directly in millimetres (no design canvas,
// preview, gamma or image), for tuning print settings. Pure functions, testable in Node.
//
// They use the Tealight shape (flat ring round a bottom hole, printed hole-down) with their own
// hole size, so a light can go in from below. Longitude 0 faces front (u = 0.5); the halves meet
// at the back seam (u = 0 / 1) and at the front.

const DEG = Math.PI / 180;

// ---------------------------------------------------------------- a small stroke font for labels
// Digits on a 3 × 5 grid (y up), drawn as strokes with round ends.
const GLYPHS = {
  0: [[[0, 0], [3, 0], [3, 5], [0, 5], [0, 0]]],
  1: [[[1.5, 0], [1.5, 5], [0.4, 3.9]]],
  2: [[[0, 5], [3, 5], [3, 2.5], [0, 2.5], [0, 0], [3, 0]]],
  3: [[[0, 5], [3, 5], [3, 0], [0, 0]], [[0.8, 2.5], [3, 2.5]]],
  4: [[[0, 5], [0, 2.5], [3, 2.5]], [[3, 5], [3, 0]]],
  5: [[[3, 5], [0, 5], [0, 2.5], [3, 2.5], [3, 0], [0, 0]]],
  6: [[[3, 5], [0, 5], [0, 0], [3, 0], [3, 2.5], [0, 2.5]]],
  7: [[[0, 5], [3, 5], [1.2, 0]]],
  8: [[[0, 0], [3, 0], [3, 5], [0, 5], [0, 0]], [[0, 2.5], [3, 2.5]]],
  9: [[[0, 0], [3, 0], [3, 5], [0, 5], [0, 2.5], [3, 2.5]]],
  '.': [[[0.45, 0], [0.45, 0]]],
};
const ADVANCE = { '.': 1.0 };
const STROKE = 1.0; // stroke width in grid units (a fifth of the digit height)

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  const t = L ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / L, 0), 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** A label laid out once: inside(x, y) for points in mm, centred on (0, 0), `height` mm tall. */
export function textShape(text, height) {
  const k = height / (5 + STROKE); // the strokes' round ends add half a stroke top and bottom
  const strokes = [];
  let pen = 0;
  for (const ch of String(text)) {
    for (const line of GLYPHS[ch] || []) strokes.push(line.map(([x, y]) => [x + pen, y]));
    pen += (ADVANCE[ch] ?? 3) + STROKE + 0.5;
  }
  const width = pen - STROKE - 0.5;
  const ox = width / 2, oy = 2.5;
  return {
    width: width * k + STROKE * k,
    inside(x, y) {
      const gx = x / k + ox, gy = y / k + oy;
      for (const s of strokes) {
        for (let i = 0; i < s.length - 1; i++) {
          if (segDist(gx, gy, s[i][0], s[i][1], s[i + 1][0], s[i + 1][1]) <= STROKE / 2) return true;
        }
      }
      return false;
    },
  };
}

// ---------------------------------------------------------------- shared helpers
export const TEST_DEFAULTS = { testHole: 12 };

/**
 * Model parameters for a test sphere: the Tealight shape with the test hole and no top opening.
 * `extra` overrides anything else (e.g. switching height compensation off).
 */
export function testParams(p, tMin, tMax, extra = {}) {
  return {
    ...p, model: 'tealight', topOpening: 0, gamma: 1,
    tealightDiameter: Math.max(0, p.testHole ?? TEST_DEFAULTS.testHole), tealightClearance: 0,
    tMin, tMax, ...extra,
  };
}

/**
 * Average a thickness function over a small square around each point (mm), so edges between
 * thicknesses become short slopes instead of stair steps that depend on where the mesh rows fall.
 */
export function smoothed(fn, R, res) {
  const h = res / 4;
  return (u, theta) => {
    const s = Math.max(Math.sin(theta), 0.05);
    const du = h / (2 * Math.PI * R * s), dt = h / R;
    return (fn(u - du, theta - dt) + fn(u + du, theta - dt) + fn(u - du, theta + dt) + fn(u + du, theta + dt)) / 4;
  };
}

// ---------------------------------------------------------------- thickness test
export const THICKNESS_TEST = {
  light: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
  dark: [2.0, 2.4, 2.8, 3.2, 3.6, 4.0],
  background: 1.6,
  capLat: 64,   // above this latitude each column is a solid wedge…
  topLat: 81,   // …up to here (90% of the way from the equator to the pole); background beyond
};

/**
 * Thickness test: a light half (thin walls) and a dark half (thick walls) on a solid background.
 * Each test thickness gets a column holding a full-height line, a full-height oval and a tall
 * tiered pine tree, so every one crosses the whole height (inside relief at the bottom, outside at
 * the top with Dynamic relief), a label at the equator, and a wedge near the pole.
 * @param g  geometry from deriveGeometry(testParams(...))
 * @returns (u, theta) -> wall thickness in mm
 */
export function thicknessTestFn(g, spec = THICKNESS_TEST) {
  const R = g.R, BG = spec.background;
  const cols = [];
  for (const [start, vals] of [[-180, spec.light], [0, spec.dark]]) {
    const w = 180 / vals.length;
    vals.forEach((t, i) => cols.push({ lon: start + w * (i + 0.5), w, t, label: textShape(t.toFixed(1), 0.17 * R) }));
  }
  const labelH = 0.17 * R;
  const latLo = 90 - (Math.min(g.collarBottom, g.theta1) / DEG) + 1.5; // just above the solid collar
  const yLo = R * latLo * DEG, yHi = R * (spec.capLat - 1.5) * DEG;
  const period = 0.3 * R; // height of one tree tier
  return (u, theta) => {
    const lat = 90 - theta / DEG;
    if (lat > spec.topLat || lat < latLo) return BG;
    const lon = (u - 0.5) * 360;
    const c = cols.find((col) => Math.abs(((lon - col.lon + 540) % 360) - 180) <= col.w / 2) || cols[0];
    const d = ((lon - c.lon + 540) % 360) - 180;          // degrees from the column's centre
    const cosl = Math.cos(lat * DEG);
    const w = R * c.w * DEG * cosl;                       // the column's local width, mm
    const x = R * d * DEG * cosl;                         // mm across the column
    const y = R * lat * DEG;                              // mm up from the equator
    if (lat >= spec.capLat) {                             // pole wedge, with a background gap each side
      const gap = Math.min(0.5, w / 5);
      return Math.abs(x) < w / 2 - gap ? c.t : BG;
    }
    if (Math.abs(y) < 0.65 * labelH) return c.label.inside(x, y) ? c.t : BG;
    if (y < yLo || y > yHi) return BG;
    if (Math.abs(x + 0.32 * w) < 0.5) return c.t;         // line, 1 mm wide
    const s = (y - (yLo + yHi) / 2) / ((yHi - yLo) / 2);  // -1…1 over the height
    if (Math.abs(x + 0.05 * w) < 0.13 * w * Math.sqrt(Math.max(0, 1 - s * s))) return c.t; // oval
    const xc = x - 0.26 * w;                              // tree
    const ph = ((y - yLo) % period) / period;             // 0 at a tier's base, 1 at its top
    const half = 0.17 * w * (1 - ph) * (1 - 0.35 * (y - yLo) / (yHi - yLo));
    if (Math.abs(xc) < Math.max(half, 0.4)) return c.t;
    return BG;
  };
}

/**
 * The thickness test as a mesh in print orientation, from the Export dialog's parameters
 * (sphere diameter, test hole, collar, relief side, mesh detail). Its own thicknesses replace min/max.
 */
export function buildThicknessTest(p, buildModelMesh, deriveGeometry, spec = THICKNESS_TEST) {
  // Raw millimetres: no height compensation, and no double walls (Internal relief prints as Dynamic).
  if (p.reliefSide === 'internal') p = { ...p, reliefSide: 'dynamic' };
  const params = testParams(p, Math.min(...spec.light), Math.max(...spec.dark), { topBright: 1, bottomDark: 1 });
  const g = deriveGeometry(params);
  const res = Math.max(0.1, params.resolution || 0.35);
  return buildModelMesh(params, null, { forPrint: true, thickness: smoothed(thicknessTestFn(g, spec), g.R, res) });
}

// ---------------------------------------------------------------- gamma test
export const GAMMA_TEST = {
  gammas: [0.6, 0.8, 1.0, 1.25, 1.6, 2.0],
  // Back half: a vertical pair per gamma (a bar bright at the top beside its mirror, bright at the
  // bottom), so a difference between the two shows up-down variance rather than the curve.
  barLat: 50,      // the gradients run from -barLat to +barLat (degrees)
  barW: 5,         // gradient width, mm
  pairGap: 1.2,    // between the two bars of a pair, mm
  border: 0.6,     // dark (max thickness) border round every bar, mm
  tick: 0.6,       // shared tick lines at the quarters, mm
  labelLat: 58, labelH: 3.8,   // above the pairs: the flat base ring cuts the sphere off near -58°
  // Front half: the same curve (the dialog's gamma) three times, left bright to right dark, at the
  // top, the equator and the bottom, to check the height compensation: they should match.
  stripLats: [47, 0, -47],
  stripLen: 52, stripH: 8, spur: 2, stripLabelH: 5,
};

// The same test for spheres under 70 mm: three gammas, and everything closer to the equator, because
// the base ring and its collar take a bigger share of a small sphere (up to about -39° at 40 mm).
export const GAMMA_TEST_SMALL = {
  gammas: [0.7, 1.0, 1.4],
  barLat: 34, barW: 4, pairGap: 1, border: 0.6, tick: 0.5, labelLat: 45, labelH: 3.2,
  stripLats: [27, 0, -27], stripLen: 28, stripH: 4, spur: 1, stripLabelH: 3.2,
};
const gammaSpec = (diameter) => (diameter < 70 ? GAMMA_TEST_SMALL : GAMMA_TEST);

/** A gamma as a label: 1 → "1.0", 1.25 → "1.25". */
const gammaText = (gm) => (Math.round(gm * 100) % 10 ? gm.toFixed(2) : gm.toFixed(1));

/**
 * Gamma test: gradients through the dialog's min/max thickness (with height compensation), on a
 * background at the linear midpoint of the two. See GAMMA_TEST for the layout.
 * @param g  geometry from deriveGeometry(testParams(p, p.tMin, p.tMax))
 * @param rangeAt  mesh.js rangeAt (local min/max)
 * @param gamma  the dialog's gamma, for the three horizontal strips
 * @returns (u, theta) -> wall thickness in mm
 */
export function gammaTestFn(g, rangeAt, gamma, spec = GAMMA_TEST) {
  const R = g.R, rad = DEG;
  const n = spec.gammas.length, slot = 180 / n;
  const pairs = spec.gammas.map((gm, i) => ({
    lon: 90 + slot * (i + 0.5), gm, label: textShape(gammaText(gm), spec.labelH),
  }));
  const yB = R * spec.barLat * rad;
  const ticks = [0, 1, 2, 3, 4].map((k) => -yB + (k * yB) / 2);
  const stripLabel = textShape(gammaText(gamma), spec.stripLabelH);
  const B = spec.border, L = spec.stripLen, H = spec.stripH;
  const curve = (r, b, gm) => r.tMax - Math.pow(Math.min(Math.max(b, 0), 1), gm) * (r.tMax - r.tMin);
  return (u, theta) => {
    const r = rangeAt(g, theta);
    const bg = (r.tMin + r.tMax) / 2;
    const lat = 90 - theta / rad;
    const cosl = Math.cos(lat * rad);
    let lon = (u - 0.5) * 360;                       // 0 = front, ±180 = back (the seam)
    if (Math.abs(lon) <= 90) {
      // Front: three horizontal strips.
      const x = R * lon * rad * cosl;                // mm from the front meridian, + to the right
      for (const sl of spec.stripLats) {
        const y = R * (lat - sl) * rad;              // mm from the strip's centre line
        const inX = Math.abs(x) <= L / 2, inY = Math.abs(y) <= H / 2;
        if (inX && inY) return curve(r, 1 - (x + L / 2) / L, gamma);
        if (Math.abs(x) <= L / 2 + B && Math.abs(y) <= H / 2 + B) return r.tMax;      // border
        if (Math.abs(y) <= H / 2 + B + spec.spur) {                                     // quarter spurs
          for (let k = 0; k <= 4; k++) if (Math.abs(x - (-L / 2 + (k * L) / 4)) <= spec.tick / 2) return r.tMax;
        }
        if (sl === 0 && stripLabel.inside(x + L / 2 + B + 2 + stripLabel.width / 2, y)) return r.tMax;
      }
      return bg;
    }
    // Back: vertical pairs; lon runs 90…270 from the viewer's left to right (seeing the back).
    if (lon < 0) lon += 360;
    const y = R * lat * rad;                         // mm up from the equator
    const p = pairs[Math.min(n - 1, Math.max(0, Math.floor((lon - 90) / slot)))];
    const x = R * (lon - p.lon) * rad * cosl;        // mm across the pair, + to the viewer's right
    const half = (spec.barW + spec.pairGap) / 2;
    for (const side of [-1, 1]) {
      const dx = Math.abs(x - side * half);
      if (dx <= spec.barW / 2 && Math.abs(y) <= yB) {
        const f = (y + yB) / (2 * yB);               // 0 at the bottom, 1 at the top
        return curve(r, side < 0 ? f : 1 - f, p.gm); // left: bright at the top; right: its mirror
      }
      if (dx <= spec.barW / 2 + B && Math.abs(y) <= yB + B) return r.tMax;
    }
    if (lon > 91 && lon < 269 && ticks.some((ty) => Math.abs(y - ty) <= spec.tick / 2)) return r.tMax;
    if (p.label.inside(x, R * (lat - spec.labelLat) * rad)) return r.tMax;
    return bg;
  };
}

/**
 * The gamma test as a mesh in print orientation: the dialog's min/max thickness, gamma and height
 * compensation, with sphere Ø, test hole, collar, relief side and mesh detail as for the thickness test.
 */
export function buildGammaTest(p, buildModelMesh, deriveGeometry, rangeAt, spec = gammaSpec(p.diameter)) {
  const params = testParams(p, p.tMin, p.tMax);
  const g = deriveGeometry(params);
  const res = Math.max(0.1, params.resolution || 0.35);
  const fn = gammaTestFn(g, rangeAt, p.gamma > 0 ? p.gamma : 1, spec);
  return buildModelMesh(params, null, { forPrint: true, thickness: smoothed(fn, g.R, res) });
}

/** Problems that make a test sphere unprintable, as a message (or '' if it's fine). */
export function testProblem(p, kind = 'thickness') {
  const hole = p.testHole ?? TEST_DEFAULTS.testHole;
  if (hole > 0.6 * p.diameter) return `The test hole (${hole} mm) is too big for a ${p.diameter} mm sphere: keep it under ${(0.6 * p.diameter).toFixed(0)} mm.`;
  if (kind === 'gamma' && p.diameter < 40) return `The gamma test needs a sphere of at least 40 mm.`;
  if (kind === 'gamma' && p.reliefSide === 'internal' && 2 * p.tMin >= p.tMax) return 'Internal relief needs a max thickness of more than twice the min.';
  if (kind === 'gamma' && p.tMin >= p.tMax) return 'Min thickness must be less than max thickness.';
  return '';
}
