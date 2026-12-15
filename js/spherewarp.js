// Places flat items (circles, text) on the sphere without distortion.
//
// The design canvas is equirectangular: x is longitude (W px = 360°), y is the angle from the
// north pole (H px = 180°), so 1 px is the same angle both ways and the sphere's radius is
// H / π px. Each item is treated as a flat sticker laid on the sphere at its centre: a point
// `d` px from the centre in direction `a` on the sticker lands `d` px (along the surface) from
// the centre in direction `a` on the sphere (an azimuthal-equidistant projection). Round stays
// round and text keeps its proportions at any latitude, right up to the poles.
//
// Text is laid on a band instead (frameAt's `band` option): its baseline runs along the great
// circle through the centre in the text's direction, and each point sits its `ly` px straight off
// that line (a transverse equidistant, or Cassini, mapping). The top and bottom edges then stay a
// constant distance from the baseline, like lettering on a ribbon wrapped round the sphere. With
// the sticker mapping a long line pinches towards its ends: lines parallel to the baseline become
// great circles that all head for the point opposite the centre, so the text gets thinner the
// further it reaches (about 0.64x at a quarter of the way round, nothing at halfway).
//
// Local item coordinates here are tangent-plane px with the item's rotation applied (unrotated
// in the sense of the canvas axes): +x east, +y south (down the canvas).

const EPS = 1e-6;

/**
 * Tangent frame at an item centre: unit vectors to the centre (c), east (e) and north (n).
 * With `band` set to the item's rotation (degrees clockwise) the item is laid as a band along
 * its own x axis (for text) instead of as a flat sticker; t is then the baseline direction and
 * s the direction straight down off it, both on the surface at the centre.
 *
 * `bend` (degrees, band only) hinges the band about its baseline's tangent at the centre: the
 * centre stays put and keeps its direction while both ends swing up (+) or down (−) off the item's
 * own x axis. At 0 the baseline is a great circle; otherwise it is the smaller circle where the
 * hinged plane cuts the sphere (at the right bend it follows a line of latitude).
 */
export function frameAt(W, H, x0, y0, { band = null, bend = 0 } = {}) {
  const lon = (x0 / W) * 2 * Math.PI;
  const col = Math.min(Math.max((y0 / H) * Math.PI, EPS), Math.PI - EPS); // keep a frame at the poles
  const sl = Math.sin(lon), cl = Math.cos(lon), st = Math.sin(col), ct = Math.cos(col);
  const f = {
    W, H, x0, lon, col, R: H / Math.PI,
    c: [st * cl, st * sl, ct],
    e: [-sl, cl, 0],
    n: [-ct * cl, -ct * sl, st],
    band: band != null,
  };
  if (f.band) {
    const a = (band * Math.PI) / 180;
    f.ca = Math.cos(a); f.sa = Math.sin(a);
    // Local +x (cos a, sin a) and +y (-sin a, cos a) as surface directions (plane y is south).
    f.t = [0, 1, 2].map((i) => f.ca * f.e[i] - f.sa * f.n[i]);
    f.s = [0, 1, 2].map((i) => -f.sa * f.e[i] - f.ca * f.n[i]);
    // The baseline circle: pole m (its plane's normal), angular radius θ0 around it, and the unit
    // vector u from its middle to the item centre. Bending ends up tilts m towards the centre.
    const b = (-Math.min(Math.max(bend || 0, -85), 85) * Math.PI) / 180;
    const sb = Math.sin(b), cb = Math.cos(b);
    f.m = [0, 1, 2].map((i) => cb * f.s[i] + sb * f.c[i]);
    f.u = [0, 1, 2].map((i) => (f.c[i] - sb * f.m[i]) / cb);
    f.rho = cb; f.theta0 = Math.PI / 2 - b;
  }
  return f;
}

/** Tangent-plane offset (px) → unit vector on the sphere. */
function planeToPoint(f, lx, ly) {
  if (f.band) {
    // Along the baseline circle by bx, then straight off it (towards or away from its pole) by by.
    const bx = lx * f.ca + ly * f.sa, by = -lx * f.sa + ly * f.ca;
    const phi = bx / (f.R * f.rho), th = f.theta0 - by / f.R;
    const cp = Math.cos(phi), sp = Math.sin(phi), ct = Math.cos(th), st = Math.sin(th);
    return [0, 1, 2].map((i) => ct * f.m[i] + st * (cp * f.u[i] + sp * f.t[i]));
  }
  const d = Math.hypot(lx, ly);
  if (d <= EPS) return f.c;
  const ang = d / f.R, s = Math.sin(ang) / d, k = Math.cos(ang);
  // Direction on the surface: east * lx + north * (-ly).
  return [0, 1, 2].map((i) => k * f.c[i] + s * (lx * f.e[i] - ly * f.n[i]));
}

