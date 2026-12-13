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
    description: 'Hangs on a Christmas light string. Print-in-place: a closed sphere with a teardrop cap and a recessed neck holding a captured, free-spinning hook ring (an open hole with a triangle bridge and a flared post the wire hooks around); prints neck-down.',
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
  // Hook: a fully open hole (for the bulb to move in) with four posts hanging from the ring's
  // underside right beside the hole's edge, each flaring into a small cone to keep the wire on.
  const rIn = Math.max(4, (p.opening ?? 20) / 2);           // opening radius
  const postR = 2.5;                                        // post radius
  const rp = rIn + postR;                                   // post centre: its inner face is flush with the hole
  const postLen = 8;                                        // post length below the ring
  const posts = 4;                                          // posts evenly around the hole (spares in case one breaks)
  const coneR = postR + 1.5;                                // flare radius (45° flare)
  const coneTip = 1.2;                                      // straight band at the flare's rim
  const slotW = rIn * 2;                                    // (kept for older callers)
  const arcIn = rIn, arcOut = rIn;
  const H = Math.max(3, p.ringDepth ?? 4);                  // ring depth
  const cone = Math.min(2.5, H * 0.55);                     // …then a 45° bearing cone on top
  const chamfer = Math.min(1.5, H - cone - 0.3);            // 45° chamfer under the outer edge rests on the stop
  // The ring is just wide enough that the post's flare clears the neck's stop flange as it spins.
  const rA = Math.max(rIn + 2.5, rp + coneR + g + chamfer - cone); // flat top of the ring ends here…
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
  const yPostTip = yBot - postLen - (coneR - postR) - coneTip;
  const fits = rIn < rFl && Ri > 5 && yPostTip > -Ri * 0.8 && rTop + 1.5 < R * 0.97 && yNeckBottom > -Ri * 0.5 && capTheta <= Math.PI / 3;
  return {
    g, rIn, slotW, arcIn, arcOut, rA, postR, rp, posts, postLen, coneR, coneTip, yPostTip, rOut, H, chamfer, rNi, rNo, rL, rFl, rTop, yTop, yTip, yWallBottom, yNeckBottom,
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
    reliefSide: p.reliefSide === 'outside' ? 'outside' : 'inside',
  };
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
  const reliefRadius = (t) => (g.reliefSide === 'inside' ? g.R - t : g.R - g.tMax + t);
  const smoothRadius = g.reliefSide === 'inside' ? g.R : g.R - g.tMax;
  const reliefAt = (u, v, theta) => reliefRadius(thicknessAt(g, sample(u, v), theta));
  const smoothAt = () => smoothRadius;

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
  const inside = g.reliefSide === 'inside';
  const outerRows = rowsFor(g.theta0, g.theta1, inside ? smoothAt : reliefAt, inside ? smoothStep : 1);
  const innerRows = rowsFor(g.theta0Inner, g.theta1Inner, inside ? reliefAt : smoothAt, inside ? 1 : smoothStep);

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
 * The String Light hook ring: a washer that spins inside the neck around a fully open hole.
 * A post hangs from the ring's underside right beside the hole's edge (toward the sphere's
 * centre) and flares into a small 45° cone, so the light string's wire can loop around it while
 * the bulb has the whole opening to move in. The ring is just wide enough that the flared post
 * clears the neck's stop flange as it spins. The outer edge is a 45° cone the neck lip rests on,
 * so it prints in place (flat face on the bed, post up) without supports. One closed shell.
 */
