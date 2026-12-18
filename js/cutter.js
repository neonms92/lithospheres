import { numValue } from './numfield.js';
// Cutter: pick a circular or rectangular region of an uploaded image and give it a faded border.

const MAX_OUT = 1024;
// v2: cut-outs default to fading to white. A v1 entry keeps its shape, size and fade width,
// but not its fade colour, so a remembered "fade to black" from before doesn't override that.
const LAST_KEY = 'lithospheres.lastCut.v2';
const OLD_LAST_KEY = 'lithospheres.lastCut.v1';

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
  const ox = W / 2 - crop.cx * k, oy = H / 2 - crop.cy * k; // image's top-left in output px
  const fading = crop.fade !== 'none' && crop.feather > 0;
  if (fading) {
    // With a fade, the part of the cut outside the picture counts as real pixels in the colour
    // opposite the fade (black when fading to white, white when fading to black), so the shape
    // stays whole and the fade runs along the cut's own edge. The hole is inset 1 px so the
    // picture's anti-aliased edge lands on the fill rather than leaving a see-through seam.
    // A hard edge (no fade) keeps the outside transparent.
    ctx.fillStyle = crop.fade === 'white' ? '#000' : '#fff';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    const hw = iw * k - 2, hh = ih * k - 2;
    if (hw > 0 && hh > 0) ctx.rect(ox + 1, oy + 1, hw, hh);
    ctx.fill('evenodd');
  }
  ctx.drawImage(img, 0, 0, iw, ih, ox, oy, iw * k, ih * k);
  ctx.restore();
  if (fading) {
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

/**
 * The image dialog: one per library image. In "Cut-outs" mode it shows the image with every cut-out
 * made from it outlined (the active one blue, the rest gray) and edits the active one live. In
 * "Background" mode (and for the pseudo "Background" tile, which has no image) it shows the
 * background as it lands on the design, beside the background and scenery controls.
 *
 * The app supplies the layers through `hooks`:
 *   cuts(entry) → cut-out items made from the image      addCut(entry, crop) → new item
 *   removeCut(item)        changed(item)  (crop edited: re-render the item's canvas)
 *   isBackground(entry)    setBackground(entry, on)       bgPanel(entry)  (show/hide image-only controls)
 *   backgroundCanvas()     close(activeItem)
 */
export class ImageDialog {
  constructor(root, hooks) {
    this.root = root;
    this.hooks = hooks;
    const q = (sel) => root.querySelector(sel);
    this.canvas = q('#cutCanvas');
    this.previewCanvas = q('#cutPreview');
    this.featherInput = q('#cutFeather');
    this.fadeInputs = [...root.querySelectorAll('input[name="cutFade"]')];
    this.shapeInputs = [...root.querySelectorAll('input[name="cutShape"]')];
    this.modeInputs = [...root.querySelectorAll('input[name="imgMode"]')];
    this.insideInput = q('#cutInside');
    this.closeBtn = q('#cutClose');
    this.titleEl = q('#imgDlgTitle');
    this.modeSeg = q('#imgModeSeg');
    this.cutPanel = q('#cutPanel');
    this.cutOptions = q('#cutOptions');
    this.bgPanel = q('#bgPanel');
    this.listEl = q('#cutList');
    this.addBtn = q('#cutAdd');
    this.entry = null;
    this.img = null;
    this.active = null;
    this.mode = 'cut';
    this.z = 1;
    this._commitTimer = null;
    this._bind();
  }

  get isOpen() { return !this.root.hidden; }
  get crop() { return this.active?.crop; }

  /** The last cut's shape, size (relative to the image) and fade, for the next new cut. */
  _lastSettings() {
    try {
      const last = JSON.parse(localStorage.getItem(LAST_KEY));
      if (last) return last;
      const old = JSON.parse(localStorage.getItem(OLD_LAST_KEY));
      if (old) delete old.fade;
      return old || null;
    } catch { return null; }
  }

  _remember(crop) {
    if (!crop || !this.img) return;
    const m = Math.min(this.img.naturalWidth, this.img.naturalHeight);
    const last = { shape: crop.shape, r: crop.r / m, w: crop.w / m, h: crop.h / m, fade: crop.fade, feather: crop.feather };
    try { localStorage.setItem(LAST_KEY, JSON.stringify(last)); } catch { /* ignore */ }
  }

  /** A new cut in the middle of the image, with the last cut's shape, size and fade. */
  defaultCrop(img = this.img) {
    const iw = img.naturalWidth, ih = img.naturalHeight, m = Math.min(iw, ih);
    const last = this._lastSettings();
    const r = Math.min((last?.r || 0.45) * m, m / 2);
    return {
      shape: last?.shape === 'rect' ? 'rect' : 'circle',
      cx: iw / 2, cy: ih / 2, r,
      w: Math.min((last?.w || 0.9) * m, iw), h: Math.min((last?.h || 0.9) * m, ih),
      fade: ['black', 'white', 'none'].includes(last?.fade) ? last.fade : 'white',
      feather: Number.isFinite(last?.feather) ? last.feather : 25,
    };
  }

  /**
   * Open the dialog for a library entry (null: the pseudo "Background" tile), optionally with one
   * of its cut-outs active.
   */
  open(entry, active = null) {
    this.entry = entry;
    this.img = entry?.img || null;
    this.mode = !entry || this.hooks.isBackground(entry) ? 'bg' : 'cut';
    this.titleEl.textContent = entry ? entry.name : 'Background';
    this.modeSeg.hidden = !entry;
    this.root.hidden = false;
    this.active = null;
    this._setActive(this.mode === 'cut' ? active : null, false);
    this._syncMode();
    this.root.focus({ preventScroll: true });
  }

  /** Close the dialog, keeping its changes (they're one undo step). */
  close() { if (this.isOpen) this._close(); }

  _close() {
    this._flushCommit();
    this._remember(this.crop);
    this.root.hidden = true;
    const active = this.active;
    this.active = null;
    this.entry = null;
    this.img = null;
    this.hooks.close(active);
  }

  /** Redraw (e.g. after the design changed while the background is shown). */
  redraw() { if (this.isOpen) this._draw(); }

  cuts() { return this.entry ? this.hooks.cuts(this.entry) : []; }

  _syncMode() {
    this.modeInputs.forEach((i) => (i.checked = i.value === this.mode));
    this.cutPanel.hidden = this.mode !== 'cut';
    this.bgPanel.hidden = this.mode !== 'bg';
    this.hooks.bgPanel(this.entry);
    this._layout();
    this._fitZoom();
    this._renderList();
    this._draw();
  }

  _setActive(item, redraw = true) {
    if (this.active && this.active !== item) this._remember(this.active.crop);
    this.active = item;
    if (item) {
      const c = item.crop;
      if (!c.shape) c.shape = 'circle';
      if (!c.w) c.w = c.h = c.r * 2;
      this.featherInput.value = c.feather;
      this.fadeInputs.forEach((i) => (i.checked = i.value === c.fade));
      this.shapeInputs.forEach((i) => (i.checked = i.value === c.shape));
      // On unless this cut already reaches past the image's edge.
      this.insideInput.checked = this._isInside();
    }
    this.cutOptions.hidden = !item;
    if (redraw) { this._layout(); this._fitZoom(); this._renderList(); this._draw(); }
  }

  /** Re-render the active cut-out onto the design, a moment after the last change. */
  _commit() {
    clearTimeout(this._commitTimer);
    const item = this.active;
    this._commitTimer = setTimeout(() => { this._commitTimer = null; this.hooks.changed(item); this._renderList(); }, 120);
    this._commitItem = item;
  }

  _flushCommit() {
    if (!this._commitTimer) return;
    clearTimeout(this._commitTimer);
    this._commitTimer = null;
    this.hooks.changed(this._commitItem);
  }

  _renderList() {
    const ol = this.listEl;
    ol.innerHTML = '';
    if (this.mode !== 'cut') return;
    const cuts = this.cuts();
    if (!cuts.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No cut-outs from this image yet.';
      ol.append(li);
    }
    cuts.forEach((it, i) => {
      const li = document.createElement('li');
      li.classList.toggle('active', it === this.active);
      li.tabIndex = 0;
      const rect = it.crop?.shape === 'rect';
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      if (rect) c.style.borderRadius = '4px';
      if (it.canvas) {
        const ar = it.canvas.width / it.canvas.height;
        const w = 64 * Math.min(1, ar), h = 64 * Math.min(1, 1 / ar);
        c.getContext('2d').drawImage(it.canvas, 32 - w / 2, 32 - h / 2, w, h);
      }
      const name = document.createElement('span');
      const fade = it.crop?.fade === 'none' ? 'hard edge' : `fade to ${it.crop?.fade}`;
      name.textContent = `${rect ? 'Rectangle' : 'Circle'} ${i + 1} (${fade})${it.hidden ? ' · hidden' : ''}`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'small del';
      del.textContent = '×';
      del.title = 'Delete this cut-out';
      del.setAttribute('aria-label', 'Delete this cut-out');
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.active === it) { this._flushCommit(); this.active = null; }
        this.hooks.removeCut(it);
        this._setActive(this.active);
      });
      li.append(c, name, del);
      const pick = () => this._setActive(it === this.active ? null : it);
      li.addEventListener('click', pick);
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      ol.append(li);
    });
  }

  // While a cut-out is active its reticle stays still in the middle of the view and zooming and
  // panning move the image underneath it; otherwise the whole image is shown. `z` is screen (CSS)
  // px per image px. Crops are kept in image px.
  _layout() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const vw = Math.max(200, box.width - 8);
    const vh = this.mode === 'bg' ? vw / 2 : Math.max(200, Math.min(window.innerHeight * 0.6, vw));
    const dpr = window.devicePixelRatio || 1;
    this.vw = vw; this.vh = vh;
    this.canvas.style.width = `${vw}px`;
    this.canvas.style.height = `${vh}px`;
    this.canvas.width = Math.round(vw * dpr);
    this.canvas.height = Math.round(vh * dpr);
  }

  /** Active cut: the reticle fills most of the view. None: the whole image fits. */
  _fitZoom() {
    const c = this.crop;
    if (!this.img) return;
    if (!c) { this.z = 0.95 * Math.min(this.vw / this.img.naturalWidth, this.vh / this.img.naturalHeight); return; }
    this.z = c.shape === 'rect' ? 0.8 * Math.min(this.vw / c.w, this.vh / c.h) : (0.4 * Math.min(this.vw, this.vh)) / c.r;
  }

  /** The image point at the middle of the view. */
  _centre() {
    const c = this.crop;
    return c ? [c.cx, c.cy] : [this.img.naturalWidth / 2, this.img.naturalHeight / 2];
  }

  /** Image px → view (CSS px). */
  _toView(x, y) {
    const [cx, cy] = this._centre();
    return [this.vw / 2 + (x - cx) * this.z, this.vh / 2 + (y - cy) * this.z];
  }

  /** View (CSS px) → image px. */
  _toImage(x, y) {
    const [cx, cy] = this._centre();
    return [cx + (x - this.vw / 2) / this.z, cy + (y - this.vh / 2) / this.z];
  }

  _shapePath(ctx, k, crop, inset = 0) {
    const { r, w, h, shape } = crop;
    const [vx, vy] = this._toView(crop.cx, crop.cy);
    const z = this.z * k, cx = vx * k, cy = vy * k;
    if (shape === 'rect') {
      const b = Math.min(w, h) / 2 * inset;
      ctx.rect(cx - (w / 2 - b) * z, cy - (h / 2 - b) * z, (w - 2 * b) * z, (h - 2 * b) * z);
    } else {
      ctx.moveTo(cx + r * (1 - inset) * z, cy);
      ctx.arc(cx, cy, r * (1 - inset) * z, 0, Math.PI * 2);
    }
  }

  _draw() {
    if (!this.isOpen) return;
    const ctx = this.canvas.getContext('2d');
    const k = this.canvas.width / this.vw; // device px per CSS px
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.mode === 'bg' || !this.img) {
      // The background as it lands on the design: colour, image and scenery.
      const src = this.hooks.backgroundCanvas();
      if (src) ctx.drawImage(src, 0, 0, this.canvas.width, this.canvas.height);
      return;
    }
    const iw = this.img.naturalWidth, ih = this.img.naturalHeight;
    const [x0, y0] = this._toView(0, 0);
    const ix = x0 * k, iy = y0 * k, iW = iw * this.z * k, iH = ih * this.z * k;
    // Checkerboard under the image so transparent areas are visible.
    ctx.save();
    ctx.beginPath(); ctx.rect(ix, iy, iW, iH); ctx.clip();
    const sq = 12 * k;
    for (let y = 0; y < this.canvas.height; y += sq) {
      for (let x = 0; x < this.canvas.width; x += sq) {
        ctx.fillStyle = Math.round((x + y) / sq) % 2 ? '#666' : '#444';
        ctx.fillRect(x, y, sq, sq);
      }
    }
    ctx.restore();
    ctx.drawImage(this.img, ix, iy, iW, iH);
    const active = this.crop;
    ctx.save();
    if (active) {
      // Dim everything outside the active cut.
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath();
      ctx.rect(0, 0, this.canvas.width, this.canvas.height);
      this._shapePath(ctx, k, active);
      ctx.fill('evenodd');
    }
    // Every other cut-out from this image in gray, the active one in blue on top.
    for (const it of this.cuts()) {
      if (it === this.active || !it.crop) continue;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 4 * k;
      ctx.beginPath(); this._shapePath(ctx, k, it.crop); ctx.stroke();
      ctx.strokeStyle = '#a4a9b6';
      ctx.lineWidth = 2 * k;
      ctx.beginPath(); this._shapePath(ctx, k, it.crop); ctx.stroke();
    }
    if (active) {
      ctx.strokeStyle = '#00aaff';
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      this._shapePath(ctx, k, active);
      ctx.stroke();
      if (active.fade !== 'none' && active.feather > 0) {
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        this._shapePath(ctx, k, active, active.feather / 100);
        ctx.stroke();
      }
    }
    ctx.restore();
    if (!active) return;
    const pv = this.previewCanvas;
    const out = renderCut(this.img, active, pv.width);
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

  /** The top-most cut-out (other than `except`) whose shape covers view point (x, y). */
  _cutAt(x, y, except = null) {
    const [px, py] = this._toImage(x, y);
    const cuts = this.cuts();
    for (let i = cuts.length - 1; i >= 0; i--) {
      const c = cuts[i].crop;
      if (cuts[i] === except || !c) continue;
      const inside = c.shape === 'rect'
        ? Math.abs(px - c.cx) <= c.w / 2 && Math.abs(py - c.cy) <= c.h / 2
        : Math.hypot(px - c.cx, py - c.cy) <= c.r;
      if (inside) return cuts[i];
    }
    return null;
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
    if (!this.crop || !this.insideInput.checked) return;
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

  /** After the active crop changed: keep it in bounds, redraw, and update the design. */
  _edited() {
    this._constrain();
    this._draw();
    this._commit();
  }

  _bind() {
    let drag = null;
    const pts = new Map(); // active pointers, for two-finger pinch
    const pinchState = () => {
      const [a, b] = [...pts.values()];
      const [ax, ay] = this._viewPoint(a), [bx, by] = this._viewPoint(b);
      return { dist: Math.max(Math.hypot(bx - ax, by - ay), 1), mx: (ax + bx) / 2, my: (ay + by) / 2 };
    };
    const cutMode = () => this.mode === 'cut' && this.img;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!cutMode()) return;
      pts.set(e.pointerId, e);
      this.canvas.setPointerCapture(e.pointerId);
      const [x, y] = this._viewPoint(e);
      if (!this.crop) { drag = { mode: 'tap', x0: x, y0: y }; return; }
      if (pts.size === 2) {
        // Pinch: spread or squeeze to zoom the image, move both fingers to pan it.
        drag = { mode: 'pinch', g: pinchState(), cx: this.crop.cx, cy: this.crop.cy };
        return;
      }
      if (pts.size > 2 || drag?.mode === 'pinch') return;
      const hit = this._hit(x, y, e.pointerType !== 'mouse');
      drag = hit.mode === 'resize' ? hit : { mode: 'pan', x0: x, y0: y, cx: this.crop.cx, cy: this.crop.cy, moved: false };
      if (drag.mode === 'pan') this.canvas.style.cursor = 'grabbing';
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!cutMode()) return;
      if (pts.has(e.pointerId)) pts.set(e.pointerId, e);
      const [x, y] = this._viewPoint(e);
      const c = this.crop;
      if (!c) {
        this.canvas.style.cursor = this._cutAt(x, y) ? 'pointer' : 'default';
        return;
      }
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
        this._commit();
        return;
      }
      if (!drag || drag.mode === 'tap') {
        const h = this._hit(x, y, false);
        this.canvas.style.cursor = h.mode === 'pan' ? 'grab' : h.rx && h.ry ? 'nwse-resize' : h.rx ? 'ew-resize' : 'ns-resize';
        return;
      }
      if (drag.mode === 'pan') {
        if (Math.hypot(x - drag.x0, y - drag.y0) > 4) drag.moved = true;
        if (!drag.moved) return;
        c.cx = drag.cx - (x - drag.x0) / this.z;
        c.cy = drag.cy - (y - drag.y0) / this.z;
      } else {
        // Rectangle edges: change the proportions, keeping the reticle centred (and inside the view).
        if (drag.rx) c.w = Math.max(16, (2 * Math.min(Math.abs(x - this.vw / 2), this.vw / 2 - 4)) / this.z);
        if (drag.ry) c.h = Math.max(16, (2 * Math.min(Math.abs(y - this.vh / 2), this.vh / 2 - 4)) / this.z);
        if (this.insideInput.checked) { c.w = Math.min(c.w, this.img.naturalWidth); c.h = Math.min(c.h, this.img.naturalHeight); }
      }
      this._edited();
    });
    const end = (e) => {
      pts.delete(e.pointerId);
      const d = drag;
      if (drag?.mode !== 'pinch' || pts.size === 0) drag = null;
      this.canvas.style.cursor = this.crop ? 'grab' : 'default';
      if (e.type !== 'pointerup' || !d || !cutMode()) return;
      // A tap (no drag) on a gray reticle makes it the active one.
      const [x, y] = this._viewPoint(e);
      if (d.mode === 'tap' && Math.hypot(x - d.x0, y - d.y0) < 6) {
        const hit = this._cutAt(x, y);
        if (hit) this._setActive(hit);
      } else if (d.mode === 'pan' && !d.moved) {
        const [px, py] = this._toImage(x, y);
        const c = this.crop, insideActive = c.shape === 'rect'
          ? Math.abs(px - c.cx) <= c.w / 2 && Math.abs(py - c.cy) <= c.h / 2
          : Math.hypot(px - c.cx, py - c.cy) <= c.r;
        const hit = insideActive ? null : this._cutAt(x, y, this.active);
        if (hit) this._setActive(hit);
      }
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.addEventListener('wheel', (e) => {
      if (!cutMode() || !this.crop) return;
      e.preventDefault();
      // Scrolling up zooms in (the cut takes in less of the image), scrolling down zooms out.
      this._zoomBy(Math.exp(-e.deltaY * 0.001));
      this._edited();
    }, { passive: false });

    this.featherInput.addEventListener('input', () => { if (!this.crop) return; this.crop.feather = numValue(this.featherInput, this.crop.feather); this._draw(); this._commit(); });
    this.fadeInputs.forEach((i) => i.addEventListener('change', () => { if (i.checked && this.crop) { this.crop.fade = i.value; this._draw(); this._commit(); } }));
    this.shapeInputs.forEach((i) => i.addEventListener('change', () => {
      const c = this.crop;
      if (!i.checked || !c) return;
      // Keep the switch size-neutral: the rectangle is the circle's bounding square and back.
      if (i.value === 'rect' && c.shape !== 'rect') { c.w = c.h = c.r * 2; }
      if (i.value === 'circle' && c.shape === 'rect') { c.r = Math.min(c.w, c.h) / 2; }
      c.shape = i.value;
      this._edited();
    }));
    this.insideInput.addEventListener('change', () => { if (this.crop) this._edited(); });
    this.modeInputs.forEach((i) => i.addEventListener('change', () => {
      if (!i.checked || !this.entry || i.value === this.mode) return;
      this._flushCommit();
      this.mode = i.value;
      if (this.mode === 'bg') this._setActive(null, false);
      this.hooks.setBackground(this.entry, this.mode === 'bg');
      this._syncMode();
    }));
    this.addBtn.addEventListener('click', () => {
      if (!this.img) return;
      this._flushCommit();
      this._setActive(null, false); // remembers the active cut's shape, size and fade for the new one
      const item = this.hooks.addCut(this.entry, this.defaultCrop());
      this._setActive(item);
      this.insideInput.checked = true;
    });
    // Close (or Escape, or Back) keeps the changes: one Undo takes them all back.
    this.closeBtn.addEventListener('click', () => this._close());
    this.root.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // the app's own Escape would clear the selection
      this._close();
    });
    window.addEventListener('resize', () => { if (this.isOpen) { this._layout(); this._fitZoom(); this._constrain(); this._draw(); } });
  }
}
