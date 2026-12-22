// Geometry for the lithophane models: shared by the live preview and STL export.
// Pure functions only (no DOM), so this module can be tested in Node.
//
// Mapping convention (used everywhere):
//   u in [0,1] runs left→right across the design (longitude),
//   v in [0,1] runs top→bottom over the *lithophane band only*: theta0 (top edge of the
//   printed image) to theta1 (bottom edge). Openings and caps are not on the design at all.
//   u = 0.5 faces the viewer (+Z); the left/right edges meet at the back seam.
// Coordinates are millimetres, Y up, in the orientation the model is *used* in
// (a String Light ornament hangs neck-up; it is flipped for printing on export).

export const MODELS = {
  tealight: {
    label: 'Tealight',
    description: 'Sits over a tealight. Flat bottom ring with a hole sized to a standard tealight plus clearance; prints hole-down.',
  },
  stringlight: {
    label: 'String Light ornament',
    description: 'Hangs on a Christmas light string. Print-in-place: a closed sphere with a teardrop cap and a recessed neck holding a captured, free-spinning hook ring (two hinged hooks that print flat in its hole and swing out to hang the ornament); prints neck-down.',
  },
};

export function spherePoint(u, theta, r) {
  const phi = 2 * Math.PI * (u - 0.5);
  const s = Math.sin(theta);
  return [r * s * Math.sin(phi), r * Math.cos(theta), r * s * Math.cos(phi)];
}

/**
 * Polar angles where a horizontal plane cuts a clear hole of diameter `dia`
 * through a shell (outer radius R, inner radius Ri), measured from the nearest pole.
 * Both rings lie in the same plane, so the rim is flat (good for sitting on a bed or table).
 */
function flatOpening(dia, R, Ri) {
  if (!(dia > 0)) return { outer: 0, inner: 0, radius: 0 };
  const a = Math.min(dia / 2, Ri * 0.95);
  const inner = Math.asin(a / Ri);
  const y = Ri * Math.cos(inner);
  return { outer: Math.acos(Math.min(y / R, 1)), inner, radius: a };
}

/** Dimensions of the String Light neck and hook ring. All radii in mm, use orientation (neck up). */
export function stringLightParts(p, R, Ri) {
  const g = Math.max(0.15, p.gap ?? 0.4);                 // print-in-place clearance
  // Hook: two flat hooks lying in the ring's hole, nested 180° apart, each on a print-in-place
  // hinge sunk into the ring at the hole's edge. They swing 90° out of the neck to catch the wire.
  const rIn = Math.max(4, (p.opening ?? 20) / 2);           // opening radius
  const H = Math.max(3, p.ringDepth ?? 4);                  // ring depth
  const hooks = cupHookLayout(rIn, H, g);
  const slotW = rIn * 2;                                    // (kept for older callers)
  const arcIn = rIn, arcOut = rIn;
  const cone = Math.min(2.5, H * 0.55);                     // …then a 45° bearing cone on top
  const chamfer = Math.min(1.5, H - cone - 0.3);            // 45° chamfer under the outer edge rests on the stop
  // The ring's flat is wide enough to hold the sunk hinges.
  const rA = Math.max(rIn + 2.5, hooks.rNeed);              // flat top of the ring ends here…
  const rOut = rA + cone;
  const wall = Math.max(1.2, p.neckWall ?? 2);
  const rNi = rOut + g;                                     // neck bore
  const rNo = rNi + wall;                                   // neck tube outside
  const rL = rA + g * Math.SQRT2;                           // lip inner edge (parallel to the cone, gap g)
  const rFl = rOut - chamfer;                               // stop flange tip (captures the ring)
  const flangeT = 1.2;
  const rTop = rNo + 1.2;                                   // outer edge of the flat top face

  // Teardrop cap: leave the sphere where its surface reaches the max overhang angle (from vertical,
  // in print orientation), continuing straight along that tangent. A big neck starts the cap lower.
  const overhang = Math.min(Math.max(p.overhang ?? 60, 20), 80) * Math.PI / 180;
  let capTheta = Math.PI / 2 - overhang;
  capTheta = Math.max(capTheta, Math.asin(Math.min((rTop + 1.5) / R, 0.97)), Math.asin(Math.min((rNo + 1) / Ri, 0.97)));
  const tanC = Math.tan(capTheta), cosC = Math.cos(capTheta);
  const yOuterCone = (r) => R / cosC - r * tanC;
  const yInnerCone = (r) => Ri / cosC - r * tanC;

  // Recessed neck: the top face is flush with the cap; the capture parts hang down inside the globe.
  const yTop = yOuterCone(rTop);
  // The stop flange runs parallel to the ring's bottom chamfer (gap g), so the bore is only as
  // deep as the ring plus clearance.
  const yBot = yTop - H;
  const yWallBottom = yBot + chamfer + g - g * Math.SQRT2;
  const yTip = yBot - g * Math.SQRT2;
  const yNeckBottom = Math.min(yTip - flangeT, yInnerCone(rNo) - 1);
  const fits = rIn < rFl && Ri > 5 && hooks.fits && rTop + 1.5 < R * 0.97 && yNeckBottom > -Ri * 0.5 && capTheta <= Math.PI / 3;
  return {
    g, rIn, slotW, arcIn, arcOut, rA, hooks, rOut, H, chamfer, rNi, rNo, rL, rFl, rTop, yTop, yTip, yWallBottom, yNeckBottom,
    fits, capTheta, overhangDeg: 90 - capTheta * 180 / Math.PI,
    // Profile from the sphere's outer edge (at capTheta) to its inner edge: cap, top face, lip,
    // bore, stop flange, then the recessed neck tube back up to the inside of the cap.
    profile: [
      [rTop, yTop],
      [rL, yTop],
      [rNi, yTop - (rNi - rL)],
      [rNi, yWallBottom],
      [rFl, yTip],
      [rFl, yNeckBottom],
      [rNo, yNeckBottom],
      [rNo, yInnerCone(rNo)],
    ],
    height: yTop + R,
  };
}

