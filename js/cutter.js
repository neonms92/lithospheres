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
    this.insideInput = root.querySelector('#cutInside');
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
    // On by default; a re-cut that already reaches past the image's edge opens with it off.
    this.insideInput.checked = !crop || this._isInside();
    this.root.hidden = false;
    this._layout();
    this._fitZoom();
    this._constrain();
    this._draw();
    return new Promise((res) => (this._resolve = res));
  }

  _close(result) {
    this.root.hidden = true;
    const r = this._resolve;
    this._resolve = null;
    if (r) r(result);
  }

  // The cut shape (the reticle) stays still in the middle of the view; zooming and panning move the
  // image underneath it. `z` is screen (CSS) px per image px. The crop is kept in image px.
  _layout() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const vw = Math.max(200, box.width - 8);
    const vh = Math.max(200, Math.min(window.innerHeight * 0.6, vw));
    const dpr = window.devicePixelRatio || 1;
    this.vw = vw; this.vh = vh;
    this.canvas.style.width = `${vw}px`;
    this.canvas.style.height = `${vh}px`;
    this.canvas.width = Math.round(vw * dpr);
    this.canvas.height = Math.round(vh * dpr);
  }

  /** Pick a zoom so the reticle fills most of the view. */
  _fitZoom() {
    const c = this.crop;
    this.z = c.shape === 'rect' ? 0.8 * Math.min(this.vw / c.w, this.vh / c.h) : (0.4 * Math.min(this.vw, this.vh)) / c.r;
  }

  /** Image px → view (CSS px). */
  _toView(x, y) {
    return [this.vw / 2 + (x - this.crop.cx) * this.z, this.vh / 2 + (y - this.crop.cy) * this.z];
  }

  _shapePath(ctx, k, inset = 0) {
    const { r, w, h, shape } = this.crop;
    const z = this.z * k, cx = (this.vw / 2) * k, cy = (this.vh / 2) * k;
    if (shape === 'rect') {
      const b = Math.min(w, h) / 2 * inset;
      ctx.rect(cx - (w / 2 - b) * z, cy - (h / 2 - b) * z, (w - 2 * b) * z, (h - 2 * b) * z);
    } else {
      ctx.moveTo(cx + r * (1 - inset) * z, cy);
      ctx.arc(cx, cy, r * (1 - inset) * z, 0, Math.PI * 2);
    }
  }

  _draw() {
    const ctx = this.canvas.getContext('2d');
    const k = this.canvas.width / this.vw; // device px per CSS px
    const iw = this.img.naturalWidth, ih = this.img.naturalHeight;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const [x0, y0] = this._toView(0, 0);
    const ix = x0 * k, iy = y0 * k, iW = iw * this.z * k, iH = ih * this.z * k;
    // Checkerboard under the image so transparent areas are visible.
    ctx.save();
    ctx.beginPath(); ctx.rect(ix, iy, iW, iH); ctx.clip();
    const sq = 12 * k;
    for (let y = 0; y < this.canvas.height; y += sq) {
      for (let x = 0; x < this.canvas.width; x += sq) {
        ctx.fillStyle = ((x + y) / sq) % 2 ? '#666' : '#444';
        ctx.fillRect(x, y, sq, sq);
      }
    }
    ctx.restore();
    ctx.drawImage(this.img, ix, iy, iW, iH);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.rect(0, 0, this.canvas.width, this.canvas.height);
    this._shapePath(ctx, k);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#00aaff';
    ctx.lineWidth = 2 * k;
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

  /** Pointer position in view (CSS px). */
  _viewPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  /** Half extents of the cut in image px. */
  _half() {
    const c = this.crop;
    return c.shape === 'rect' ? [c.w / 2, c.h / 2] : [c.r, c.r];
  }

  _isInside() {
    const [hx, hy] = this._half(), c = this.crop, eps = 0.5;
    return c.cx - hx >= -eps && c.cy - hy >= -eps && c.cx + hx <= this.img.naturalWidth + eps && c.cy + hy <= this.img.naturalHeight + eps;
  }

  /**
   * With "Stay inside the image" on, keep the whole cut on the image: shrink it if it's bigger
   * than the image (zooming the view so the reticle keeps its size on screen), then slide it
   * back inside.
   */
  _constrain() {
    if (!this.insideInput.checked) return;
    const c = this.crop, iw = this.img.naturalWidth, ih = this.img.naturalHeight;
    const [hx, hy] = this._half();
    const f = Math.max(1, (2 * hx) / iw, (2 * hy) / ih);
    if (f > 1) { this.z *= f; c.r /= f; c.w /= f; c.h /= f; }
    const [ax, ay] = this._half();
    c.cx = Math.min(Math.max(c.cx, ax), iw - ax);
    c.cy = Math.min(Math.max(c.cy, ay), ih - ay);
  }

  /** Zoom the image by f around the reticle (f > 1 zooms in, so the cut covers less of the image). */
  _zoomBy(f) {
    const c = this.crop;
    const minSide = c.shape === 'rect' ? Math.min(c.w, c.h) : c.r * 2;
    f = Math.min(f, minSide / 16); // keep the cut at least 16 image px
    this.z *= f;
    c.r /= f; c.w /= f; c.h /= f;
  }

  /** Dragging at view point (x, y): a rectangle's edge changes its proportions; anywhere else pans. */
  _hit(x, y, touch) {
    const c = this.crop;
    if (c.shape !== 'rect') return { mode: 'pan' };
    const tol = touch ? 24 : 12;
    const dx = Math.abs(x - this.vw / 2), dy = Math.abs(y - this.vh / 2);
    const hw = (c.w / 2) * this.z, hh = (c.h / 2) * this.z;
    const rx = Math.abs(dx - hw) < tol && dy <= hh + tol;
    const ry = Math.abs(dy - hh) < tol && dx <= hw + tol;
    return rx || ry ? { mode: 'resize', rx, ry } : { mode: 'pan' };
  }

  _bind() {
    let drag = null;
    const pts = new Map(); // active pointers, for two-finger pinch
    const pinchState = () => {
      const [a, b] = [...pts.values()];
      const [ax, ay] = this._viewPoint(a), [bx, by] = this._viewPoint(b);
      return { dist: Math.max(Math.hypot(bx - ax, by - ay), 1), mx: (ax + bx) / 2, my: (ay + by) / 2 };
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, e);
      this.canvas.setPointerCapture(e.pointerId);
      if (pts.size === 2) {
        // Pinch: spread or squeeze to zoom the image, move both fingers to pan it.
        drag = { mode: 'pinch', g: pinchState(), cx: this.crop.cx, cy: this.crop.cy };
        return;
      }
      if (pts.size > 2 || drag?.mode === 'pinch') return;
      const [x, y] = this._viewPoint(e);
      const hit = this._hit(x, y, e.pointerType !== 'mouse');
      drag = hit.mode === 'resize' ? hit : { mode: 'pan', x0: x, y0: y, cx: this.crop.cx, cy: this.crop.cy };
      if (drag.mode === 'pan') this.canvas.style.cursor = 'grabbing';
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, e);
      const c = this.crop;
      if (drag?.mode === 'pinch') {
        if (pts.size < 2) return;
        const g = pinchState();
        this._zoomBy(g.dist / drag.g.dist);
        drag.g.dist = g.dist;
        c.cx = drag.cx - (g.mx - drag.g.mx) / this.z;
        c.cy = drag.cy - (g.my - drag.g.my) / this.z;
        this._constrain();
        drag.cx = c.cx; drag.cy = c.cy; drag.g.mx = g.mx; drag.g.my = g.my;
        this._draw();
        return;
      }
      const [x, y] = this._viewPoint(e);
      if (!drag) {
        const h = this._hit(x, y, false);
        this.canvas.style.cursor = h.mode === 'pan' ? 'grab' : h.rx && h.ry ? 'nwse-resize' : h.rx ? 'ew-resize' : 'ns-resize';
        return;
      }
      if (drag.mode === 'pan') {
        c.cx = drag.cx - (x - drag.x0) / this.z;
        c.cy = drag.cy - (y - drag.y0) / this.z;
      } else {
        // Rectangle edges: change the proportions, keeping the reticle centred (and inside the view).
        if (drag.rx) c.w = Math.max(16, (2 * Math.min(Math.abs(x - this.vw / 2), this.vw / 2 - 4)) / this.z);
        if (drag.ry) c.h = Math.max(16, (2 * Math.min(Math.abs(y - this.vh / 2), this.vh / 2 - 4)) / this.z);
        if (this.insideInput.checked) { c.w = Math.min(c.w, this.img.naturalWidth); c.h = Math.min(c.h, this.img.naturalHeight); }
      }
      this._constrain();
      this._draw();
    });
    const end = (e) => {
      pts.delete(e.pointerId);
      if (drag?.mode !== 'pinch' || pts.size === 0) drag = null;
      this.canvas.style.cursor = 'grab';
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      // Scrolling up zooms in (the cut takes in less of the image), scrolling down zooms out.
      this._zoomBy(Math.exp(-e.deltaY * 0.001));
      this._constrain();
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
      this._constrain();
      this._draw();
    }));
    this.insideInput.addEventListener('change', () => { this._constrain(); this._draw(); });
    this.okBtn.addEventListener('click', () => {
      this._remember(this.crop);
      this._close({ crop: { ...this.crop }, canvas: renderCut(this.img, this.crop) });
    });
    this.cancelBtn.addEventListener('click', () => this._close(null));
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') this._close(null); });
    window.addEventListener('resize', () => { if (!this.root.hidden) { this._layout(); this._fitZoom(); this._constrain(); this._draw(); } });
  }
}
