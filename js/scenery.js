// Procedural "scenery" background layers. Every layer loops seamlessly around the sphere:
// ridgelines use whole-number frequencies across the canvas width, and scattered shapes are
// drawn again on the other side of the seam when they cross it.

export const LAYER_DEFS = {
  stars: { label: 'Starbursts', defaults: { on: false, color: '#ffffff', amount: 40, size: 60, nightSky: true, seed: 11 } },
  mountains: { label: 'Under mountains', defaults: { on: false, color: '#111111', amount: 9, size: 45, seed: 23 } },
  forest: { label: 'Under forest', defaults: { on: false, color: '#000000', amount: 45, size: 30, seed: 37 } },
  snow: { label: 'Under snowflakes', defaults: { on: false, color: '#ffffff', amount: 35, size: 50, seed: 51 } },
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

/** A seamless ridgeline: y offset (0..1 of amplitude) at x, sharp-peaked, periodic over W. */
function ridge(seed, peaks, W) {
  const r = rng(seed);
  const terms = [];
  for (let k = 1; k <= 6; k++) {
    const f = Math.max(1, Math.round((peaks * k) / 3));
    terms.push({ f, a: 1 / Math.pow(k, 1.3), p: r() * Math.PI });
  }
  const norm = terms.reduce((s, t) => s + t.a, 0);
  return (x) => {
    let v = 0;
    for (const t of terms) v += t.a * (1 - Math.abs(Math.sin((Math.PI * t.f * x) / W + t.p)));
    return v / norm;
  };
}

/**
 * Draw the enabled layers onto ctx (canvas W×H).
 * @param stretchAt  y -> horizontal stretch that keeps shapes round on the sphere
 */
export function drawScenery(ctx, layers, W, H, stretchAt) {
  if (!layers) return;
  const L = layers;

  if (L.stars?.on) {
    const s = L.stars;
    if (s.nightSky) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#000000');
      g.addColorStop(0.7, '#1c1c1c');
      g.addColorStop(1, '#4a4a4a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    const r = rng(s.seed);
    ctx.fillStyle = s.color;
    for (let i = 0; i < s.amount; i++) {
      const x = r() * W, y = H * (0.05 + 0.8 * r());
      const rad = s.size * (0.35 + 0.65 * Math.pow(r(), 2.2));
      const rot = r() * 0.6 - 0.3;
      const sx = stretchAt(y);
      wrapped(ctx, W, x, rad * sx, (cx) => {
        ctx.save(); ctx.translate(cx, y); ctx.scale(sx, 1); ctx.rotate(rot);
        ctx.fillStyle = s.color; starburst(ctx, rad); ctx.restore();
      });
    }
  }

  if (L.mountains?.on) {
    const m = L.mountains;
    const amp = (m.size / 100) * H;
    // Two ranges: a lighter far range peeking over a darker near one.
    for (const [alpha, scale, seedOff, peaksMul] of [[0.55, 1, 0, 0.7], [1, 0.62, 99, 1]]) {
      const f = ridge(m.seed + seedOff, Math.max(2, Math.round(m.amount * peaksMul)), W);
      const base = H;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.moveTo(0, base);
      for (let x = 0; x <= W; x += 4) ctx.lineTo(x, base - amp * scale * (0.25 + 0.75 * f(x)));
      ctx.lineTo(W, base);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  if (L.forest?.on) {
    const t = L.forest;
    const r = rng(t.seed);
    const treeH = (t.size / 100) * H;
    const groundTop = H - treeH * 0.18;
    const wave = (x) => groundTop + treeH * 0.06 * Math.sin((2 * Math.PI * 3 * x) / W + 1.3);
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) ctx.lineTo(x, wave(x));
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    const trees = [];
    for (let i = 0; i < t.amount; i++) trees.push({ x: r() * W, h: treeH * (0.55 + 0.45 * r()) });
    trees.sort((a, b) => a.h - b.h); // shorter (further) trees first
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
    ctx.fillStyle = s.color;
    ctx.strokeStyle = s.color;
    for (let i = 0; i < s.amount; i++) {
      const x = r() * W, y = H * (0.04 + 0.96 * r());
      const rad = s.size * (0.3 + 0.7 * r()) * 0.6;
      const rot = r() * Math.PI;
      const sx = stretchAt(y);
      wrapped(ctx, W, x, rad * sx, (cx) => {
        ctx.save(); ctx.translate(cx, y); ctx.scale(sx, 1); ctx.rotate(rot); snowflake(ctx, rad); ctx.restore();
      });
    }
  }
}