/** Normalise raw parameters and derive the polar-angle limits of the shell. */
export function deriveGeometry(p) {
  const model = p.model === 'stringlight' ? 'stringlight' : 'tealight';
  const R = Math.max(5, p.diameter / 2);
  const tMax = Math.min(Math.max(p.tMax, 0.1), R * 0.5);
  const tMin = Math.min(Math.max(p.tMin, 0.05), tMax);
  const Ri = R - tMax;
  // Internal relief: two smooth walls of min thickness with the relief sealed between them, so the
  // brightest the model can be is both walls together.
  const internal = p.reliefSide === 'internal';
  const shell = internal ? Math.min(tMin, tMax / 2) : 0;

  let top, bottom, neck = null;
  if (model === 'stringlight') {
    neck = stringLightParts(p, R, Ri);
    top = { outer: neck.capTheta, inner: neck.capTheta, profile: neck.profile };
    bottom = flatOpening(0, R, Ri); // closed, round bottom
  } else {
    const hole = (p.tealightDiameter ?? 38) + 2 * Math.max(0, p.tealightClearance ?? 1);
    top = flatOpening(p.topOpening || 0, R, Ri);
    bottom = flatOpening(hole, R, Ri);
  }
  const theta0 = top.outer;
  const theta1 = Math.PI - bottom.outer;
  // Solid collar next to openings. The String Light cap is already solid, so it needs none
  // (only the edge row itself is held at full thickness to meet the cap).
  const collarAng = model === 'stringlight' ? 0 : Math.max(0, p.collar || 0) / R;
  return {
    model, R, Ri, tMin, tMax, neck, shell,
    tLight: internal ? 2 * shell : tMin, // wall thickness of white, before height compensation
    theta0, theta1,
    // The design canvas always spans the whole sphere, pole to pole, for every preset, so a design
    // sits in the same place (and its round-on-sphere stretch is right) whichever model prints it.
    // Parts the model doesn't print as lithophane (openings, the String Light cap) are just unused.
    vTheta0: 0, vTheta1: Math.PI,
    theta0Inner: top.inner,
    theta1Inner: Math.PI - bottom.inner,
    topProfile: top.profile || null,
    bottomHole: bottom.radius * 2,
    // Openings get a solid collar of full thickness (always at least the rim itself).
    collarTop: theta0 > 0 ? theta0 + collarAng : -1,
    collarBottom: theta1 < Math.PI ? theta1 - collarAng : 10,
    gamma: p.gamma > 0 ? p.gamma : 1,
    // Height compensation (see rangeAt): 1 = off.
    topBright: p.topBright > 0 ? p.topBright : 1,
    bottomDark: p.bottomDark > 0 ? p.bottomDark : 1,
    reliefSide: ['outside', 'shared', 'dynamic', 'internal'].includes(p.reliefSide) ? p.reliefSide : 'inside',
    // Auto contrast (see contrastLevels): brightness lumLo..lumHi is stretched to 0..1.
    ...(p.autoContrast === 'on' && p.levels ? { lumLo: p.levels.lo, lumHi: p.levels.hi } : { lumLo: 0, lumHi: 1 }),
  };
}

/** Rec. 709 luminance of an RGBA pixel, 0..1: the brightness every lithophane thickness comes from. */
const lumAt = (rgba, j) => (0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]) / 255;

/**
 * Auto contrast levels: the brightness below which `clip` of the printed area is darker (lo) and
 * above which `clip` is brighter (hi). Only rows the model prints as lithophane count (not openings,
 * the String Light cap or solid collars), each weighted by its area on the sphere (sin θ), so the
 * stretched-out rows near the poles don't outvote the equator. A nearly flat image gets 0..1.
 */
export function contrastLevels(rgba, w, h, g, clip = 0.005) {
  const BINS = 1024;
  const hist = new Float64Array(BINS);
  const from = Math.max(g.theta0, g.collarTop), to = Math.min(g.theta1, g.collarBottom);
  let total = 0;
  for (let y = 0; y < h; y++) {
    const theta = g.vTheta0 + ((y + 0.5) / h) * (g.vTheta1 - g.vTheta0);
    if (theta <= from || theta >= to) continue;
    const wt = Math.sin(theta);
    for (let x = 0, j = y * w * 4; x < w; x++, j += 4) hist[Math.min(BINS - 1, Math.floor(lumAt(rgba, j) * BINS))] += wt;
    total += wt * w;
  }
  if (!total) return { lo: 0, hi: 1 };
  const c = Math.min(Math.max(clip, 0), 0.25) * total;
  let lo = 0, hi = BINS - 1;
  for (let acc = 0; lo < BINS - 1 && (acc += hist[lo]) <= c; ) lo++;
  for (let acc = 0; hi > 0 && (acc += hist[hi]) <= c; ) hi--;
  const L = lo / BINS, H = (hi + 1) / BINS;
  return H - L < 0.05 ? { lo: 0, hi: 1 } : { lo: L, hi: H };
}

/**
 * How much of the relief is on the outside at polar angle theta: 0 = all inside (smooth outside),
 * 1 = all outside, 0.5 = shared. "Dynamic" follows the height in the print orientation: inside at
 * the bottom (where outward bumps would start in mid-air), shared at the equator, outside at the
 * top. The String Light prints neck-down (upside down), the Tealight sits on its bottom rim.
 * "Internal" splits its filling between the two walls by the same rule, so the filling always
 * builds up from the wall below it.
 */
export function outerShare(g, theta) {
  switch (g.reliefSide) {
    case 'outside': return 1;
    case 'shared': return 0.5;
    case 'dynamic': case 'internal': return printHeight(g, theta);
    default: return 0;
  }
}

