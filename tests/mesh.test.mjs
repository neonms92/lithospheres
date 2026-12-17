// Checks that the exported shell is a closed, consistently oriented (watertight) mesh.
// Run with: node tests/mesh.test.mjs
import { buildModelMesh, meshToBinarySTL, deriveGeometry } from '../js/mesh.js';
import { buildThicknessTest } from '../js/testmodels.js';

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
if (!results.every(Boolean)) process.exit(1);
