// Checks that the exported shell is a closed, consistently oriented (watertight) mesh.
// Run with: node tests/mesh.test.mjs
import { buildModelMesh, meshToBinarySTL, deriveGeometry, rangeAt } from '../js/mesh.js';
import { buildThicknessTest, buildGammaTest, gammaTestFn, testParams, testProblem, GAMMA_TEST_SMALL } from '../js/testmodels.js';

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
// Compact gamma test for small spheres: closed, and its bars, strips and labels clear the solid collar.
{
  const p = { ...base, diameter: 40, tMin: 0.5, tMax: 4, topBright: 1.6, bottomDark: 1.5, reliefSide: 'internal', testHole: 12, resolution: 0.35 };
  results.push(check('gamma test, 40 mm, internal relief', p, null, { built: buildGammaTest(p, buildModelMesh, deriveGeometry, rangeAt) }));
  const g = deriveGeometry(testParams(p, p.tMin, p.tMax)), s = GAMMA_TEST_SMALL, deg = 180 / Math.PI;
  const low = 90 - g.collarBottom * deg;
  const bars = -s.barLat - (s.border / g.R) * deg, strips = s.stripLats[2] - ((s.stripH / 2 + s.border + s.spur) / g.R) * deg;
  const ok = bars > low && strips > low && !testProblem(p, 'gamma') && !!testProblem({ ...p, diameter: 39 }, 'gamma');
  console.log(`${ok ? 'PASS' : 'FAIL'} compact gamma test clears the collar (${low.toFixed(1)}°; bars ${bars.toFixed(1)}°, strips ${strips.toFixed(1)}°)`);
  results.push(ok);
}
// Internal relief: closed, smooth on both sides, walls never under min thickness, and the same
// amount of plastic as Dynamic relief with twice the min thickness.
{
  const p = { ...base, tMin: 0.5, tMax: 4, topBright: 1.6, bottomDark: 1.5, reliefSide: 'internal', resolution: 0.7 };
  const orn = { ...ornament, ...p, model: 'stringlight', diameter: 80, opening: 20 };
  results.push(
    check('internal relief, tealight', p, pattern),
    check('internal relief, tealight, top opening', { ...p, topOpening: 20 }, pattern),
    check('internal relief, closed sphere, all black', { ...p, tealightDiameter: 0, tealightClearance: 0 }, () => 0),
    check('internal relief, all white', p, () => 1),
    check('internal relief, string light, print orientation', orn, pattern, { forPrint: true }),
    check('internal relief, gamma test', p, null, { built: buildGammaTest({ ...p, testHole: 12 }, buildModelMesh, deriveGeometry, rangeAt) }),
    check('thickness test ignores internal relief', p, null, { built: buildThicknessTest({ ...p, testHole: 12 }, buildModelMesh, deriveGeometry) }),
  );
  const volume = (q) => {
    const { positions: P, indices: I } = buildModelMesh(q, pattern);
    let v = 0;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
      v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
    }
    return v;
  };
  // Near the collars: the inner skin steps inward there, and the gap must stay a full wall clear of it.
  let stepOk = true;
  for (const q of [p, { ...p, topOpening: 20 }, orn]) {
    const g = deriveGeometry(q), P = buildModelMesh(q, () => 1).positions, skin = [], gap = [];
    for (let i = 0; i < P.length; i += 3) {
      const r = Math.hypot(P[i], P[i + 1], P[i + 2]), theta = Math.acos(P[i + 1] / r);
      if (theta < g.theta0 + 1e-4 || theta > g.theta1 - 1e-4 || r > g.R - 0.4 || P[i + 2] > 0 || Math.abs(P[i]) > 0.01) continue; // the column at u = 0
      const collar = theta <= g.collarTop || theta >= g.collarBottom;
      const inner = g.R - (collar ? g.tMax : rangeAt(g, theta).tMax);
      (Math.abs(r - inner) < 2e-3 ? skin : gap).push([theta, r]);
    }
    if (g.theta0 > 0) skin.push([g.theta0, g.Ri]);
    skin.sort((x, y) => x[0] - y[0]);
    const own = gap.filter(([, r]) => r > g.R - rangeAt(g, Math.PI / 2).tMax * 1.3 - 1); // not the neck and hooks
    if (own.length < 50 || skin.length < 50) stepOk = false;
    for (const [theta, r] of own) {
      const k = skin.findIndex(([x]) => x >= theta);
      if (k < 1) continue;
      const [x0, r0] = skin[k - 1], [x1, r1] = skin[k];
      if (r - (r0 + ((r1 - r0) * (theta - x0)) / (x1 - x0 || 1)) < 0.5 - 5e-3) stepOk = false;
    }
  }
  console.log(`${stepOk ? 'PASS' : 'FAIL'} internal relief: the gap keeps a full wall from the inner skin next to collars`);
  results.push(stepOk);
  const a = volume(p), b = volume({ ...p, reliefSide: 'dynamic', tMin: 1 });
  const g = deriveGeometry(p), P = buildModelMesh(p, pattern).positions;
  let wallOk = true;
  for (let i = 0; i < P.length; i += 3) {
    const r = Math.hypot(P[i], P[i + 1], P[i + 2]), theta = Math.acos(P[i + 1] / r);
    if (theta >= g.collarBottom - 1e-3) continue;
    const inner = g.R - rangeAt(g, theta).tMax;
    const onSkin = Math.abs(r - g.R) < 1e-3 || Math.abs(r - inner) < 1e-3;
    if (!onSkin && (r > g.R - 0.5 + 1e-3 || r < inner + 0.5 - 1e-3)) wallOk = false;
  }
  const ok = Math.abs(a / b - 1) < 0.02 && wallOk && rangeAt(g, Math.PI).tMin === 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} internal relief: smooth walls of min thickness, volume ${a.toFixed(0)} vs ${b.toFixed(0)} mm³`);
  results.push(ok);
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

// ---- auto contrast
{
  const { contrastLevels, thicknessAt } = await import('../js/mesh.js');
  const W = 256, H = 128;
  const img = (fn) => {
    const a = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = fn(x, y), j = (y * W + x) * 4;
      a[j] = a[j + 1] = a[j + 2] = v; a[j + 3] = 255;
    }
    return a;
  };
  const g = deriveGeometry({ model: 'tealight', diameter: 80, tMin: 0.5, tMax: 4, collar: 3, tealightDiameter: 12, tealightClearance: 0, gamma: 1 });
  // Mid-grey ramp 64..191 across x: levels land near the ends of the ramp.
  const ramp = contrastLevels(img((x) => 64 + Math.floor((x / W) * 128)), W, H, g, 0.005);
  const ok1 = Math.abs(ramp.lo - 64 / 255) < 0.01 && Math.abs(ramp.hi - 192 / 255) < 0.01;
  console.log(`${ok1 ? 'PASS' : 'FAIL'} contrast levels of a 64..191 ramp: ${ramp.lo.toFixed(3)}..${ramp.hi.toFixed(3)}`);
  // A few black specks under the clip don't move lo.
  const specks = contrastLevels(img((x, y) => (x === 5 && y === 60 ? 0 : 64 + Math.floor((x / W) * 128))), W, H, g, 0.005);
  const ok2 = Math.abs(specks.lo - ramp.lo) < 0.005;
  console.log(`${ok2 ? 'PASS' : 'FAIL'} specks under the clip are ignored`);
  // Flat image: no stretch.
  const flat = contrastLevels(img(() => 128), W, H, g, 0.005);
  const ok3 = flat.lo === 0 && flat.hi === 1;
  console.log(`${ok3 ? 'PASS' : 'FAIL'} flat image keeps 0..1`);
  // Black only in the collar/hole rows (bottom of the image) doesn't count.
  const holeRows = contrastLevels(img((x, y) => (y >= H - 2 ? 0 : 64 + Math.floor((x / W) * 128))), W, H, g, 0.005);
  const ok4 = Math.abs(holeRows.lo - ramp.lo) < 0.005;
  console.log(`${ok4 ? 'PASS' : 'FAIL'} rows outside the printed band are ignored`);
  // Thickness: the stretched ends reach min and max; off = unchanged.
  const gOn = deriveGeometry({ ...g, model: 'tealight', diameter: 80, tMin: 0.5, tMax: 4, collar: 3, tealightDiameter: 12, tealightClearance: 0, gamma: 1, topBright: 1, bottomDark: 1, autoContrast: 'on', levels: ramp });
  const gOff = deriveGeometry({ model: 'tealight', diameter: 80, tMin: 0.5, tMax: 4, collar: 3, tealightDiameter: 12, tealightClearance: 0, gamma: 1, topBright: 1, bottomDark: 1, autoContrast: 'off', levels: ramp });
  const eq = Math.PI / 2;
  const ok5 = Math.abs(thicknessAt(gOn, ramp.lo, eq) - 4) < 1e-9 && Math.abs(thicknessAt(gOn, ramp.hi, eq) - 0.5) < 1e-9
    && Math.abs(thicknessAt(gOff, 0.25, eq) - (4 - 0.25 * 3.5)) < 1e-9;
  console.log(`${ok5 ? 'PASS' : 'FAIL'} auto contrast maps lo/hi to max/min thickness, off is unchanged`);
  if (!(ok1 && ok2 && ok3 && ok4 && ok5)) process.exitCode = 1;
}

// ---- per-layer levels
{
  const { autoLevels, levelValue, levelsFor, setAutoLevels, applyLevels, NO_LEVELS } = await import('../js/levels.js');
  const hist = new Uint32Array(256);
  for (let v = 40; v <= 200; v++) hist[v] = 100;
  hist[0] = 10; // specks under the 0.5% clip
  const a = autoLevels(hist, 0.005);
  const ok1 = a.lo === 40 / 255 && a.hi === 200 / 255 && a.mid === 0.5;
  console.log(`${ok1 ? 'PASS' : 'FAIL'} auto levels of a 40..200 histogram: ${Math.round(a.lo * 255)}..${Math.round(a.hi * 255)}`);
  const l = { lo: 0.2, hi: 0.8, mid: 0.75 };
  const ok2 = levelValue(0.2, l) === 0 && levelValue(0.8, l) === 1 && Math.abs(levelValue(0.2 + 0.75 * 0.6, l) - 0.5) < 1e-9 && levelValue(0.5, l) < 0.5;
  console.log(`${ok2 ? 'PASS' : 'FAIL'} levels map black/white points to 0/1 and the midtone marker to 0.5`);
  setAutoLevels(false, 0.005);
  const off = levelsFor(undefined, () => hist);
  setAutoLevels(true, 0.005);
  const on = levelsFor(undefined, () => hist), own = levelsFor({ lo: 0.1, hi: 0.9 }, () => hist);
  const ok3 = off === NO_LEVELS && on.lo === a.lo && own.lo === 0.1 && own.mid === 0.5;
  console.log(`${ok3 ? 'PASS' : 'FAIL'} layers follow Auto contrast unless they have their own levels`);
  const px = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 51, 102, 204, 255]);
  applyLevels(px, { lo: 0.2, hi: 0.8, mid: 0.5 });
  const ok4 = px[0] === 0 && px[4] === 255 && px[8] === 0 && px[9] === 85 && px[10] === 255;
  console.log(`${ok4 ? 'PASS' : 'FAIL'} applyLevels stretches each channel alike`);
  if (!(ok1 && ok2 && ok3 && ok4)) process.exitCode = 1;
}