function buildHookRing(mb, n, res) {
  const yTop = n.yTop, yBot = n.yTop - n.H;
  const topAt = (r) => (r <= n.rA ? yTop : yTop - (r - n.rA));
  const rCh = n.rOut - n.chamfer;
  const bottomAt = (r) => (r <= rCh ? yBot : yBot + (r - rCh));

  // Ring radii, including the hole, the post's footprint and every feature edge exactly.
  const radii = [];
  const span = (a, b, maxStep) => {
    if (radii.length && b - a < 1e-6) return;
    const k = Math.max(1, Math.ceil((b - a) / maxStep));
    for (let i = radii.length ? 1 : 0; i <= k; i++) radii.push(a + ((b - a) * i) / k);
  };
  const p0 = n.rp - n.postR, p1 = n.rp + n.postR;
  span(n.rIn, p0, 0.8);
  const i0 = radii.length ? radii.length - 1 : 0;
  span(p0, p1, 0.8);
  const i1 = radii.length - 1;
  span(p1, n.rA, 0.8);
  if (rCh > n.rA + 1e-6) { span(n.rA, rCh, 0.5); span(rCh, n.rOut, 0.5); }
  else { span(n.rA, n.rOut, 0.5); }

  // Columns at fixed angles. NPOSTS posts sit evenly around the hole; each post's footprint spans
  // `pc` columns starting at column base[q], followed by plain columns up to the next post.
  const NPOSTS = n.posts;
  const step = Math.max(res, 0.3);
  const beta = Math.asin(Math.min(n.postR / n.rp, 0.9));
  const sector = (2 * Math.PI) / NPOSTS;
  const pc = Math.max(4, Math.round((2 * beta * n.rp) / step));
  const gc = Math.max(8, Math.round(((sector - 2 * beta) * n.rOut) / step));
  const angs = [], postOf = [], base = [], centres = [];
  for (let q = 0; q < NPOSTS; q++) {
    const c = q * sector;
    centres.push(c);
    base.push(angs.length);
    for (let j = 0; j < pc; j++) { angs.push(c - beta + (2 * beta * j) / pc); postOf.push(q); }
    for (let j = 0; j < gc; j++) { angs.push(c + beta + ((sector - 2 * beta) * j) / gc); postOf.push(-1); }
  }
  const K = angs.length;
  const angle = (k) => angs[k % K];
  const postCell = (i, k) => i >= i0 && i < i1 && postOf[k] >= 0;

  const T = [], B = [];
  radii.forEach((r, i) => {
    T[i] = []; B[i] = [];
    for (let k = 0; k < K; k++) {
      const a = angle(k);
      const x = r * Math.cos(a), z = r * Math.sin(a);
      T[i][k] = mb.v(x, topAt(r), z);
      B[i][k] = mb.v(x, bottomAt(r), z);
    }
  });
  const wall = (Ta, Tb, Ba, Bb) => { mb.tri(Tb, Ta, Ba); mb.tri(Tb, Ba, Bb); };
  const last = radii.length - 1;
  for (let i = 0; i < last; i++) {
    for (let k = 0; k < K; k++) {
      const k1 = (k + 1) % K;
      mb.tri(T[i][k], T[i][k1], T[i + 1][k]);
      mb.tri(T[i + 1][k], T[i][k1], T[i + 1][k1]);
      if (!postCell(i, k)) { // the post's footprint has no bottom face: the post continues below
        mb.tri(B[i][k], B[i + 1][k], B[i][k1]);
        mb.tri(B[i + 1][k], B[i + 1][k1], B[i][k1]);
      }
    }
  }
  for (let k = 0; k < K; k++) {
    const k1 = (k + 1) % K;
    wall(T[0][k], T[0][k1], B[0][k], B[0][k1]);                     // hole wall
    wall(T[last][k1], T[last][k], B[last][k1], B[last][k]);         // outer edge
  }

  // Each post: its footprint's outline on the ring's underside, lofted down to a round post,
  // then a 45° flare and a flat end.
  const yRound = yBot - 1;
  const yFlare = yBot - n.postLen;
  const rows = [
    [n.postR, yRound],
    [n.postR, yFlare],
    [n.coneR, yFlare - (n.coneR - n.postR)],
    [n.coneR, n.yPostTip],
  ];
  for (let q = 0; q < NPOSTS; q++) {
    const k0 = base[q];
    const loop = [];
    for (let k = k0; k < k0 + pc; k++) loop.push([i0, k]);
    for (let i = i0; i < i1; i++) loop.push([i, (k0 + pc) % K]);
    for (let k = k0 + pc; k > k0; k--) loop.push([i1, k % K]);
    for (let i = i1; i > i0; i--) loop.push([i, k0]);
    loop.reverse();
    const cx = n.rp * Math.cos(centres[q]), cz = n.rp * Math.sin(centres[q]);
    const dirs = loop.map(([i, k]) => Math.atan2(radii[i] * Math.sin(angle(k)) - cz, radii[i] * Math.cos(angle(k)) - cx));
    let upper = loop.map(([i, k]) => B[i][k]);
    const P = upper.length;
    for (const [r, y] of rows) {
      const row = dirs.map((d) => mb.v(cx + r * Math.cos(d), y, cz + r * Math.sin(d)));
      for (let j = 0; j < P; j++) {
        const j1 = (j + 1) % P;
        wall(upper[j1], upper[j], row[j1], row[j]);
      }
      upper = row;
    }
    const tip = mb.v(cx, n.yPostTip, cz);
    for (let j = 0; j < P; j++) mb.tri(upper[j], upper[(j + 1) % P], tip);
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
