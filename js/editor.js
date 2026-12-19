// The 2D design ("lithophane source") editor.
import { drawScenery, defaultLayers } from './scenery.js';
import { levelledBackground } from './levels.js';
import { frameAt, planeToCanvas, canvasToPlane, warpRaster } from './spherewarp.js';
// The source is an equirectangular image (2:1) that wraps once around the sphere.

export const SRC_W = 2048;
export const SRC_H = 1024;

let nextId = 1;
export const newId = () => nextId++;
export const bumpId = (n) => { nextId = Math.max(nextId, n + 1); };

const HANDLE = 14; // handle size in display px
export const RIBBON_RATIO = 2; // a rectangle this many times longer than wide can lie as a ribbon
export const DEFAULT_BANDS = { cutTop: 0, fadeTop: 0, fadeBottom: 1, cutBottom: 1 };
export const BAND_KEYS = ['cutTop', 'fadeTop', 'fadeBottom', 'cutBottom'];
const BAND_TAB = 46; // width of the grab tab at each end of a band line, css px

export class Designer extends EventTarget {
  constructor(displayCanvas) {
    super();
    this.display = displayCanvas;
    this.source = document.createElement('canvas');
    this.source.width = SRC_W;
    this.source.height = SRC_H;
    this.sctx = this.source.getContext('2d', { willReadFrequently: true });

    this.bg = { color: '#5d5d5d', image: null, src: null, libId: null, fit: 'cover', offsetX: 0, offsetY: 0, zoom: 1, wrap: true };
    // Background borders, as fractions of the height, top to bottom:
    // solid colour above cutTop, image fades in until fadeTop, fades out from fadeBottom, solid below cutBottom.
    this.bands = { ...DEFAULT_BANDS };
    this.layers = defaultLayers(); // procedural scenery layers, drawn over the background
    this.items = [];
    this.selectedId = null;      // the primary selection: the one with handles and shown in the panel
    this.selectedIds = new Set(); // every selected item (includes selectedId)
    this.multiMode = false;       // touch "Select" mode: taps add or remove items instead of replacing
    // Items, stars and snowflakes always lie flat on the sphere (no longer a user option).
    this.roundOnSphere = true;
    this.guides = { theta0: 0, theta1: Math.PI, collarTop: -1, collarBottom: 10 };
    this.grayscale = false;
    // Trial option: long rectangle cut-outs (2:1 or longer) lie as a ribbon like text does.
    this.ribbonRects = false;

    this._dirty = true;
    this._drag = null;
    this._bindPointer();
    new ResizeObserver(() => this.redrawDisplay()).observe(this.display);
  }

  // ---------- model helpers ----------
  get selected() { return this.items.find((i) => i.id === this.selectedId) || null; }
  /** Every selected item, in layer order (bottom first). */
  get selectedItems() { return this.items.filter((i) => this.selectedIds.has(i.id)); }
  isSelected(id) { return this.selectedIds.has(id); }

  /** Select just this item (or nothing). */
  select(id) {
    this.setSelection(id == null ? [] : [id], id);
  }

  /** Replace the selection. `primary` gets the handles and the panel (defaults to the last id). */
  setSelection(ids, primary = ids[ids.length - 1]) {
    this.selectedIds = new Set(ids.filter((id) => this.items.some((i) => i.id === id)));
    this.selectedId = this.selectedIds.has(primary) ? primary : [...this.selectedIds].pop() ?? null;
    this.redrawDisplay();
    this.dispatchEvent(new Event('selection'));
  }

  /** Add an item to the selection, or take it out if it's already in. */
  toggleSelect(id) {
    const ids = [...this.selectedIds];
    if (this.selectedIds.has(id)) this.setSelection(ids.filter((x) => x !== id), this.selectedId === id ? undefined : this.selectedId);
    else this.setSelection([...ids, id], id);
  }

  selectAll() { this.setSelection(this.items.map((i) => i.id), this.selectedId ?? undefined); }

  setMultiMode(on) {
    this.multiMode = !!on;
    this.dispatchEvent(new Event('multimode'));
  }

  addItem(item) {
    this.items.push(item);
    this.selectedId = item.id;
    this.selectedIds = new Set([item.id]);
    this.changed();
    this.dispatchEvent(new Event('selection'));
  }

  removeItem(id) {
    this.items = this.items.filter((i) => i.id !== id);
    this.selectedIds.delete(id);
    if (this.selectedId === id) this.selectedId = [...this.selectedIds].pop() ?? null;
    this.changed();
    this.dispatchEvent(new Event('selection'));
  }

  moveItem(id, delta) {
    const i = this.items.findIndex((x) => x.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= this.items.length) return;
    [this.items[i], this.items[j]] = [this.items[j], this.items[i]];
    this.changed();
    this.dispatchEvent(new Event('selection'));
  }

