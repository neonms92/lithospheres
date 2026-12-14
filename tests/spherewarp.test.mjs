// Checks the sphere warp used by "Keep shapes round-ish on sphere".
// Run with: node tests/spherewarp.test.mjs
import { frameAt, planeToCanvas, canvasToPlane, capBounds, itemBounds } from '../js/spherewarp.js';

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

console.log(fails ? `${fails} failures` : 'spherewarp ok');
process.exit(fails ? 1 : 0);
