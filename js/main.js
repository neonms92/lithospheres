import { Designer, SRC_W, SRC_H, newId, bumpId, DEFAULT_BANDS, BAND_KEYS } from './editor.js';
import { ImageDialog, renderCut } from './cutter.js';
import { setAutoLevels, ownLevels } from './levels.js';
import { numField, sliderBox, numValue, ICONS } from './numfield.js';
import { FONT_LIST, loadGoogleFont } from './fonts.js';
import { LAYER_DEFS, LAYER_ORDER, LAYER_CONTROLS, defaultLayers } from './scenery.js';
import { SpherePreview } from './preview.js';
import { CutawayView } from './cutaway.js';
import { buildModelMesh, makeBrightnessSampler, meshToBinarySTL, deriveGeometry, rangeAt, contrastLevels, MODELS } from './mesh.js';
import { dialogOpened, showDialog } from './dialogs.js';
import { buildThicknessTest, buildGammaTest, testProblem } from './testmodels.js';

const $ = (id) => document.getElementById(id);
// Every slider is a textbox whose slider pops up while it's focused.
document.querySelectorAll('input.slider-box').forEach(sliderBox);
const AUTOSAVE_KEY = 'lithospheres.autosave.v1';

const designer = new Designer($('designCanvas'));
const preview = new SpherePreview($('preview3d'), designer.source);

/** @type {{id:number,name:string,img:HTMLImageElement,src:string}[]} */
let library = [];

// ---------------------------------------------------------------- parameters
const paramIds = {
  model: 'pModel', tealightDiameter: 'pTealightDia', tealightClearance: 'pTealightClear',
  ringDepth: 'pRingDepth', opening: 'pOpening', overhang: 'pOverhang', gap: 'pGap',
  diameter: 'pDiameter', tMin: 'pTMin', tMax: 'pTMax', topOpening: 'pTop',
  collar: 'pCollar', reliefSide: 'pRelief', gamma: 'pGamma', resolution: 'pResolution', testHole: 'pTestHole',
  topBright: 'pTopBright', bottomDark: 'pBottomDark',
  autoContrast: 'pAutoContrast', contrastClip: 'pContrastClip',
  lightColor: 'pLightColor',
};

function readParams() {
  const p = {};
  for (const [k, id] of Object.entries(paramIds)) {
    const el = $(id);
    p[k] = el.type === 'number' || el.type === 'range' || k === 'resolution' ? parseFloat(el.value) || 0 : el.value;
    if (el.classList.contains('slider-box')) p[k] = numValue(el, parseFloat(DEFAULTS[k])); // typed values stay in range
  }
  p.lightOn = true; // the preview is always lit
  return p;
}

// Defaults come from the HTML, captured before anything (autosave, browser form restore) changes them.
const DEFAULTS = {};
for (const [k, id] of Object.entries(paramIds)) {
  const el = $(id);
  DEFAULTS[k] = el.tagName === 'SELECT' ? [...el.options].find((o) => o.defaultSelected)?.value ?? el.options[0].value : el.defaultValue;
}

/** Set every parameter; anything missing from `p` (e.g. an older project) gets its default. Numbers are clamped. */
function writeParams(p) {
  for (const [k, id] of Object.entries(paramIds)) {
    const el = $(id);
    let v = p[k] ?? DEFAULTS[k];
    if (el.type === 'number' || el.type === 'range') {
      v = parseFloat(v);
      if (!Number.isFinite(v)) v = parseFloat(DEFAULTS[k]);
      if (el.min !== '') v = Math.max(v, parseFloat(el.min));
      if (el.max !== '') v = Math.min(v, parseFloat(el.max));
    }
    el.value = v;
  }
}

// Auto contrast levels of the current design (recomputed when the design or the model changes).
let levels = null, levelsKey = '';
function updateLevels() {
  const p = readParams();
  if (p.autoContrast !== 'on') { levels = null; return; }
  const g = deriveGeometry(p);
  levels = contrastLevels(designer.sctx.getImageData(0, 0, SRC_W, SRC_H).data, SRC_W, SRC_H, g, p.contrastClip / 100);
  levelsKey = JSON.stringify([p.autoContrast, p.contrastClip, g.theta0, g.theta1, g.collarTop, g.collarBottom]);
}
// Re-measure after edits settle (reading the whole design back is too slow for every drag frame).
let levelsTimer = null;
function scheduleLevels() {
  clearTimeout(levelsTimer);
  levelsTimer = setTimeout(() => {
    const before = levels && levels.lo + ',' + levels.hi;
    updateLevels();
    if ((levels && levels.lo + ',' + levels.hi) !== before) { applyParams(); scheduleModelRefresh(); }
  }, 120);
}
/** Parameters plus the design's auto contrast levels: what the preview and the STL are built from. */
function designParams() {
  const p = readParams();
  const g = deriveGeometry(p);
  if (p.autoContrast === 'on' && JSON.stringify([p.autoContrast, p.contrastClip, g.theta0, g.theta1, g.collarTop, g.collarBottom]) !== levelsKey) updateLevels();
  return { ...p, levels: p.autoContrast === 'on' ? levels : null };
}

/**
 * Layers without their own levels follow Auto contrast (see levels.js): when it or its clip changes,
 * re-render those cut-outs (the background image re-levels itself when drawn) and the design.
 */
function syncAutoLevels() {
  const p = readParams();
  if (!setAutoLevels(p.autoContrast === 'on', p.contrastClip / 100)) return;
  for (const it of designer.items) {
    if (it.type !== 'circle' || !it.crop || ownLevels(it.crop.levels)) continue;
    const entry = library.find((l) => l.id === it.libId);
    if (entry) it.canvas = renderCut(entry.img, it.crop);
  }
  designer.renderSource();
  designer.redrawDisplay();
  preview.updateTexture();
  scheduleLevels();
  imageDialog?.redraw();
}

function applyParams() {
  syncAutoLevels();
  const p = designParams();
  const g = deriveGeometry(p);
  designer.guides = g;
  designer.redrawDisplay();
  preview.setParams(p);
  $('help-model').content.querySelector('#modelDesc').textContent = MODELS[g.model].description;
  $('tealightFields').hidden = g.model !== 'tealight';
  $('stringlightFields').hidden = g.model !== 'stringlight';
  $('cutaways').hidden = g.model !== 'stringlight';
  $('collarLabel').hidden = g.model === 'stringlight';
  $('openingLabel').hidden = g.model !== 'stringlight';
  $('topOpeningLabel').hidden = g.model !== 'tealight';
  $('modelHeading').textContent = g.model === 'tealight' ? 'Tealight' : 'String Light ornament';
  const height = (y) => y.toFixed(1);
  if (g.model === 'tealight') {
    const a = g.bottomHole / 2;
    const half = g.Ri * Math.cos(Math.asin(Math.min(a / g.Ri, 1))); // |y| of the flat base plane
    $('modelInfo').textContent = `Hole Ø ${g.bottomHole.toFixed(1)} mm, flat base ring Ø ${(2 * g.R * Math.sin(Math.PI - g.theta1)).toFixed(1)} mm, `
      + `height ${height(g.R + half)} mm. A tealight up to ${height(2 * half)} mm tall (with flame) fits inside.`;
  } else {
    const n = g.neck;
    const capped = n.overhangDeg < (p.overhang || 60) - 0.5
      ? ` (the cap starts at ${n.overhangDeg.toFixed(0)}° because the neck needs the room)` : '';
    $('modelInfo').textContent = `Neck opening Ø ${(2 * n.rTop).toFixed(1)} mm, hook ring Ø ${(2 * n.rOut).toFixed(1)} mm, total height ${height(n.height)} mm, `
      + `max overhang ${n.overhangDeg.toFixed(0)}°${capped}.`
      + (!n.hooks.fits ? ' ⚠ The hooks need an opening of at least 20 mm.'
        : n.fits ? '' : ' ⚠ The neck is too big for this sphere: increase the diameter or shrink the opening.');
  }
  scheduleModelRefresh();
  const warn = [];
  if (p.tMin >= p.tMax) warn.push('Min thickness should be less than max thickness.');
  else if (p.reliefSide === 'internal' && 2 * p.tMin >= p.tMax) warn.push('Internal relief needs a max thickness of more than twice the min.');
  if (p.tMin < 0.5) warn.push('Walls under 0.5 mm may print poorly.');
  $('thicknessWarn').textContent = warn.join(' ');
  $('stlStatus').textContent = '';
  markDirty();
}

for (const id of Object.values(paramIds)) {
  $(id).addEventListener('input', applyParams);
  $(id).addEventListener('change', applyParams);
}
// Each preset's default backlight colour, applied when the preset is picked.
// Phones and tablets have no paste shortcut to speak of, so they get a button that reads the clipboard
// (Clipboard API read(): Safari 13.1+, Chrome 76+, Firefox 127+; the browser asks for permission).
const touchOnly = matchMedia('(pointer: coarse) and (hover: none)').matches;
if (touchOnly) $('uploadLabel').textContent = 'Upload Images…';
if (touchOnly && navigator.clipboard?.read) {
  $('btnPasteClipboard').hidden = false;
  $('btnPasteClipboard').addEventListener('click', async () => {
    let files = [];
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) files.push(new File([await item.getType(type)], `Pasted image ${new Date().toLocaleTimeString()}`, { type }));
      }
    } catch (err) {
      alertMsg("Couldn't read the clipboard. Allow clipboard access when your browser asks, or copy the image again.");
      return;
    }
    if (!files.length) { alertMsg('There is no image on the clipboard. Copy an image first.'); return; }
    const n = await addFilesToLibrary(files);
    if (n) alertMsg(`Pasted ${n} image${n > 1 ? 's' : ''} into the library.`);
  });
}