/**
 * Height in the print orientation at polar angle theta, from 0 (on the bed) to 1 (the top), as
 * (1 ± cos θ) / 2: the String Light prints neck-down (upside down), the Tealight sits on its rim.
 */
export function printHeight(g, theta) {
  const c = Math.cos(theta);
  return g.model === 'stringlight' ? (1 - c) / 2 : (1 + c) / 2;
}

/**
 * Min and max wall thickness at polar angle theta, after height compensation. Printed and lit, the
 * top of a sphere shows more contrast per mm than the bottom: its thin walls glow brighter and its
 * thick walls block more light. To keep the same range everywhere, the min (white) is scaled up
 * towards the top by topBright and the max (black) is scaled up towards the bottom by bottomDark,
 * both blending with the print height. At the bottom the min is as set, at the top the max is.
 */
export function rangeAt(g, theta) {
  const h = printHeight(g, theta);
  const tMax = Math.min(g.tMax * (1 + ((g.bottomDark ?? 1) - 1) * (1 - h)), g.R * 0.5);
  const tMin = Math.min(g.tLight * (1 + ((g.topBright ?? 1) - 1) * h), tMax);
  return { tMin, tMax };
}

/** Design-canvas v (0 = top edge = north pole, 1 = bottom edge = south pole) for a polar angle. */
export function vOfTheta(g, theta) {
  const a = g.vTheta0 ?? 0, b = g.vTheta1 ?? Math.PI;
  return Math.min(Math.max((theta - a) / (b - a), 0), 1);
}

/**
 * Build a brightness sampler from RGBA pixel data.
 * Returns f(u, v) -> brightness in [0,1] with bilinear filtering and horizontal wrap.
 */
