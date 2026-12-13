// Cutter: pick a circular or rectangular region of an uploaded image and give it a faded border.

const MAX_OUT = 1024;
const LAST_KEY = 'lithospheres.lastCut.v1';

/**
 * Render a cut-out (circle or rectangle) with a fade-to-black / fade-to-white / no-fade border.
 * Transparent pixels in the source image stay transparent; the fade only tints visible pixels.
 */
export function renderCut(img, crop, maxOut = MAX_OUT) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const rect = crop.shape === 'rect';
  const sw = rect ? crop.w : crop.r * 2, sh = rect ? crop.h : crop.r * 2; // size in image px
  // Output at the image's own resolution, capped at maxOut on the longer side (16 px minimum).
  let scale = Math.min(1, maxOut / Math.max(sw, sh));
  scale = Math.max(scale, 16 / Math.min(sw, sh));
  const W = Math.max(1, Math.round(sw * scale));
  const H = Math.max(1, Math.round(sh * scale));
  const k = W / sw; // output px per image px
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.save();
  ctx.beginPath();
  if (rect) ctx.rect(0, 0, W, H);
  else ctx.ellipse(W / 2, H / 2, W / 2, H / 2, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(img, 0, 0, iw, ih, W / 2 - crop.cx * k, H / 2 - crop.cy * k, iw * k, ih * k);
  ctx.restore();
  if (crop.fade !== 'none' && crop.feather > 0) {
    // Blend each visible pixel toward the fade colour by its distance from the edge
    // (smooth ease-in-out ramp). Alpha is untouched, so transparency is kept.
    const fc = crop.fade === 'white' ? 255 : 0;
    const half = Math.min(W, H) / 2;
    const band = Math.max(half * (crop.feather / 100), 0.5);
    const data = ctx.getImageData(0, 0, W, H);
    const d = data.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (d[i + 3] === 0) continue;
        const px = x + 0.5, py = y + 0.5;
        const edge = rect
          ? Math.min(px, W - px, py, H - py)
          : half - Math.hypot(px - W / 2, py - H / 2);
        let t = edge / band;
        if (t >= 1) continue;
        t = Math.max(t, 0);
        const a = 1 - t * t * (3 - 2 * t);
        d[i] += (fc - d[i]) * a;
        d[i + 1] += (fc - d[i + 1]) * a;
        d[i + 2] += (fc - d[i + 2]) * a;
      }
    }
    ctx.putImageData(data, 0, 0);
  }
  return c;
}
/** Older name, kept for saved projects and callers. */
export const renderCircle = renderCut;

export class CircleCutter {
  constructor(root) {
    this.root = root;
    this.canvas = root.querySelector('#cutCanvas');
    this.previewCanvas = root.querySelector('#cutPreview');
    this.featherInput = root.querySelector('#cutFeather');
    this.featherOut = root.querySelector('#cutFeatherOut');
    this.fadeInputs = [...root.querySelectorAll('input[name="cutFade"]')];
    this.shapeInputs = [...root.querySelectorAll('input[name="cutShape"]')];
    this.okBtn = root.querySelector('#cutOk');
    this.cancelBtn = root.querySelector('#cutCancel');
    this._resolve = null;
    this._bind();
  }

  /** The last cut's shape, size (relative to the image) and fade, for the next new cut. */
  _lastSettings() {
    try { return JSON.parse(localStorage.getItem(LAST_KEY)) || null; } catch { return null; }
  }

  _remember(crop) {
    const m = Math.min(this.img.naturalWidth, this.img.naturalHeight);
    const last = { shape: crop.shape, r: crop.r / m, w: crop.w / m, h: crop.h / m, fade: crop.fade, feather: crop.feather };
    try { localStorage.setItem(LAST_KEY, JSON.stringify(last)); } catch { /* ignore */ }
  }

