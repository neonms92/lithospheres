// Procedural "scenery" background layers. Every layer loops seamlessly around the sphere:
// mountain outlines repeat exactly once across the width, and shapes that cross the seam are
// drawn again on the other side.

export const LAYER_DEFS = {
  sun: { label: 'Sun', defaults: { on: false, color: '#ffffff', amount: 16, size: 110, seed: 5 } },
  stars: { label: 'Starbursts', defaults: { on: true, color: '#ffffff', amount: 40, size: 60, seed: 11 } },
  clouds: { label: 'Clouds', defaults: { on: false, color: '#ffffff', amount: 7, size: 55, seed: 17 } },
  mountains: { label: 'Mountains', defaults: { on: true, color: '#111111', amount: 9, size: 45, seed: 23 } },
  ocean: { label: 'Calm ocean', defaults: { on: false, color: '#262626', amount: 18, size: 35, seed: 29 } },
  dunes: { label: 'Sand dunes', defaults: { on: false, color: '#3c3c3c', amount: 6, size: 14, seed: 31 } },
  palms: { label: 'Palm trees', defaults: { on: false, color: '#000000', amount: 9, size: 22, seed: 43 } },
  forest: { label: 'Forest', defaults: { on: true, color: '#000000', amount: 24, size: 30, seed: 37 } },
  snow: { label: 'Snowflakes', defaults: { on: true, color: '#ffffff', amount: 18, size: 50, seed: 51 } },
};
// Back to front: sky, then the far horizon, then the ground nearest the viewer.
export const LAYER_ORDER = ['sun', 'stars', 'clouds', 'mountains', 'ocean', 'dunes', 'palms', 'forest', 'snow'];

/** Per-layer slider meaning, for the UI. */
export const LAYER_CONTROLS = {
  sun: { amount: ['Rays', 6, 36, 1], size: ['Size', 30, 250, 1] },
  clouds: { amount: ['Count', 1, 40, 1], size: ['Size', 20, 200, 1] },
  ocean: { amount: ['Ripples', 0, 60, 1], size: ['Depth %', 10, 70, 1] },
  dunes: { amount: ['Dunes', 2, 20, 1], size: ['Height %', 6, 50, 1] },
  palms: { amount: ['Trees', 1, 60, 1], size: ['Height %', 8, 60, 1] },
  stars: { amount: ['Count', 5, 150, 1], size: ['Size', 15, 200, 1] },
  mountains: { amount: ['Peaks', 3, 24, 1], size: ['Height %', 10, 80, 1] },
  forest: { amount: ['Trees', 8, 120, 1], size: ['Height %', 8, 60, 1] },
  snow: { amount: ['Count', 5, 150, 1], size: ['Size', 15, 200, 1] },
};

export function defaultLayers() {
  const out = {};
  for (const k of LAYER_ORDER) out[k] = { ...LAYER_DEFS[k].defaults };
  return out;
}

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

/** Draw `fn` at x, and again one canvas-width over if the shape (half-width `reach`) crosses the seam. */
function wrapped(ctx, W, x, reach, fn) {
  for (const s of [0, -W, W]) {
    if (x + s + reach < 0 || x + s - reach > W) continue;
    fn(x + s);
  }
}

function starburst(ctx, r) {
  // Soft core + four long rays + four short diagonal rays.
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.45);
  glow.addColorStop(0, ctx.fillStyle);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  const solid = ctx.fillStyle;
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = solid;
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0;
    const len = long ? r : r * 0.5;
    const w = long ? r * 0.09 : r * 0.06;
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.beginPath();
    ctx.moveTo(0, -w); ctx.lineTo(len, 0); ctx.lineTo(0, w); ctx.lineTo(-w * 0.2, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.beginPath(); ctx.arc(0, 0, r * 0.1, 0, Math.PI * 2); ctx.fill();
}