const PRESET_LIGHT = { tealight: '#ffd9a6', stringlight: '#37aae1' }; // string light: #21a1de, 10% lighter
$('pModel').addEventListener('change', () => {
  const c = PRESET_LIGHT[$('pModel').value];
  if (c) { $('pLightColor').value = c; applyParams(); }
});
$('autoRotate').addEventListener('change', (e) => preview.setAutoRotate(e.target.checked));
$('btnResetCamera').addEventListener('click', () => preview.resetCamera());

// Rebuild the real (draft-resolution) String Light model, for the cap in the backlit preview and the
// Export dialog's cut-aways. The Tealight needs neither.
let modelTimer = null;
function scheduleModelRefresh(delay = 250) {
  clearTimeout(modelTimer);
  modelTimer = setTimeout(refreshModel, delay);
}
function refreshModel() {
  const p = designParams();
  if (p.model !== 'stringlight') return;
  const data = designer.sctx.getImageData(0, 0, SRC_W, SRC_H).data;
  const sample = makeBrightnessSampler(data, SRC_W, SRC_H);
  const mesh = buildModelMesh({ ...p, resolution: Math.max(p.resolution, 0.9) }, sample);
  preview.setModelMesh(mesh);
  if (exportDialog.open) showCutaways();
}

// ---------------------------------------------------------------- design change → preview
designer.addEventListener('change', () => {
  preview.updateTexture();
  scheduleLevels();
  renderLayers();
  markDirty();
});
designer.addEventListener('selection', () => { renderLayers(); renderSelection(); });
designer.addEventListener('itemedit', () => syncSelectionInputs());

$('grayscale').addEventListener('change', (e) => { designer.grayscale = e.target.checked; designer.redrawDisplay(); });
$('ribbonRects').addEventListener('change', (e) => {
  designer.ribbonRects = e.target.checked;
  designer.changed();
  renderSelection(); // Bend comes and goes with it
});

// ---------------------------------------------------------------- images / library
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Downscale very large photos so projects stay a reasonable size. */
async function normaliseUpload(file) {
  const raw = await new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = rej;
    fr.readAsDataURL(file);
  });
  const img = await loadImage(raw);
  const MAX = 3000;
  const s = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
  if (s === 1 && file.size < 4e6) return { img, src: raw };
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s);
  c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const src = c.toDataURL('image/jpeg', 0.92);
  return { img: await loadImage(src), src };
}

/**
 * Add images to the library, each with a default cut-out (a centred circle, or the last cut's
 * remembered shape, size and fade) so it shows up on the sphere straight away, then open the first
 * new one's dialog with that cut-out active.
 */
async function addFilesToLibrary(files) {
  let added = 0, first = null, firstCut = null;
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue;
    try {
      const { img, src } = await normaliseUpload(file);
      const entry = { id: newId(), name: file.name || 'Pasted image', img, src };
      library.push(entry);
      const cut = addDefaultCut(entry);
      if (!first) { first = entry; firstCut = cut; }
      added++;
    } catch (err) {
      alertMsg(`Couldn't read ${file.name || 'the pasted image'}.`);
    }
  }
  if (added) { renderLibrary(); markDirty(); }
  if (first && !imageDialog.isOpen) openImageDialog(first, firstCut);
  return added;
}

// The Background tile's dialog has its own upload: the image goes into the library and becomes the
// background, and the dialog switches to that image (still on Background).
$('bgUpload').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file?.type.startsWith('image/')) return;
  let entry;
  try {
    const { img, src } = await normaliseUpload(file);
    entry = { id: newId(), name: file.name || 'Background image', img, src };
  } catch { alertMsg(`Couldn't read ${file.name}.`); return; }
  library.push(entry);
  setBackgroundImage(entry, true);
  renderLibrary();
  markDirty();
  openImageDialog(entry); // if the dialog is open, it switches to the new image (still one undo step)
});

$('imageUpload').addEventListener('change', async (e) => {
  await addFilesToLibrary([...e.target.files]);
  e.target.value = '';
});

// Paste images from the clipboard straight into the library.
document.addEventListener('paste', async (e) => {
  const files = [...(e.clipboardData?.items || [])]
    .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
    .map((i) => i.getAsFile())
    .filter(Boolean);
  if (!files.length) return; // let normal text pasting work
  e.preventDefault();
  const n = await addFilesToLibrary(files.map((f, k) => (f.name && f.name !== 'image.png' ? f
    : new File([f], `Pasted image ${new Date().toLocaleTimeString()}${files.length > 1 ? ` (${k + 1})` : ''}`, { type: f.type }))));
  if (n) alertMsg(`Pasted ${n} image${n > 1 ? 's' : ''} into the library.`);
});

// Each image is one tile; clicking it opens its dialog (cut-outs or background). While no image is
// the background, a "Background" tile opens the background gray and scenery settings instead.
const libCaptions = new Map(); // entry id -> caption element
let bgTile = null;
function renderLibrary() {
  const box = $('library');
  box.innerHTML = '';
  libCaptions.clear();
  bgTile = document.createElement('div');
  bgTile.className = 'thumb bg-tile';
  bgTile.title = 'Background gray and scenery';
  bgTile.tabIndex = 0;
  bgTile.setAttribute('role', 'button');
  const bc = document.createElement('canvas');
  bc.width = bc.height = 160;
  const bcap = document.createElement('div');
  bcap.className = 'thumb-caption';
  bcap.textContent = 'Background';
  bgTile.append(bc, bcap);
  bgTile.addEventListener('click', () => openImageDialog(null));
  bgTile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openImageDialog(null); } });
  box.append(bgTile);
  for (const entry of library) {
    const d = document.createElement('div');
    d.className = 'thumb';
    d.title = `${entry.name}: click to cut out shapes or use it as the background`;
    d.tabIndex = 0;
    d.setAttribute('role', 'button');
    const im = document.createElement('img');
    im.src = entry.src;
    im.alt = entry.name;
    const cap = document.createElement('div');
    cap.className = 'thumb-caption';
    libCaptions.set(entry.id, cap);
    d.addEventListener('click', () => openImageDialog(entry));
    d.addEventListener('keydown', (e) => { if (e.target === d && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openImageDialog(entry); } });
    d.append(im, cap);
    box.append(d);
  }
  syncLibrary();
}

