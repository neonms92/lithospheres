// Checks the sphere warp used by "Keep shapes round-ish on sphere".
// Run with: node tests/spherewarp.test.mjs
import { frameAt, planeToCanvas, canvasToPlane, capBounds, itemBounds, warpRaster } from '../js/spherewarp.js';

const W = 2048, H = 1024, R = H / Math.PI;
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL', msg); } };

// Great-circle distance in canvas px between two canvas points.
function surfaceDist([x1, y1], [x2, y2]) {
  const v = (x, y) => { const lo = (x / W) * 2 * Math.PI, co = (y / H) * Math.PI; return [Math.sin(co) * Math.cos(lo), Math.sin(co) * Math.sin(lo), Math.cos(co)]; };
  const a = v(x1, y1), b = v(x2, y2);
  return Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * R;
}

for (const [x0, y0] of [[1024, 512], [300, 200], [1900, 80], [10, 950], [700, 0], [1024, 1024]]) {
  const f = frameAt(W, H, x0, y0);
  for (const [lx, ly] of [[0, 0], [100, 0], [0, -150], [-80, 60], [250, 250]]) {
    const p = planeToCanvas(f, lx, ly);
    const [bx, by] = canvasToPlane(f, ...p);
    ok(Math.hypot(bx - lx, by - ly) < 1e-6, `round trip at ${x0},${y0}: ${lx},${ly} -> ${bx},${by}`);
    // A circle of radius d on the item lands exactly d px (along the surface) from its centre.
    ok(Math.abs(surfaceDist(p, planeToCanvas(f, 0, 0)) - Math.hypot(lx, ly)) < 1e-6, `distance at ${x0},${y0}`);
    const b = capBounds(f, Math.hypot(lx, ly) + 1);
    const inX = b.full || (p[0] >= b.x && p[0] <= b.x + b.w);
    ok(inX && p[1] >= b.y - 1 && p[1] <= b.y + b.h + 1, `bounds at ${x0},${y0} contain ${p}`);
  }
}
// Every point of a rotated box lands inside its bounds (also near the poles and across the seam).
for (const [x0, y0, hw, hh, rot] of [[1024, 300, 290, 70, 20], [5, 200, 200, 50, -40], [1500, 90, 150, 150, 10], [800, 60, 120, 40, 0]]) {
  const f = frameAt(W, H, x0, y0), b = itemBounds(f, hw, hh, rot);
  const a = (rot * Math.PI) / 180;
  for (let k = 0; k < 400; k++) {
    const lx = (Math.random() * 2 - 1) * hw, ly = (Math.random() * 2 - 1) * hh;
    const [x, y] = planeToCanvas(f, lx * Math.cos(a) - ly * Math.sin(a), lx * Math.sin(a) + ly * Math.cos(a));
    const inX = b.full || [0, -W, W].some((s) => x + s >= b.x && x + s <= b.x + b.w);
    if (!(inX && y >= b.y && y <= b.y + b.h)) { ok(false, `itemBounds ${x0},${y0}: ${x},${y} outside ${JSON.stringify(b)}`); break; }
  }
}

// "Up" on an item points to the north pole; at the equator the warp matches the canvas 1:1.
const eq = frameAt(W, H, 1024, 512);
const up = planeToCanvas(eq, 0, -10), right = planeToCanvas(eq, 10, 0);
ok(Math.abs(up[0] - 1024) < 1e-9 && Math.abs(up[1] - 502) < 1e-9, `up at equator ${up}`);
ok(Math.abs(right[0] - 1034) < 1e-3 && Math.abs(right[1] - 512) < 1e-9, `right at equator ${right}`);