function snowflake(ctx, r) {
  // A contrasting outline first, so flakes show on light and dark skies alike.
  const color = ctx.strokeStyle;
  ctx.strokeStyle = isLight(color) ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.55)';
  flakeArms(ctx, r, Math.max(3.5, r * 0.2));
  ctx.strokeStyle = color;
  flakeArms(ctx, r, Math.max(1.5, r * 0.09));
  ctx.beginPath(); ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2); ctx.fill();
}

function isLight(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return true;
  const n = parseInt(m[1], 16);
  return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) > 128;
}

function flakeArms(ctx, r, width) {
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(0, -r);
    for (const [at, len] of [[0.45, 0.32], [0.72, 0.22]]) {
      ctx.moveTo(0, -r * at); ctx.lineTo(-r * len, -r * (at + len * 0.8));
      ctx.moveTo(0, -r * at); ctx.lineTo(r * len, -r * (at + len * 0.8));
    }
    ctx.stroke();
    ctx.restore();
  }
}

function sun(ctx, r, rays) {
  // A solid disc ringed by a gap, then alternating long and short pointed rays.
  const disc = r * 0.42;
  ctx.beginPath(); ctx.arc(0, 0, disc, 0, Math.PI * 2); ctx.fill();
  const n = Math.max(2, Math.round(rays));
  const inner = disc + r * 0.1;
  for (let i = 0; i < n; i++) {
    const long = i % 2 === 0 || n < 8;
    const len = long ? r : r * 0.78;
    const half = (Math.PI / n) * 0.55; // ray width at its base, as an angle
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a - half) * inner, Math.sin(a - half) * inner);
    ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.lineTo(Math.cos(a + half) * inner, Math.sin(a + half) * inner);
    ctx.closePath(); ctx.fill();
  }
}

/** A puffy cloud: overlapping round lobes over a flat base, about 3r wide and 1.2r tall. */
function cloudLobes(r, rand) {
  const lobes = [];
  const n = 5 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n; // 0..1 across the cloud
    const hump = Math.sin(t * Math.PI); // taller in the middle
    const rad = r * (0.3 + 0.32 * hump) * (0.85 + 0.3 * rand());
    lobes.push([(t - 0.5) * r * 2.3, r * 0.25 - rad, rad]);
  }
  return lobes;
}

function cloud(ctx, r, lobes) {
  const color = ctx.fillStyle;
  const x0 = lobes[0][0] - lobes[0][2] * 0.6, x1 = lobes[lobes.length - 1][0] + lobes[lobes.length - 1][2] * 0.6;
  const shape = (grow) => {
    ctx.beginPath();
    for (const [x, y, rad] of lobes) { ctx.moveTo(x + rad + grow, y); ctx.arc(x, y, rad + grow, 0, Math.PI * 2); }
    ctx.fill();
    // Flat base with rounded ends.
    const bh = r * 0.3;
    ctx.beginPath();
    ctx.roundRect(x0 - grow, r * 0.25 - bh - grow, x1 - x0 + 2 * grow, bh + 2 * grow, bh / 2 + grow);
    ctx.fill();
  };
  // A contrasting rim first (like snowflakes), so clouds show on light and dark skies alike.
  ctx.fillStyle = isLight(color) ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)';
  shape(Math.max(2.5, r * 0.05));
  ctx.fillStyle = color;
  shape(0);
}