/** Tile captions (background / cut-out count) and the Background tile, after any design change. */
function syncLibrary() {
  for (const entry of library) {
    const cap = libCaptions.get(entry.id);
    if (!cap) continue;
    const isBg = designer.bg.image && designer.bg.libId === entry.id;
    const n = designer.items.filter((it) => it.type === 'circle' && it.libId === entry.id).length;
    cap.textContent = [isBg ? 'Background' : '', n ? `${n} cut-out${n > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || 'Unused';
    cap.parentElement.classList.toggle('is-bg', !!isBg);
  }
  if (!bgTile) return;
  bgTile.hidden = !!designer.bg.image;
  if (!bgTile.hidden && designer.bgCanvas) {
    // Thumbnail: the middle of the background (the front of the sphere).
    const c = bgTile.querySelector('canvas'), ctx = c.getContext('2d');
    const side = SRC_H * 0.7;
    ctx.drawImage(designer.bgCanvas, (SRC_W - side) / 2, (SRC_H - side) / 2, side, side, 0, 0, c.width, c.height);
  }
}
designer.addEventListener('change', () => { syncLibrary(); imageDialog.redraw(); });

/**
 * A new image's default cut-out. It is marked `autoCut` until its crop is edited, so switching the
 * image to the background can take it away again.
 */
function addDefaultCut(entry) {
  const item = imageDialog.hooks.addCut(entry, imageDialog.defaultCrop(entry.img));
  item.autoCut = true;
  return item;
}

/** Use a library image as the background (replacing any other), or stop using it. */
function setBackgroundImage(entry, on) {
  if (on) {
    // An image used as the background doesn't need its untouched default cut-out.
    for (const it of designer.items.filter((x) => x.libId === entry.id && x.autoCut)) designer.removeItem(it.id);
    designer.bg.image = entry.img;
    designer.bg.libId = entry.id;
    delete designer.bg.levels; // a new background image starts on auto levels
    // A photo background starts with the sample scenery off (it can be turned back on over it).
    for (const k of LAYER_ORDER) designer.layers[k].on = false;
    renderSceneryControls();
    resetBgPosition();
  } else if (designer.bg.libId === entry.id) {
    designer.bg.image = null;
    designer.bg.libId = null;
    designer.changed();
  }
}

// ---------------------------------------------------------------- image dialog
const imageDialog = new ImageDialog($('cutter'), {
  cuts: (entry) => designer.items.filter((it) => it.type === 'circle' && it.libId === entry.id),
  addCut: (entry, crop) => {
    const item = {
      id: newId(), type: 'circle', libId: entry.id, crop, canvas: renderCut(entry.img, crop),
      x: SRC_W / 2, y: SRC_H / 2, size: SRC_H * 0.4, rotation: 0, opacity: 1,
    };
    designer.addItem(item);
    return item;
  },
  removeCut: (item) => designer.removeItem(item.id),
  changed: (item) => {
    if (item) delete item.autoCut; // recut by hand: keep it even if the image becomes the background
    const entry = item && library.find((l) => l.id === item.libId);
    if (entry && designer.items.includes(item)) item.canvas = renderCut(entry.img, item.crop);
    designer.changed();
  },
  isBackground: (entry) => !!designer.bg.image && designer.bg.libId === entry.id,
  setBackground: setBackgroundImage,
  bgPanel: (entry) => { $('imgDelete').hidden = !entry; $('bgImageControls').hidden = !entry; $('bgFitLabel').hidden = !entry; $('bgUploadBtn').hidden = !!entry; },
  backgroundCanvas: () => designer.bgCanvas,
  // Fade width's link, as in the layer card: none for the first image cut-out (nothing to link to).
  featherLink: (item) => {
    const first = !item || linkSource(item) === item;
    return { show: !first, linked: !first && !!item.links?.feather };
  },
  toggleFeatherLink: (item) => {
    if (!item || linkSource(item) === item) return;
    item.links = { ...(item.links || {}), feather: !item.links?.feather };
    designer.changed(); // linking takes the first cut-out's width straight away
    syncSelectionInputs();
  },
  bgLevels: () => designer.bg.levels,
  setBgLevels: (l) => { if (l) designer.bg.levels = l; else delete designer.bg.levels; designer.changed(); },
  close: (active) => {
    imageDialogClosed?.();
    imageDialogClosed = null;
    if (active && designer.items.includes(active)) designer.select(active.id);
    renderSelection();
    history.capture(); // everything done in the dialog is one undo step
  },
});
let imageDialogClosed = null; // takes the dialog's Back entry off the history
// Delete image (in the dialog): drop it from the library, and from the background if it was that. Its
// cut-outs stay on the design. The dialog closes keeping the change, so one Undo brings the image back.
$('imgDelete').addEventListener('click', () => {
  const entry = imageDialog.entry;
  if (!entry) return;
  imageDialog.close(); // records the dialog's own changes first
  library = library.filter((x) => x !== entry);
  if (designer.bg.libId === entry.id) { designer.bg.image = null; designer.bg.libId = null; }
  renderLibrary();
  designer.changed();
  markDirty();
  history.capture();
});
/** Open an image's dialog (null: the Background tile), optionally with one of its cut-outs active. */
function openImageDialog(entry, active = null) {
  if (imageDialog.isOpen) { imageDialog.open(entry, active); return; }
  history.flush();
  imageDialog.open(entry, active);
  imageDialogClosed = dialogOpened(() => imageDialog.close());
}

// ---------------------------------------------------------------- background
// Background colour is a gray level (0 black … 255 white): only brightness matters to a lithophane.
const grayOf = (hex) => {
  const n = parseInt(String(hex).replace('#', ''), 16) || 0;
  return Math.round(0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255));
};
const grayHex = (g) => `#${Math.round(g).toString(16).padStart(2, '0').repeat(3)}`;
const bgGray = numField({
  min: 0, max: 255, step: 1, value: grayOf(designer.bg.color), swatch: true,
  onInput: (v) => { designer.bg.color = grayHex(v); designer.changed(); },
});
$('bgGrayField').replaceWith(bgGray.el);
function setBgColor(hex) {
  designer.bg.color = grayHex(grayOf(hex));
  bgGray.set(grayOf(hex));
}
$('bgFit').addEventListener('change', (e) => { designer.bg.fit = e.target.value; designer.changed(); });
$('bgZoom').addEventListener('input', (e) => {
  const z = numValue(e.target, 0);
  if (z > 0) designer.zoomBackground(z / (designer.bg.zoom || 1));
});
$('bgWrap').addEventListener('change', (e) => { designer.bg.wrap = e.target.checked; designer.changed(); });
$('bgReset').addEventListener('click', () => resetBgPosition());
$('bgBandsReset').addEventListener('click', () => { designer.bands = { ...DEFAULT_BANDS }; designer.changed(); });
designer.addEventListener('bgedit', () => {
  if (document.activeElement !== $('bgZoom')) $('bgZoom').value = +designer.bg.zoom.toFixed(2);
});
function resetBgPosition() {
  Object.assign(designer.bg, { offsetX: 0, offsetY: 0, zoom: 1 });
  $('bgZoom').value = 1;
  designer.changed();
}

// ---------------------------------------------------------------- scenery layers
const NIGHT_BG = '#5d5d5d'; // gray of #5e5c64
function renderSceneryControls() {
  const box = $('sceneryLayers');
  box.innerHTML = '';
  for (const key of LAYER_ORDER) {
    const L = designer.layers[key];
    const card = document.createElement('div');
    card.className = `layer-card${L.on ? ' on' : ''}`;
    const head = document.createElement('div');
    head.className = 'layer-head';
    const onLabel = document.createElement('label');
    onLabel.className = 'check';
    const on = document.createElement('input');
    on.type = 'checkbox'; on.checked = L.on; on.autocomplete = 'off';
    on.id = `layer-${key}`;
    onLabel.append(on, document.createTextNode(` ${LAYER_DEFS[key].label}`));
    head.append(onLabel);
    const body = document.createElement('div');
    body.className = 'layer-body row';
    body.hidden = !L.on;
    // Gray level like the background's: only brightness matters to a lithophane.
    const grayLab = document.createElement('div');
    grayLab.className = 'field';
    grayLab.title = 'Layer gray level: 0 is black (thickest), 255 is white (thinnest)';
    grayLab.textContent = 'Gray (0–255)';
    const gray = numField({
      min: 0, max: 255, step: 1, value: grayOf(L.color), swatch: true,
      onInput: (v) => { L.color = grayHex(v); designer.changed(); },
    });
    grayLab.append(gray.el);
    body.append(grayLab);
    for (const prop of ['amount', 'size', 'elev'].filter((k) => LAYER_CONTROLS[key][k])) {
      const [label, min, max, step] = LAYER_CONTROLS[key][prop];
      const lab = document.createElement('div');
      lab.className = 'field';
      lab.textContent = label;
      const f = numField({ min, max, step, value: L[prop], onInput: (v) => { L[prop] = v; designer.changed(); } });
      lab.append(f.el);
      body.append(lab);
    }
    if (key === 'stars') {
      const night = document.createElement('button');
      night.className = 'small';
      night.textContent = 'Set Background to Night';
      night.title = `Set the background gray to ${grayOf(NIGHT_BG)}`;
      night.addEventListener('click', () => {
        setBgColor(NIGHT_BG);
        designer.changed();
      });
      body.append(night);
    }
    const shuffle = document.createElement('button');
    shuffle.className = 'small';
    shuffle.textContent = 'Shuffle';
    shuffle.title = 'Rearrange randomly';
    shuffle.addEventListener('click', () => { L.seed = Math.floor(Math.random() * 1e9); designer.changed(); });
    body.append(shuffle);
    on.addEventListener('change', () => {
      L.on = on.checked;
      body.hidden = !L.on;
      card.classList.toggle('on', L.on);
      designer.changed();
    });
    card.append(head, body);
    box.append(card);
  }
}
renderSceneryControls();

// ---------------------------------------------------------------- text tool
const TEXT_DEFAULTS = { font: 'Pacifico', weight: 400, italic: false, size: 120, color: '#ffffff', stroke: 4, strokeColor: '#000000' };

async function ensureFont(family, weight, statusEl) {
  if (statusEl) statusEl.textContent = `Loading “${family}”…`;
  const ok = await loadGoogleFont(family, weight);
  if (statusEl) statusEl.textContent = ok ? '' : `Couldn't load “${family}” from Google Fonts — check the spelling. Using a fallback font.`;
  return ok;
}

// Adds a text layer straight away with default settings; select it to change anything.
$('btnAddText').addEventListener('click', async () => {
  await ensureFont(TEXT_DEFAULTS.font, TEXT_DEFAULTS.weight, $('fontStatus'));
  designer.addItem({
    id: newId(), type: 'text', text: String(new Date().getFullYear()), ...TEXT_DEFAULTS,
    x: SRC_W / 2, y: SRC_H / 2, rotation: 0, opacity: 1, align: 'center',
  });
});

// ---------------------------------------------------------------- font dialog
// Font list on the left (searchable, each name drawn in its own font), the text and a preview
// of the layer on the right. Picking a font or typing changes every selected text layer straight
// away; everything done in the dialog is one undo step, recorded when it closes.
const fontDialog = $('fontDialog');
const fontList = $('fontList');
const fontPreview = $('fontPreview');
let fdDraft = null;            // copy of the primary text layer being edited

// Each list entry shows its name in its own font, from a tiny Google Fonts subset loaded under
// a private family name so it never stands in for the real font on the canvas.
const previewFamilies = new Map();
function loadNamePreview(family, el) {
  const alias = 'fontname-' + family.replace(/[^a-z0-9]/gi, '-');
  const apply = () => { el.style.fontFamily = `"${alias}", sans-serif`; };
  if (previewFamilies.has(family)) { previewFamilies.get(family).then(apply); return; }
  const fam = encodeURIComponent(family).replace(/%20/g, '+');
  const p = fetch(`https://fonts.googleapis.com/css2?family=${fam}&text=${encodeURIComponent(family)}`)
    .then((r) => (r.ok ? r.text() : Promise.reject()))
    .then((css) => {
      const style = document.createElement('style');
      style.textContent = css.replace(/font-family:\s*'[^']*'/g, `font-family: '${alias}'`);
      document.head.append(style);
      return document.fonts.load(`16px "${alias}"`, family);
    })
    .catch(() => {});
  previewFamilies.set(family, p);
  p.then(apply);
}
const nameObserver = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { nameObserver.unobserve(e.target); loadNamePreview(e.target.dataset.font, e.target); }
}, { root: fontList });

function fontEntry(family, label = family) {
  const li = document.createElement('li');
  li.setAttribute('role', 'option');
  li.dataset.font = family;
  li.textContent = label;
  li.addEventListener('click', () => pickFont(family));
  return li;
}
function renderFontList() {
  const q = $('fontSearch').value.trim();
  const ql = q.toLowerCase();
  const matches = FONT_LIST.filter((f) => f.toLowerCase().includes(ql));
  const items = [];
  // Any other Google Fonts family can be typed in.
  if (q && !FONT_LIST.some((f) => f.toLowerCase() === ql)) {
    const li = fontEntry(q, `Use “${q}” from Google Fonts`);
    li.classList.add('custom');
    items.push(li);
  }
  for (const f of matches) {
    const li = fontEntry(f);
    nameObserver.observe(li);
    items.push(li);
  }
  if (fdDraft && !items.length) items.push(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'No matches' }));
  fontList.replaceChildren(...items);
  markCurrentFont();
}
function markCurrentFont() {
  for (const li of fontList.children) {
    const on = !!fdDraft && li.dataset.font === fdDraft.font && !li.classList.contains('custom');
    li.classList.toggle('on', on);
    li.setAttribute('aria-selected', String(on));
  }
}
/** Put the dialog's font and text on every selected text layer. */
function applyFontDraft() {
  const d = fdDraft;
  if (!d) return;
  const text = d.text.trim() ? d.text : ' ';
  for (const it of selItems()) if (it.type === 'text') { it.font = d.font; it.text = text; }
  designer.changed();
  syncSelectionInputs();
}
async function pickFont(family) {
  if (!fdDraft) return;
  fdDraft.font = family;
  markCurrentFont();
  drawFontPreview();
  applyFontDraft();
  await ensureFont(family, fdDraft.weight, $('fdStatus'));
  if (fdDraft?.font === family) { drawFontPreview(); designer.changed(); } // redraw with the loaded font
}
function drawFontPreview() {
  if (!fdDraft) return;
  const dpr = window.devicePixelRatio || 1;
  const cw = fontPreview.clientWidth || 300, ch = fontPreview.clientHeight || 150;
  fontPreview.width = Math.round(cw * dpr);
  fontPreview.height = Math.round(ch * dpr);
  const ctx = fontPreview.getContext('2d');
  ctx.fillStyle = designer.bg.color;
  ctx.fillRect(0, 0, fontPreview.width, fontPreview.height);
  const item = { ...fdDraft, text: fdDraft.text || ' ' };
  const m = designer._measureText(item);
  const k = Math.min(fontPreview.width / m.w, fontPreview.height / m.h) * 0.9;
  ctx.save();
  ctx.translate(fontPreview.width / 2, fontPreview.height / 2);
  ctx.scale(k, k);
  ctx.globalAlpha = item.opacity ?? 1;
  designer._drawText(ctx, item);
  ctx.restore();
}
function openFontDialog() {
  const it = designer.selected;
  if (!it || it.type !== 'text') return;
  fdDraft = { ...it };
  $('fdText').value = it.text;
  $('fontSearch').value = '';
  $('fdStatus').textContent = '';
  renderFontList();
  history.flush();
  showDialog(fontDialog);
  drawFontPreview();
  fontList.querySelector('li.on')?.scrollIntoView({ block: 'center' });
  if (matchMedia('(hover: hover)').matches) $('fontSearch').focus();
  const d = fdDraft;
  ensureFont(d.font, d.weight, null).then(() => { if (fdDraft === d) drawFontPreview(); });
}
$('selFontBtn').addEventListener('click', openFontDialog);
$('fontSearch').addEventListener('input', renderFontList);
$('fontSearch').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); const li = fontList.querySelector('li[data-font]'); if (li) pickFont(li.dataset.font); }
});
$('fdText').addEventListener('input', () => { if (fdDraft) { fdDraft.text = $('fdText').value; drawFontPreview(); applyFontDraft(); } });
$('fdClose').addEventListener('click', () => fontDialog.close());
fontDialog.addEventListener('close', () => { fdDraft = null; history.capture(); });
fontDialog.addEventListener('keydown', (e) => e.stopPropagation());   // keep app shortcuts out of it
fontDialog.addEventListener('click', (e) => { if (e.target === fontDialog) fontDialog.close(); });

