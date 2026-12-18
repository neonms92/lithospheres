// Checks that the exported shell is a closed, consistently oriented (watertight) mesh.
// Run with: node tests/mesh.test.mjs
import { buildModelMesh, meshToBinarySTL, deriveGeometry, rangeAt } from '../js/mesh.js';
import { buildThicknessTest, buildGammaTest, gammaTestFn, testParams } from '../js/testmodels.js';

function check(label, params, sample, opts) {
  const m = opts?.built ?? buildModelMesh(params, sample, opts);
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
  // Count separate shells (connected components) so print-in-place parts are visible in the output.
  const parent = new Int32Array(P.length / 3).map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  for (let t = 0; t < I.length; t += 3) { parent[find(I[t])] = find(I[t + 1]); parent[find(I[t + 1])] = find(I[t + 2]); }
  const shells = new Set([...I].map(find)).size;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${m.triangleCount} triangles, ${shells} shell(s), ${bad} bad edges, volume ${vol.toFixed(0)} mm³`);
  return ok;
}

const base = { model: 'tealight', diameter: 80, tMin: 0.8, tMax: 3, topOpening: 0, tealightDiameter: 38, tealightClearance: 1, collar: 3, gamma: 1, reliefSide: 'inside', resolution: 1 };
const ornament = { ...base, model: 'stringlight', diameter: 70, opening: 16, overhang: 60, gap: 0.4 };
const pattern = (u, v) => 0.5 + 0.5 * Math.sin(u * 40) * Math.cos(v * 30);
const results = [
  check('bottom opening, relief inside', base, pattern),
  check('top + bottom openings', { ...base, topOpening: 20 }, pattern),
  check('tealight, zero-size hole (closed sphere)', { ...base, tealightDiameter: 0, tealightClearance: 0 }, pattern),
  check('relief outside', { ...base, reliefSide: 'outside', topOpening: 10 }, pattern),
  check('relief shared', { ...base, reliefSide: 'shared', topOpening: 10 }, pattern),
  check('tealight, dynamic relief', { ...base, reliefSide: 'dynamic' }, pattern),
  check('all black', base, () => 0),
  check('all white', base, () => 1),
  check('string light ornament', ornament, pattern),
  check('string light, print orientation', ornament, pattern, { forPrint: true }),
  check('string light, relief outside, 45° overhang', { ...ornament, reliefSide: 'outside', overhang: 45 }, pattern),
  check('string light, dynamic relief, print orientation', { ...ornament, reliefSide: 'dynamic' }, pattern, { forPrint: true }),
  check('string light, hinged hooks, 20 mm opening on 80 mm', { ...ornament, diameter: 80, opening: 20 }, pattern),
  check('string light, hinged hooks, 36 mm opening on 120 mm', { ...ornament, diameter: 120, opening: 36 }, pattern),
  check('string light, small sphere (cap follows neck)', { ...ornament, diameter: 50 }, pattern),
];
// The design's wrap seam (u = 0 / 1) must face the back of the bed (+Y in the STL) in print
// orientation, so a slicer's "back" seam lands in it. Relief on the outside, thick only at the
// seam, pulls the vertex centroid towards it.
function seamAtBack(label, params) {
  const m = buildModelMesh({ ...params, reliefSide: 'outside' }, (u) => (u < 0.08 || u > 0.92 ? 0 : 1), { forPrint: true });
  const stl = new DataView(meshToBinarySTL(m));
  let y = 0;
  const n = stl.getUint32(80, true);
  for (let t = 0; t < n; t++) for (let k = 1; k <= 3; k++) y += stl.getFloat32(84 + t * 50 + k * 12 + 4, true);
  const ok = y / (n * 3) > 0;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: wrap seam at ${ok ? 'back (+Y)' : 'front (−Y)'} in the STL`);
  return ok;
}
results.push(
  seamAtBack('tealight seam faces back', base),
  seamAtBack('string light seam faces back', ornament),
);
// Test prints: built from millimetres; closed meshes for small and large spheres.
for (const diameter of [40, 80]) {
  results.push(check(`thickness test, ${diameter} mm`, { ...base, diameter, reliefSide: 'dynamic', testHole: 12 }, null,
    { built: buildThicknessTest({ ...base, diameter, reliefSide: 'dynamic', testHole: 12, resolution: 0.5 }, buildModelMesh, deriveGeometry) }));
}
// Height compensation: min × topBright at the top, max × bottomDark at the bottom, off at 1.
{
  const comp = { ...base, tMin: 0.5, tMax: 4, topBright: 1.6, bottomDark: 1.5 };
  const g = deriveGeometry(comp), gs = deriveGeometry({ ...comp, model: 'stringlight', opening: 16, overhang: 60, gap: 0.4 });
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const off = deriveGeometry({ ...base, tMin: 0.5, tMax: 4 });
  const ok = near(rangeAt(g, 0).tMin, 0.8) && near(rangeAt(g, 0).tMax, 4) && near(rangeAt(g, Math.PI).tMin, 0.5)
    && near(rangeAt(g, Math.PI).tMax, 6) && near(rangeAt(g, Math.PI / 2).tMin, 0.65) && near(rangeAt(g, Math.PI / 2).tMax, 5)
    && near(rangeAt(gs, 0).tMax, 6) && near(rangeAt(gs, Math.PI).tMin, 0.8) // the String Light prints upside down
    && [0, 1, 2, 3].every((i) => near(rangeAt(off, i).tMin, 0.5) && near(rangeAt(off, i).tMax, 4));
  console.log(`${ok ? 'PASS' : 'FAIL'} height compensation ranges`);
  results.push(ok);
  for (const relief of ['inside', 'outside', 'shared', 'dynamic']) {
    results.push(check(`height compensation, tealight, relief ${relief}`, { ...comp, reliefSide: relief }, pattern));
  }
  results.push(check('height compensation, string light, dynamic, print orientation',
    { ...comp, ...ornament, tMin: 0.5, tMax: 4, topBright: 1.6, bottomDark: 1.5, reliefSide: 'dynamic' }, pattern, { forPrint: true }));
}
// Gamma test: closed mesh, every thickness inside the local range, the background at its midpoint.
{
  const gp = { ...base, tMin: 0.5, tMax: 4, gamma: 1, topBright: 1.6, bottomDark: 1.5, reliefSide: 'dynamic', testHole: 12 };
  results.push(check('gamma test, 80 mm', gp, null, { built: buildGammaTest({ ...gp, resolution: 0.5 }, buildModelMesh, deriveGeometry, rangeAt) }));
  const g = deriveGeometry(testParams(gp, gp.tMin, gp.tMax));
  const fn = gammaTestFn(g, rangeAt, 1);
  let inRange = true, bgOk = true;
  for (let i = 1; i < 200; i++) for (let j = 0; j < 400; j++) {
    const theta = g.theta0 + ((g.theta1 - g.theta0) * i) / 200, t = fn(j / 400, theta), r = rangeAt(g, theta);
    if (t < r.tMin - 1e-9 || t > r.tMax + 1e-9) inRange = false;
  }
  for (const theta of [0.3, Math.PI / 2 + 0.6, 2.6]) {
    const r = rangeAt(g, theta);
    if (Math.abs(fn(0.5 + 80 / 360, theta) - (r.tMin + r.tMax) / 2) > 1e-9) bgOk = false; // front, outside the strips
  }
  console.log(`${inRange && bgOk ? 'PASS' : 'FAIL'} gamma test thicknesses within range, background at the midpoint`);
  results.push(inRange && bgOk);
}
if (!results.every(Boolean)) process.exit(1);