  /** Open the cutter. Resolves with {crop, canvas} or null if cancelled. */
  open(img, crop) {
    this.img = img;
    const iw = img.naturalWidth, ih = img.naturalHeight, m = Math.min(iw, ih);
    if (crop) {
      this.crop = { shape: 'circle', ...crop };
      if (!this.crop.w) this.crop.w = this.crop.h = this.crop.r * 2;
    } else {
      const last = this._lastSettings();
      const r = Math.min((last?.r || 0.45) * m, m / 2);
      this.crop = {
        shape: last?.shape === 'rect' ? 'rect' : 'circle',
        cx: iw / 2, cy: ih / 2, r,
        w: Math.min((last?.w || 0.9) * m, iw), h: Math.min((last?.h || 0.9) * m, ih),
        fade: ['black', 'white', 'none'].includes(last?.fade) ? last.fade : 'black',
        feather: Number.isFinite(last?.feather) ? last.feather : 25,
      };
    }
    this.featherInput.value = this.crop.feather;
    this.fadeInputs.forEach((i) => (i.checked = i.value === this.crop.fade));
    this.shapeInputs.forEach((i) => (i.checked = i.value === this.crop.shape));
    this.okBtn.textContent = crop ? 'Update cut-out' : 'Add cut-out to design';
    this.root.hidden = false;
    this._layout();
    this._draw();
    return new Promise((res) => (this._resolve = res));
  }

  _close(result) {
    this.root.hidden = true;
    const r = this._resolve;
    this._resolve = null;
    if (r) r(result);
  }