  /** Call after any change to the design. Re-renders source and notifies listeners. */
  changed() {
    this.renderSource();
    this.redrawDisplay();
    this.dispatchEvent(new Event('change'));
  }

  // ---------- geometry of items ----------
  /** Horizontal stretch at a given y so shapes stay round once wrapped onto the sphere. */
  stretchAt(y) {
    if (!this.roundOnSphere) return 1;
    // The canvas spans the whole sphere: pole to pole vertically, 360° across (2:1, so equal
    // radians per px both ways). A circle of latitude shrinks by sin(theta).
    const theta = (y / SRC_H) * Math.PI;
    return Math.min(1 / Math.max(Math.sin(theta), 1e-3), 4);
  }

  /** Unrotated, unstretched half extents of an item in source px. */
  halfSize(item) {
    if (item.type === 'circle') {
      // Cut-outs: `size` is the longer side; rectangles keep their aspect ratio.
      const cw = item.canvas?.width || 1, ch = item.canvas?.height || 1, m = Math.max(cw, ch);
      return [(item.size / 2) * (cw / m), (item.size / 2) * (ch / m)];
    }
    if (item.type === 'text') {
      const m = this._measureText(item);
      return [m.w / 2, m.h / 2];
    }
    return [0, 0];
  }

  _font(item) { return `${item.italic ? 'italic ' : ''}${item.weight} ${item.size}px "${item.font}", sans-serif`; }

  _measureText(item) {
    const ctx = this.sctx;
    ctx.save();
    ctx.font = this._font(item);
    const lines = item.text.split('\n');
    const lh = item.size * (item.lineHeight || 1.15);
    let w = 0;
    for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
    ctx.restore();
    const pad = (item.stroke || 0) + item.size * 0.1;
    return { w: Math.max(w, item.size * 0.5) + pad * 2, h: lh * lines.length + pad * 2, lines, lh };
  }

  /** Offset of a source point from an item's centre in the item's own px, before rotation. */
  _offset(item, px, py) {
    if (this.roundOnSphere) return canvasToPlane(this._frame(item), px, py);
    let dx = px - item.x;
    if (dx > SRC_W / 2) dx -= SRC_W; else if (dx < -SRC_W / 2) dx += SRC_W;
    return [dx, py - item.y];
  }

  /** Convert a source-space point into an item's local (unrotated, unstretched) coordinates. */
  toLocal(item, px, py) {
    if (this.roundOnSphere) {
      // The item lies flat on the sphere at its centre (see spherewarp.js).
      const [dx, dy] = this._offset(item, px, py);
      const a = (-item.rotation * Math.PI) / 180;
      return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
    }
    let best = null;
    for (const shift of [0, -SRC_W, SRC_W]) {
      const dx = px + shift - item.x;
      const dy = py - item.y;
      const a = (-item.rotation * Math.PI) / 180;
      const lx = dx * Math.cos(a) - dy * Math.sin(a);
      const ly = dx * Math.sin(a) + dy * Math.cos(a);
      if (!best || Math.hypot(lx, ly) < Math.hypot(best[0], best[1])) best = [lx, ly];
    }
    return best;
  }

  /** Local item coordinates → source coordinates. */
  toSource(item, lx, ly, nearX) {
    const a = (item.rotation * Math.PI) / 180;
    const x = lx * Math.cos(a) - ly * Math.sin(a);
    const y = lx * Math.sin(a) + ly * Math.cos(a);
    if (this.roundOnSphere) return planeToCanvas(this._frame(item), x, y, nearX);
    return [item.x + x, item.y + y];
  }

  /**
   * The direction (degrees, like rotation) an item lies along as a band on the sphere, or null for a flat
   * sticker. Text always runs along its baseline. With ribbonRects on, a rectangle cut-out at least twice as
   * long as it is wide runs along its long side; squarish rectangles and circles stay stickers.
   */
  bandAngle(item) {
    const rot = item.rotation || 0;
    if (item.type === 'text') return rot;
    if (!this.ribbonRects || item.type !== 'circle' || item.crop?.shape !== 'rect') return null;
    const [hw, hh] = this.halfSize(item);
    if (hw >= RIBBON_RATIO * hh) return rot;
    if (hh >= RIBBON_RATIO * hw) return rot + 90;
    return null;
  }

  /** How an item lies on the sphere: as a (bendable) band along its length (see bandAngle), or as a flat sticker. */
  _frame(item) {
    const band = this.bandAngle(item);
    return frameAt(SRC_W, SRC_H, item.x, item.y, band == null ? undefined : { band, bend: item.bend || 0 });
  }