/** A palm silhouette standing at (0, 0), h tall: a tapering, curving trunk and drooping fronds. */
function palm(ctx, h, lean, rand) {
  // Trunk: a quadratic curve from the base to the crown, drawn as a tapering band.
  const top = [lean * h * 0.32, -h];
  const ctl = [lean * h * 0.02, -h * 0.55];
  const at = (t) => [
    (1 - t) * (1 - t) * 0 + 2 * (1 - t) * t * ctl[0] + t * t * top[0],
    (1 - t) * (1 - t) * 0 + 2 * (1 - t) * t * ctl[1] + t * t * top[1],
  ];
  const left = [], right = [];
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const [x, y] = at(t);
    const w = h * (0.045 - 0.022 * t);
    left.push([x - w, y]); right.push([x + w, y]);
  }
  ctx.beginPath();
  ctx.moveTo(...left[0]);
  for (const p of left) ctx.lineTo(...p);
  for (const p of right.reverse()) ctx.lineTo(...p);
  ctx.closePath(); ctx.fill();
  // Fronds: arching leaves fanning out from the crown (some up, most sideways), drooping at the
  // tips, with a saw-toothed lower edge for the leaflets.
  const [cx, cy] = top;
  const angles = [-110, -80, -50, -22, 22, 50, 80, 110, -6 + 12 * rand()];
  for (const deg of angles) {
    const a = ((deg + 10 * (rand() - 0.5)) * Math.PI) / 180;
    const side = Math.sign(Math.sin(a)) || 1;
    const L = h * (0.55 + 0.12 * rand()) * (Math.abs(deg) < 30 ? 0.6 : 1);
    const p1 = [cx + Math.sin(a) * L * 0.5, cy - Math.cos(a) * L * 0.5];
    const p2 = [p1[0] + side * L * (0.3 + 0.25 * Math.abs(Math.sin(a))), p1[1] + L * (0.3 + 0.45 * Math.abs(Math.sin(a)))];
    const along = (t) => [
      (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
      (1 - t) * (1 - t) * cy + 2 * (1 - t) * t * p1[1] + t * t * p2[1],
    ];
    const upper = [], lower = [];
    const M = 14;
    for (let i = 0; i <= M; i++) {
      const t = i / M;
      const [x, y] = along(t);
      const [nx0, ny0] = along(Math.min(1, t + 0.01)), [px0, py0] = along(Math.max(0, t - 0.01));
      let dx = nx0 - px0, dy = ny0 - py0;
      const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      const nx = -dy * side, ny = dx * side; // normal pointing up/out of the arch
      const w = h * 0.04 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.08));
      upper.push([x - nx * w * 0.35, y - ny * w * 0.35]);
      // Leaflets: every other sample juts out further and back toward the crown.
      const tooth = i % 2 ? 2.2 : 0.8;
      lower.push([x + nx * w * tooth - dx * w * (i % 2 ? 0.8 : 0), y + ny * w * tooth - dy * w * (i % 2 ? 0.8 : 0)]);
    }
    ctx.beginPath();
    ctx.moveTo(...upper[0]);
    for (const q of upper) ctx.lineTo(...q);
    for (const q of lower.reverse()) ctx.lineTo(...q);
    ctx.closePath(); ctx.fill();
  }
  // Coconuts under the crown.
  for (const dx of [-0.03, 0.025, 0]) {
    ctx.beginPath(); ctx.arc(cx + dx * h, cy + h * (dx === 0 ? 0.05 : 0.035), h * 0.028, 0, Math.PI * 2); ctx.fill();
  }
}

function pine(ctx, h) {
  const w = h * 0.42;
  ctx.fillRect(-h * 0.035, -h * 0.12, h * 0.07, h * 0.14); // trunk
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const top = -h + (i * h * 0.78) / tiers;
    const bottom = top + h * 0.38;
    const half = (w / 2) * (0.45 + (0.55 * (i + 1)) / tiers);
    ctx.beginPath();
    ctx.moveTo(0, top); ctx.lineTo(half, bottom); ctx.lineTo(-half, bottom);
    ctx.closePath(); ctx.fill();
  }
}

/**
 * Evenly spread positions with a little randomness (jittered grid), so shapes neither clump
 * nor line up. The canvas is equirectangular (y = 0 top pole, y = H bottom pole), so the grid
 * is spread evenly over the sphere's surface, not the rectangle: rows are about as tall as the
 * spacing, each row gets shapes in proportion to its area on the sphere (fewer near the poles),
 * and heights within a row are drawn uniformly in cos(latitude).
 * Returns [{x, y}] within x in [0, W), y in [y0, y1].
 */
