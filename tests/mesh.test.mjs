// Checks that the exported shell is a closed, consistently oriented (watertight) mesh.
// Run with: node tests/mesh.test.mjs
import { buildShellMesh, meshToBinarySTL } from '../js/mesh.js';

function check(label, params, sample) {
  const m = buildShellMesh(params, sample);
  const I = m.indices, P = m.positions;
  const edges = new Map();
  let vol = 0;
  for (let t = 0; t < I.length; t += 3) {
    const tri = [I[t], I[t + 1], I[t + 2]];
    for (let k = 0; k < 3; k++) {
      const key = `${tri[k]},${tri[(k + 1) % 3]}`;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
    const [a, b, c] = tri.map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
    vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  let bad = 0;
  for (const [k, n] of edges) {
    const [x, y] = k.split(',');
    if (n !== 1 || edges.get(`${y},${x}`) !== 1) bad++;
  }
  const stl = meshToBinarySTL(m);
  const ok = bad === 0 && vol > 0 && stl.byteLength === 84 + 50 * m.triangleCount;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${m.triangleCount} triangles, ${bad} bad edges, volume ${vol.toFixed(0)} mm³`);
  return ok;
}

const base = { diameter: 80, tMin: 0.8, tMax: 3, topOpening: 0, bottomOpening: 40, collar: 3, gamma: 1, reliefSide: 'inside', resolution: 1 };
const pattern = (u, v) => 0.5 + 0.5 * Math.sin(u * 40) * Math.cos(v * 30);
const results = [
  check('bottom opening, relief inside', base, pattern),
  check('top + bottom openings', { ...base, topOpening: 20 }, pattern),
  check('closed sphere', { ...base, bottomOpening: 0 }, pattern),
  check('relief outside', { ...base, reliefSide: 'outside', topOpening: 10 }, pattern),
  check('all black', base, () => 0),
  check('all white', base, () => 1),
];
if (!results.every(Boolean)) process.exit(1);