  /** An item's box outline in source px, edges subdivided so it follows the sphere warp. */
  _outline(item) {
    const [hw, hh] = this.halfSize(item);
    const N = this.roundOnSphere ? 16 : 1;
    const pts = [];
    const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
    for (let c = 0; c < 4; c++) {
      const [x0, y0] = corners[c], [x1, y1] = corners[(c + 1) % 4];
      for (let i = 0; i < N; i++) {
        // Unwrap each point next to the previous one so the outline stays continuous.
        pts.push(this.toSource(item, x0 + ((x1 - x0) * i) / N, y0 + ((y1 - y0) * i) / N, pts.length ? pts[pts.length - 1][0] : item.x));
      }
    }
    return pts;
  }

  /** The item drawn flat and unrotated at 1 source px per px, cached until it changes. */
  _flatRaster(it) {
    const [hw, hh] = this.halfSize(it);
    const w = Math.max(1, Math.ceil(hw * 2)), h = Math.max(1, Math.ceil(hh * 2));
    const key = it.type === 'circle'
      ? `c|${w}|${h}`
      : `t|${w}|${h}|${this._font(it)}|${it.text}|${it.align}|${it.lineHeight}|${it.color}|${it.stroke}|${it.strokeColor}`;
    const c = this._rasters?.get(it);
    if (c && c.key === key && c.src === it.canvas) return c.data;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.translate(w / 2, h / 2);
    if (it.type === 'circle') ctx.drawImage(it.canvas, -hw, -hh, hw * 2, hh * 2);
    else this._drawText(ctx, it);
    const data = ctx.getImageData(0, 0, w, h);
    (this._rasters ||= new WeakMap()).set(it, { key, src: it.canvas, data });
    return data;
  }

  hitTest(px, py) {
    for (let k = this.items.length - 1; k >= 0; k--) {
      const it = this.items[k];
      if (it.hidden) continue;
      const [lx, ly] = this.toLocal(it, px, py);
      const [hw, hh] = this.halfSize(it);
      const round = it.type === 'circle' && it.crop?.shape !== 'rect';
      if (round ? Math.hypot(lx, ly) <= hw : Math.abs(lx) <= hw && Math.abs(ly) <= hh) return it;
    }
    return null;
  }