export function makeBrightnessSampler(rgba, w, h) {
  const lum = new Float32Array(w * h);
  for (let i = 0, j = 0; i < lum.length; i++, j += 4) {
    lum[i] = lumAt(rgba, j);
  }
  return (u, v) => {
    let x = u * w - 0.5;
    let y = Math.min(Math.max(v * h - 0.5, 0), h - 1);
    x = ((x % w) + w) % w;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const x1 = (x0 + 1) % w, y1 = Math.min(y0 + 1, h - 1);
    const fx = x - x0, fy = y - y0;
    const a = lum[y0 * w + x0], b = lum[y0 * w + x1];
    const c = lum[y1 * w + x0], d = lum[y1 * w + x1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
}

/** Thickness (mm) at a point, from brightness: bright = thin, dark = thick. */
export function thicknessAt(g, brightness, theta) {
  if (theta <= g.collarTop || theta >= g.collarBottom) return g.tMax;
  const s = (brightness - (g.lumLo ?? 0)) / ((g.lumHi ?? 1) - (g.lumLo ?? 0));
  const b = Math.pow(Math.min(Math.max(s, 0), 1), g.gamma);
  const r = rangeAt(g, theta);
  return r.tMax - b * (r.tMax - r.tMin);
}

/** Small indexed-mesh builder that drops degenerate triangles. */
class MeshBuilder {
  constructor() { this.pos = []; this.idx = []; }
  v(x, y, z) { this.pos.push(x, y, z); return this.pos.length / 3 - 1; }
  tri(a, b, c) { if (a !== b && b !== c && a !== c) this.idx.push(a, b, c); }
}

/** The lithophane shell (sphere + openings, and the cap/neck for the String Light). */
function buildShell(mb, g, params, sample, thickness) {
  const res = Math.max(0.1, params.resolution || 0.5);
  const N = Math.max(48, Math.round((2 * Math.PI * g.R) / res));
  const M = Math.max(12, Math.round(((g.theta1 - g.theta0) * g.R) / res));
  const smoothStep = 4; // the smooth surface needs far fewer rows than the relief surface

  const isPole = (theta) => theta < 1e-9 || theta > Math.PI - 1e-9;
  // The relief (tMax - t) is pressed in from the outer skin by (1 - s) and from the inner skin by s,
  // where s is the outside share; the wall is always t thick. Pure inside/outside keeps one skin smooth.
  // tMax is the local max (height compensation), except in collars, which keep the plain max so
  // their edges meet the flat openings and the String Light cap exactly.
  const share = (theta) => outerShare(g, theta);
  const isCollar = (theta) => theta <= g.collarTop || theta >= g.collarBottom;
  const refMax = (theta) => (isCollar(theta) ? g.tMax : rangeAt(g, theta).tMax);
  // A test model gives the thickness in mm directly; collars stay full thickness either way.
  const tAt = thickness
    ? (u, v, theta) => (isCollar(theta) ? g.tMax : thickness(u, theta))
    : (u, v, theta) => thicknessAt(g, sample(u, v), theta);
  const internal = g.reliefSide === 'internal';
  const outerAt = (u, v, theta) => internal ? g.R : g.R - share(theta) * (refMax(theta) - tAt(u, v, theta));
  const innerAt = (u, v, theta) => {
    if (internal) return g.R - refMax(theta);
    const t = tAt(u, v, theta);
    return g.R - t + share(theta) * (t - refMax(theta));
  };

  // A row is an array of N vertex indices (a pole row repeats one vertex N times).
  const makeRow = (theta, radiusAt) => {
    const v = vOfTheta(g, theta);
    if (isPole(theta)) {
      let sum = 0;
      for (let j = 0; j < N; j++) sum += radiusAt((j + 0.5) / N, v, theta);
      const p = spherePoint(0.5, theta, sum / N);
      return new Array(N).fill(mb.v(...p));
    }
    const row = new Array(N);
    for (let j = 0; j < N; j++) {
      const u = j / N;
      row[j] = mb.v(...spherePoint(u, theta, radiusAt(u, v, theta)));
    }
    return row;
  };
  // A ring at radius r (distance from the axis) and height y, on the same columns as the sphere.
  const makeRing = (r, y) => {
    const row = new Array(N);
    for (let j = 0; j < N; j++) {
      const phi = 2 * Math.PI * (j / N - 0.5);
      row[j] = mb.v(r * Math.sin(phi), y, r * Math.cos(phi));
    }
    return row;
  };

  const rowsFor = (t0, t1, radiusAt, step) => {
    const rows = [];
    const th = (i) => t0 + ((t1 - t0) * i) / M;
    for (let i = 0; i <= M; i += step) rows.push(makeRow(th(i), radiusAt));
    if (M % step !== 0) rows.push(makeRow(th(M), radiusAt));
    return rows;
  };

  // The outer and inner skins may span slightly different angles (flat openings).
  const smoothOuter = internal || g.reliefSide === 'inside', smoothInner = g.reliefSide === 'outside';
  const outerRows = rowsFor(g.theta0, g.theta1, outerAt, smoothOuter ? smoothStep : 1);
  const innerRows = rowsFor(g.theta0Inner, g.theta1Inner, innerAt, smoothInner ? smoothStep : 1);

  const stitch = (rows, outward) => {
    for (let i = 0; i < rows.length - 1; i++) {
      const A = rows[i], B = rows[i + 1];
      for (let j = 0; j < N; j++) {
        const j1 = (j + 1) % N;
        if (outward) { mb.tri(A[j], B[j], A[j1]); mb.tri(A[j1], B[j], B[j1]); }
        else { mb.tri(A[j], A[j1], B[j]); mb.tri(A[j1], B[j1], B[j]); }
      }
    }
  };
  stitch(outerRows, true);
  stitch(innerRows, false);

  // Rims: a chain of rings from the outer skin's edge to the inner skin's edge.
  const topChain = [outerRows[0], ...(g.topProfile || []).map(([r, y]) => makeRing(r, y)), innerRows[0]];
  if (!isPole(g.theta0)) {
    for (let k = 0; k < topChain.length - 1; k++) {
      const A = topChain[k], B = topChain[k + 1];
      for (let j = 0; j < N; j++) {
        const j1 = (j + 1) % N;
        mb.tri(A[j], A[j1], B[j]);
        mb.tri(B[j], A[j1], B[j1]);
      }
    }
  }
  if (!isPole(g.theta1)) {
    const A = outerRows[outerRows.length - 1], B = innerRows[innerRows.length - 1];
    for (let j = 0; j < N; j++) {
      const j1 = (j + 1) % N;
      mb.tri(A[j], B[j], A[j1]);
      mb.tri(A[j1], B[j], B[j1]);
    }
  }
  if (internal) {
    // The sealed gap between the two walls: as wide as the picture is bright, and closed off before
    // the collars and the cap, past the row where the inner wall steps from the collar's thickness
    // to the local one, leaving a solid band two walls wide to carry the inner wall. It never quite closes, so it stays one clean surface; a gap this
    // narrow disappears in the slicer. Built like a solid, then turned inside out.
    const minGap = 0.01, margin = (g.theta1 - g.theta0) / M + (2 * g.shell) / g.R;
    const gapAt = (u, v, theta) => Math.max(refMax(theta) - Math.max(tAt(u, v, theta), 2 * g.shell), minGap);
    const gapOuter = (u, v, theta) => {
      const filling = Math.max(refMax(theta) - 2 * g.shell - gapAt(u, v, theta), 0);
      return g.R - g.shell - (1 - share(theta)) * filling;
    };
    const t0 = isPole(g.theta0) ? g.theta0 : Math.max(g.collarTop, g.theta0, g.theta0Inner) + margin;
    const t1 = isPole(g.theta1) ? g.theta1 : Math.min(g.collarBottom, g.theta1, g.theta1Inner) - margin;
    const from = mb.idx.length;
    const gapO = rowsFor(t0, t1, gapOuter, 1);
    const gapI = rowsFor(t0, t1, (u, v, theta) => gapOuter(u, v, theta) - gapAt(u, v, theta), 1);
    stitch(gapO, true);
    stitch(gapI, false);
    for (const [pole, A, B] of [[isPole(t0), gapO[0], gapI[0]], [isPole(t1), gapI[gapI.length - 1], gapO[gapO.length - 1]]]) {
      if (pole) continue;
      for (let j = 0; j < N; j++) {
        const j1 = (j + 1) % N;
        mb.tri(A[j], A[j1], B[j]);
        mb.tri(B[j], A[j1], B[j1]);
      }
    }
    for (let i = from; i < mb.idx.length; i += 3) [mb.idx[i + 1], mb.idx[i + 2]] = [mb.idx[i + 2], mb.idx[i + 1]];
  }
  return { columns: N, rows: M };
}

/**
 * Layout of the two hinged hooks, in the print frame: x, y across the bed (y = 0 through the hole's
 * centre), z up from the bed (the ring's top face in use). Hook A's hinge axis runs along x at
 * y = -ra, z = r, sunk into the ring at the hole's edge; hook B is hook A turned 180° about the
 * ring's axis, so the two nest like a yin-yang. The hinge follows the user's hinge.scad: a knuckle
 * on the hook with a conical pocket at each end, turning on 45° cone pins that stick out of two
 * ring-side knuckles, with nothing crossing the opening. A thin shaft joins the two pins through a
 * bore in the hook knuckle. Each hook is a radial arm off its knuckle
 * that turns into a spiral band curling around the hole's centre; swung 90° out of the neck it
 * stands up as a "?" whose mouth opens sideways, along the ring's face.
 */
export function cupHookLayout(rIn, H, g) {
  const r = H / 2;                      // hinge radius: the hinge is as deep as the ring
  const coneH = r;                      // cone pins: 45°, so they print with the axis lying down
  const ct = g * Math.SQRT2;            // axial gap at the cones (g measured square to them)
  const Lm = 2 * coneH + 2;             // hook knuckle length (= arm width along the axis)
  // A shaft joins the two cone pins through a bore in the hook knuckle, so the pins aren't two
  // loose tips: about 1.2 mm across, at least 2 lines wide over 2 layers on a 0.4 mm nozzle at
  // 0.2 mm layers, leaving the knuckle's wall around the bore as thick as the ring depth allows.
  const rs = Math.min(0.6, Math.max(0.5, r - g - 0.9));
  const rb = rs + g;                    // bore in the hook knuckle around the shaft
  const e = r;                          // ring-side knuckles beyond the cone pins
  const ra = rIn + r / 2;               // hinge axis distance from the centre (half sunk into the ring)
  const W = Lm / 2 + g;                 // notch in the ring around the hook knuckle: half-width…
  const back = r + g;                   // …and depth behind the axis
  const bw = 3;                         // hook band width
  const cg = g + 0.3;                   // hook clearance (a little extra for the swing)
  const step = bw + cg;                 // the curl steps in by this much, so the two hooks interleave
  const dEnd = Math.hypot(Lm / 2 + ct, ra - r);  // nearest point of a ring-side knuckle to the centre
  const rho1 = Math.min(rIn, dEnd) - bw / 2 - cg; // the curl starts round at this radius, out by the ring…
  const s1 = 0.4 * Math.PI;            // …stays round for most of a quarter turn…
  const sIn = 0.6, dIn = 0.45;          // (just off the hinge it starts dIn further in; see rhoAt)
  // …eases in to this radius by the half turn, opposite the hinge, clearing the other hook's arm
  // (with a little extra for the arm's swing)…
  const rhoTop = rho1 - dIn - step - 0.2;
  const theta = 250 * Math.PI / 180;    // …and runs round at it to the tip
  const rhoTip = rhoTop;
  // Centreline radius at s radians along the curl.
  // Just off the hinge it starts a little further in, so it clears the notch's corners as it swings.
  const rhoAt = (s) => {
    if (s < sIn) { const t = s / sIn; return rho1 - dIn * (1 - t * t * (3 - 2 * t)); }
    if (s <= s1) return rho1;
    if (s >= Math.PI) return rhoTop;
    const t = (s - s1) / (Math.PI - s1);
    return rho1 - (rho1 - rhoTop) * t * t * (3 - 2 * t);
  };
  // The ring's flat must reach past the notch and the ring-side knuckles.
  const rNeed = Math.max(Math.hypot(W, ra + back), Math.hypot(Lm / 2 + ct + e, ra + r)) + 1.2;
  const fits = rhoTop - bw / 2 >= 1.25;  // room for the wire inside the curl (2.5 mm across)
  return { r, coneH, ct, Lm, rs, rb, e, ra, W, back, bw, cg, rho1, theta, rhoTip, rhoTop, rhoAt, rNeed, fits, g, H };
}

/** Closed solids in the print frame (x, y on the bed, z up), mapped into the model by `P`. */
function solids(mb, P) {
  const quad = (a, b, c, d) => { mb.tri(a, b, c); mb.tri(a, c, d); };
  return {
    /** Cylinder (or tube, if ri > 0) along x from x0 to x1, axis at (y, z). */
    tubeX(x0, x1, y, z, ro, ri = 0, n = 32) {
      const ring = (x, r) => Array.from({ length: n }, (_, j) => {
        const a = (2 * Math.PI * j) / n;
        return P(x, y + r * Math.cos(a), z + r * Math.sin(a));
      });
      const o0 = ring(x0, ro), o1 = ring(x1, ro);
      for (let j = 0; j < n; j++) { const j1 = (j + 1) % n; quad(o0[j], o0[j1], o1[j1], o1[j]); }
      if (ri > 0) {
        const i0 = ring(x0, ri), i1 = ring(x1, ri);
        for (let j = 0; j < n; j++) {
          const j1 = (j + 1) % n;
          quad(i0[j], i1[j], i1[j1], i0[j1]);   // bore, facing the axis
          quad(o0[j], i0[j], i0[j1], o0[j1]);   // end at x0
          quad(o1[j], o1[j1], i1[j1], i1[j]);   // end at x1
        }
      } else {
        const c0 = P(x0, y, z), c1 = P(x1, y, z);
        for (let j = 0; j < n; j++) { const j1 = (j + 1) % n; mb.tri(c0, o0[j1], o0[j]); mb.tri(c1, o1[j], o1[j1]); }
      }
    },
    /** Prism over a counter-clockwise outline (strip of [outer, inner] point pairs) from z0 to z1. */
    stripPrism(pairs, z0, z1) {
      const n = pairs.length;
      const B = pairs.map(([o, i]) => [P(o[0], o[1], z0), P(i[0], i[1], z0)]);
      const Tp = pairs.map(([o, i]) => [P(o[0], o[1], z1), P(i[0], i[1], z1)]);
      for (let j = 0; j < n - 1; j++) {
        quad(Tp[j][0], Tp[j + 1][0], Tp[j + 1][1], Tp[j][1]);   // top
        quad(B[j][0], B[j][1], B[j + 1][1], B[j + 1][0]);       // bottom
        quad(B[j][0], B[j + 1][0], Tp[j + 1][0], Tp[j][0]);     // outer side
        quad(B[j][1], Tp[j][1], Tp[j + 1][1], B[j + 1][1]);     // inner side
      }
      quad(B[0][0], Tp[0][0], Tp[0][1], B[0][1]);               // start cap
      const e = n - 1;
      quad(B[e][0], B[e][1], Tp[e][1], Tp[e][0]);               // end cap
    },
    /**
     * Solid of revolution about a line along x through (y, z). profile: [x, radius] points going
     * round the half-section with the solid on the right (clockwise, radius up); either the first
     * and last points lie on the axis (radius 0), or none does and the profile closes on itself
     * (a ring-shaped solid, like a tube).
     */
    latheX(profile, y, z, n = 32) {
      const rings = profile.map(([x, r]) => (r <= 0 ? P(x, y, z) : Array.from({ length: n }, (_, j) => {
        const a = (2 * Math.PI * j) / n;
        return P(x, y + r * Math.cos(a), z + r * Math.sin(a));
      })));
      const closed = profile.every(([, r]) => r > 0);
      for (let k = 0; k + 1 < rings.length + (closed ? 1 : 0); k++) {
        const A = rings[k], B = rings[(k + 1) % rings.length];
        for (let j = 0; j < n; j++) {
          const j1 = (j + 1) % n;
          if (!Array.isArray(A)) mb.tri(A, B[j1], B[j]);
          else if (!Array.isArray(B)) mb.tri(A[j], A[j1], B);
          else quad(A[j], A[j1], B[j1], B[j]);
        }
      }
    },
    /**
     * Flat ring between two closed counter-clockwise outlines (outer, inner: [x, y] lists, each
     * sorted by angle about the origin, which the inner one surrounds), from z0 to z1.
     */
    annulusPrism(outer, inner, z0, z1) {
      const ang = (pts) => {
        let prev = null;
        return pts.map(([x, y]) => {
          let a = Math.atan2(y, x);
          if (prev !== null) while (a < prev) a += 2 * Math.PI;
          prev = a; return a;
        });
      };
      // Start both at the same angle, so the zipper below walks them together.
      const a0 = Math.atan2(outer[0][1], outer[0][0]);
      const rot = (pts) => {
        let best = 0, bd = Infinity;
        pts.forEach(([x, y], i) => { const d = Math.abs(Math.atan2(Math.sin(Math.atan2(y, x) - a0), Math.cos(Math.atan2(y, x) - a0))); if (d < bd) { bd = d; best = i; } });
        return pts.slice(best).concat(pts.slice(0, best));
      };
      const In = rot(inner);
      const aO = ang(outer.concat([outer[0]]));
      let aI = ang(In.concat([In[0]]));
      const wrap = 2 * Math.PI * Math.round((aO[0] - aI[0]) / (2 * Math.PI));
      aI = aI.map((a) => a + wrap);
      const O0 = outer.map(([x, y]) => P(x, y, z0)), O1 = outer.map(([x, y]) => P(x, y, z1));
      const I0 = In.map(([x, y]) => P(x, y, z0)), I1 = In.map(([x, y]) => P(x, y, z1));
      const N = outer.length, M = In.length;
      let i = 0, j = 0;
      while (i < M || j < N) {
        const advanceOuter = j < N && (i >= M || aO[j + 1] <= aI[i + 1]);
        if (advanceOuter) {
          mb.tri(O1[j % N], O1[(j + 1) % N], I1[i % M]);
          mb.tri(O0[j % N], I0[i % M], O0[(j + 1) % N]);
          j++;
        } else {
          mb.tri(O1[j % N], I1[(i + 1) % M], I1[i % M]);
          mb.tri(O0[j % N], I0[i % M], I0[(i + 1) % M]);
          i++;
        }
      }
      for (let k = 0; k < N; k++) { const k1 = (k + 1) % N; quad(O0[k], O0[k1], O1[k1], O1[k]); }
      for (let k = 0; k < M; k++) { const k1 = (k + 1) % M; quad(I0[k], I1[k], I1[k1], I0[k1]); }
    },
    /** Prism over a convex counter-clockwise outline ([x, y] points) from z0 to z1. */
    polyPrism(pts, z0, z1) {
      const b = pts.map(([x, y]) => P(x, y, z0)), t = pts.map(([x, y]) => P(x, y, z1)), n = pts.length;
      for (let k = 1; k + 1 < n; k++) { mb.tri(t[0], t[k], t[k + 1]); mb.tri(b[0], b[k + 1], b[k]); }
      for (let k = 0; k < n; k++) { const k1 = (k + 1) % n; quad(b[k], b[k1], t[k1], t[k]); }
    },
    box(x0, x1, y0, y1, z0, z1) {
      const v = (x, y, z) => P(x, y, z);
      const c = [v(x0, y0, z0), v(x1, y0, z0), v(x1, y1, z0), v(x0, y1, z0), v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1)];
      quad(c[0], c[3], c[2], c[1]); quad(c[4], c[5], c[6], c[7]);
      quad(c[0], c[1], c[5], c[4]); quad(c[1], c[2], c[6], c[5]);
      quad(c[2], c[3], c[7], c[6]); quad(c[3], c[0], c[4], c[7]);
    },
  };
}

/**
 * The String Light hook ring: a washer that spins inside the neck around an open hole, with two
 * hinged hooks (see cupHookLayout). The flat inner part of the washer is a prism whose hole has a
 * notch for each hook's knuckle; the outer part carries the 45° cone the neck lip rests on, so it
 * all prints in place, flat on the bed. Parts that belong together overlap (slicers merge them);
 * separate parts keep the gap g.
 */
function buildHookRing(mb, n, res) {
  const yTop = n.yTop, yBot = n.yTop - n.H;
  const topAt = (r) => (r <= n.rA ? yTop : yTop - (r - n.rA));
  const rCh = n.rOut - n.chamfer;
  const bottomAt = (r) => (r <= rCh ? yBot : yBot + (r - rCh));
  const h = n.hooks;
  const step = Math.max(res, 0.3);

  // Outer part, from just inside the flat's edge (overlapping the inner prism) out to the cone.
  const r0 = n.rA - 0.4;
  const radii = [];
  const span = (a, b, maxStep) => {
    if (radii.length && b - a < 1e-6) return;
    const k = Math.max(1, Math.ceil((b - a) / maxStep));
    for (let i = radii.length ? 1 : 0; i <= k; i++) radii.push(a + ((b - a) * i) / k);
  };
  span(r0, n.rA, 0.8);
  if (rCh > n.rA + 1e-6) { span(n.rA, rCh, 0.5); span(rCh, n.rOut, 0.5); }
  else { span(n.rA, n.rOut, 0.5); }
  const K = Math.max(48, Math.round((2 * Math.PI * n.rOut) / step));
  const T = [], B = [];
  radii.forEach((r, i) => {
    T[i] = []; B[i] = [];
    for (let k = 0; k < K; k++) {
      const a = (2 * Math.PI * k) / K;
      T[i][k] = mb.v(r * Math.cos(a), topAt(r), r * Math.sin(a));
      B[i][k] = mb.v(r * Math.cos(a), bottomAt(r), r * Math.sin(a));
    }
  });
  const wall = (Ta, Tb, Ba, Bb) => { mb.tri(Tb, Ta, Ba); mb.tri(Tb, Ba, Bb); };
  const last = radii.length - 1;
  for (let i = 0; i < last; i++) {
    for (let k = 0; k < K; k++) {
      const k1 = (k + 1) % K;
      mb.tri(T[i][k], T[i][k1], T[i + 1][k]);
      mb.tri(T[i + 1][k], T[i][k1], T[i + 1][k1]);
      mb.tri(B[i][k], B[i + 1][k], B[i][k1]);
      mb.tri(B[i + 1][k], B[i + 1][k1], B[i][k1]);
    }
  }
  for (let k = 0; k < K; k++) {
    const k1 = (k + 1) % K;
    wall(T[0][k], T[0][k1], B[0][k], B[0][k1]);               // inner edge (inside the prism)
    wall(T[last][k1], T[last][k], B[last][k1], B[last][k]);   // outer edge
  }

  // Print frame (z up from the ring's top face): (x, y, z) -> model (turn·x, yTop - z, turn·y)
  // is a proper rotation, so outward-facing solids stay outward.
  const frame = (turn) => solids(mb, (x, y, z) => mb.v(turn * x, yTop - z, turn * y));
  const S = frame(1);

  // Inner flat prism: the hole plus a notch around each hook knuckle (hook A's at -y, B's at +y).
  const reach = h.ra + h.back;
  const rayOut = (c, sn) => {
    let t = n.rIn;
    for (const side of [-1, 1]) {           // notch rectangles |x| <= W, y from 0 to side·reach
      if (sn * side <= 0) continue;
      const tx = Math.abs(c) < 1e-12 ? Infinity : h.W / Math.abs(c);
      t = Math.max(t, Math.min(tx, reach / Math.abs(sn)));
    }
    return t;
  };
  const angles = [];
  const Kin = Math.max(96, Math.round((2 * Math.PI * n.rIn) / (step * 0.6)));
  for (let k = 0; k < Kin; k++) angles.push(-Math.PI + (2 * Math.PI * k) / Kin);
  const yw = Math.sqrt(Math.max(n.rIn * n.rIn - h.W * h.W, 0));
  for (const sy of [-1, 1]) for (const sx of [-1, 1]) {
    angles.push(Math.atan2(sy * reach, sx * h.W), Math.atan2(sy * yw, sx * h.W));
    // extra points along the notch's side walls
    for (let q = 1; q < 6; q++) angles.push(Math.atan2(sy * (yw + ((reach - yw) * q) / 6), sx * h.W));
  }
  angles.sort((a, b) => a - b);
  const inner = [];
  for (const a of angles) {
    if (inner.length && Math.abs(a - inner[inner.length - 1].a) < 1e-9) continue;
    const c = Math.cos(a), sn = Math.sin(a), t = rayOut(c, sn);
    inner.push({ a, p: [t * c, t * sn] });
  }
  const outer = [];
  for (let k = 0; k < K; k++) { const a = -Math.PI + (2 * Math.PI * k) / K; outer.push([n.rA * Math.cos(a), n.rA * Math.sin(a)]); }
  S.annulusPrism(outer, inner.map((q) => q.p), 0, n.H);

  // The hooks: hook A, then hook B turned 180° about the ring's axis. Their ring-side knuckles
  // belong to the ring: their triangles are set aside and put before the hooks', so the mesh lists
  // the ring, then the hooks (the Export dialog's cut-aways colour them apart).
  const loopStart = mb.idx.length, ringSideIdx = [];
  const ringSide = (build) => { const s = mb.idx.length; build(); ringSideIdx.push(...mb.idx.splice(s)); };
  const nT = Math.max(24, Math.round((2 * Math.PI * h.r) / (step * 0.5)));
  for (const turn of [1, -1]) {
    const F = frame(turn);
    const yA = -h.ra, zA = h.r, half = h.Lm / 2;
    // Ring-side knuckles (sunk in the ring, which they overlap) with their cone pins, joined by a
    // shaft through the hook knuckle: one solid.
    const xs = half + h.ct - (h.r - h.rs);  // where each pin narrows to the shaft
    ringSide(() => F.latheX([[-half - h.ct - h.e, 0], [-half - h.ct - h.e, h.r], [-half - h.ct, h.r], [-xs, h.rs],
      [xs, h.rs], [half + h.ct, h.r], [half + h.ct + h.e, h.r], [half + h.ct + h.e, 0]], yA, zA, nT));
    // Hook knuckle: a conical pocket at each end for the pins, and a bore between them for the shaft.
    const inner0 = half - h.coneH, xb = inner0 + h.rb;
    F.latheX([[-xb, h.rb], [-half, h.r], [half, h.r], [xb, h.rb]], yA, zA, nT);
    // Arm from the knuckle into the hole. It sinks into the knuckle only where the knuckle is
    // solid, keeping g clear of the pins and the shaft; the side away from the curl is cut on a
    // diagonal from the knuckle to the band, to keep the hook's mouth wide.
    const yArm = -h.rhoAt(0) + h.bw / 2;
    F.polyPrism([[-half, yA + h.r + h.g], [-xb, yA + h.rb + h.g], [xb, yA + h.rb + h.g], [half, yA + h.r + h.g], [half, yArm], [0, yArm]], 0, h.H);
    // Footing: on the bed the knuckle is only a thin line, apart from the arm, so each hook's first
    // layer was two loose islands. Fill under the knuckle, between that line and the arm, as deep as
    // the knuckle is solid below the bore (clear of the shaft), so the hook starts as one piece.
    F.box(-xb, xb, yA, yA + h.rb + h.g + 0.3, 0, h.r - h.rb - 0.1);
    // …turning into a band that curls around the hole's centre, with a round tip.
    const N = Math.max(64, Math.round((h.theta * h.rho1) / (step * 0.5)));
    const at = (sA) => { const a = -Math.PI / 2 + sA, rho = h.rhoAt(sA); return [rho * Math.cos(a), rho * Math.sin(a)]; };
    const pairs = [];
    let tEnd = null, cEnd = null;
    for (let j = 0; j <= N; j++) {
      const sA = (h.theta * j) / N, c = at(sA), d = 1e-4;
      const p0 = at(Math.max(0, sA - d)), p1 = at(Math.min(h.theta, sA + d));
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), t = [(p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L];
      const nO = [t[1], -t[0]];               // outward normal of a counter-clockwise curl
      const w = h.bw / 2;
      pairs.push([[c[0] + w * nO[0], c[1] + w * nO[1]], [c[0] - w * nO[0], c[1] - w * nO[1]]]);
      tEnd = t; cEnd = c;
    }
    F.stripPrism(pairs, 0, h.H);
    const w = h.bw / 2, nO = [tEnd[1], -tEnd[0]], back = 0.3, tip = [];
    tip.push([cEnd[0] + w * nO[0] - back * tEnd[0], cEnd[1] + w * nO[1] - back * tEnd[1]]);
    for (let q = 0; q <= 12; q++) {
      const th = (Math.PI * q) / 12, cs = Math.cos(th), sn = Math.sin(th);
      tip.push([cEnd[0] + w * (cs * nO[0] + sn * tEnd[0]), cEnd[1] + w * (cs * nO[1] + sn * tEnd[1])]);
    }
    tip.push([cEnd[0] - w * nO[0] - back * tEnd[0], cEnd[1] - w * nO[1] - back * tEnd[1]]);
    F.polyPrism(tip, 0, h.H);
  }
  const hookIdx = mb.idx.splice(loopStart);
  for (const i of ringSideIdx) mb.idx.push(i);
  const hookStart = mb.idx.length;
  for (const i of hookIdx) mb.idx.push(i);
  return hookStart; // first index of the hooks (the ring comes before them)
}

/**
 * Build the complete printable model as one indexed mesh (may contain several shells).
 * @param params  user parameters
 * @param sample  brightness sampler f(u, v)
 * @param opts    { forPrint: flip into print orientation (String Light prints neck-down, wrap seam at the back),
 *                  thickness: optional (u, theta) -> wall thickness in mm, used instead of `sample` (test models) }
 */
export function buildModelMesh(params, sample, opts = {}) {
  const g = deriveGeometry(params);
  const mb = new MeshBuilder();
  const info = buildShell(mb, g, params, sample, opts.thickness);
  const shellIndexCount = mb.idx.length;
  const hookIndexStart = g.model === 'stringlight' ? buildHookRing(mb, g.neck, Math.max(0.1, params.resolution || 0.5)) : mb.idx.length;
  const positions = new Float32Array(mb.pos);
  if (opts.forPrint && g.model === 'stringlight') {
    // Rotate 180° about Z (the front–back axis): neck down on the bed, and the design's wrap
    // seam stays at the back (−Z here, +Y in the STL), where slicers put a "back" seam.
    // Turning about X instead would swing the seam round to the front.
    for (let i = 0; i < positions.length; i += 3) { positions[i] = -positions[i]; positions[i + 1] = -positions[i + 1]; }
  }
  return {
    positions,
    indices: new Uint32Array(mb.idx),
    triangleCount: mb.idx.length / 3,
    ...info,
    shellIndexCount,
    hookIndexStart,
    geometry: g,
  };
}

/** Back-compatible name: the full model in use orientation. */
export const buildShellMesh = (params, sample) => buildModelMesh(params, sample);

/** Encode an indexed mesh as a binary STL (ArrayBuffer). Converts Y-up to the usual Z-up. */
export function meshToBinarySTL(mesh, header = 'Lithosphere lithophane') {
  const { positions: P, indices: I } = mesh;
  const count = I.length / 3;
  const buf = new ArrayBuffer(84 + count * 50);
  const dv = new DataView(buf);
  for (let i = 0; i < 80; i++) dv.setUint8(i, i < header.length ? header.charCodeAt(i) & 0x7f : 0);
  dv.setUint32(80, count, true);
  let off = 84;
  for (let t = 0; t < count; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    // (x, y, z) -> (x, -z, y) is a proper rotation, so winding stays outward.
    const put = (x, y, z) => {
      dv.setFloat32(off, x, true); dv.setFloat32(off + 4, -z, true); dv.setFloat32(off + 8, y, true); off += 12;
    };
    put(nx, ny, nz);
    put(P[a], P[a + 1], P[a + 2]);
    put(P[b], P[b + 1], P[b + 2]);
    put(P[c], P[c + 1], P[c + 2]);
    dv.setUint16(off, 0, true); off += 2;
  }
  return buf;
}
