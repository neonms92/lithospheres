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

/** Model parameters for a test sphere: the Tealight shape with the test hole and no top opening. */
export function testParams(p, tMin, tMax) {
  return {
    ...p, model: 'tealight', topOpening: 0, gamma: 1,
    tealightDiameter: Math.max(0, p.testHole ?? TEST_DEFAULTS.testHole), tealightClearance: 0,
    tMin, tMax,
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
  const params = testParams(p, Math.min(...spec.light), Math.max(...spec.dark));
  const g = deriveGeometry(params);
  const res = Math.max(0.1, params.resolution || 0.35);
  return buildModelMesh(params, null, { forPrint: true, thickness: smoothed(thicknessTestFn(g, spec), g.R, res) });
}

/** Problems that make a test sphere unprintable, as a message (or '' if it's fine). */
export function testProblem(p) {
  const hole = p.testHole ?? TEST_DEFAULTS.testHole;
  if (hole > 0.6 * p.diameter) return `The test hole (${hole} mm) is too big for a ${p.diameter} mm sphere: keep it under ${(0.6 * p.diameter).toFixed(0)} mm.`;
  return '';
}
