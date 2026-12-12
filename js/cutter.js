// Circle cutter: pick a circular region of an uploaded image and give it a faded border.

const MAX_OUT = 1024;

/** Render a circle cut-out with a fade-to-black / fade-to-white / no-fade border. */
export function renderCircle(img, crop) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const d = Math.max(16, Math.min(Math.round(crop.r * 2), MAX_OUT));
  const c = document.createElement('canvas');
  c.width = c.height = d;
  const ctx = c.getContext('2d');
  const r = d / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(r, r, r, 0, Math.PI * 2);
  ctx.clip();
  // Fill the circle first so parts of the circle outside the image aren't transparent.
  ctx.fillStyle = crop.fade === 'white' ? '#fff' : '#000';
  ctx.fillRect(0, 0, d, d);
  const s = d / (crop.r * 2);
  ctx.drawImage(img, 0, 0, iw, ih, (r - crop.cx * s), (r - crop.cy * s), iw * s, ih * s);
  if (crop.fade !== 'none' && crop.feather > 0) {
    const inner = r * (1 - crop.feather / 100);
    const rgb = crop.fade === 'white' ? '255,255,255' : '0,0,0';
    const grad = ctx.createRadialGradient(r, r, inner, r, r, r);
    // Smooth (ease-in-out) ramp from clear to solid.
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const a = t * t * (3 - 2 * t);
      grad.addColorStop(t, `rgba(${rgb},${a.toFixed(3)})`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, d, d);
  }
  ctx.restore();
  return c;
}

export class CircleCutter {
  constructor(root) {
    this.root = root;
    this.canvas = root.querySelector('#cutCanvas');
    this.previewCanvas = root.querySelector('#cutPreview');
    this.featherInput = root.querySelector('#cutFeather');
    this.featherOut = root.querySelector('#cutFeatherOut');
    this.fadeInputs = [...root.querySelectorAll('input[name="cutFade"]')];
    this.okBtn = root.querySelector('#cutOk');
    this.cancelBtn = root.querySelector('#cutCancel');
    this._resolve = null;
    this._bind();
  }

  /** Open the cutter. Resolves with {crop, canvas} or null if cancelled. */
  open(img, crop) {
    this.img = img;
    const iw = img.naturalWidth, ih = img.naturalHeight;
    this.crop = crop
      ? { ...crop }
      : { cx: iw / 2, cy: ih / 2, r: Math.min(iw, ih) * 0.45, fade: 'black', feather: 25 };
    this.featherInput.value = this.crop.feather;
    this.fadeInputs.forEach((i) => (i.checked = i.value === this.crop.fade));
    this.okBtn.textContent = crop ? 'Update circle' : 'Add circle to design';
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

  _draw() {
    const ctx = this.canvas.getContext('2d');
    const k = this.canvas.width / this.img.naturalWidth;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.img, 0, 0, this.canvas.width, this.canvas.height);
    const { cx, cy, r } = this.crop;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.rect(0, 0, this.canvas.width, this.canvas.height);
    ctx.arc(cx * k, cy * k, r * k, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#00aaff';
    ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.beginPath();
    ctx.arc(cx * k, cy * k, r * k, 0, Math.PI * 2);
    ctx.stroke();
    if (this.crop.fade !== 'none' && this.crop.feather > 0) {
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(cx * k, cy * k, r * k * (1 - this.crop.feather / 100), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    this.featherOut.textContent = `${this.crop.feather}%`;
    const out = renderCircle(this.img, this.crop);
    const pctx = this.previewCanvas.getContext('2d');
    pctx.clearRect(0, 0, this.previewCanvas.width, this.previewCanvas.height);
    pctx.drawImage(out, 0, 0, this.previewCanvas.width, this.previewCanvas.height);
  }

  _imgPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return [(e.clientX - rect.left) / this.scale, (e.clientY - rect.top) / this.scale];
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
        // Pinch: spread or squeeze to resize the circle, move both fingers to move it.
        drag = { mode: 'pinch', g: pinchState(), r: this.crop.r, cx: this.crop.cx, cy: this.crop.cy };
        return;
      }
      if (pts.size > 2 || drag?.mode === 'pinch') return;
      const [x, y] = this._imgPoint(e);
      const { cx, cy, r } = this.crop;
      const d = Math.hypot(x - cx, y - cy);
      const edgeTol = (e.pointerType === 'mouse' ? 12 : 24) / this.scale;
      if (Math.abs(d - r) < edgeTol) drag = { mode: 'resize' };
      else if (d < r) drag = { mode: 'move', dx: x - cx, dy: y - cy };
      else { this.crop.cx = x; this.crop.cy = y; drag = { mode: 'move', dx: 0, dy: 0 }; this._draw(); }
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, e);
      if (drag?.mode === 'pinch') {
        if (pts.size < 2) return;
        const g = pinchState();
        this.crop.r = Math.max(8, drag.r * (g.dist / drag.g.dist));
        this.crop.cx = drag.cx + g.mx - drag.g.mx;
        this.crop.cy = drag.cy + g.my - drag.g.my;
        this._draw();
        return;
      }
      const [x, y] = this._imgPoint(e);
      const { cx, cy, r } = this.crop;
      if (!drag) {
        const d = Math.hypot(x - cx, y - cy);
        this.canvas.style.cursor = Math.abs(d - r) < 12 / this.scale ? 'nwse-resize' : d < r ? 'move' : 'crosshair';
        return;
      }
      if (drag.mode === 'move') { this.crop.cx = x - drag.dx; this.crop.cy = y - drag.dy; }
      else this.crop.r = Math.max(8, Math.hypot(x - cx, y - cy));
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
      this.crop.r = Math.max(8, this.crop.r * Math.exp(-e.deltaY * 0.001));
      this._draw();
    }, { passive: false });

    this.featherInput.addEventListener('input', () => { this.crop.feather = +this.featherInput.value; this._draw(); });
    this.fadeInputs.forEach((i) => i.addEventListener('change', () => { if (i.checked) { this.crop.fade = i.value; this._draw(); } }));
    this.okBtn.addEventListener('click', () => this._close({ crop: { ...this.crop }, canvas: renderCircle(this.img, this.crop) }));
    this.cancelBtn.addEventListener('click', () => this._close(null));
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') this._close(null); });
    window.addEventListener('resize', () => { if (!this.root.hidden) { this._layout(); this._draw(); } });
  }
}
