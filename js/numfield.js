// Number textbox with a slider that pops up above it while the textbox (or slider) has focus.

/**
 * @param {{min:number,max:number,step?:number,value:number,onInput?:(v:number)=>void,swatch?:boolean,input?:HTMLInputElement}} o
 *   `input`: reuse an existing input (it becomes the textbox and keeps its id and listeners; moving the
 *   slider fires a normal 'input' event on it, so code listening to it needs no change).
 * @returns {{el: HTMLElement, input: HTMLInputElement, slider: HTMLInputElement, set: (v:number)=>void}}
 */
export function numField({ min, max, step = 1, value, onInput = () => {}, swatch = false, input: reuse = null }) {
  const el = document.createElement('span');
  el.className = 'numfield';
  const input = reuse || document.createElement('input');
  Object.assign(input, { type: 'number', min, max, step, value: fmt(value, step), autocomplete: 'off' });
  input.inputMode = step < 1 ? 'decimal' : 'numeric';
  const pop = document.createElement('span');
  pop.className = 'numfield-pop';
  const slider = document.createElement('input');
  Object.assign(slider, { type: 'range', min, max, step, value, autocomplete: 'off', tabIndex: -1 });
  pop.append(slider);
  let sw = null;
  if (swatch) {
    sw = document.createElement('span');
    sw.className = 'numfield-swatch';
  }
  el.append(pop, input);
  if (sw) el.append(sw);
  const paint = (v) => { if (sw) sw.style.background = `rgb(${v},${v},${v})`; };
  paint(value);

  const clamp = (v) => Math.min(Math.max(v, min), max);
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    if (!Number.isFinite(v)) return;
    const c = clamp(v);
    slider.value = c;
    paint(c);
    onInput(c);
  });
  input.addEventListener('change', () => {
    const v = parseFloat(input.value);
    input.value = fmt(Number.isFinite(v) ? clamp(v) : +slider.value, step);
  });
  slider.addEventListener('input', () => {
    input.value = fmt(+slider.value, step);
    if (reuse) { input.dispatchEvent(new Event('input', { bubbles: true })); return; }
    paint(+slider.value);
    onInput(+slider.value);
  });
  // The textbox may have been set from code since the slider last moved: catch the slider up.
  input.addEventListener('focus', () => {
    const v = parseFloat(input.value);
    if (Number.isFinite(v)) slider.value = clamp(v);
  });
  // Keep the textbox focused while the slider is used, so the popup stays open.
  slider.addEventListener('pointerup', () => input.focus({ preventScroll: true }));

  // Mouse wheel over the pop-up slider moves it: up increases, down decreases. One notch is a
  // hundredth of the range (at least one step, on the step grid); a trackpad's small scrolls add up
  // to notches. Over the textbox the wheel does nothing (the browser's own wheel-to-change on a
  // focused number box is blocked), so scrolling past a field leaves it alone.
  const notch = Math.max(step, Math.round((max - min) / 100 / step) * step);
  let acc = 0;
  const wheel = (e) => {
    if (input.disabled) return;
    e.preventDefault();
    let n;
    if (e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50) { n = Math.sign(e.deltaY); acc = 0; } // a wheel notch
    else { acc += e.deltaY; n = Math.trunc(acc / 50); acc -= n * 50; } // trackpad: add up small scrolls
    if (!n) return;
    const cur = parseFloat(input.value);
    const base = Number.isFinite(cur) ? cur : +slider.value;
    const v = clamp(Math.round((base - n * notch - min) / step) * step + min);
    if (v === base) return;
    slider.value = v;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  };
  slider.addEventListener('wheel', wheel, { passive: false });
  input.addEventListener('wheel', (e) => { if (document.activeElement === input) e.preventDefault(); }, { passive: false });

  return {
    el, input, slider,
    set(v) {
      slider.value = v;
      if (document.activeElement !== input) input.value = fmt(v, step);
      paint(v);
    },
  };
}

/**
 * Turn an existing <input type="range"> into a textbox whose slider pops up while it's focused.
 * The element keeps its id, value and listeners (it becomes the textbox); `read` clamps typed values.
 */
export function sliderBox(range) {
  const step = range.step === '' || range.step === 'any' ? 1 : parseFloat(range.step);
  const min = parseFloat(range.min || '0'), max = parseFloat(range.max || '100');
  const holder = document.createElement('span');
  range.replaceWith(holder);
  const f = numField({ min, max, step, value: parseFloat(range.value), input: range });
  holder.replaceWith(f.el);
  return f;
}

/** A typed value clamped to the input's min/max, or `fallback` while the textbox holds no number. */
export function numValue(input, fallback) {
  const v = parseFloat(input.value);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(Math.max(v, parseFloat(input.min)), parseFloat(input.max));
}

function fmt(v, step) {
  const d = step < 1 ? Math.min(4, String(step).split('.')[1]?.length || 2) : 0;
  return Number(v).toFixed(d).replace(/\.0+$/, '');
}

export const ICONS = {
  copy: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M11 3.5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  paste: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="3" width="10" height="11.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="5.5" y="1.5" width="5" height="3" rx="1" fill="currentColor"/></svg>',
  eye: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/></svg>',
  eyeOff: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 7.5c1.6 2.2 3.6 3.3 6 3.3s4.4-1.1 6-3.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M4.2 9.7L3 11.3M8 10.8v2M11.8 9.7l1.2 1.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  link: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6.5 9.5l3-3M7 4.5l1.2-1.2a2.8 2.8 0 0 1 4 4L11 8.5M9 11.5l-1.2 1.2a2.8 2.8 0 0 1-4-4L5 7.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
};
