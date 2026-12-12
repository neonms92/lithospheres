# Lithospheres

A browser-only designer for 3D-printable **lithophane spheres**. Everything runs client-side, so it's hosted as a static GitHub Pages site.

## What it does

- **Image editor** – upload or paste (Ctrl/Cmd+V) photos, cut circles out of them with a *fade-to-black*, *fade-to-white* or hard border, and arrange them on a background image or colour. Drag to move, drag the square handle to resize, the round handle to rotate (Shift snaps to 15°), scroll to scale, arrow keys to nudge, Delete to remove. Layers can be reordered and circles re-cut later. Drag empty space to shift the background image and scroll there to zoom it. Four draggable border lines fade the background image into the background colour at the top and bottom (cut lines: solid colour beyond; fade lines: where the fade starts).
- **Text tool** – pick from a curated list of Google Fonts or type any Google Fonts family name, then set size, colour, bold/italic and an outline.
- **Live backlit preview** – a three.js sphere lit from the inside that updates as you edit. Light colour, brightness and material opacity are adjustable, and you can switch the light off.
- **Print parameters** – sphere diameter, min/max wall thickness, bottom and top opening diameters (for the light), a solid collar around openings, relief inside or outside, contrast curve, and STL mesh detail.
- **STL export** – a closed, watertight binary STL (Z-up, bottom opening on the bed).
- **Projects** – work is autosaved in the browser; *Save project* / *Open project* use a portable `.json` file, and the page warns before you leave with changes you haven't saved to a file.

### How the design maps onto the sphere

The design canvas is an equirectangular (2:1) image that wraps once around the sphere: the centre faces front, the left/right edges meet at the back, the top is the north pole. Items are stretched horizontally by latitude ("Keep shapes round on sphere") so circles stay round once printed. Brighter pixels print thinner (more light), darker pixels print thicker.

## Running locally

No build step. Serve the folder with any static server, e.g.

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Run the mesh check with `node tests/mesh.test.mjs`.

## Deploying

`.github/workflows/pages.yml` deploys `main` to GitHub Pages. In the repo's **Settings → Pages**, set **Source** to **GitHub Actions** once.

three.js (MIT) is vendored in `vendor/three`.
