#!/usr/bin/env node
// Export an STL from a saved Lithospheres project, without opening a browser window.
//
//   cd tools && npm install && npx playwright install chromium-headless-shell
//   node export-stl.mjs <project.json> [output-dir]
//   node export-stl.mjs --test thickness|gamma [--set pDiameter=40 --set pTestHole=12 …] [output-dir]
//
// --test presses that test print's button in the Export dialog instead (no project needed);
// --set gives any settings field (by its id) a value first.
//
// It serves this repo locally, opens the app in headless Chromium with an empty browser
// profile, opens the project through the app's own Open project button and presses Export STL,
// so the STL is exactly what the site would give you (same name, same print orientation).
// Google Fonts used by text layers are fetched from the internet, as in the browser.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, resolve, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const args = process.argv.slice(2), sets = [], pos = [];
let test = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--test') test = args[++i];
  else if (args[i] === '--set') sets.push(args[++i].split('='));
  else pos.push(args[i]);
}
const [projectArg, outArg = '.'] = test ? [null, pos[0]] : pos;
const BUTTONS = { thickness: 'btnExportThicknessTest', gamma: 'btnExportGammaTest' };
if ((!projectArg && !test) || (test && !BUTTONS[test])) {
  console.error('usage: node export-stl.mjs <project.json> [output-dir]\n       node export-stl.mjs --test thickness|gamma [--set id=value …] [output-dir]');
  process.exit(2);
}
const project = projectArg && resolve(projectArg);
const outDir = resolve(outArg);
const root = fileURLToPath(new URL('..', import.meta.url));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!path.startsWith(root) || path.split(sep).includes('node_modules')) { res.writeHead(403).end(); return; }
  const file = path.endsWith(sep) ? join(path, 'index.html') : path;
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
let failed = false;
try {
  const page = await (await browser.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 1000 } })).newPage();
  page.on('pageerror', (e) => { console.error('page error:', e.message); failed = true; });
  page.on('dialog', async (d) => {
    // The only confirm on this path is "hidden layers are not included"; answer as the site's OK would.
    console.warn(`page ${d.type()}: ${d.message().split('\n')[0]}`);
    await d.accept();
  });
  page.setDefaultTimeout(10 * 60 * 1000); // big, detailed models take a while to mesh

  await page.goto(url);
  await page.waitForFunction(() => window.lithospheres);
  if (project) {
    await page.locator('#projectFile').setInputFiles(project);
    // Opening is done when the busy overlay is gone and the name field holds the project's name.
    const want = JSON.parse(await readFile(project, 'utf8')).name ?? '';
    await page.waitForFunction((n) => document.getElementById('busy').hidden && document.getElementById('projectName').value === n, want);
  }
  for (const [id, value] of sets) {
    await page.evaluate(([i, v]) => {
      const el = document.getElementById(i);
      if (!el) throw new Error(`no field #${i}`);
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, [id, value]);
  }
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status !== 'loaded' && f.status !== 'unloaded').map((f) => `${f.family} ${f.status}`));
  if (fonts.length) console.warn('fonts not loaded:', fonts.join(', '));

  await mkdir(outDir, { recursive: true });
  const download = page.waitForEvent('download');
  await page.evaluate((b) => document.getElementById(b).click(), test ? BUTTONS[test] : 'btnExportStl');
  const dl = await download;
  const file = join(outDir, dl.suggestedFilename());
  await dl.saveAs(file);
  await page.waitForFunction(() => document.getElementById('busy').hidden);
  console.log(await page.locator('#toast').textContent());
  console.log(file);
} catch (e) {
  console.error(e.message);
  failed = true;
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