/** Tangent-plane offset (px, unrotated) → canvas point. x is unwrapped to lie near `nearX` (default the centre). */
export function planeToCanvas(f, lx, ly, nearX = f.x0) {
  const p = planeToPoint(f, lx, ly);
  const col = Math.acos(Math.min(Math.max(p[2], -1), 1));
  let x = (Math.atan2(p[1], p[0]) / (2 * Math.PI)) * f.W;
  x += Math.round((nearX - x) / f.W) * f.W;
  return [x, (col / Math.PI) * f.H];
}

/** Canvas point → tangent-plane offset (px, unrotated). */
export function canvasToPlane(f, px, py) {
  const lon = (px / f.W) * 2 * Math.PI, col = (py / f.H) * Math.PI;
  const st = Math.sin(col);
  const p = [st * Math.cos(lon), st * Math.sin(lon), Math.cos(col)];
  const out = [0, 0];
  planeOf(f, p[0], p[1], p[2], out);
  return out;
}

/** Unit vector on the sphere → tangent-plane offset (px), written into `out`. */
function planeOf(f, px, py, pz, out) {
  const { c, e, n, R } = f;
  if (f.band) {
    const { t, m, u } = f;
    const cm = px * m[0] + py * m[1] + pz * m[2];
    const by = R * (f.theta0 - Math.acos(cm > 1 ? 1 : cm < -1 ? -1 : cm));
    const bx = R * f.rho * Math.atan2(px * t[0] + py * t[1] + pz * t[2], px * u[0] + py * u[1] + pz * u[2]);
    out[0] = bx * f.ca - by * f.sa;
    out[1] = bx * f.sa + by * f.ca;
    return;
  }
  const cosA = Math.min(Math.max(px * c[0] + py * c[1] + pz * c[2], -1), 1);
  const ang = Math.acos(cosA);
  const sinA = Math.sin(ang);
  const k = sinA > EPS ? (R * ang) / sinA : R;
  out[0] = k * (px * e[0] + py * e[1]);
  out[1] = -k * (px * n[0] + py * n[1] + pz * n[2]);
}

/**
 * Canvas rectangle that covers everything within `radius` px of the centre (a spherical cap).
 * Returns { x, y, w, h } in canvas px; x may be negative or w may reach W when the cap wraps.
 */
export function capBounds(f, radius) {
  const r = radius / f.R;
  const top = f.col - r, bottom = f.col + r;
  const y = Math.max(0, Math.floor((top / Math.PI) * f.H));
  const y1 = Math.min(f.H, Math.ceil((bottom / Math.PI) * f.H));
  if (top <= 0 || bottom >= Math.PI || r >= Math.PI / 2) return { x: 0, y, w: f.W, h: y1 - y, full: true };
  const dLon = Math.asin(Math.min(Math.sin(r) / Math.sin(f.col), 1));
  const half = (dLon / (2 * Math.PI)) * f.W;
  const x = Math.floor(f.x0 - half) - 1;
  return { x, y, w: Math.min(f.W, Math.ceil(f.x0 + half) + 1 - x), h: y1 - y, full: false };
}