export function scatter(r, count, W, H, y0, y1) {
  if (count <= 0) return [];
  const th0 = (Math.PI * y0) / H, th1 = (Math.PI * Math.max(y1, y0 + 1)) / H; // colatitudes
  const area = 2 * Math.PI * (Math.cos(th0) - Math.cos(th1)); // unit sphere
  const rows = Math.max(1, Math.round((th1 - th0) / Math.sqrt(area / count)));
  const band = [];
  for (let i = 0; i < rows; i++) {
    const a = th0 + ((th1 - th0) * i) / rows, b = th0 + ((th1 - th0) * (i + 1)) / rows;
    band.push({ za: Math.cos(a), zb: Math.cos(b), share: (count * (Math.cos(a) - Math.cos(b))) / (Math.cos(th0) - Math.cos(th1)) });
  }
  // Whole shapes per row by largest remainder, so the total is exact.
  for (const bd of band) bd.n = Math.floor(bd.share);
  let left = count - band.reduce((t, bd) => t + bd.n, 0);
  [...band].sort((p, q) => (q.share - q.n) - (p.share - p.n)).slice(0, left).forEach((bd) => bd.n++);
  const out = [];
  for (const { za, zb, n } of band) {
    const off = r();
    for (let j = 0; j < n; j++) {
      const z = za + (zb - za) * (0.15 + 0.7 * r());
      out.push({
        x: (((j + off + 0.7 * (r() - 0.5)) / n) * W + W) % W,
        y: (H * Math.acos(Math.min(1, Math.max(-1, z)))) / Math.PI,
      });
    }
  }
  return out;
}

/** Mix two #rrggbb colours (t = 0 → a, 1 → b). */
function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (p, sh) => (p >> sh) & 255;
  const c = (sh) => Math.round(ch(pa, sh) * (1 - t) + ch(pb, sh) * t);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

/**
 * An angular, seamless mountain range: straight slopes between jittered peaks and valleys.
 * Returns [[x, y, isPeak]...], sorted by x, covering x in [-W/2, 1.5W].
 */
function range(seed, peaks, W, baseY, amp) {
  const r = rng(seed);
  const n = Math.max(2, Math.round(peaks));
  const key = [];
  for (let i = 0; i < n; i++) {
    const px = ((i + 0.3 + 0.4 * r()) / n) * W;
    key.push([px, baseY - amp * (0.55 + 0.45 * r()), true]);
    const vx = ((i + 0.85 + 0.3 * r()) / n) * W;
    key.push([vx, baseY - amp * (0.12 + 0.25 * r()), false]);
  }
  // Craggy shoulders: a midpoint on each slope, nudged up or down.
  const pts = [];
  for (let i = 0; i < key.length; i++) {
    const a = key[i], b = key[(i + 1) % key.length];
    const bx = b[0] + (i + 1 === key.length ? W : 0);
    pts.push(a);
    const t = 0.35 + 0.3 * r();
    pts.push([a[0] + (bx - a[0]) * t, a[1] + (b[1] - a[1]) * t + amp * 0.08 * (r() - 0.5), false]);
  }
  // Normalise into one period, sorted, so the outline never doubles back at the seam.
  const one = pts.map(([x, y, p]) => [((x % W) + W) % W, y, p]).sort((p1, p2) => p1[0] - p2[0]);
  // Wrap: shift copies so the outline covers 0..W seamlessly.
  const all = [...one.map(([x, y, p]) => [x - W, y, p]), ...one, ...one.map(([x, y, p]) => [x + W, y, p])];
  return all.filter(([x]) => x >= -W * 0.5 && x <= W * 1.5);
}

/**
 * One seamless row of dunes: smooth rounded crests, each with a darker, crescent-shaped
 * slip face on its downwind (right) side.
 */