  // ---------- rendering ----------
  renderSource() {
    if (this.beforeRender) this.beforeRender(); // e.g. copy linked layer settings
    const ctx = this.sctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.bg.color;
    ctx.fillRect(0, 0, SRC_W, SRC_H);
    if (this.bg.image) {
      if (!this._bgLayer) {
        this._bgLayer = document.createElement('canvas');
        this._bgLayer.width = SRC_W;
        this._bgLayer.height = SRC_H;
      }
      const lctx = this._bgLayer.getContext('2d');
      lctx.globalCompositeOperation = 'source-over';
      lctx.clearRect(0, 0, SRC_W, SRC_H);
      const { x, y, w, h } = this.bgRect();
      // Optionally repeat horizontally so a shifted background still wraps all the way round.
      const reps = this.bg.wrap ? Math.ceil(SRC_W / w) + 1 : 0;
      for (let k = -reps; k <= reps; k++) {
        const dx = x + k * w;
        if (dx + w < 0 || dx > SRC_W) continue;
        lctx.drawImage(levelledBackground(this.bg.image, this.bg.levels), dx, y, w, h);
      }
      // Fade the image into the background colour at the top and bottom borders.
      const b = this.bands;
      if (b.cutTop > 0 || b.fadeTop > 0 || b.fadeBottom < 1 || b.cutBottom < 1) {
        const g = lctx.createLinearGradient(0, 0, 0, SRC_H);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(b.cutTop, 'rgba(0,0,0,0)');
        g.addColorStop(b.fadeTop, 'rgba(0,0,0,1)');
        g.addColorStop(b.fadeBottom, 'rgba(0,0,0,1)');
        g.addColorStop(b.cutBottom, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        lctx.globalCompositeOperation = 'destination-in';
        lctx.fillStyle = g;
        lctx.fillRect(0, 0, SRC_W, SRC_H);
        lctx.globalCompositeOperation = 'source-over';
      }
      ctx.drawImage(this._bgLayer, 0, 0);
    }
    ctx.drawImage(this._sceneryLayer(), 0, 0);
    // Keep a copy of the background on its own (colour, image, scenery) for the image dialog.
    if (!this.bgCanvas) {
      this.bgCanvas = document.createElement('canvas');
      this.bgCanvas.width = SRC_W;
      this.bgCanvas.height = SRC_H;
    }
    this.bgCanvas.getContext('2d').drawImage(this.source, 0, 0);
    for (const it of this.items) if (!it.hidden) this._drawItem(ctx, it);
    ctx.restore();
  }

  /** The scenery layers on a transparent canvas, redrawn only when their settings change. */
  _sceneryLayer() {
    const key = JSON.stringify([this.layers, this.roundOnSphere]);
    if (this._scenery?.key === key) return this._scenery.canvas;
    const canvas = this._scenery?.canvas || document.createElement('canvas');
    canvas.width = SRC_W; canvas.height = SRC_H; // also clears it
    const ctx = canvas.getContext('2d');
    // Suns, stars, clouds and snowflakes lie flat on the sphere like items do (see spherewarp.js).
    const place = this.roundOnSphere ? (x, y, reach, rot, draw) => {
      const n = Math.max(1, Math.ceil(reach * 2) + 2);
      const fc = document.createElement('canvas');
      fc.width = fc.height = n;
      const fctx = fc.getContext('2d', { willReadFrequently: true });
      fctx.translate(n / 2, n / 2);
      draw(fctx);
      this._blitWarped(ctx, fctx.getImageData(0, 0, n, n), x, y, (rot * 180) / Math.PI, 1);
    } : null;
    drawScenery(ctx, this.layers, SRC_W, SRC_H, (y) => this.stretchAt(y), place);
    this._scenery = { key, canvas };
    return canvas;
  }

  /** Where the background image is drawn (source px), after fit, zoom and shift. */
  bgRect() {
    const img = this.bg.image;
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    let w, h;
    if (this.bg.fit === 'stretch') { w = SRC_W; h = SRC_H; }
    else {
      const s = this.bg.fit === 'contain' ? Math.min(SRC_W / iw, SRC_H / ih) : Math.max(SRC_W / iw, SRC_H / ih);
      w = iw * s; h = ih * s;
    }
    const z = this.bg.zoom || 1;
    w *= z; h *= z;
    return { x: SRC_W / 2 + (this.bg.offsetX || 0) - w / 2, y: SRC_H / 2 + (this.bg.offsetY || 0) - h / 2, w, h };
  }

  /** Zoom the background about a source-space point, keeping that point fixed. */
  zoomBackground(factor, px = SRC_W / 2, py = SRC_H / 2) {
    const z0 = this.bg.zoom || 1;
    const z1 = Math.min(Math.max(z0 * factor, 0.1), 10);
    const cx = SRC_W / 2 + this.bg.offsetX, cy = SRC_H / 2 + this.bg.offsetY;
    this.bg.offsetX = px - (px - cx) * (z1 / z0) - SRC_W / 2;
    this.bg.offsetY = py - (py - cy) * (z1 / z0) - SRC_H / 2;
    this.bg.zoom = z1;
    this.changed();
    this.dispatchEvent(new Event('bgedit'));
  }

  _drawItem(ctx, it) {
    if (this.roundOnSphere) { this._drawItemOnSphere(ctx, it); return; }
    const [hw, hh] = this.halfSize(it);
    const sx = 1;
    // Draw up to three copies so items crossing the left/right edge wrap around the seam.
    const reach = Math.hypot(...this.halfSize(it)) * sx;
    for (const shift of [0, -SRC_W, SRC_W]) {
      const cx = it.x + shift;
      if (cx + reach < 0 || cx - reach > SRC_W) continue;
      ctx.save();
      ctx.translate(cx, it.y);
      ctx.scale(sx, 1);
      ctx.rotate((it.rotation * Math.PI) / 180);
      ctx.globalAlpha = it.opacity ?? 1;
      if (it.type === 'circle') {
        ctx.drawImage(it.canvas, -hw, -hh, hw * 2, hh * 2);
      } else if (it.type === 'text') {
        this._drawText(ctx, it);
      }
      ctx.restore();
    }
  }

  /** Warp the flat item onto the equirectangular canvas so it looks undistorted on the sphere. */
  _drawItemOnSphere(ctx, it) {
    this._blitWarped(ctx, this._flatRaster(it), it.x, it.y, it.rotation || 0, it.opacity ?? 1, this._frame(it));
  }

  /** Lay a flat raster (centred on its middle) on the sphere at source point (cx, cy). */
  _blitWarped(ctx, flat, cx, cy, rotDeg, alpha, frame = frameAt(SRC_W, SRC_H, cx, cy)) {
    const { image, x, y } = warpRaster(frame, flat, rotDeg);
    if (!this._warpCanvas) this._warpCanvas = document.createElement('canvas');
    const wc = this._warpCanvas;
    wc.width = image.width; wc.height = image.height;
    wc.getContext('2d').putImageData(image, 0, 0);
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const shift of [0, -SRC_W, SRC_W]) {
      if (x + shift + image.width < 0 || x + shift > SRC_W) continue;
      ctx.drawImage(wc, x + shift, y);
    }
    ctx.restore();
  }

