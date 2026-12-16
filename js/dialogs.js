// Browser Back (and the Android back gesture) closes the topmost open dialog instead of leaving the page.
// Each open dialog adds one history entry; Back pops it and closes that dialog. A dialog closed any other
// way (its Close button, Escape, a click outside) takes its own entry back off the history.

const stack = [];        // open dialogs, topmost last: { close }
let pendingBack = 0;     // entries to take off the history for dialogs closed in-page
let ignorePops = 0;      // popstate events caused by our own history.go()

/**
 * Note that a dialog has opened. `close` closes it (Back calls it). Returns a function to call once
 * the dialog has closed, however that happened (calling it again does nothing).
 */
export function dialogOpened(close) {
  const entry = { close };
  stack.push(entry);
  window.history.pushState({ lithoDialog: stack.length }, '');
  return () => {
    const i = stack.indexOf(entry);
    if (i < 0) return; // Back already took it off
    stack.splice(i, 1);
    pendingBack++;
    queueMicrotask(flushBack);
  };
}

function flushBack() {
  if (!pendingBack) return;
  const n = pendingBack;
  pendingBack = 0;
  ignorePops++;
  window.history.go(-n);
}

const depthOf = (state) => state?.lithoDialog || 0;

window.addEventListener('popstate', (e) => {
  if (ignorePops) { ignorePops--; return; }
  const depth = depthOf(e.state);
  if (depth > stack.length) {
    // Forward onto an entry of a dialog that has since closed (or one left over from before a reload):
    // step back off it.
    ignorePops++;
    window.history.go(stack.length - depth);
    return;
  }
  // Back: close every dialog above this entry (normally just the topmost one).
  while (stack.length > depth) stack.pop().close();
});

// After a reload with a dialog open, the page starts on that dialog's entry: step back to the page's own.
if (depthOf(window.history.state)) {
  ignorePops++;
  window.history.go(-depthOf(window.history.state));
}

/** Show a <dialog> modally, with Back closing it. */
export function showDialog(dlg) {
  if (dlg.open) return;
  dlg.showModal();
  const done = dialogOpened(() => dlg.close());
  dlg.addEventListener('close', done, { once: true });
}
