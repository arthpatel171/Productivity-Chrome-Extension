'use strict';
// Renders the promo video. Needs puppeteer-core and @ffmpeg-installer/ffmpeg on NODE_PATH.
// node render.js stills <outDir> <t,t,...>   |   node render.js video <workDir> <out.mp4> [fps]
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const puppeteer = require('puppeteer-core');
const root = path.join(__dirname, '..', '..'), DURATION = 39;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
const NOTE = '## Goals\n* Launch the pilot with **three teams**\nGet feedback *every Friday*\nAgree on the budget';
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(root, name);
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(file);
  if (name === '/app.html') body = body.toString().replace('<script src="scheduling.js', '<script src="store/video/mock.js"></script><script src="scheduling.js');
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(body);
});
async function open(port) {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--force-color-profile=srgb', '--hide-scrollbars'] });
  const page = await browser.newPage(); page.on('pageerror', e => console.error('PAGE', e.message));
  await page.setViewport({ width: 1920, height: 1080 });
  await page.goto(`http://127.0.0.1:${port}/store/video/comp.html`); await page.evaluate(() => setup());
  return { browser, page };
}
async function typeNotes(page) {
  await page.evaluate(() => { seek(21); noteEditor().focus(); });
  const snaps = [await page.evaluate(() => snap())];
  for (const c of NOTE) { await page.keyboard.press(c === '\n' ? 'Enter' : c); snaps.push(await page.evaluate(() => snap())); }
  return snaps;
}
(async () => {
  const [mode, dir, arg, fpsArg] = process.argv.slice(2);
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const { port } = server.address(); fs.mkdirSync(dir, { recursive: true });
  const first = await open(port), snaps = await typeNotes(first.page);
  const shot = async (page, t, file) => { await page.evaluate(x => seek(x), t); await page.screenshot({ path: file, optimizeForSpeed: true }); };
  if (mode === 'stills') {
    await first.page.evaluate(n => { notes = n; }, snaps);
    for (const t of arg.split(',')) await shot(first.page, +t, path.join(dir, `s${t}.png`));
    await first.browser.close();
  } else {
    const fps = +fpsArg || 30, total = DURATION * fps, workers = [first, ...await Promise.all([1, 2, 3, 4].map(() => open(port)))];
    await Promise.all(workers.map(async ({ browser, page }, w) => {
      await page.evaluate(n => { notes = n; }, snaps);
      const a = Math.floor(total * w / workers.length), b = Math.floor(total * (w + 1) / workers.length);
      for (let i = a; i < b; i++) await shot(page, i / fps, path.join(dir, `f${String(i).padStart(5, '0')}.png`));
      await browser.close();
    }));
    const wav = path.join(dir, 'music.wav'); require('./music.js')(wav, DURATION);
    const r = spawnSync(require('@ffmpeg-installer/ffmpeg').path, ['-y', '-framerate', String(fps), '-i', path.join(dir, 'f%05d.png'), '-i', wav, '-vf', 'scale=out_color_matrix=bt709,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', arg], { encoding: 'utf8' });
    console.log(r.stderr.split('\n').slice(-22).join('\n'));
  }
  server.close();
})().catch(e => { console.error(e); process.exit(1); });
