// Geometry for the lithophane sphere: shared by the live preview and STL export.
// Pure functions only (no DOM), so this module can be tested in Node.
//
// Mapping convention (used everywhere):
//   u in [0,1] runs left→right across the design (longitude),
//   v in [0,1] runs top→bottom (polar angle theta = v * PI, 0 = north pole).
//   u = 0.5 faces the viewer (+Z); the left/right edges meet at the back seam.

export function spherePoint(u, theta, r) {
  const phi = 2 * Math.PI * (u - 0.5);
  const s = Math.sin(theta);
  return [r * s * Math.sin(phi), r * Math.cos(theta), r * s * Math.cos(phi)];
}

/** Normalise raw parameters and derive the polar-angle limits of the shell. */
export function deriveGeometry(p) {
  const R = Math.max(1, p.diameter / 2);
  const tMax = Math.min(Math.max(p.tMax, 0.1), R * 0.9);
  const tMin = Math.min(Math.max(p.tMin, 0.05), tMax);
  const openingAngle = (dia) => (dia > 0 ? Math.asin(Math.min(dia / 2 / R, 0.98)) : 0);
  const theta0 = openingAngle(p.topOpening || 0);
  const theta1 = Math.PI - openingAngle(p.bottomOpening || 0);
  const collarAng = Math.max(0, p.collar || 0) / R;
  return {
    R, tMin, tMax, theta0, theta1,
    // Collar only exists next to an actual opening.
    collarTop: theta0 > 0 ? theta0 + collarAng : -1,
    collarBottom: theta1 < Math.PI ? theta1 - collarAng : 10,
    gamma: p.gamma > 0 ? p.gamma : 1,
    reliefSide: p.reliefSide === 'outside' ? 'outside' : 'inside',
  };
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

/**
 * Build a closed, manifold shell mesh.
 * @param params  user parameters (diameter, tMin, tMax, topOpening, bottomOpening, collar, gamma, reliefSide, resolution)
 * @param sample  brightness sampler f(u, v)
 * @returns {{positions: Float32Array, indices: Uint32Array, triangleCount: number}}
 */
export function buildShellMesh(params, sample) {
  const g = deriveGeometry(params);
  const res = Math.max(0.1, params.resolution || 0.5);
  const N = Math.max(48, Math.round((2 * Math.PI * g.R) / res));
  const M = Math.max(12, Math.round(((g.theta1 - g.theta0) * g.R) / res));
  const smoothStep = 4; // the smooth surface needs far fewer rows than the relief surface

  const positions = [];
  const indices = [];
  const addVertex = (p) => { positions.push(p[0], p[1], p[2]); return positions.length / 3 - 1; };

  const thetaOf = (i) => g.theta0 + ((g.theta1 - g.theta0) * i) / M;
  const isPole = (theta) => theta < 1e-9 || theta > Math.PI - 1e-9;

  const reliefRadius = (t) => (g.reliefSide === 'inside' ? g.R - t : g.R - g.tMax + t);
  const smoothRadius = g.reliefSide === 'inside' ? g.R : g.R - g.tMax;

  // A row is an array of N vertex indices (a pole row repeats one vertex N times).
  const makeRow = (theta, radiusAt) => {
    const v = theta / Math.PI;
    if (isPole(theta)) {
      let sum = 0;
      for (let j = 0; j < N; j++) sum += radiusAt((j + 0.5) / N, v, theta);
      const idx = addVertex(spherePoint(0.5, theta, sum / N));
      return new Array(N).fill(idx);
    }
    const row = new Array(N);
    for (let j = 0; j < N; j++) {
      const u = j / N;
      row[j] = addVertex(spherePoint(u, theta, radiusAt(u, v, theta)));
    }
    return row;
  };

  const reliefAt = (u, v, theta) => reliefRadius(thicknessAt(g, sample(u, v), theta));
  const smoothAt = () => smoothRadius;

  const reliefRows = [];
  for (let i = 0; i <= M; i++) reliefRows.push(makeRow(thetaOf(i), reliefAt));
  const smoothRows = [];
  for (let i = 0; i <= M; i += smoothStep) smoothRows.push(makeRow(thetaOf(i), smoothAt));
  if ((M % smoothStep) !== 0) smoothRows.push(makeRow(thetaOf(M), smoothAt));

  const tri = (a, b, c) => { if (a !== b && b !== c && a !== c) indices.push(a, b, c); };

  // Stitch a surface; outward=true gives normals pointing away from the centre.
  const stitch = (rows, outward) => {
    for (let i = 0; i < rows.length - 1; i++) {
      const A = rows[i], B = rows[i + 1];
      for (let j = 0; j < N; j++) {
        const j1 = (j + 1) % N;
        if (outward) {
          tri(A[j], B[j], A[j1]);
          tri(A[j1], B[j], B[j1]);
        } else {
          tri(A[j], A[j1], B[j]);
          tri(A[j1], B[j1], B[j]);
        }
      }
    }
  };

  const outerRows = g.reliefSide === 'inside' ? smoothRows : reliefRows;
  const innerRows = g.reliefSide === 'inside' ? reliefRows : smoothRows;
  stitch(outerRows, true);
  stitch(innerRows, false);

  // Rims joining outer and inner surfaces at the openings.
  if (!isPole(g.theta0)) {
    const o = outerRows[0], n = innerRows[0];
    for (let j = 0; j < N; j++) {
      const j1 = (j + 1) % N;
      tri(o[j], o[j1], n[j]);
      tri(n[j], o[j1], n[j1]);
    }
  }
  if (!isPole(g.theta1)) {
    const o = outerRows[outerRows.length - 1], n = innerRows[innerRows.length - 1];
    for (let j = 0; j < N; j++) {
      const j1 = (j + 1) % N;
      tri(o[j], n[j], o[j1]);
      tri(o[j1], n[j], n[j1]);
    }
  }

  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    triangleCount: indices.length / 3,
    columns: N,
    rows: M,
  };
}

/** Encode an indexed mesh as a binary STL (ArrayBuffer). */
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
    // STL is conventionally Z-up; our mesh is Y-up, so swap axes (x, y, z) -> (x, -z, y).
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