// Text lies on a band: its baseline follows a great circle and every point sits |ly| px off it,
// so long lines keep their height all the way to the ends instead of pinching.
for (const [x0, y0, rot] of [[1099, 401, 0], [300, 150, 25], [1800, 900, -70], [1024, 30, 0]]) {
  const f = frameAt(W, H, x0, y0, { band: rot });
  const a = (rot * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const at = (lx, ly) => planeToCanvas(f, lx * ca - ly * sa, lx * sa + ly * ca);
  for (const lx of [0, 150, -400, 700, -950]) {
    for (const ly of [0, -60, 90]) {
      const p = at(lx, ly);
      const [bx, by] = canvasToPlane(f, ...p);
      const ex = lx * ca - ly * sa, ey = lx * sa + ly * ca;
      ok(Math.hypot(bx - ex, by - ey) < 1e-6, `band round trip at ${x0},${y0},${rot}: ${lx},${ly}`);
    }
    // The baseline keeps its length, and top-to-bottom height stays the same along the line.
    ok(Math.abs(surfaceDist(at(0, 0), at(lx, 0)) - Math.min(Math.abs(lx), Math.PI * R)) < 1e-6, `band baseline length ${lx}`);
    ok(Math.abs(surfaceDist(at(lx, -60), at(lx, 90)) - 150) < 1e-6, `band height at ${lx} (${x0},${y0},${rot})`);
  }
}

// Bend hinges the band about its baseline's tangent at the centre: centre and direction stay,
// the ends swing up (+) or down (−), height stays constant and the baseline keeps its length.
for (const [x0, y0, rot, bend] of [[1099, 401, 0, 30], [600, 700, 20, -45], [1500, 300, -60, 70]]) {
  const f = frameAt(W, H, x0, y0, { band: rot, bend }), g = frameAt(W, H, x0, y0, { band: rot });
  const a = (rot * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const at = (fr, lx, ly) => planeToCanvas(fr, lx * ca - ly * sa, lx * sa + ly * ca);
  ok(surfaceDist(at(f, 0, 0), [x0, y0]) < 1e-6, `bend keeps the centre (${bend})`);
  ok(surfaceDist(at(f, 1, 0), at(g, 1, 0)) < 0.01, `bend keeps the direction at the centre (${bend})`);
  // (The bent baseline is a smaller circle, so keep within half of it: text longer than that overlaps.)
  const half = Math.PI * R * Math.cos((bend * Math.PI) / 180);
  for (const lx of [200, -500, 800].map((v) => Math.sign(v) * Math.min(Math.abs(v), half * 0.95))) {
    for (const ly of [0, -40, 70]) {
      const [bx, by] = canvasToPlane(f, ...at(f, lx, ly));
      ok(Math.hypot(bx - (lx * ca - ly * sa), by - (lx * sa + ly * ca)) < 1e-6, `bend round trip ${bend}: ${lx},${ly}`);
    }
    ok(Math.abs(surfaceDist(at(f, lx, -40), at(f, lx, 70)) - 110) < 1e-6, `bend height at ${lx} (${bend})`);
    // Baseline length: sum of short steps along it.
    let len = 0;
    for (let k = 0; k < 200; k++) len += surfaceDist(at(f, (lx * k) / 200, 0), at(f, (lx * (k + 1)) / 200, 0));
    ok(Math.abs(len - Math.abs(lx)) < 0.05, `bend baseline length ${lx} (${bend}): ${len}`);
    // The end sits off the straight band towards local "up" (−y) for a positive bend.
    const [qx, qy] = canvasToPlane(g, ...at(f, lx, 0));
    const localY = -qx * sa + qy * ca;
    ok(Math.sign(-localY) === Math.sign(bend), `bend ${bend} moves end ${lx} the right way (${localY})`);
  }
}
// At bend = latitude, unrotated text follows its line of latitude exactly.
{
  const y0 = 401, bend = 90 - (y0 / H) * 180;
  const f = frameAt(W, H, 1099, y0, { band: 0, bend });
  for (const lx of [-900, -300, 400, 1000]) ok(Math.abs(planeToCanvas(f, lx, 0)[1] - y0) < 1e-6, `latitude bend at ${lx}: ${planeToCanvas(f, lx, 0)}`);
}

// A long warped stripe (the user's 2000 px line of text) keeps its thickness at its ends, and the
// seam behind the sphere doesn't smear stray pixels into the picture.
globalThis.ImageData ||= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
{
  const sw = 2000, sh = 60, src = new ImageData(sw, sh);
  src.data.fill(255);
  const f = frameAt(W, H, 1099, 401, { band: 0 });
  const { image, x, y } = warpRaster(f, src, 0);
  let stray = 0;
  const thick = (lx) => {
    // Count covered pixels along the canvas column through the baseline point at lx.
    const [cx] = planeToCanvas(f, lx, 0);
    let i = Math.round(cx - x); i = ((i % W) + W) % W;
    if (i >= image.width) return -1;
    let n = 0;
    for (let j = 0; j < image.height; j++) n += image.data[(j * image.width + i) * 4 + 3] > 127;
    return n;
  };
  for (let j = 0; j < image.height; j++) {
    for (let i = 0; i < image.width; i++) {
      if (image.data[(j * image.width + i) * 4 + 3] < 128) continue;
      const [bx, by] = canvasToPlane(f, x + i + 0.5, y + j + 0.5);
      if (Math.abs(bx) > sw / 2 + 2 || Math.abs(by) > sh / 2 + 2) stray++;
    }
  }
  ok(stray === 0, `warped stripe has ${stray} stray pixels`);
  const mid = thick(0), end = thick(900);
  // Vertical extent on the canvas grows a little away from the centre (the band tilts), never shrinks.
  ok(Math.abs(mid - 60) <= 2 && end >= mid - 2, `stripe thickness mid ${mid} end ${end}`);
}

console.log(fails ? `${fails} failures` : 'spherewarp ok');
process.exit(fails ? 1 : 0);