// ---------------------------------------------------------------- selection panel
// Several layers can be selected: the panel shows the primary one's values, and every change
// applies to all of them.
const selItems = () => designer.selectedItems;
function renderSelection() {
  const it = designer.selected;
  $('selectionPanel').hidden = !it;
  if (!it) return;
  const n = designer.selectedIds.size;
  $('selTitle').textContent = n > 1 ? `${n} layers selected`
    : it.type === 'circle' ? `Selected ${it.crop?.shape === 'rect' ? 'rectangle' : 'circle'}` : 'Selected text';
  $('selTextFields').hidden = it.type !== 'text';
  $('selRecut').hidden = it.type !== 'circle' || n > 1;
  $('selDup').textContent = n > 1 ? 'Duplicate all' : 'Duplicate';
  $('selDelete').textContent = n > 1 ? 'Delete all' : 'Delete';
  syncSelectionInputs();
}

function syncSelectionInputs() {
  const it = designer.selected;
  if (!it) return;
  renderSettings(it);
  if (it.type === 'text') {
    if (document.activeElement !== $('selText')) $('selText').value = it.text;
    $('selFontName').textContent = it.font;
    $('selFontName').style.fontFamily = `"${it.font}", sans-serif`;
    $('selColor').value = it.color;
    $('selStroke').value = it.stroke || 0;
    $('selStrokeColor').value = it.strokeColor || '#ffffff';
    $('selBold').checked = it.weight >= 700;
    $('selItalic').checked = !!it.italic;
  }
}

const onSel = (id, fn, evt = 'input') => $(id).addEventListener(evt, (e) => {
  const items = selItems().filter((it) => it.type === 'text');
  if (!items.length) return;
  for (const it of items) fn(it, e.target);
  designer.changed();
});
// ---- per-layer settings: slider + textbox, copy / paste, and "Linked" to the first layer of the same kind
const libImage = (it) => library.find((l) => l.id === it.libId)?.img || null;
const SETTINGS = [
  { key: 'size', label: 'Size', min: 8, max: (it) => (it.type === 'text' ? 600 : SRC_H * 1.5), step: 1,
    get: (it) => Math.round(it.size), set: (it, v) => { it.size = v; } },
  { key: 'rotation', label: 'Rotation °', min: -180, max: 180, step: 1,
    get: (it) => Math.round(it.rotation || 0), set: (it, v) => { it.rotation = v; } },
  { key: 'bend', label: 'Bend °', min: -85, max: 85, step: 1, applies: (it) => designer.bandAngle(it) != null,
    get: (it) => Math.round(it.bend || 0), set: (it, v) => { it.bend = v; } },
  { key: 'opacity', label: 'Opacity %', min: 0, max: 100, step: 1,
    get: (it) => Math.round((it.opacity ?? 1) * 100), set: (it, v) => { it.opacity = v / 100; } },
  { key: 'feather', label: 'Fade width %', min: 0, max: 60, step: 1,
    applies: (it) => it.type === 'circle' && !!it.crop && !!libImage(it),
    get: (it) => it.crop.feather, set: (it, v) => {
      if (it.crop.feather === v) return;
      it.crop.feather = v;
      it.canvas = renderCut(libImage(it), it.crop);
    } },
];
const applies = (s, it) => !s.applies || s.applies(it);
const settingsClip = {};
let settingRows = {};

/** Layers link only to layers of their own kind: image cut-outs to the lowest image cut-out, text to the lowest text. */
const linkSource = (it) => designer.items.find((x) => x.type === it.type) || null;
const kindName = (it) => (it.type === 'text' ? 'text layer' : 'image layer');

/** Linked layers take each linked setting's value from the first (lowest) layer of their own kind. */
function syncLinks() {
  for (const it of designer.items) {
    if (!it.links) continue;
    const first = linkSource(it);
    if (first === it) continue;
    for (const s of SETTINGS) {
      if (!it.links[s.key] || !applies(s, it) || !applies(s, first)) continue;
      const v = s.get(first);
      if (s.get(it) !== v) s.set(it, v);
    }
  }
}
designer.beforeRender = syncLinks;

function iconButton(icon, title) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'small icon-btn';
  b.innerHTML = ICONS[icon];
  b.title = title;
  b.setAttribute('aria-label', title);
  return b;
}

