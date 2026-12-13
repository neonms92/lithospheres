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
    description: 'Hangs on a Christmas light string. Print-in-place: a closed sphere with a teardrop cap and a recessed neck holding a captured, free-spinning hook ring (two print-in-place cup hooks that fold flat in its hole and swing out to hang the ornament); prints neck-down.',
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
  const g = Math.max(0.15, p.gap ?? 0.6);                 // print-in-place clearance
  // Hook: two flat cup hooks lying in the ring's hole, nested 180° apart, each on a print-in-place
  // hinge (a tube around a pin bar across the hole). They swing 90° out of the neck to catch the wire.
  const rIn = Math.max(4, (p.opening ?? 20) / 2);           // opening radius
  const hooks = cupHookLayout(rIn, g);
  const slotW = rIn * 2;                                    // (kept for older callers)
  const arcIn = rIn, arcOut = rIn;
  const H = Math.max(3, p.ringDepth ?? 4);                  // ring depth
  const cone = Math.min(2.5, H * 0.55);                     // …then a 45° bearing cone on top
  const chamfer = Math.min(1.5, H - cone - 0.3);            // 45° chamfer under the outer edge rests on the stop
  // The ring is just wide enough that the post's flare clears the neck's stop flange as it spins.
  const rA = rIn + 2.5;                                     // flat top of the ring ends here…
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
    model, R, Ri, tMin, tMax, neck,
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
    reliefSide: ['outside', 'shared', 'dynamic'].includes(p.reliefSide) ? p.reliefSide : 'inside',
  };
}

/**
 * How much of the relief is on the outside at polar angle theta: 0 = all inside (smooth outside),
 * 1 = all outside, 0.5 = shared. "Dynamic" follows the height in the print orientation: inside at
 * the bottom (where outward bumps would start in mid-air), shared at the equator, outside at the
 * top. The String Light prints neck-down (upside down), the Tealight sits on its bottom rim.
 */
export function outerShare(g, theta) {
  switch (g.reliefSide) {
    case 'outside': return 1;
    case 'shared': return 0.5;
    case 'dynamic': {
      const c = Math.cos(theta);
      return g.model === 'stringlight' ? (1 - c) / 2 : (1 + c) / 2;
    }
    default: return 0;
  }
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
    lum[i] = (0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]) / 255;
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
  const b = Math.pow(Math.min(Math.max(brightness, 0), 1), g.gamma);
  return g.tMax - b * (g.tMax - g.tMin);
}

/** Small indexed-mesh builder that drops degenerate triangles. */
class MeshBuilder {
  constructor() { this.pos = []; this.idx = []; }
  v(x, y, z) { this.pos.push(x, y, z); return this.pos.length / 3 - 1; }
  tri(a, b, c) { if (a !== b && b !== c && a !== c) this.idx.push(a, b, c); }
}

