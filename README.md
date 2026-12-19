# Lithospheres

A browser-only designer for 3D-printable **lithophane spheres**. Everything runs client-side, so it's hosted as a static GitHub Pages site.

## What it does

- **Image editor** – upload or paste (Ctrl/Cmd+V, or the Paste from Clipboard button on phones) photos, cut circles out of them with a *fade-to-black*, *fade-to-white* or hard border, and arrange them on a background image or colour. Drag to move, drag the square handle to resize, the round handle to rotate (Shift snaps to 15°), scroll to scale, arrow keys to nudge, Delete to remove. Layers can be reordered and circles re-cut later. Clicking an image (it opens by itself after an upload) shows one dialog for it: a list of every cut-out made from it with all their outlines on the image (the one being edited blue, the rest gray), and a *Cut-outs / Background* switch. Background shows the background gray, image placement and scenery layers instead; only one image is the background at a time, and choosing another simply replaces it. While no image is the background, a *Background* tile in the Images list opens the gray and scenery settings, and its dialog's upload button adds an image straight in as the background. Drag empty space to shift the background image and scroll there to zoom it. Four draggable border lines fade the background image into the background colour at the top and bottom (cut lines: solid colour beyond; fade lines: where the fade starts).
- **Phones and tablets** – a single-column layout in working order: Images (with Add Text), then the source design and the preview. Pinch a circle or text to resize and twist it, pinch empty space to zoom the background image, and pinch in the image dialog to resize the active cut-out.
- **Arrange Layers** – spreads layers evenly along the equator, left to right in layer order, alternating raised and lowered just enough to stop them overlapping. With two or more layers selected it arranges only those; otherwise all of them. Until you move a layer yourself, it runs automatically for cut-outs each time you add one (new text stays where it's placed).
- **Layer list** – each row has a Duplicate button and an eye button that hides the layer from the design, preview and exports. Exporting with hidden layers asks first. Ctrl/Shift+Click (or long-press on a touch screen) selects several layers.
- **Layer settings** – size, rotation, opacity and fade width each have a textbox (its slider pops up while you type in it), copy and paste buttons and a link button. New cut-outs start with every setting linked to the first image cut-out (the lowest one), so they match it until you unlink a setting; new text starts unlinked.
- **Undo / redo** – Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z), or the arrow buttons in the header, step back and forward through changes to the design, layers, background, scenery and print settings, including New project and Open project. On phones the header shows icons (New, Open, Share, Export) and stays at the top while you scroll. The history lives only in memory: it isn't kept over a reload or saved in project files.
- **Project name** – typed in the top bar; saved with the project and used for the downloaded file names (project JSON, STL). Project and STL files also get the local date and time, e.g. `family-2026-stringlight-80mm-20261212-213005.stl`.
- **Scenery layers** – sample backgrounds generated in the browser that loop seamlessly around the sphere, each toggled on its own and combinable: starbursts (with a "Set Background to Night" button), snowcapped mountains, a pine forest and snowflakes. Each has a colour, two number boxes (with pop-up sliders) and a Shuffle button. A new project starts with the night background (#5E5C64) and all four layers on. They live in the background settings of the image dialog. They switch off when you set an uploaded image as the background, and can be turned back on to sit in front of it.
- **Text** – Add Text (under Images) drops in a text layer showing the current year. Select it to set colour, bold/italic and an outline; its Font button opens a dialog with a searchable font list (or any Google Fonts family name), the text, and a live preview.
- **Levels** – the image dialog's *Levels…* button (for a cut-out, or the background image) hides the rest of the dialog and shows the picture's brightness histogram with draggable black point, midtone and white point markers, while the picture shows in grayscale as it lands on the design. Esc, Back or a click outside the panel returns to the dialog. A layer you haven't set uses auto levels (the Export dialog's *contrast clip* at each end, midtones alone) while Auto contrast is on, and none while it is off; *Auto* puts a layer back on that. A new background image starts on auto.
- **Live backlit preview** – a three.js sphere lit from the inside that updates as you edit. The light colour is adjustable; the light is always on, and brightness and material opacity are fixed (both 1).
- **Model presets**
  - *Tealight* – sits over a tealight. The bottom hole is the tealight diameter (38 mm standard) plus a clearance on each side, cut as a flat ring so it sits level on the table and prints hole-down.
  - *String Light ornament* – hangs from a Christmas light string. A closed sphere, print-in-place and neck-down: a teardrop cap (set by the *max overhang* angle, measured from vertical, default 60°) leads to a neck recessed into the globe, where a hook ring is captured loosely so the ornament spins without twisting the string. The ring's middle is a hole (the *opening* Ø, default 20 mm, at least 20 mm) holding two flat hooks that curl around each other like a yin-yang, turned 180° from each other. Each turns on a print-in-place hinge sunk into the ring at the hole's edge (a knuckle with conical pockets on 45° cone pins, after the hinge.scad design), so nothing crosses the opening. Each swings 90° out of the neck and stands up as a "?" whose mouth opens sideways, so the string's wire slides in from the side. The print-in-place gap defaults to 0.4 mm.
