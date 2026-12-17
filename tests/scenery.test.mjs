// Starbursts and snowflakes are spread evenly over the sphere, not over the flat canvas.
import assert from 'node:assert/strict';
import { scatter } from '../js/scenery.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 2048, H = 1024;
for (const count of [5, 18, 40, 150]) {
  for (const [y0, y1] of [[H * 0.05, H * 0.95], [H * 0.04, H * 0.85]]) {
    const pts = scatter(rng(count), count, W, H, y0, y1);
    assert.equal(pts.length, count, 'exact count');
    for (const { x, y } of pts) {
      assert.ok(x >= 0 && x < W, `x in range: ${x}`);
      assert.ok(y >= y0 - 1e-6 && y <= y1 + 1e-6, `y in range: ${y}`);
    }
  }
}

// Over many seeds, the share of shapes in each canvas band matches that band's share of the
// sphere's area (the old rectangle-uniform spread put ~2x too many near the poles).
const z = (y) => Math.cos((Math.PI * y) / H);
const y0 = H * 0.05, y1 = H * 0.95, bands = 6;
const hist = new Array(bands).fill(0);
let total = 0;
for (let seed = 1; seed <= 300; seed++) {
  for (const { y } of scatter(rng(seed), 60, W, H, y0, y1)) {
    hist[Math.min(bands - 1, Math.floor(((y - y0) / (y1 - y0)) * bands))]++;
    total++;
  }
}
for (let i = 0; i < bands; i++) {
  const a = y0 + ((y1 - y0) * i) / bands, b = y0 + ((y1 - y0) * (i + 1)) / bands;
  const want = (z(a) - z(b)) / (z(y0) - z(y1));
  const got = hist[i] / total;
  assert.ok(Math.abs(got - want) < 0.02, `band ${i}: ${got.toFixed(3)} vs area ${want.toFixed(3)}`);
}
console.log('scenery tests passed');