/** The lithophane shell (sphere + openings, and the cap/neck for the String Light). */
function buildShell(mb, g, params, sample) {
  const res = Math.max(0.1, params.resolution || 0.5);
  const N = Math.max(48, Math.round((2 * Math.PI * g.R) / res));
  const M = Math.max(12, Math.round(((g.theta1 - g.theta0) * g.R) / res));
  const smoothStep = 4; // the smooth surface needs far fewer rows than the relief surface

  const isPole = (theta) => theta < 1e-9 || theta > Math.PI - 1e-9;
  // The relief (tMax - t) is pressed in from the outer skin by (1 - s) and from the inner skin by s,
  // where s is the outside share; the wall is always t thick. Pure inside/outside keeps one skin smooth.
  const share = (theta) => outerShare(g, theta);
  const outerAt = (u, v, theta) => g.R - share(theta) * (g.tMax - thicknessAt(g, sample(u, v), theta));
  const innerAt = (u, v, theta) => {
    const t = thicknessAt(g, sample(u, v), theta);
    return g.R - t + share(theta) * (t - g.tMax);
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
  const smoothOuter = g.reliefSide === 'inside', smoothInner = g.reliefSide === 'outside';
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
  return { columns: N, rows: M };
}

/**
 * Layout of the two cup hooks, in the print frame: x, y across the bed (y = 0 through the hole's
 * centre), z up from the bed (the ring's top face in use). Hook A hinges on the chord y = -yh and
 * reaches toward +y; hook B is hook A turned 180° about the ring's axis, so the two nest side by
 * side. Each hook is a flat C (cup) whose mouth sits beside its hinge: swung 90° out of the neck,
 * the mouth lies flush with the ring's face, so a wire lying across the face slides straight in.
 */
export function cupHookLayout(rIn, g) {
  const k = rIn / 10;                 // laid out for a 20 mm opening, scaled with it
  const pinR = 1;                     // hinge pin (part of the ring)
  const tubeWall = 1.2;
  const Rk = pinR + g + tubeWall;     // knuckle tube outer radius; its axis sits Rk above the bed
  const T = 2;                        // hook plate thickness
  const band = 1.6;                   // hook band width
  const clear = pinR + g + 0.05;      // the plate keeps this far (sideways) from the pin's axis
  const yh = 5 * k;                   // hinge chord offset from the centre
  const cx = -4.4 * k;                // hook A's C centre (x); its y is -yh + rOut
  const rOut = 4.1 * k, rIn2 = rOut - band;
  const a0 = -30 * Math.PI / 180;     // the C runs from a0 (its foot, by the hinge)…
  const a1 = 200 * Math.PI / 180;     // …around the top to its tip a1 (the mouth is below the tip)
  const knuckle = [cx + 0.8 * k, cx + 4.0 * k];
  const collarW = 1, collarR = Math.min(Rk - 0.6, 2.2);
  const chord = Math.sqrt(Math.max(rIn * rIn - yh * yh, 0));
  // Fits if: the knuckle clears the hole's wall, the plates clear each other and the other pin, and
  // the C's band leaves room for a wire.
  const wallGap = Math.sqrt(Math.max(rIn * rIn - knuckle[0] ** 2, 0)) - yh - Rk;
  const fits = wallGap >= g && rIn2 >= 2 && (yh - rOut + rOut) > 0 && (-yh + 2 * rOut) <= yh - pinR - g + 1e-6 && rIn >= 9;
  return { k, pinR, Rk, T, band, clear, yh, cx, rOut, rIn2, a0, a1, knuckle, collarW, collarR, chord, fits, g };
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
 * print-in-place cup hooks (see cupHookLayout). Each hook is a knuckle tube around a pin bar that
 * spans the hole (ring part), with collars either side to keep it from sliding, and a flat C plate.
 * Parts that belong together overlap (slicers merge them); separate parts keep the gap g.
 * The outer edge is a 45° cone the neck lip rests on, so it all prints in place, flat on the bed.
 */
function buildHookRing(mb, n, res) {
  const yTop = n.yTop, yBot = n.yTop - n.H;
  const topAt = (r) => (r <= n.rA ? yTop : yTop - (r - n.rA));
  const rCh = n.rOut - n.chamfer;
  const bottomAt = (r) => (r <= rCh ? yBot : yBot + (r - rCh));

  const radii = [];
  const span = (a, b, maxStep) => {
    if (radii.length && b - a < 1e-6) return;
    const k = Math.max(1, Math.ceil((b - a) / maxStep));
    for (let i = radii.length ? 1 : 0; i <= k; i++) radii.push(a + ((b - a) * i) / k);
  };
  span(n.rIn, n.rA, 0.8);
  if (rCh > n.rA + 1e-6) { span(n.rA, rCh, 0.5); span(rCh, n.rOut, 0.5); }
  else { span(n.rA, n.rOut, 0.5); }
  const step = Math.max(res, 0.3);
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
    wall(T[0][k], T[0][k1], B[0][k], B[0][k1]);               // hole wall
    wall(T[last][k1], T[last][k], B[last][k1], B[last][k]);   // outer edge
  }

  // Hooks, in the print frame (z up from the ring's top face). (x, y, z) -> model (x, yTop - z, y)
  // is a proper rotation, so outward-facing solids stay outward.
  const h = n.hooks;
  for (const turn of [1, -1]) { // hook A, then hook B turned 180° about the ring's axis
    const P = (x, y, z) => mb.v(turn * x, yTop - z, turn * y);
    const S = solids(mb, P);
    const zA = h.Rk;          // hinge axis height
    const yA = -h.yh;         // hinge chord
    // Pin bar across the hole (ring part), running into the ring's wall at both ends.
    const xEnd = Math.sqrt(Math.max((n.rIn + 1.2) ** 2 - h.yh ** 2, 0));
    S.tubeX(-xEnd, xEnd, yA, zA, h.pinR);
    // Collars on the pin either side of the knuckle (ring part), so the hook can't slide along it.
    S.tubeX(h.knuckle[0] - h.g - h.collarW, h.knuckle[0] - h.g, yA, zA, h.collarR);
    S.tubeX(h.knuckle[1] + h.g, h.knuckle[1] + h.g + h.collarW, yA, zA, h.collarR);
    // Knuckle tube around the pin (hook part).
    S.tubeX(h.knuckle[0], h.knuckle[1], yA, zA, h.Rk, h.pinR + h.g);
    // The C plate, from its foot (by the hinge) around to its tip, flat on the bed.
    const cy = yA + h.rOut;
    const N = Math.max(24, Math.round(((h.a1 - h.a0) * h.rOut) / step));
    const pairs = [];
    for (let j = 0; j <= N; j++) {
      const a = h.a0 + ((h.a1 - h.a0) * j) / N;
      pairs.push([[h.cx + h.rOut * Math.cos(a), cy + h.rOut * Math.sin(a)], [h.cx + h.rIn2 * Math.cos(a), cy + h.rIn2 * Math.sin(a)]]);
    }
    S.stripPrism(pairs, 0, h.T);
    // Foot: joins the C's start to the knuckle tube.
    S.box(h.cx + 1.2 * h.k, h.cx + 3.7 * h.k, yA + h.clear, yA + h.clear + 1.4 * h.k, 0, h.T);
  }
}

/**
 * Build the complete printable model as one indexed mesh (may contain several shells).
 * @param params  user parameters
 * @param sample  brightness sampler f(u, v)
 * @param opts    { forPrint: flip into print orientation (String Light prints neck-down) }
 */
export function buildModelMesh(params, sample, opts = {}) {
  const g = deriveGeometry(params);
  const mb = new MeshBuilder();
  const info = buildShell(mb, g, params, sample);
  const shellIndexCount = mb.idx.length;
  if (g.model === 'stringlight') buildHookRing(mb, g.neck, Math.max(0.1, params.resolution || 0.5));
  const positions = new Float32Array(mb.pos);
  if (opts.forPrint && g.model === 'stringlight') {
    // Rotate 180° about X: neck down on the bed.
    for (let i = 0; i < positions.length; i += 3) { positions[i + 1] = -positions[i + 1]; positions[i + 2] = -positions[i + 2]; }
  }
  return {
    positions,
    indices: new Uint32Array(mb.idx),
    triangleCount: mb.idx.length / 3,
    ...info,
    shellIndexCount,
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