function renderSettings(it) {
  const box = $('selSettings');
  const isFirst = linkSource(it) === it;
  // Rebuild only when the item (or its first-of-its-kind status) changes; otherwise just refresh values.
  const sig = `${it.id}|${isFirst}|${SETTINGS.map((s) => applies(s, it)).join()}`;
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.innerHTML = '';
    settingRows = {};
    for (const s of SETTINGS) {
      if (!applies(s, it)) continue;
      const row = document.createElement('div');
      row.className = 'setting';
      const name = document.createElement('span');
      name.className = 'setting-name';
      name.textContent = s.label;
      const field = numField({ min: s.min, max: typeof s.max === 'function' ? s.max(it) : s.max, step: s.step, value: s.get(it),
        onInput: (v) => apply(v) });
      const { slider, input: num } = field;
      const apply = (v) => {
        if (!designer.selected || !Number.isFinite(v)) return;
        for (const cur of selItems()) {
          if (!applies(s, cur) || (cur !== linkSource(cur) && cur.links?.[s.key])) continue; // linked ones follow the first of their kind
          const max = typeof s.max === 'function' ? s.max(cur) : s.max;
          s.set(cur, Math.min(Math.max(v, s.min), max));
        }
        designer.changed();
        syncSelectionInputs();
      };
      const copy = iconButton('copy', `Copy ${s.label.replace(/ [%°]$/, '').toLowerCase()}`);
      copy.addEventListener('click', () => {
        const cur = designer.selected;
        if (!cur) return;
        settingsClip[s.key] = s.get(cur);
        navigator.clipboard?.writeText(String(settingsClip[s.key])).catch(() => {});
        copy.classList.add('flash');
        setTimeout(() => copy.classList.remove('flash'), 400);
      });
      const paste = iconButton('paste', `Paste ${s.label.replace(/ [%°]$/, '').toLowerCase()}`);
      paste.addEventListener('click', async () => {
        let v = settingsClip[s.key];
        if (v === undefined) {
          try { v = parseFloat(await navigator.clipboard.readText()); } catch { v = NaN; }
        }
        apply(v);
      });
      row.append(name, field.el, copy, paste);
      // The first layer of its kind has nothing to link to: its button stays in the grid but hidden, so rows line up.
      const link = iconButton('link', `Link: copy this setting from the first ${kindName(it)}`);
      link.classList.add('link-btn');
      if (isFirst) { link.style.visibility = 'hidden'; link.tabIndex = -1; link.setAttribute('aria-hidden', 'true'); }
      link.addEventListener('click', () => {
        const targets = selItems().filter((cur) => cur !== linkSource(cur));
        if (!targets.length) return;
        const on = !targets.every((cur) => cur.links?.[s.key]);
        for (const cur of targets) cur.links = { ...(cur.links || {}), [s.key]: on };
        designer.changed();
        syncSelectionInputs();
      });
      row.append(link);
      box.append(row);
      settingRows[s.key] = { slider, num, paste, link };
    }
  }
  for (const s of SETTINGS) {
    const r = settingRows[s.key];
    if (!r) continue;
    const v = s.get(it);
    r.slider.value = v;
    if (document.activeElement !== r.num) r.num.value = v;
    // Locked only when every selected layer (none of them first of its kind) is linked for this setting.
    const others = selItems().filter((x) => x !== linkSource(x));
    const linked = others.length > 0 && others.length === designer.selectedIds.size && others.every((x) => x.links?.[s.key]);
    r.slider.disabled = r.num.disabled = r.paste.disabled = linked;
    if (r.link) {
      r.link.classList.toggle('on', linked);
      r.link.setAttribute('aria-pressed', String(linked));
      const kind = new Set(selItems().map((x) => x.type)).size > 1 ? 'layer of its kind' : kindName(it);
      r.link.title = linked ? `Linked to the first ${kind} (click to unlink)` : `Link: copy this setting from the first ${kind}`;
    }
  }
}
onSel('selText', (it, el) => (it.text = el.value || ' '));
onSel('selColor', (it, el) => (it.color = el.value));
onSel('selStroke', (it, el) => (it.stroke = +el.value || 0));
onSel('selStrokeColor', (it, el) => (it.strokeColor = el.value));
onSel('selItalic', (it, el) => (it.italic = el.checked), 'change');

async function refontSelected() {
  const items = selItems().filter((it) => it.type === 'text');
  if (!items.length) return;
  const weight = $('selBold').checked ? 700 : 400;
  for (const family of new Set(items.map((it) => it.font))) await ensureFont(family, weight, $('fontStatus'));
  for (const it of items) it.weight = weight;
  designer.changed();
}
$('selBold').addEventListener('change', refontSelected);

function deleteSelected() {
  for (const it of selItems()) designer.removeItem(it.id);
}
/** Move every selected layer one step up (+1) or down (-1), keeping their order among themselves. */
function shiftSelected(delta) {
  const ids = selItems().map((it) => it.id);
  if (delta > 0) ids.reverse();
  for (const id of ids) {
    const i = designer.items.findIndex((x) => x.id === id), j = i + delta;
    if (j < 0 || j >= designer.items.length || designer.selectedIds.has(designer.items[j].id)) continue;
    designer.moveItem(id, delta);
  }
}
$('selDelete').addEventListener('click', deleteSelected);
$('selUp').addEventListener('click', () => shiftSelected(1));
$('selDown').addEventListener('click', () => shiftSelected(-1));
/** Add a copy of a layer, offset a little, and return it. */
function duplicateItem(it) {
  const copy = { ...it, autoCut: undefined, fitShrink: undefined, crop: it.crop && { ...it.crop }, links: it.links && { ...it.links }, id: newId(), x: (it.x + 60) % SRC_W, y: Math.min(it.y + 40, SRC_H) };
  designer.addItem(copy);
  return copy;
}
$('selDup').addEventListener('click', () => {
  const src = selItems();
  if (!src.length) return;
  designer.setSelection(src.map((it) => duplicateItem(it).id));
});
function recut(it) {
  if (!it || it.type !== 'circle') return;
  const entry = library.find((l) => l.id === it.libId);
  if (!entry || !it.crop) { alertMsg('The original image for this cut-out is no longer in the library.'); return; }
  openImageDialog(entry, it);
}
$('selRecut').addEventListener('click', () => recut(designer.selected));
// Tapping or clicking an already-selected cut-out (without dragging) opens the re-cut dialog.
designer.addEventListener('revise', (e) => recut(e.detail));

window.addEventListener('keydown', (e) => {
  if (imageDialog.isOpen) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
    if (!designer.items.length) return;
    e.preventDefault();
    designer.selectAll();
    return;
  }
  if (e.key === 'Escape') { designer.setMultiMode(false); designer.select(null); return; }
  const items = selItems();
  if (!items.length) return;
  const step = e.shiftKey ? 20 : 4;
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
  else if (moves[e.key]) {
    e.preventDefault();
    for (const it of items) {
      it.x = (it.x + moves[e.key][0] + SRC_W) % SRC_W;
      it.y = Math.min(Math.max(it.y + moves[e.key][1], 0), SRC_H);
    }
    designer.changed();
  }
});