  _layout() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const iw = this.img.naturalWidth, ih = this.img.naturalHeight;
    const maxW = Math.max(200, box.width - 8), maxH = Math.max(200, window.innerHeight * 0.6);
    this.scale = Math.min(maxW / iw, maxH / ih);
    const dpr = window.devicePixelRatio || 1;
    this.canvas.style.width = `${iw * this.scale}px`;
    this.canvas.style.height = `${ih * this.scale}px`;
    this.canvas.width = Math.round(iw * this.scale * dpr);
    this.canvas.height = Math.round(ih * this.scale * dpr);
  }

  _shapePath(ctx, k, inset = 0) {
    const { cx, cy, r, w, h, shape } = this.crop;
    if (shape === 'rect') {
      const b = Math.min(w, h) / 2 * inset;
      ctx.rect((cx - w / 2 + b) * k, (cy - h / 2 + b) * k, (w - 2 * b) * k, (h - 2 * b) * k);
    } else {
      ctx.moveTo((cx + r * (1 - inset)) * k, cy * k);
      ctx.arc(cx * k, cy * k, r * (1 - inset) * k, 0, Math.PI * 2);
    }
  }

  _draw() {
    const ctx = this.canvas.getContext('2d');
    const k = this.canvas.width / this.img.naturalWidth;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // Checkerboard under the image so transparent areas are visible.
    const sq = 12 * (window.devicePixelRatio || 1);
    for (let y = 0; y < this.canvas.height; y += sq) {
      for (let x = 0; x < this.canvas.width; x += sq) {
        ctx.fillStyle = ((x + y) / sq) % 2 ? '#666' : '#444';
        ctx.fillRect(x, y, sq, sq);
      }
    }
    ctx.drawImage(this.img, 0, 0, this.canvas.width, this.canvas.height);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.rect(0, 0, this.canvas.width, this.canvas.height);
    this._shapePath(ctx, k);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#00aaff';
    ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.beginPath();
    this._shapePath(ctx, k);
    ctx.stroke();
    if (this.crop.fade !== 'none' && this.crop.feather > 0) {
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      this._shapePath(ctx, k, this.crop.feather / 100);
      ctx.stroke();
    }
    ctx.restore();
    this.featherOut.textContent = `${this.crop.feather}%`;
    const pv = this.previewCanvas;
    const out = renderCut(this.img, this.crop, pv.width);
    const pctx = pv.getContext('2d');
    pctx.clearRect(0, 0, pv.width, pv.height);
    const f = Math.min(pv.width / out.width, pv.height / out.height);
    pctx.drawImage(out, (pv.width - out.width * f) / 2, (pv.height - out.height * f) / 2, out.width * f, out.height * f);
  }

  _imgPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return [(e.clientX - rect.left) / this.scale, (e.clientY - rect.top) / this.scale];
  }

  /** Scale the cut about its centre. */
  _resizeBy(f) {
    const c = this.crop;
    c.r = Math.max(8, c.r * f);
    c.w = Math.max(8, c.w * f);
    c.h = Math.max(8, c.h * f);
  }

  /** What dragging at (x, y) would do: {mode: 'resize', rx, ry} | {mode: 'move'} | null. */
  _hit(x, y, touch) {
    const { cx, cy, r, w, h, shape } = this.crop;
    const tol = (touch ? 24 : 12) / this.scale;
    if (shape === 'rect') {
      const dx = Math.abs(x - cx), dy = Math.abs(y - cy);
      const rx = Math.abs(dx - w / 2) < tol && dy <= h / 2 + tol;
      const ry = Math.abs(dy - h / 2) < tol && dx <= w / 2 + tol;
      if (rx || ry) return { mode: 'resize', rx, ry };
      if (dx < w / 2 && dy < h / 2) return { mode: 'move' };
      return null;
    }
    const d = Math.hypot(x - cx, y - cy);
    if (Math.abs(d - r) < tol) return { mode: 'resize', rx: true, ry: true };
    return d < r ? { mode: 'move' } : null;
  }

  _bind() {
    let drag = null;
    const pts = new Map(); // active pointers, for two-finger pinch
    const pinchState = () => {
      const [a, b] = [...pts.values()];
      const [ax, ay] = this._imgPoint(a), [bx, by] = this._imgPoint(b);
      return { dist: Math.max(Math.hypot(bx - ax, by - ay), 1), mx: (ax + bx) / 2, my: (ay + by) / 2 };
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, e);
      this.canvas.setPointerCapture(e.pointerId);
      if (pts.size === 2) {
        // Pinch: spread or squeeze to resize the cut, move both fingers to move it.
        const c = this.crop;
        drag = { mode: 'pinch', g: pinchState(), r: c.r, w: c.w, h: c.h, cx: c.cx, cy: c.cy };
        return;
      }
      if (pts.size > 2 || drag?.mode === 'pinch') return;
      const [x, y] = this._imgPoint(e);
      const hit = this._hit(x, y, e.pointerType !== 'mouse');
      if (hit?.mode === 'resize') drag = hit;
      else if (hit) drag = { mode: 'move', dx: x - this.crop.cx, dy: y - this.crop.cy };
      else { this.crop.cx = x; this.crop.cy = y; drag = { mode: 'move', dx: 0, dy: 0 }; this._draw(); }
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, e);
      const c = this.crop;
      if (drag?.mode === 'pinch') {
        if (pts.size < 2) return;
        const g = pinchState();
        const f = g.dist / drag.g.dist;
        c.r = Math.max(8, drag.r * f); c.w = Math.max(8, drag.w * f); c.h = Math.max(8, drag.h * f);
        c.cx = drag.cx + g.mx - drag.g.mx;
        c.cy = drag.cy + g.my - drag.g.my;
        this._draw();
        return;
      }
      const [x, y] = this._imgPoint(e);
      if (!drag) {
        const h = this._hit(x, y, false);
        this.canvas.style.cursor = !h ? 'crosshair' : h.mode === 'move' ? 'move'
          : h.rx && h.ry ? 'nwse-resize' : h.rx ? 'ew-resize' : 'ns-resize';
        return;
      }
      if (drag.mode === 'move') { c.cx = x - drag.dx; c.cy = y - drag.dy; }
      else if (c.shape === 'rect') {
        if (drag.rx) c.w = Math.max(8, 2 * Math.abs(x - c.cx));
        if (drag.ry) c.h = Math.max(8, 2 * Math.abs(y - c.cy));
      } else c.r = Math.max(8, Math.hypot(x - c.cx, y - c.cy));
      this._draw();
    });
    const end = (e) => {
      pts.delete(e.pointerId);
      if (drag?.mode !== 'pinch' || pts.size === 0) drag = null;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      // Scrolling up shrinks the cut, scrolling down grows it.
      this._resizeBy(Math.exp(e.deltaY * 0.001));
      this._draw();
    }, { passive: false });

    this.featherInput.addEventListener('input', () => { this.crop.feather = +this.featherInput.value; this._draw(); });
    this.fadeInputs.forEach((i) => i.addEventListener('change', () => { if (i.checked) { this.crop.fade = i.value; this._draw(); } }));
    this.shapeInputs.forEach((i) => i.addEventListener('change', () => {
      if (!i.checked) return;
      const c = this.crop;
      // Keep the switch size-neutral: the rectangle is the circle's bounding square and back.
      if (i.value === 'rect' && c.shape !== 'rect') { c.w = c.h = c.r * 2; }
      if (i.value === 'circle' && c.shape === 'rect') { c.r = Math.min(c.w, c.h) / 2; }
      c.shape = i.value;
      this._draw();
    }));
    this.okBtn.addEventListener('click', () => {
      this._remember(this.crop);
      this._close({ crop: { ...this.crop }, canvas: renderCut(this.img, this.crop) });
    });
    this.cancelBtn.addEventListener('click', () => this._close(null));
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') this._close(null); });
    window.addEventListener('resize', () => { if (!this.root.hidden) { this._layout(); this._draw(); } });
  }
}