/** Canvas rectangle around a rotated hw x hh box laid on the sphere (tighter than capBounds for long text). */
export function itemBounds(f, hw, hh, rotDeg) {
  const a = (rotDeg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const inside = (dx, dy) => Math.abs(dx * ca + dy * sa) <= hw && Math.abs(-dx * sa + dy * ca) <= hh;
  // An item over a pole touches every longitude, so fall back to the full-width cap.
  const north = canvasToPlane(f, f.x0, 0), south = canvasToPlane(f, f.x0, f.H);
  if (inside(...north) || inside(...south)) return capBounds(f, Math.hypot(hw, hh));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, prev = f.x0;
  // Sample each edge every ~16 px so long curved edges don't bulge past the box.
  const N = Math.max(24, Math.ceil((2 * Math.max(hw, hh)) / 16)), corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  for (let k = 0; k < 4; k++) {
    const [ax, ay] = corners[k], [bx, by] = corners[(k + 1) % 4];
    for (let i = 0; i < N; i++) {
      const lx = ax + ((bx - ax) * i) / N, ly = ay + ((by - ay) * i) / N;
      const [x, y] = planeToCanvas(f, lx * ca - ly * sa, lx * sa + ly * ca, prev);
      prev = x;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  const x = Math.floor(x0) - 2, y = Math.max(0, Math.floor(y0) - 2);
  return { x, y, w: Math.min(f.W, Math.ceil(x1) + 2 - x), h: Math.min(f.H, Math.ceil(y1) + 2) - y, full: false };
}

/**
 * Warp a flat raster onto the canvas.
 * @param f       frameAt() of the item centre
 * @param src     ImageData of the flat item, centred on the item centre (1 px = 1 canvas px)
 * @param rotDeg  item rotation, degrees clockwise
 * @returns { image: ImageData, x, y } — draw `image` at (x, y), and at x ± W to wrap the seam
 */
export function warpRaster(f, src, rotDeg) {
  const sw = src.width, sh = src.height, sd = src.data;
  const hw = sw / 2, hh = sh / 2;
  const b = itemBounds(f, hw + 1, hh + 1, rotDeg);
  const out = new ImageData(Math.max(b.w, 1), Math.max(b.h, 1));
  const od = out.data;
  const a = (-rotDeg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const cosLon = new Float64Array(b.w), sinLon = new Float64Array(b.w);
  for (let i = 0; i < b.w; i++) {
    const lon = ((b.x + i + 0.5) / f.W) * 2 * Math.PI;
    cosLon[i] = Math.cos(lon); sinLon[i] = Math.sin(lon);
  }
  // Exact tangent-plane offset of output pixel (i, j). It changes smoothly across the canvas (even
  // over a pole), so it is computed on a coarse grid and interpolated in between.
  const exact = (i, j, outXY) => {
    const col = ((b.y + j + 0.5) / f.H) * Math.PI;
    const st = Math.sin(col);
    planeOf(f, st * cosLon[i], st * sinLon[i], Math.cos(col), outXY);
  };
  const STEP = 4;
  const gw = Math.ceil((b.w - 1) / STEP) + 1, gh = Math.ceil((b.h - 1) / STEP) + 1;
  const gx = new Float64Array(gw * gh), gy = new Float64Array(gw * gh), tmp = [0, 0];
  for (let q = 0; q < gh; q++) {
    for (let p = 0; p < gw; p++) {
      exact(Math.min(p * STEP, b.w - 1), Math.min(q * STEP, b.h - 1), tmp);
      gx[q * gw + p] = tmp[0]; gy[q * gw + p] = tmp[1];
    }
  }
  // The offset jumps where it wraps round the back of the sphere (opposite the centre). Grid cells
  // across that jump would interpolate nonsense, so their pixels are computed exactly instead.
  const jumpy = new Uint8Array(gw * gh);
  for (let q = 0; q + 1 < gh; q++) {
    for (let p = 0; p + 1 < gw; p++) {
      const k = [q * gw + p, q * gw + p + 1, (q + 1) * gw + p, (q + 1) * gw + p + 1];
      let jump = 0;
      for (const m of k) for (const o of k) jump = Math.max(jump, Math.abs(gx[m] - gx[o]) + Math.abs(gy[m] - gy[o]));
      if (jump > STEP * 8) jumpy[q * gw + p] = 1;
    }
  }
  for (let j = 0; j < b.h; j++) {
    const q0 = Math.min(Math.floor(j / STEP), gh - 2 < 0 ? 0 : gh - 2), q1 = Math.min(q0 + 1, gh - 1);
    const jy0 = q0 * STEP, jy1 = Math.min(q1 * STEP, b.h - 1);
    const tv = jy1 > jy0 ? (j - jy0) / (jy1 - jy0) : 0;
    for (let i = 0; i < b.w; i++) {
      const p0 = Math.min(Math.floor(i / STEP), gw - 2 < 0 ? 0 : gw - 2), p1 = Math.min(p0 + 1, gw - 1);
      const ix0 = p0 * STEP, ix1 = Math.min(p1 * STEP, b.w - 1);
      const tu = ix1 > ix0 ? (i - ix0) / (ix1 - ix0) : 0;
      const a00 = q0 * gw + p0, a01 = q0 * gw + p1, a10 = q1 * gw + p0, a11 = q1 * gw + p1;
      let dx, dy;
      if (jumpy[a00]) { exact(i, j, tmp); dx = tmp[0]; dy = tmp[1]; }
      else {
        dx = (gx[a00] * (1 - tu) + gx[a01] * tu) * (1 - tv) + (gx[a10] * (1 - tu) + gx[a11] * tu) * tv;
        dy = (gy[a00] * (1 - tu) + gy[a01] * tu) * (1 - tv) + (gy[a10] * (1 - tu) + gy[a11] * tu) * tv;
      }
      // Undo the rotation, then sample the flat item (bilinear, premultiplied).
      const u = dx * ca - dy * sa + hw - 0.5, v = dx * sa + dy * ca + hh - 0.5;
      if (u <= -1 || v <= -1 || u >= sw || v >= sh) continue;
      const u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0;
      let r = 0, g = 0, bl = 0, al = 0;
      for (let q = 0; q < 4; q++) {
        const uu = u0 + (q & 1), vv = v0 + (q >> 1);
        if (uu < 0 || vv < 0 || uu >= sw || vv >= sh) continue;
        const wgt = ((q & 1) ? fu : 1 - fu) * ((q >> 1) ? fv : 1 - fv);
        const o = (vv * sw + uu) * 4, aw = sd[o + 3] * wgt;
        r += sd[o] * aw; g += sd[o + 1] * aw; bl += sd[o + 2] * aw; al += aw;
      }
      if (al <= 0) continue;
      const o = (j * b.w + i) * 4;
      od[o] = r / al; od[o + 1] = g / al; od[o + 2] = bl / al; od[o + 3] = al;
    }
  }
  return { image: out, x: b.x, y: b.y };
}