// ---------------------------------------------------------------- layers
// Arrange Layers: spread items evenly along the equator, left to right in layer order (bottom
// layer first). Until the user moves an item themselves (since startup or the last press), it
// runs automatically after each item is added.
let autoArrange = true;
let arrangedAt = new Map(); // id -> [x, y] where Arrange put it
function arrangeLayers(items = designer.items, fresh = true, shrink = false) {
  const n = items.length;
  if (!n) return;
  const gap = SRC_W / n;
  const rot = (it) => ((it.rotation || 0) * Math.PI) / 180;
  const round = items.map((it) => it.type === 'circle' && it.crop?.shape !== 'rect');
  if (shrink) {
    // Cut-outs this shrank before (and nobody resized since) start again from their own size, so an
    // odd count, which crowds the seam, doesn't keep them small once another one arrives.
    for (const it of items) {
      if (it.fitShrink && Math.abs(it.size - it.fitShrink.to) < 0.5) it.size = it.fitShrink.from;
      delete it.fitShrink;
    }
  }
  const PAD = 6;
  // Alternate raised and lowered only as far as the tightest neighbouring pair needs. Each item sits
  // lift[i] * offset below the equator. An even count simply alternates. An odd count can't alternate
  // all the way round (the two items either side of the seam would share a level), so it follows the
  // fastest sine wave that still closes round the sphere: a zigzag whose swing is full at the front
  // and eases to nothing at the first layer, beside the seam, so no neighbours share a level.
  // Its tightest neighbours differ by only sin(PI / n), so when that would need more than the
  // furthest stagger, the wave is squared off (`sharp`), down to plain alternating with just the
  // first layer on the equator, where every neighbouring pair differs by at least a whole offset.
  const wave = items.map((_, i) => (n % 2 === 0 ? (i % 2 ? 1 : -1) : Math.sin((Math.PI * (n - 1) * i) / n)));
  let lift = wave;
  const setSharpness = (sharp) => { lift = wave.map((w) => Math.max(-1, Math.min(1, w * sharp))); };
  const pairs = [];
  for (let i = 0; i + 1 < n; i++) pairs.push([i, i + 1]);
  if (n > 2) pairs.push([n - 1, 0]);
  const g = designer.guides;
  const yTop = (g.theta0 / Math.PI) * SRC_H, yBottom = (g.theta1 / Math.PI) * SRC_H;
  // Stay well inside the printed band (clear of the String Light cap or the tealight opening).
  const maxOffset = Math.min(SRC_H * 0.22, (SRC_H / 2 - yTop) * 0.6, (yBottom - SRC_H / 2) * 0.6);
  // The stagger needed with round cut-outs capped at size `cap` (and with `fullStagger`, the most
  // allowed); with `shrink`, `over` is how far the closest two round cut-outs still overlap.
  const layout = (cap = Infinity, fullStagger = false) => {
    const sizes = items.map((it, i) => designer.halfSize(it).map((v) => (round[i] ? v * Math.min(1, cap / it.size) : v)));
    // Each item's half-extent sideways and up/down on the canvas (before the round-on-sphere stretch).
    const reach = items.map((it, i) => Math.abs(sizes[i][0] * Math.cos(rot(it))) + Math.abs(sizes[i][1] * Math.sin(rot(it))));
    const height = items.map((it, i) => Math.abs(sizes[i][0] * Math.sin(rot(it))) + Math.abs(sizes[i][1] * Math.cos(rot(it))));
    // Round cut-outs only need to clear each other's circles, so they can tuck in closer than boxes.
    const radius = items.map((it, i) => (round[i] ? Math.min(sizes[i][0], sizes[i][1]) : null));
    // Vertical distance two neighbours (`gap` apart sideways) need so they don't overlap, where the
    // canvas is stretched sideways by `st`. 0 if they already clear each other.
    const needDy = (i, j, st) => {
      const dx = gap / st; // horizontal distance in unstretched terms
      if (radius[i] != null && radius[j] != null) {
        const r = radius[i] + radius[j] + PAD;
        return dx >= r ? 0 : Math.sqrt(r * r - dx * dx);
      }
      return reach[i] + reach[j] + PAD <= dx ? 0 : height[i] + height[j] + PAD;
    };
    let offset = 0, want = 0;
    for (let iter = 0; iter < 4; iter++) {
      // Off the equator the canvas stretches sideways a little more, so re-check at the new offset
      // (for each pair at the height of whichever of the two sits further out).
      const st = (i, j) => designer.stretchAt(SRC_H / 2 - Math.max(Math.abs(lift[i]), Math.abs(lift[j])) * offset);
      want = Math.max(0, ...pairs.map(([i, j]) => needDy(i, j, st(i, j)) / Math.abs(lift[i] - lift[j])));
      offset = fullStagger ? maxOffset : Math.min(want, maxOffset);
    }
    if (!shrink) return { offset, want, over: 0 };
    // How far the closest two round cut-outs still overlap once placed (any two, not only
    // neighbours: crowded ones also reach the next-but-one on their own level).
    const y = (i) => SRC_H / 2 + (offset > 0.5 ? lift[i] * offset : 0);
    let over = 0;
    for (let i = 0; i < n; i++) {
      if (!round[i]) continue;
      for (let j = i + 1; j < n; j++) {
        if (!round[j]) continue;
        const dyy = y(j) - y(i);
        const st = Math.max(designer.stretchAt(y(i)), designer.stretchAt(y(j)));
        const cols = Math.min(j - i, n - (j - i)); // round the seam too
        over = Math.max(over, radius[i] + radius[j] + PAD - Math.hypot((cols * gap) / st, dyy));
      }
    }
    return { offset, want, over };
  };
  if (n % 2 && n > 1 && layout().want > maxOffset) {
    // Square the wave off only as far as needed to fit within the furthest stagger.
    const sharpest = 1 / Math.sin(Math.PI / n); // every item but the first at +-1
    let lo = 1, hi = sharpest;
    setSharpness(hi);
    if (layout().want <= maxOffset) {
      for (let iter = 0; iter < 12; iter++) {
        const mid = (lo + hi) / 2;
        setSharpness(mid);
        if (layout().want > maxOffset) lo = mid; else hi = mid;
      }
      setSharpness(hi);
    }
  }
  let { offset, over } = layout();
  // Auto-arranging new cut-outs: once even the furthest stagger can't keep them apart, shrink the
  // biggest round cut-outs to the largest common size that fits (no smaller than MIN_FIT).
  if (shrink && over > 0.5) {
    const MIN_FIT = SRC_H * 0.12;
    let lo = MIN_FIT, hi = Math.max(...items.filter((_, i) => round[i]).map((it) => it.size));
    if (layout(lo, true).over <= 0.5) {
      for (let iter = 0; iter < 14; iter++) {
        const mid = (lo + hi) / 2;
        if (layout(mid, true).over > 0.5) hi = mid; else lo = mid;
      }
    }
    const cap = Math.floor(lo);
    // Keep the full stagger unless the shrunk cut-outs need less of it.
    const fit = layout(cap);
    offset = fit.over <= 0.5 ? fit.offset : layout(cap, true).offset;
    items.forEach((it, i) => { if (round[i] && it.size > cap) { it.fitShrink = { from: it.size, to: cap }; it.size = cap; } });
  }
  const crowded = offset > 0.5;
  if (fresh) arrangedAt = new Map();
  items.forEach((it, i) => {
    it.x = (i + 0.5) * gap;
    it.y = SRC_H / 2 + (crowded ? lift[i] * offset : 0);
    arrangedAt.set(it.id, [it.x, it.y]);
  });
  designer.changed();
}
function userMovedSomething() {
  return designer.items.some((it) => {
    const p = arrangedAt.get(it.id);
    return p && (Math.abs(p[0] - it.x) > 0.5 || Math.abs(p[1] - it.y) > 0.5);
  });
}
designer.addEventListener('change', () => { if (autoArrange && userMovedSomething()) autoArrange = false; });
// Select mode (mainly for touch screens): taps on the canvas or the list add and remove layers.
function syncSelectMode() {
  const on = designer.multiMode;
  $('btnSelectMode').textContent = on ? 'Done' : 'Select';
  $('btnSelectMode').classList.toggle('on', on);
  $('btnSelectMode').setAttribute('aria-pressed', String(on));
  $('btnSelectAll').hidden = !on;
}
designer.addEventListener('multimode', syncSelectMode);
$('btnSelectMode').addEventListener('click', () => designer.setMultiMode(!designer.multiMode));
$('btnSelectAll').addEventListener('click', () => designer.selectAll());
// The button arranges the selected layers when two or more are selected, otherwise all of them
// (and then keeps arranging new cut-outs automatically until a layer is moved again).
$('btnArrange').addEventListener('click', () => {
  const sel = designer.selectedItems;
  if (sel.length >= 2) { arrangeLayers(sel, false); return; }
  autoArrange = true;
  arrangeLayers();
});
{
  const add = designer.addItem.bind(designer);
  designer.addItem = (item) => {
    // New cut-outs start with every setting linked to the first image cut-out (duplicates keep their own
    // links) and are arranged automatically. Text stays where it's placed, unlinked.
    const isText = item.type === 'text';
    if (!item.links && !isText) item.links = Object.fromEntries(SETTINGS.map((s) => [s.key, true]));
    add(item);
    if (autoArrange && !isText) arrangeLayers(designer.items.filter((x) => x.type !== 'text'), true, true);
  };
}

let listLongPressAt = 0;
const label = (text) => { const s = document.createElement('span'); s.textContent = text; return s; };
function renderLayers() {
  const ol = $('layerList');
  ol.innerHTML = '';
  if (!designer.items.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Nothing yet: upload an image and cut a circle, or add text.';
    ol.append(li);
    return;
  }
  designer.items.forEach((it) => {
    const li = document.createElement('li');
    if (designer.isSelected(it.id)) li.classList.add('active');
    if (it.type === 'circle') {
      const c = document.createElement('canvas');
      c.width = c.height = 56;
      const ar = it.canvas.width / it.canvas.height;
      c.getContext('2d').clearRect(0, 0, 56, 56);
      c.getContext('2d').drawImage(it.canvas, 28 - 28 * Math.min(1, ar), 28 - 28 * Math.min(1, 1 / ar), 56 * Math.min(1, ar), 56 * Math.min(1, 1 / ar));
      const shape = it.crop?.shape === 'rect' ? 'Rectangle' : 'Circle';
      if (it.crop?.shape === 'rect') c.style.borderRadius = '4px';
      li.append(c, label(`${shape}${it.crop ? ` (${it.crop.fade === 'none' ? 'hard edge' : `fade to ${it.crop.fade}`})` : ''}`));
    } else {
      const s = document.createElement('span');
      s.className = 'swatch';
      s.textContent = 'T';
      s.style.fontFamily = `"${it.font}"`;
      li.append(s, label(`“${it.text.slice(0, 24)}” · ${it.font}`));
    }
    // Row buttons: duplicate, and hide/show (hidden layers aren't drawn, previewed or exported).
    const actions = document.createElement('span');
    actions.className = 'row-actions';
    const dup = iconButton('copy', 'Duplicate this layer');
    dup.addEventListener('click', (e) => { e.stopPropagation(); duplicateItem(it); });
    const eye = iconButton(it.hidden ? 'eyeOff' : 'eye', it.hidden ? 'Hidden: click to show' : 'Hide this layer');
    eye.classList.toggle('off', !!it.hidden);
    eye.setAttribute('aria-pressed', String(!!it.hidden));
    eye.addEventListener('click', (e) => {
      e.stopPropagation();
      it.hidden = !it.hidden;
      designer.changed();
      renderLayers();
    });
    for (const b of [dup, eye]) b.addEventListener('pointerdown', (e) => e.stopPropagation());
    actions.append(dup, eye);
    li.append(actions);
    if (it.hidden) li.classList.add('hidden-layer');
    li.addEventListener('click', (e) => {
      if (performance.now() - listLongPressAt < 1000) { listLongPressAt = 0; return; } // the click that ends a long-press
      if (e.shiftKey && designer.selected) {
        // Range from the primary selection to this layer (Ctrl+Shift adds the range).
        const a = designer.items.findIndex((x) => x.id === designer.selectedId);
        const b = designer.items.findIndex((x) => x.id === it.id);
        const range = designer.items.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id);
        const base = e.ctrlKey || e.metaKey ? [...designer.selectedIds].filter((id) => !range.includes(id)) : [];
        designer.setSelection([...base, ...range], it.id);
      } else if (e.ctrlKey || e.metaKey || designer.multiMode) designer.toggleSelect(it.id);
      else designer.select(it.id);
    });
    // Touch: long-press a row to enter Select mode with that layer selected.
    let timer = null;
    li.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || designer.multiMode) return;
      const x0 = e.clientX, y0 = e.clientY;
      timer = setTimeout(() => {
        listLongPressAt = performance.now();
        designer.setMultiMode(true);
        if (!designer.isSelected(it.id)) designer.toggleSelect(it.id);
        navigator.vibrate?.(20);
      }, 500);
      const cancel = (ev) => {
        if (ev.type === 'pointermove' && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
        clearTimeout(timer);
        li.removeEventListener('pointermove', cancel);
      };
      li.addEventListener('pointermove', cancel);
      li.addEventListener('pointerup', cancel, { once: true });
      li.addEventListener('pointercancel', cancel, { once: true });
    });
    li.addEventListener('contextmenu', (e) => { if (designer.multiMode) e.preventDefault(); });
    ol.append(li);
  });
}

