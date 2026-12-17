// Procedural "scenery" background layers. Every layer loops seamlessly around the sphere:
// mountain outlines repeat exactly once across the width, and shapes that cross the seam are
// drawn again on the other side.

export const LAYER_DEFS = {
  stars: { label: 'Starbursts', defaults: { on: true, color: '#ffffff', amount: 40, size: 60, seed: 11 } },
  mountains: { label: 'Mountains', defaults: { on: true, color: '#111111', amount: 9, size: 45, seed: 23 } },
  forest: { label: 'Forest', defaults: { on: true, color: '#000000', amount: 24, size: 30, seed: 37 } },
  snow: { label: 'Snowflakes', defaults: { on: true, color: '#ffffff', amount: 18, size: 50, seed: 51 } },
};
export const LAYER_ORDER = ['stars', 'mountains', 'forest', 'snow'];

/** Per-layer slider meaning, for the UI. */
export const LAYER_CONTROLS = {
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
 * Draw the enabled layers onto ctx (canvas W×H). Layers are opaque and drawn back to front
 * (stars, mountains, forest, snow), so nearer scenery hides what's behind it.
 * @param stretchAt  y -> horizontal stretch that keeps shapes round on the sphere
 * @param place      optional (x, y, reach, rot, draw) that lays one star or snowflake on the canvas:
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

  if (L.stars?.on) {
    const s = L.stars;
    const r = rng(s.seed);
    for (const { x, y } of scatter(r, s.amount, W, H, H * 0.05, H * 0.95)) {
      const rad = s.size * (0.45 + 0.55 * Math.pow(r(), 1.6));
      place(x, y, rad, 0, (c) => { c.fillStyle = s.color; starburst(c, rad); });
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