function duneRow(ctx, W, H, { seed, n, base, amp, color }) {
  const r = rng(seed);
  n = Math.max(2, n);
  // Crests (high) and troughs (low), alternating, one period across W.
  const key = [];
  for (let i = 0; i < n; i++) {
    key.push([((i + 0.35 + 0.3 * r()) / n) * W, base - amp * (0.6 + 0.4 * r()), true]);
    key.push([((i + 0.85 + 0.2 * r()) / n) * W, base - amp * (0.05 + 0.15 * r()), false]);
  }
  const pts = [...key.map(([x, y, c]) => [x - W, y, c]), ...key, ...key.map(([x, y, c]) => [x + W, y, c])];
  // Height of the ridge at x: cosine easing between neighbouring key points (smooth, no kinks).
  const ridge = (x) => {
    let i = 0;
    while (i < pts.length - 2 && pts[i + 1][0] < x) i++;
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    const t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0 || 1)));
    return y0 + (y1 - y0) * (1 - Math.cos(t * Math.PI)) / 2;
  };
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 6) ctx.lineTo(x, ridge(x));
  ctx.lineTo(W, ridge(W));
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  // Slip faces: from each crest down its right slope to the trough, then back up along a
  // curve that bows into the dune.
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  for (let i = 0; i < pts.length - 1; i++) {
    const [cx, cy, crest] = pts[i];
    if (!crest) continue;
    const [tx] = pts[i + 1];
    if (tx < -W * 0.1 || cx > W * 1.1) continue;
    const depth = (ridge(tx) - cy) * (0.7 + 0.25 * r());
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let x = cx; x <= tx; x += 4) ctx.lineTo(x, ridge(x));
    ctx.lineTo(tx, ridge(tx));
    ctx.quadraticCurveTo(cx + (tx - cx) * 0.15, cy + depth * 1.15, cx, cy);
    ctx.closePath();
    ctx.fill();
  }
  return ridge;
}

/**
 * Draw the enabled layers onto ctx (canvas W×H). Layers are opaque and drawn back to front
 * (see LAYER_ORDER), so nearer scenery hides what's behind it.
 * @param stretchAt  y -> horizontal stretch that keeps shapes round on the sphere
 * @param place      optional (x, y, reach, rot, draw) that lays one small shape (sun, star, cloud,
 *                   snowflake) on the canvas:
 *                   draw(ctx) paints it unrotated around (0, 0) within `reach` px. Without it, shapes
 *                   are stretched sideways by stretchAt(y).
 */