- **Model settings** – the preset sits above the preview. Everything else is in the *Export…* dialog (also opened by the preview's *Change sizes and model properties…* button): sphere diameter, opening Ø, min/max thickness and gamma at the top, which has a *Reset model parameters* button (everything in the dialog back to its default; the preset stays) and *Export STL*. All of them are saved in the project file. Print parameters there: min/max wall thickness, a solid collar around openings, relief side (inside, outside, shared, or *Dynamic*: inside at the bottom of the print, shared at the equator, outside at the top, so no relief starts in mid-air; it follows each preset's print orientation, String Light neck-down and Tealight on its rim; Dynamic is the default; *Internal* seals the relief between two smooth walls of min thickness each, so nothing starts in mid-air and both surfaces are smooth, and white prints at twice the min thickness with the contrast scaled to fit), contrast curve, *auto contrast* (on by default: the design's brightness is stretched so its darkest tones print at max thickness and its brightest at min, ignoring a *contrast clip* share of the printed area at each end, 0.5% by default, weighted by area on the sphere; it is measured from the printed rows only, applied before the contrast curve, and shown in the preview; projects saved before it existed open with it off), STL mesh detail, and *height compensation* (*Top brights ×* scales the min thickness up towards the top of the print, *Bottom darks ×* scales the max up towards the bottom, both blending with print height; 1 turns either off. The defaults, 1.6 and 1.5, come from a thickness test lit by a mini bulb: printed, the top of a sphere shows more contrast per mm than the bottom), plus each preset's own sizes.
- **Test prints** – the Export dialog builds test spheres straight to STL, without the design or preview, for tuning print settings. They print hole-down like a Tealight, with their own *Test hole Ø* (12 mm by default, enough for a mini Christmas bulb). The *thickness test* has a 1.6 mm background, light tests (0.2–0.8 mm) on the left half and dark tests (2.0–4.0 mm) on the right. Each thickness gets a column with a line, an oval and a tiered pine tree running the whole height (so each one prints with the relief inside at the bottom and outside at the top), its value at the equator, and a wedge near the top. The *gamma test* (laid out for 80 mm, with a compact three-gamma layout for spheres from 40 to under 70 mm) uses the min/max thickness, gamma and height compensation, on a background at the min/max midpoint: on the back, a pair of vertical bars per gamma (0.6–2.0), each beside its upside-down mirror, with dark borders, shared tick lines at the quarters and labels; on the front, the chosen gamma three times as horizontal strips at the top, equator and bottom, which should match when the height compensation is right. The thickness test ignores height compensation (it is in raw millimetres).
- **Real relief in the preview** – the backlit sphere has the printed model's actual surface: thickness, relief side and height compensation all move it, live, so it shifts as you turn the sphere. The lamp inside is the only light: nothing lights or shades the outside. Relief on the inside only shows through an opening. The glow itself ignores height compensation, which is there to make the print look even.
- **Preview views** – *Backlit*, *Model* (the real printable mesh) and *Cut-away* (sliced in half to show wall thickness and the captured hook ring), plus a *Reset camera* button.
- **STL export** – closed, watertight binary STL in print orientation (Z-up), with the design's wrap seam (where its left and right edges meet) facing the back of the bed (+Y), so a slicer's *back* seam setting lands in it.
- **Projects** – *New project* starts over with defaults; work is autosaved in the browser; *Download project* / *Open project* use a portable `.json` file (on phones and tablets *Share project* sends it through the share sheet instead; Chrome can't share `.json` files, so there it goes as a `.txt` file holding the same JSON, which Open project also reads), and the page warns before you leave with changes you haven't saved to a file.

### How the design maps onto the sphere

The design canvas wraps once around the sphere (the centre faces front, the left/right edges meet at the back) and covers only the printed lithophane band top to bottom: openings and the String Light cap are not on the canvas. Circles, text, stars and snowflakes are laid flat on the sphere at their centre (an inverse azimuthal warp), so they keep their true shape at any latitude. Text is laid along a band instead: its baseline follows a great circle and its height stays the same all along, so long lines don't pinch towards their ends. A text layer's Bend setting hinges that band about its centre: the middle stays put while both ends swing up (+) or down (−); at the right bend it follows a line of latitude. Brighter pixels print thinner (more light), darker pixels print thicker.

## Running locally

No build step. Serve the folder with any static server, e.g.

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Run the mesh check with `node tests/mesh.test.mjs`.

### Exporting an STL from the command line

`tools/export-stl.mjs` opens a saved project in the app in headless Chromium and presses *Export STL*, so the file matches what the site gives you, apart from anti-aliasing at sharp edges. It needs Node and the internet for Google Fonts. It isn't part of the deployed site.

```sh
cd tools
npm install
npx playwright install chromium-headless-shell
node export-stl.mjs path/to/project.json [output-dir]
node export-stl.mjs --test thickness --set pDiameter=40 --set pTestHole=12 [output-dir]
node export-stl.mjs --test gamma --set pDiameter=80 [output-dir]
```

`--test` presses a test print's button instead of opening a project, and `--set` fills in any settings field by its id first.

## Deploying

`.github/workflows/pages.yml` deploys `main` to GitHub Pages. In the repo's **Settings → Pages**, set **Source** to **GitHub Actions** once.

three.js (MIT) is vendored in `vendor/three`.