// ---------------------------------------------------------------- busy overlay / messages
function busy(text) {
  $('busyText').textContent = text;
  $('busy').hidden = !text;
}
/** A short message in a toast at the bottom of the screen; it fades after a few seconds. */
let toastTimer = null;
function alertMsg(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  t.classList.remove('fade');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.add('fade');
    toastTimer = setTimeout(() => { t.hidden = true; }, 400);
  }, Math.max(3500, msg.length * 60));
}
$('toast').addEventListener('click', () => { $('toast').hidden = true; });
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** File-name base from the project name ("My Ornament!" → "my-ornament"), or "lithosphere". */
function fileBase() {
  const slug = $('projectName').value.trim().toLowerCase().replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return slug || 'lithosphere';
}
/** Local date and time for file names: YYYYMMDD-HHMMSS. */
function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
/** Browser tab title: "Name - Lithospheres", or just "Lithospheres" without a name. */
function syncTitle() {
  const name = $('projectName').value.trim();
  document.title = name ? `${name} - Lithospheres` : 'Lithospheres';
}
$('projectName').addEventListener('input', () => { syncTitle(); markDirty(); });

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------------------------------------------------------------- STL export
/** Before exporting: if any layers are hidden, ask whether to go ahead without them. */
function confirmHiddenLayers(what) {
  const n = designer.items.filter((it) => it.hidden).length;
  if (!n) return true;
  return confirm(`${n} hidden layer${n > 1 ? 's are' : ' is'} not included in the ${what}. Export anyway?\n\nShow ${n > 1 ? 'them' : 'it'} with the eye button in the Layers list to include ${n > 1 ? 'them' : 'it'}.`);
}
const exportDialog = $('exportDialog');
$('btnExport').addEventListener('click', () => { showDialog(exportDialog); showCutaways(); });
$('btnModelProps').addEventListener('click', () => { showDialog(exportDialog); showCutaways(); $('pDiameter').focus(); });
// Live cut-aways of the String Light's ring capture and hook hinge (made the first time they show).
let cutaways = null;
function showCutaways() {
  const g = deriveGeometry(readParams());
  if (g.model !== 'stringlight') return;
  cutaways ||= [new CutawayView($('cutRing'), 'ring'), new CutawayView($('cutHinge'), 'hinge')];
  for (const v of cutaways) v.setModel(preview.modelGeo, g);
}
$('exportClose').addEventListener('click', () => exportDialog.close());
exportDialog.addEventListener('click', (e) => { if (e.target === exportDialog) exportDialog.close(); });
exportDialog.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); }); // keep app shortcuts out of it
// Everything in the Export dialog, which Reset model parameters puts back to its default (the preset stays).
const EXPORT_PARAMS = ['diameter', 'opening', 'topOpening', 'tMin', 'tMax', 'gamma',
  'tealightDiameter', 'tealightClearance', 'ringDepth', 'overhang', 'gap',
  'collar', 'reliefSide', 'resolution', 'testHole', 'topBright', 'bottomDark', 'autoContrast', 'contrastClip'];
$('btnResetModel').addEventListener('click', () => {
  const p = readParams();
  for (const k of EXPORT_PARAMS) p[k] = DEFAULTS[k];
  writeParams(p);
  applyParams();
});

$('btnExportStl').addEventListener('click', async () => {
  const p = readParams();
  if (p.tMin >= p.tMax) { $('stlStatus').textContent = 'Min thickness must be less than max thickness.'; return; }
  if (p.reliefSide === 'internal' && 2 * p.tMin >= p.tMax) { $('stlStatus').textContent = 'Internal relief needs a max thickness of more than twice the min.'; return; }
  if (!confirmHiddenLayers('STL')) return;
  exportDialog.close(); // the busy overlay can't show over a modal dialog
  busy('Building mesh…');
  await nextFrame();
  try {
    designer.renderSource();
    updateLevels();
    const data = designer.sctx.getImageData(0, 0, SRC_W, SRC_H).data;
    const sample = makeBrightnessSampler(data, SRC_W, SRC_H);
    const t0 = performance.now();
    const mesh = buildModelMesh(designParams(), sample, { forPrint: true });
    busy(`Writing STL (${mesh.triangleCount.toLocaleString()} triangles)…`);
    await nextFrame();
    const stl = meshToBinarySTL(mesh);
    download(new Blob([stl], { type: 'model/stl' }), `${fileBase()}-${p.model}-${Math.round(p.diameter)}mm-${stamp()}.stl`);
    const mb = (stl.byteLength / 1e6).toFixed(1);
    alertMsg(`STL exported: ${mesh.triangleCount.toLocaleString()} triangles, ${mb} MB, built in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
  } catch (err) {
    console.error(err);
    alertMsg(`STL export failed: ${err.message}`);
  } finally {
    busy(null);
  }
});


// Test prints: built straight from millimetres, without the design or the preview.
const TESTS = {
  thickness: { name: 'Thickness test', build: (p) => buildThicknessTest(p, buildModelMesh, deriveGeometry) },
  gamma: { name: 'Gamma test', build: (p) => buildGammaTest(p, buildModelMesh, deriveGeometry, rangeAt) },
};
async function exportTest(kind) {
  const { name, build } = TESTS[kind];
  const p = readParams();
  const problem = testProblem(p, kind);
  if (problem) { $('stlStatus').textContent = problem; return; }
  exportDialog.close();
  busy(`Building ${name.toLowerCase()}…`);
  await nextFrame();
  try {
    const t0 = performance.now();
    const mesh = build(p);
    const stl = meshToBinarySTL(mesh, `Lithospheres ${name.toLowerCase()}`);
    download(new Blob([stl], { type: 'model/stl' }), `${kind}-test-${Math.round(p.diameter)}mm-${stamp()}.stl`);
    alertMsg(`${name} exported: ${mesh.triangleCount.toLocaleString()} triangles, ${(stl.byteLength / 1e6).toFixed(1)} MB, built in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
  } catch (err) {
    console.error(err);
    alertMsg(`${name} export failed: ${err.message}`);
  } finally {
    busy(null);
  }
}
$('btnExportThicknessTest').addEventListener('click', () => exportTest('thickness'));
$('btnExportGammaTest').addEventListener('click', () => exportTest('gamma'));

// ---------------------------------------------------------------- save / load
function serialise() {
  return {
    app: 'lithospheres', version: 1,
    name: $('projectName').value.trim(),
    params: readParams(),
    ...(designer.ribbonRects ? { ribbonRects: true } : {}),
    bg: {
      color: designer.bg.color, fit: designer.bg.fit, libId: designer.bg.libId,
      offsetX: designer.bg.offsetX, offsetY: designer.bg.offsetY, zoom: designer.bg.zoom, wrap: designer.bg.wrap,
      ...(ownLevels(designer.bg.levels) ? { levels: designer.bg.levels } : {}),
      bands: { ...designer.bands },
      layers: JSON.parse(JSON.stringify(designer.layers)),
    },
    library: library.map(({ id, name, src }) => ({ id, name, src })),
    items: designer.items.map((it) => {
      const { canvas, ...rest } = it;
      // Circles are rebuilt from their library image + crop; keep a bitmap only if the image is gone.
      if (it.type === 'circle' && !library.some((l) => l.id === it.libId)) rest.src = canvas.toDataURL('image/png');
      return rest;
    }),
  };
}

async function deserialise(data) {
  autoArrange = !(data?.items?.length); // keep a saved layout until Arrange Layers is pressed
  if (!data || data.app !== 'lithospheres') throw new Error('Not a Lithospheres project file.');
  library = [];
  for (const l of data.library || []) {
    bumpId(l.id);
    library.push({ ...l, img: await loadImage(l.src) });
  }
  $('projectName').value = typeof data.name === 'string' ? data.name : '';
  syncTitle();
  writeParams({ autoContrast: 'off', ...(data.params || {}) }); // projects from before auto contrast keep their look
  syncAutoLevels(); // before the cut-outs below are rendered
  designer.ribbonRects = $('ribbonRects').checked = data.ribbonRects === true;
  designer.bg.color = data.bg?.color || '#ffffff';
  designer.bg.fit = data.bg?.fit || 'cover';
  designer.bg.libId = data.bg?.libId ?? null;
  designer.bg.offsetX = data.bg?.offsetX || 0;
  designer.bg.offsetY = data.bg?.offsetY || 0;
  designer.bg.zoom = data.bg?.zoom || 1;
  designer.bg.wrap = data.bg?.wrap !== false;
  if (ownLevels(data.bg?.levels)) designer.bg.levels = { mid: 0.5, ...data.bg.levels }; else delete designer.bg.levels;
  designer.bands = { ...DEFAULT_BANDS };
  designer.layers = defaultLayers();
  // Projects saved before scenery layers existed keep them off.
  for (const k of LAYER_ORDER) Object.assign(designer.layers[k], data.bg?.layers?.[k] || { on: false });
  renderSceneryControls();
  if (data.bg?.bands) for (const k of BAND_KEYS) if (typeof data.bg.bands[k] === 'number') designer.bands[k] = data.bg.bands[k];
  $('bgZoom').value = designer.bg.zoom;
  $('bgWrap').checked = designer.bg.wrap;
  designer.bg.image = library.find((l) => l.id === designer.bg.libId)?.img || null;
  setBgColor(designer.bg.color);
  $('bgFit').value = designer.bg.fit;
  const items = [];
  for (const it of data.items || []) {
    bumpId(it.id);
    if (it.type === 'circle') {
      const entry = library.find((l) => l.id === it.libId);
      let canvas;
      if (entry && it.crop) canvas = renderCut(entry.img, it.crop);
      else if (it.src) {
        const img = await loadImage(it.src);
        canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
        canvas.getContext('2d').drawImage(img, 0, 0);
      } else continue;
      const { src, ...rest } = it;
      items.push({ ...rest, canvas });
    } else if (it.type === 'text') {
      await loadGoogleFont(it.font, it.weight);
      items.push(it);
    }
  }
  designer.items = items;
  designer.selectedId = null;
  designer.selectedIds = new Set();
  renderLibrary();
  applyParams();
  designer.changed();
  renderSelection();
}

// Everyone (desktop, phones, tablets) downloads the project file.
function projectSaved() {
  unsaved = false;
  writeAutosave();
}
$('btnSaveProject').addEventListener('click', () => {
  const json = JSON.stringify(serialise());
  const base = `${fileBase()}-${stamp()}`;
  download(new Blob([json], { type: 'application/json' }), `${base}.json`);
  projectSaved();
});
$('btnOpenProject').addEventListener('click', () => $('projectFile').click());
$('btnNewProject').addEventListener('click', () => {
  if (unsaved && !confirm('Start a new project? Your current design has changes that aren\'t saved to a file. (You can still undo this.)')) return;
  // Reset in place (rather than reloading) so New can be undone.
  history.flush();
  restoreSnapshot(freshSnapshot);
  shuffleScenery();
  designer.setMultiMode(false);
  designer.select(null);
  preview.resetCamera();
  unsaved = false;
  writeAutosave();
  history.capture();
});
$('projectFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  busy('Opening project…');
  try {
    if (unsaved && !confirm('Opening a project replaces your current design, which has unsaved changes. Continue?')) return;
    history.flush();
    restoring = true;
    await deserialise(JSON.parse(await f.text()));
    // Older files have no name: take it from the file name.
    if (!$('projectName').value) $('projectName').value = f.name.replace(/\.(json|txt)$/i, '').replace(/-\d{8}-\d{6}$/, '');
    syncTitle();
    restoring = false;
    unsaved = false;
    writeAutosave();
    history.capture(); // opening is one undoable step
  }
  catch (err) { alertMsg(`Couldn't open project: ${err.message}`); }
  finally { restoring = false; busy(null); }
});

// Autosave to this browser so a refresh doesn't lose work (silently skipped if storage is full).
// `unsaved` tracks changes since the project was last saved to a file, and survives reloads.
let saveTimer = null;
let restoring = true;
let unsaved = false;

function markDirty() {
  if (restoring) return;
  unsaved = true;
  scheduleAutosave();
  history.schedule();
}

function writeAutosave() {
  try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ ...serialise(), unsaved })); }
  catch { /* quota exceeded: project too large for autosave; use Download project */ }
}