export function drawScenery(ctx, layers, W, H, stretchAt, place) {
  if (!layers) return;
  const L = layers;
  place ||= (x, y, reach, rot, draw) => {
    const sx = stretchAt(y);
    wrapped(ctx, W, x, reach * sx, (cx) => {
      ctx.save(); ctx.translate(cx, y); ctx.scale(sx, 1); ctx.rotate(rot); draw(ctx); ctx.restore();
    });
  };

  if (L.sun?.on) {
    const s = L.sun;
    const r = rng(s.seed);
    // One sun, high in the sky; the default sits near the front (u = 0.5). Shuffle moves it.
    const x = W * (0.38 + 0.24 * r());
    const y = H * (0.2 + 0.12 * r());
    place(x, y, s.size, 0, (c) => { c.fillStyle = s.color; sun(c, s.size, s.amount); });
  }

  if (L.stars?.on) {
    const s = L.stars;
    const r = rng(s.seed);
    for (const { x, y } of scatter(r, s.amount, W, H, H * 0.05, H * 0.95)) {
      const rad = s.size * (0.45 + 0.55 * Math.pow(r(), 1.6));
      place(x, y, rad, 0, (c) => { c.fillStyle = s.color; starburst(c, rad); });
    }
  }

  if (L.clouds?.on) {
    const s = L.clouds;
    const r = rng(s.seed);
    for (const { x, y } of scatter(r, s.amount, W, H, H * 0.2, H * 0.52)) {
      const rad = s.size * (0.65 + 0.35 * r());
      const lobes = cloudLobes(rad, r);
      // Centred vertically (lobes reach ~1r up, the base 0.25r down); reach covers the width and rim.
      place(x, y, rad * 1.6 + 3, 0, (c) => { c.translate(0, rad * 0.38); c.fillStyle = s.color; cloud(c, rad, lobes); });
    }
  }

  if (L.mountains?.on) {
    const m = L.mountains;
    const amp = (m.size / 100) * H;
    const baseY = H * 0.75; // raised a quarter of the height; solid below
    const snow = '#f4f4f4';
    // A single, lighter range (opaque, so it hides the stars behind it).
    const ranges = [{ seed: m.seed, peaks: m.amount * 0.7, scale: 1, color: mix(m.color, '#ffffff', 0.4) }];
    for (const rg of ranges) {
      const points = range(rg.seed, rg.peaks, W, baseY, amp * rg.scale);
      const outline = () => {
        ctx.beginPath();
        ctx.moveTo(points[0][0], H);
        for (const [x, y] of points) ctx.lineTo(x, y);
        ctx.lineTo(points[points.length - 1][0], H);
        ctx.closePath();
      };
      ctx.fillStyle = rg.color;
      outline();
      ctx.fill();
      // Snowcaps: the top of each peak, clipped to the mountain.
      ctx.save();
      outline();
      ctx.clip();
      ctx.fillStyle = snow;
      const rr = rng(rg.seed + 7);
      // Walk down the ridge from point j (direction dir) to height y, or to the valley floor
      // if the ridge climbs again first. Returns the last ridge index and the snowline point.
      const cross = (j, dir, y) => {
        let k = j;
        while (true) {
          const n = points[k + dir];
          if (!n) return { k, x: points[k][0], y: points[k][1] };
          if (n[1] < points[k][1]) return { k, x: points[k][0], y: points[k][1] }; // climbing: valley
          if (n[1] >= y) {
            const [x0, y0] = points[k];
            return { k, x: x0 + ((n[0] - x0) * (y - y0)) / (n[1] - y0 || 1), y };
          }
          k += dir;
        }
      };
      points.forEach(([px, py, isPeak], j) => {
        if (!isPeak) return;
        const depth = (baseY - py) * 0.45 * (0.85 + 0.3 * rr());
        const L0 = cross(j, -1, py + depth), R0 = cross(j, 1, py + depth);
        const d = Math.min(L0.y, R0.y) - py; // keep the M within this peak
        ctx.beginPath();
        ctx.moveTo(L0.x, L0.y);
        for (let k = L0.k; k <= R0.k; k++) ctx.lineTo(points[k][0], points[k][1] - 2);
        ctx.lineTo(R0.x, R0.y);
        // The snowline: an "M", low down both ridges and in the middle, notched up in between.
        ctx.lineTo(px + (R0.x - px) * 0.16, py + d * 0.42);
        ctx.lineTo(px, py + d * 0.75);
        ctx.lineTo(px - (px - L0.x) * 0.16, py + d * 0.42);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();
    }
  }

  if (L.ocean?.on) {
    const o = L.ocean;
    const r = rng(o.seed);
    const horizon = H * (1 - o.size / 100);
    ctx.fillStyle = o.color;
    ctx.fillRect(0, horizon, W, H - horizon);
    // Ripples: thin, light, lens-shaped glints. Rows spread out toward the viewer (perspective),
    // and nearer glints are longer and thicker.
    ctx.fillStyle = mix(o.color, '#ffffff', 0.45);
    const rows = Math.round(o.amount);
    for (let i = 0; i < rows; i++) {
      const t = Math.pow((i + 0.5 + 0.3 * (r() - 0.5)) / rows, 1.6); // 0 = horizon, 1 = bottom
      const y = horizon + 4 + t * (H - horizon - 8);
      const len = 40 + 220 * t;
      const thick = 1.5 + 5 * t;
      const per = Math.max(3, Math.round(W / (len * 2.2)));
      for (let j = 0; j < per; j++) {
        const x = ((j + 0.2 + 0.6 * r() + (i % 2) * 0.5) / per) * W % W;
        const l = len * (0.6 + 0.6 * r());
        wrapped(ctx, W, x, l / 2, (cx) => {
          ctx.beginPath();
          ctx.moveTo(cx - l / 2, y);
          ctx.quadraticCurveTo(cx, y - thick, cx + l / 2, y);
          ctx.quadraticCurveTo(cx, y + thick, cx - l / 2, y);
          ctx.fill();
        });
      }
    }
  }

  let duneTop = null; // the front dune row's ridge, for palms to stand on
  if (L.dunes?.on) {
    const d = L.dunes;
    const amp = (d.size / 100) * H;
    // Two rows: a paler one behind, and the main row in front, lower down.
    const rows = [
      { seed: d.seed + 3, n: Math.round(d.amount * 1.4), base: H * 0.86 - amp * 0.55, amp: amp * 0.6, color: mix(d.color, '#ffffff', 0.3) },
      { seed: d.seed, n: Math.round(d.amount), base: H * 0.9, amp, color: d.color },
    ];
    for (const row of rows) duneTop = duneRow(ctx, W, H, row);
  }

  if (L.palms?.on) {
    const t = L.palms;
    const r = rng(t.seed);
    const treeH = (t.size / 100) * H;
    // Palms stand on the front row of dunes when there is one, otherwise on a low sandy rise.
    let ground = duneTop;
    if (!ground) {
      const groundTop = H * 0.84 - treeH * 0.15;
      ground = (x) => groundTop + treeH * 0.05 * Math.sin((2 * Math.PI * 2 * x) / W + 0.4);
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 8) ctx.lineTo(x, ground(x));
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = t.color;
    const trees = [];
    for (let i = 0; i < t.amount; i++) {
      trees.push({ x: ((i + 0.2 + 0.6 * r()) / t.amount) * W, h: treeH * (0.65 + 0.35 * r()), lean: (r() - 0.5) * 1.4 });
    }
    trees.sort((a, b) => a.h - b.h);
    for (const tr of trees) {
      const y = ground(((tr.x % W) + W) % W) + treeH * 0.03;
      const sx = stretchAt(y - tr.h / 2);
      const fr = rng(Math.floor(tr.x * 1000) + t.seed);
      wrapped(ctx, W, tr.x, tr.h * 0.6 * sx, (cx) => {
        ctx.save(); ctx.translate(cx, y); ctx.scale(sx, 1); palm(ctx, tr.h, tr.lean, fr); ctx.restore();
      });
    }
  }

  if (L.forest?.on) {
    const t = L.forest;
    const r = rng(t.seed);
    const treeH = (t.size / 100) * H;
    // Ground sits ~148° from the top pole: above a tealight's opening, and the String Light's
    // bottom below it prints solid like the ground.
    const groundTop = H * 0.82 - treeH * 0.18;
    const wave = (x) => groundTop + treeH * 0.06 * Math.sin((2 * Math.PI * 3 * x) / W + 1.3);
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) ctx.lineTo(x, wave(x));
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    // Evenly spaced with jitter; taller trees drawn last (in front).
    const trees = [];
    for (let i = 0; i < t.amount; i++) {
      trees.push({ x: ((i + 0.2 + 0.6 * r()) / t.amount) * W, h: treeH * (0.6 + 0.4 * r()) });
    }
    trees.sort((a, b) => a.h - b.h);
    for (const tr of trees) {
      const y = wave(tr.x) + treeH * 0.04;
      const sx = stretchAt(y - tr.h / 2);
      wrapped(ctx, W, tr.x, tr.h * 0.25 * sx, (cx) => {
        ctx.save(); ctx.translate(cx, y); ctx.scale(sx, 1); pine(ctx, tr.h); ctx.restore();
      });
    }
  }

  if (L.snow?.on) {
    const s = L.snow;
    const r = rng(s.seed);
    // Smaller flakes are drawn first so larger ones sit in front.
    const flakes = scatter(r, s.amount, W, H, H * 0.04, H * 0.85).map(({ x, y }) => {
      const rad = s.size * (0.6 + 0.4 * r()) * 1.8; // 3× the original size
      return { x, y, rad, rot: r() * Math.PI };
    });
    flakes.sort((a, b) => a.rad - b.rad);
    for (const { x, y, rad, rot } of flakes) {
      place(x, y, rad, rot, (c) => { c.fillStyle = s.color; c.strokeStyle = s.color; snowflake(c, rad); });
    }
  }
}