  _drawText(ctx, it) {
    const m = this._measureText(it);
    ctx.font = this._font(it);
    ctx.textBaseline = 'middle';
    ctx.textAlign = it.align || 'center';
    const x = ctx.textAlign === 'left' ? -m.w / 2 + it.size * 0.1 + (it.stroke || 0)
      : ctx.textAlign === 'right' ? m.w / 2 - it.size * 0.1 - (it.stroke || 0) : 0;
    const top = -((m.lines.length - 1) * m.lh) / 2;
    m.lines.forEach((line, i) => {
      const y = top + i * m.lh;
      if (it.stroke > 0) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = it.stroke * 2;
        ctx.strokeStyle = it.strokeColor || '#000000';
        ctx.strokeText(line, x, y);
      }
      ctx.fillStyle = it.color;
      ctx.fillText(line, x, y);
    });
  }

  redrawDisplay() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = null; this._paintDisplay(); });
  }

  _paintDisplay() {
    const c = this.display;
    const dpr = window.devicePixelRatio || 1;
    const cw = c.clientWidth, ch = c.clientHeight;
    if (!cw || !ch) return;
    if (c.width !== Math.round(cw * dpr) || c.height !== Math.round(ch * dpr)) {
      c.width = Math.round(cw * dpr);
      c.height = Math.round(ch * dpr);
    }
    const ctx = c.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.filter = this.grayscale ? 'grayscale(1)' : 'none';
    ctx.drawImage(this.source, 0, 0, c.width, c.height);
    ctx.filter = 'none';
    const k = c.width / SRC_W; // source px → canvas px
    ctx.scale(k, k);

    // Parts of the sphere this model doesn't print as lithophane: openings and the String Light
    // cap (darker, labelled), and solid collars next to openings (lighter).
    const g = this.guides;
    const yOf = (theta) => (theta / Math.PI) * SRC_H;
    ctx.fillStyle = 'rgba(40, 40, 40, 0.45)';
    if (g.collarTop > 0) ctx.fillRect(0, yOf(g.theta0), SRC_W, yOf(g.collarTop) - yOf(g.theta0));
    if (g.collarBottom < Math.PI) ctx.fillRect(0, yOf(g.collarBottom), SRC_W, yOf(g.theta1) - yOf(g.collarBottom));
    const unused = [
      [0, yOf(g.theta0), g.model === 'stringlight' ? 'String Light cap' : 'Top opening'],
      [yOf(g.theta1), SRC_H, 'Tealight opening'],
    ];
    ctx.font = `${Math.round(13 * dpr / k)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [y0, y1, label] of unused) {
      if (y1 - y0 < 1) continue;
      ctx.fillStyle = 'rgba(20, 20, 24, 0.72)';
      ctx.fillRect(0, y0, SRC_W, y1 - y0);
      if ((y1 - y0) * k > 14) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        const text = `${label} (not printed)`;
        // 13 css px, shrunk to fit between the border tabs on a narrow (phone) canvas.
        const fit = (SRC_W * 0.5 - 2 * BAND_TAB * dpr / k) / ctx.measureText(text).width;
        if (fit < 1) ctx.font = `${Math.max(1, Math.floor(13 * dpr / k * fit))}px system-ui, sans-serif`;
        for (const x of [SRC_W * 0.25, SRC_W * 0.75]) ctx.fillText(text, x, (y0 + y1) / 2);
      }
    }

    // Guides: equator and front centre line.
    ctx.lineWidth = 1 / k;
    ctx.strokeStyle = 'rgba(0, 170, 255, 0.6)';
    ctx.setLineDash([8 / k, 6 / k]);
    ctx.beginPath();
    const yEq = yOf(Math.PI / 2);
    if (yEq > 0 && yEq < SRC_H) { ctx.moveTo(0, yEq); ctx.lineTo(SRC_W, yEq); }
    ctx.moveTo(SRC_W / 2, 0); ctx.lineTo(SRC_W / 2, SRC_H);
    ctx.stroke();
    ctx.setLineDash([]);

    // Background border lines (only meaningful with a background image).
    if (this.bg.image) {
      const u = dpr / k; // source px per css px
      const tab = BAND_TAB * u;
      ctx.font = `600 ${12 * u}px system-ui, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      for (const key of BAND_KEYS) {
        const y = Math.min(Math.max(this.bands[key] * SRC_H, 1 / k), SRC_H - 1 / k);
        const cut = key.startsWith('cut');
        ctx.strokeStyle = cut ? '#ffb65c' : '#7ee08a';
        ctx.lineWidth = 2 / k;
        ctx.setLineDash(cut ? [] : [6 / k, 4 / k]);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(SRC_W, y); ctx.stroke();
        ctx.setLineDash([]);
        // One square tab per line, sitting on top of it: cut lines on the left, fade lines on the right.
        const { x: tx, y: ty } = this._bandTab(key, tab);
        ctx.fillStyle = cut ? '#ffb65c' : '#7ee08a';
        ctx.fillRect(tx, ty, tab, tab);
        ctx.fillStyle = '#111';
        ctx.fillText(cut ? 'cut' : 'fade', tx + tab / 2, ty + tab / 2);
      }
      ctx.textAlign = 'start';
    }

    // Selection outlines; handles only when a single item is selected.
    for (const other of this.selectedItems) {
      if (other.hidden) continue;
      if (other.id === this.selectedId && this.selectedIds.size === 1) continue;
      const corners = this._outline(other);
      ctx.strokeStyle = '#00aaff';
      ctx.lineWidth = (other.id === this.selectedId ? 3 : 2) / k;
      ctx.setLineDash(other.id === this.selectedId ? [] : [10 / k, 6 / k]);
      for (const shift of [0, -SRC_W, SRC_W]) {
        ctx.beginPath();
        corners.forEach(([x, y], i) => (i ? ctx.lineTo(x + shift, y) : ctx.moveTo(x + shift, y)));
        ctx.closePath();
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    const it = this.selectedIds.size === 1 ? this.selected : null;
    if (it && !it.hidden) {
      const [hw, hh] = this.halfSize(it);
      const corners = this._outline(it);
      ctx.strokeStyle = '#00aaff';
      ctx.lineWidth = 2 / k;
      for (const shift of [0, -SRC_W, SRC_W]) {
        ctx.beginPath();
        corners.forEach(([x, y], i) => (i ? ctx.lineTo(x + shift, y) : ctx.moveTo(x + shift, y)));
        ctx.closePath();
        ctx.stroke();
      }
      const hs = HANDLE * dpr / k;
      ctx.fillStyle = '#ffffff';
      // Scale handle (bottom-right) and rotate handle (above top centre).
      const [sx, sy] = this.toSource(it, hw, hh);
      ctx.fillRect(sx - hs / 2, sy - hs / 2, hs, hs);
      ctx.strokeRect(sx - hs / 2, sy - hs / 2, hs, hs);
      const [rx, ry] = this.toSource(it, 0, -hh - 30 * dpr / k);
      const [tx, ty] = this.toSource(it, 0, -hh);
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(rx, ry); ctx.stroke();
      ctx.beginPath(); ctx.arc(rx, ry, hs / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  // ---------- pointer interaction ----------
  _toSourcePoint(e) {
    const r = this.display.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * SRC_W, ((e.clientY - r.top) / r.height) * SRC_H];
  }

  _handleAt(px, py, touch = false) {
    const it = this.selectedIds.size === 1 ? this.selected : null;
    if (!it || it.hidden) return null;
    const k = this.display.getBoundingClientRect().width / SRC_W; // source px → css px
    const tol = (touch ? HANDLE * 2 : HANDLE) / k; // fingers need a bigger target
    const [hw, hh] = this.halfSize(it);
    const near = (pt) => [0, -SRC_W, SRC_W].some((s) => Math.hypot(pt[0] + s - px, pt[1] - py) < tol);
    if (near(this.toSource(it, hw, hh))) return 'scale';
    if (near(this.toSource(it, 0, -hh - 30 / k))) return 'rotate';
    return null;
  }

  /** Top-left corner of a border line's square tab (source px): cut tabs at the left edge, fade tabs at the right. */
  _bandTab(key, tab) {
    const y = Math.min(Math.max(this.bands[key] * SRC_H, 0), SRC_H);
    return { x: key.startsWith('cut') ? 0 : SRC_W - tab, y: Math.min(Math.max(y - tab, 0), SRC_H - tab) };
  }

  /** Which background border line is under the pointer, if any. onTabOnly: only the square tabs count. */
  _bandAt(px, py, onTabOnly) {
    if (!this.bg.image) return null;
    const k = this.display.getBoundingClientRect().width / SRC_W;
    const tol = 8 / k;
    const tab = BAND_TAB / k;
    if (onTabOnly) {
      // Inner (fade) lines first, so overlapping lines can always be pulled apart.
      for (const key of ['fadeTop', 'fadeBottom', 'cutTop', 'cutBottom']) {
        const t = this._bandTab(key, tab);
        if (px >= t.x && px <= t.x + tab && py >= t.y && py <= t.y + tab + tol / 2) return key;
      }
      return null;
    }
    let best = null, bestD = Infinity;
    for (const key of BAND_KEYS) {
      const y = Math.min(Math.max(this.bands[key] * SRC_H, 0), SRC_H);
      const d = Math.abs(py - y);
      // Prefer the inner line when lines overlap at the edges, so they can always be pulled apart.
      if (d < tol && (d < bestD || (d === bestD && (key === 'fadeTop' || key === 'fadeBottom')))) { best = key; bestD = d; }
    }
    return best;
  }

  /**
   * Move one border line; lines in its way are pushed along with it. `from` is where the lines
   * were when the drag began, so pushed lines return there as the dragged one backs off.
   */
  setBand(key, frac, from = this.bands) {
    const i = BAND_KEYS.indexOf(key);
    const v = Math.min(Math.max(frac, 0), 1);
    BAND_KEYS.forEach((k, j) => {
      this.bands[k] = j < i ? Math.min(from[k], v) : j > i ? Math.max(from[k], v) : v;
    });
    this.changed();
    this.dispatchEvent(new Event('bgedit'));
  }

  /**
   * Two-finger gesture. On a circle or text (the one being dragged, or the one under the fingers)
   * it scales, rotates and moves that item; on empty space it zooms and pans the background image.
   */
  _startPinch([a, b]) {
    const d0 = this._drag;
    const [mx, my] = this._toSourcePoint({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
    let it = d0?.item || this.hitTest(mx, my);
    if (!it) {
      const [ax, ay] = this._toSourcePoint(a), [bx, by] = this._toSourcePoint(b);
      it = this.hitTest(ax, ay) || this.hitTest(bx, by);
    }
    this._drag = null;
    const g = this._gesture(a, b);
    if (it) {
      if (!this.selectedIds.has(it.id)) this.select(it.id);
      this._pinch = { kind: 'item', item: it, g, size: it.size, rot: it.rotation || 0, x: it.x, y: it.y };
    } else if (this.bg.image) {
      this._pinch = { kind: 'bg', last: g };
    } else {
      this._pinch = { kind: 'none' };
    }
  }

  _gesture(a, b) {
    const [mx, my] = this._toSourcePoint({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
    return {
      dist: Math.max(Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY), 1),
      angle: Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX),
      mx, my,
    };
  }

  _movePinch([a, b]) {
    const p = this._pinch;
    const g = this._gesture(a, b);
    if (p.kind === 'item') {
      const it = p.item;
      it.size = Math.max(8, Math.min(p.size * (g.dist / p.g.dist), SRC_H * 2));
      let deg = p.rot + ((g.angle - p.g.angle) * 180) / Math.PI;
      it.rotation = ((((deg + 180) % 360) + 360) % 360) - 180;
      it.x = ((p.x + g.mx - p.g.mx) % SRC_W + SRC_W) % SRC_W;
      it.y = Math.min(Math.max(p.y + g.my - p.g.my, 0), SRC_H);
      this.changed();
      this.dispatchEvent(new Event('itemedit'));
    } else if (p.kind === 'bg') {
      this.bg.offsetX += g.mx - p.last.mx;
      this.bg.offsetY += g.my - p.last.my;
      this.zoomBackground(g.dist / p.last.dist, g.mx, g.my); // also redraws
      p.last = g;
    }
  }

  _bindPointer() {
    const c = this.display;
    // Active pointers (for two-finger pinch): id -> pointer event.
    const pts = new Map();
    c.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, e);
      c.setPointerCapture(e.pointerId);
      if (pts.size === 2) { this._startPinch([...pts.values()]); return; }
      if (pts.size > 2 || this._pinch) return;
      const [px, py] = this._toSourcePoint(e);
      const handle = this._handleAt(px, py, e.pointerType !== 'mouse');
      const band = handle ? null : this._bandAt(px, py, true) || (!this.hitTest(px, py) && this._bandAt(px, py, false));
      if (band) {
        c.setPointerCapture(e.pointerId);
        this._drag = { mode: 'band', key: band, start: { ...this.bands } };
        return;
      }
      const it = handle ? this.selected : this.hitTest(px, py);
      const additive = e.ctrlKey || e.metaKey || this.multiMode;
      if (!it) {
        if (!additive) this.select(null);
        if (this.bg.image) {
          // Dragging empty space shifts the background image.
          c.setPointerCapture(e.pointerId);
          this._drag = { mode: 'pan', startX: px, startY: py, ox: this.bg.offsetX, oy: this.bg.offsetY };
          c.style.cursor = 'grabbing';
        }
        return;
      }
      const wasSelected = this.selectedIds.has(it.id);
      const wasOnly = wasSelected && this.selectedIds.size === 1;
      // Ctrl/Cmd-click (or Select mode) adds an item; on an item already selected, a tap (no drag) removes it.
      if (!wasSelected) { if (additive) this.toggleSelect(it.id); else this.select(it.id); }
      c.setPointerCapture(e.pointerId);
      const [lx, ly] = this.toLocal(it, px, py);
      this._drag = {
        mode: handle || 'move', item: it, startX: px, startY: py, ox: it.x, oy: it.y,
        startSize: it.size, startDist: Math.max(Math.hypot(lx, ly), 1),
        // Every selected item moves together.
        group: handle ? null : this.selectedItems.map((g) => [g, g.x, g.y]),
        // A tap (no drag) on the only selected item asks to revise it; on one of several selected
        // items it narrows the selection to that item (or, when adding, takes it out).
        tap: wasSelected && !handle ? (additive ? 'toggle' : wasOnly ? 'revise' : 'single') : null,
        cx0: e.clientX, cy0: e.clientY,
      };
      // Touch: holding a finger still on an item for a moment enters Select mode with it selected.
      clearTimeout(this._longPress);
      if (e.pointerType !== 'mouse' && !handle && !this.multiMode) {
        const d = this._drag;
        this._longPress = setTimeout(() => {
          if (this._drag !== d || this._pinch || d.moved) return;
          this._drag = null;
          this.setMultiMode(true);
          if (!this.selectedIds.has(it.id)) this.toggleSelect(it.id);
          else this.setSelection([...this.selectedIds], it.id);
          navigator.vibrate?.(20);
        }, 500);
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, e);
      if (this._pinch) { if (pts.size >= 2) this._movePinch([...pts.values()]); return; }
      const [px, py] = this._toSourcePoint(e);
      const d = this._drag;
      if (!d) {
        const h = this._handleAt(px, py);
        if (!h && (this._bandAt(px, py, true) || (!this.hitTest(px, py) && this._bandAt(px, py, false)))) {
          c.style.cursor = 'ns-resize';
          return;
        }
        c.style.cursor = h === 'scale' ? 'nwse-resize' : h === 'rotate' ? 'grab' : this.hitTest(px, py) ? 'move' : this.bg.image ? 'grab' : 'default';
        return;
      }
      if (!d.moved && Math.hypot(e.clientX - d.cx0, e.clientY - d.cy0) > 6) { d.moved = true; d.tap = null; clearTimeout(this._longPress); }
      if (d.mode === 'move' && !d.moved) return;
      if (d.mode === 'band') {
        this.setBand(d.key, py / SRC_H, d.start);
        return;
      }
      if (d.mode === 'pan') {
        this.bg.offsetX = d.ox + (px - d.startX);
        this.bg.offsetY = d.oy + (py - d.startY);
        this.changed();
        this.dispatchEvent(new Event('bgedit'));
        return;
      }
      const it = d.item;
      if (d.mode === 'move') {
        for (const [g, gx, gy] of d.group || [[it, d.ox, d.oy]]) {
          g.x = (((gx + px - d.startX) % SRC_W) + SRC_W) % SRC_W;
          g.y = Math.min(Math.max(gy + (py - d.startY), 0), SRC_H);
        }
      } else if (d.mode === 'scale') {
        const [lx, ly] = this.toLocal(it, px, py);
        const ratio = Math.hypot(lx, ly) / d.startDist;
        it.size = Math.max(8, Math.min(d.startSize * ratio, SRC_H * 2));
      } else if (d.mode === 'rotate') {
        const [dx, dy] = this._offset(it, px, py);
        let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        it.rotation = ((deg + 540) % 360) - 180;
      }
      this.changed();
      this.dispatchEvent(new Event('itemedit'));
    });
    const end = (e) => {
      pts.delete(e.pointerId);
      const d = this._drag;
      this._drag = null;
      clearTimeout(this._longPress);
      if (e.type === 'pointerup' && d?.tap && !this._pinch && pts.size === 0) {
        if (d.tap === 'revise') this.dispatchEvent(new CustomEvent('revise', { detail: d.item }));
        else if (d.tap === 'toggle') this.toggleSelect(d.item.id);
        else this.select(d.item.id);
      }
      // Stay in pinch mode until every finger lifts, so the last finger doesn't start a drag.
      if (pts.size === 0) this._pinch = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => {
      const [px, py] = this._toSourcePoint(e);
      const hit = this.hitTest(px, py);
      if (!hit || !this.selectedIds.has(hit.id)) {
        // Scrolling over empty space zooms the background image around the pointer.
        if (this.bg.image && !this.hitTest(px, py)) {
          e.preventDefault();
          this.zoomBackground(Math.exp(-e.deltaY * 0.001), px, py);
        }
        return;
      }
      e.preventDefault();
      // Scrolling over a selected item resizes every selected item.
      for (const it of this.selectedItems) it.size = Math.max(8, Math.min(it.size * Math.exp(-e.deltaY * 0.001), SRC_H * 2));
      this.changed();
      this.dispatchEvent(new Event('itemedit'));
    }, { passive: false });
  }
}