function scheduleAutosave() {
  if (restoring) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeAutosave, 800);
}

window.addEventListener('beforeunload', (e) => {
  if (!unsaved) return;
  e.preventDefault();
  e.returnValue = ''; // browsers show their own "Leave site?" wording
});

// ---------------------------------------------------------------- undo / redo
// Undo history of the whole project (design, layers, background, scenery, print settings, name,
// library), kept in memory only: it isn't autosaved, written to project files or kept over a reload.
// Snapshots share the heavy objects (images, cut-out canvases), which are never changed in place.
function snapshot() {
  return {
    name: $('projectName').value,
    params: readParams(),
    ribbonRects: designer.ribbonRects,
    bg: { ...designer.bg },
    bands: { ...designer.bands },
    layers: JSON.parse(JSON.stringify(designer.layers)),
    library: library.slice(),
    items: designer.items.map((it) => ({ ...it, crop: it.crop && { ...it.crop }, links: it.links && { ...it.links } })),
    autoArrange,
    arrangedAt: new Map(arrangedAt),
  };
}

const objIds = new WeakMap();
let nextObjId = 1;
const objId = (o) => { if (!objIds.has(o)) objIds.set(o, nextObjId++); return objIds.get(o); };
/** A cheap fingerprint, to skip snapshots that change nothing (heavy objects by identity). */
function snapshotKey(s) {
  return JSON.stringify({ ...s, library: s.library.map(objId), arrangedAt: null, autoArrange: null }, (k, v) =>
    (v instanceof HTMLCanvasElement || v instanceof HTMLImageElement ? `#${objId(v)}` : k === 'src' ? undefined : v));
}

function restoreSnapshot(s) {
  restoring = true;
  try {
    library = s.library.slice();
    $('projectName').value = s.name;
    syncTitle();
    writeParams(s.params);
    designer.ribbonRects = $('ribbonRects').checked = !!s.ribbonRects;
    designer.bg = { ...s.bg };
    designer.bands = { ...s.bands };
    designer.layers = JSON.parse(JSON.stringify(s.layers));
    renderSceneryControls();
    $('bgZoom').value = designer.bg.zoom;
    $('bgWrap').checked = designer.bg.wrap;
    $('bgFit').value = designer.bg.fit;
    setBgColor(designer.bg.color);
    designer.items = s.items.map((it) => ({ ...it, crop: it.crop && { ...it.crop }, links: it.links && { ...it.links } }));
    autoArrange = s.autoArrange;
    arrangedAt = new Map(s.arrangedAt);
    renderLibrary();
    applyParams();
    designer.setSelection([...designer.selectedIds], designer.selectedId); // drop layers that are gone
    designer.changed();
    renderSelection();
  } finally {
    restoring = false;
  }
  unsaved = true;
  scheduleAutosave();
}

const history = {
  stack: [], index: -1, timer: null, LIMIT: 100,
  /** Start a fresh history at the current state. */
  reset() { this.stack = [snapshot()]; this.stack[0].key = snapshotKey(this.stack[0]); this.index = 0; this.sync(); },
  /** Record the current state as a new step (if it differs from the current one). */
  capture() {
    clearTimeout(this.timer); this.timer = null;
    if (restoring || this.index < 0) return;
    const s = snapshot();
    s.key = snapshotKey(s);
    if (s.key === this.stack[this.index].key) return;
    this.stack = this.stack.slice(0, this.index + 1);
    this.stack.push(s);
    if (this.stack.length > this.LIMIT) this.stack.shift();
    this.index = this.stack.length - 1;
    this.sync();
  },
  /** Changes come in bursts (drags, sliders, typing): record a step once they pause. */
  schedule() {
    clearTimeout(this.timer);
    if (imageDialog.isOpen || fontDialog.open) { this.timer = null; return; } // these dialogs are captured as one step when they close
    this.timer = setTimeout(() => this.capture(), 500);
  },
  flush() { if (this.timer) this.capture(); },
  undo() { this.flush(); if (this.index > 0) { restoreSnapshot(this.stack[--this.index]); this.sync(); } },
  redo() { this.flush(); if (this.index < this.stack.length - 1) { restoreSnapshot(this.stack[++this.index]); this.sync(); } },
  sync() {
    $('btnUndo').disabled = this.index <= 0;
    $('btnRedo').disabled = this.index >= this.stack.length - 1;
  },
};
$('btnUndo').addEventListener('click', () => history.undo());
$('btnRedo').addEventListener('click', () => history.redo());
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  const isUndo = k === 'z' && !e.shiftKey, isRedo = k === 'y' || (k === 'z' && e.shiftKey);
  if (!isUndo && !isRedo) return;
  if (imageDialog.isOpen) return;
  // Text boxes keep their own typing undo.
  const el = document.activeElement;
  if (el?.tagName === 'TEXTAREA' || (el?.tagName === 'INPUT' && ['text', 'number', 'search'].includes(el.type))) return;
  e.preventDefault();
  if (isUndo) history.undo(); else history.redo();
});

// ---------------------------------------------------------------- start
let freshSnapshot = null;
// A fresh project (New project, or first visit with nothing saved) gets a new random layout of
// every scenery layer that's on. Opened and autosaved projects keep their saved seeds.
function shuffleScenery() {
  for (const k of LAYER_ORDER) {
    const L = designer.layers[k];
    if (L?.on) L.seed = Math.floor(Math.random() * 1e9);
  }
}
(async () => {
  writeParams({}); // defaults, overriding anything the browser restored into the form
  freshSnapshot = snapshot(); // what New project resets to
  let restored = false;
  try {
    const saved = localStorage.getItem(AUTOSAVE_KEY);
    if (saved) {
      const data = JSON.parse(saved);
      await deserialise(data);
      unsaved = !!data.unsaved;
      restored = true;
    }
  } catch (err) {
    console.warn('Autosave restore failed', err);
  }
  if (!restored) shuffleScenery();
  applyParams();
  preview.resetCamera();
  renderLibrary();
  designer.changed();
  renderLayers();
  restoring = false;
  if (!restored) writeAutosave(); // keep this shuffle over a refresh, like New project does
  history.reset(); // undo starts from the loaded state; the history is never saved
})();

// Handy for debugging from the browser console.
window.lithospheres = { designer, preview, readParams };

// ---------------------------------------------------------------- one-column sections
// In the one-column (narrow) layout every section folds behind its header; only
// Images, Lithophane source and Backlit preview start open. Wider layouts ignore it.
const oneColumn = matchMedia('(max-width: 800px)');
for (const box of document.querySelectorAll('.collapsible')) {
  const toggle = box.querySelector('.collapse-toggle');
  const sync = () => toggle.setAttribute('aria-expanded', String(!box.classList.contains('collapsed')));
  box.classList.toggle('collapsed', box.dataset.collapse === 'closed');
  toggle.tabIndex = 0;
  toggle.setAttribute('role', 'button');
  const flip = () => { if (!oneColumn.matches) return; box.classList.toggle('collapsed'); sync(); };
  toggle.addEventListener('click', flip);
  toggle.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
  sync();
}

// ---------------------------------------------------------------- project name placement
// Phones: beside the "Lithospheres" title. Wider screens: in the button bar, between Open and Download.
const phoneBar = matchMedia('(max-width: 700px)');
function placeProjectName() {
  if (phoneBar.matches) document.querySelector('.title-row').append($('projectName'));
  else $('btnSaveProject').before($('projectName'));
}
placeProjectName();
phoneBar.addEventListener('change', placeProjectName);

// ---------------------------------------------------------------- help [?] buttons
const helpDialog = $('helpDialog');
for (const b of document.querySelectorAll('.help-btn')) {
  b.addEventListener('click', (e) => {
    e.stopPropagation();   // don't fold the section whose header holds it
    $('helpTitle').textContent = b.dataset.helpTitle;
    $('helpBody').replaceChildren($(b.dataset.help).content.cloneNode(true));
    showDialog(helpDialog);
  });
}
// Click outside the box closes it.
helpDialog.addEventListener('click', (e) => { if (e.target === helpDialog) helpDialog.close(); });
helpDialog.addEventListener('keydown', (e) => e.stopPropagation());   // keep app shortcuts out of it
