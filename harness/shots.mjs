import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { launch, PAGE, sleep } from './checks/lib.mjs';

const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
const FRAMES = '/tmp/bot-galaxy-frames';
mkdirSync(OUT, { recursive: true });
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });

const browser = await launch({ W: 1400, H: 860, DPR: 1 });
const { ev, send, shot } = browser;

async function open(layout, settings = {}) {
  await send('Page.navigate', { url: PAGE });
  await sleep(1200);
  await ev(`harness.open({settings:${JSON.stringify({ layout, ...settings })}}).then(()=>1)`);
  await sleep(2500);
}

await open('brain');
await shot(`${OUT}brain.png`);
await ev(`harness.close()`);

await open('galaxy');
await shot(`${OUT}galaxy.png`);
await ev(`harness.close()`);

await open('system');
await shot(`${OUT}system.png`);
await ev(`harness.close()`);

await open('brain', { labels: 'all' });
await shot(`${OUT}labels.png`);
await ev(`harness.close()`);

await open('brain');
const panel = await send('Page.captureScreenshot', { format: 'png', clip: { x: 14, y: 14, width: 416, height: 384, scale: 2 } });
writeFileSync(`${OUT}agora.png`, Buffer.from(panel.result.data, 'base64'));

const order = ['brain', 'galaxy', 'system', 'brain'];
let frame = 0;
for (const layout of order) {
  await ev(`harness.scene().setLayout('${layout}')`);
  for (let i = 0; i < 14; i += 1) {
    await sleep(110);
    await shot(`${FRAMES}/f${String(frame).padStart(3, '0')}.png`);
    frame += 1;
  }
}
browser.close();

const palette = `${FRAMES}/palette.png`;
const filters = 'fps=6,scale=520:-1:flags=lanczos';
spawnSync('ffmpeg', ['-y', '-framerate', '8', '-i', `${FRAMES}/f%03d.png`, '-vf', `${filters},palettegen=max_colors=32:stats_mode=diff`, palette], { stdio: 'inherit' });
spawnSync('ffmpeg', ['-y', '-framerate', '8', '-i', `${FRAMES}/f%03d.png`, '-i', palette, '-lavfi', `${filters}[x];[x][1:v]paletteuse=dither=none:diff_mode=rectangle`, `${OUT}hero.gif`], { stdio: 'inherit' });
for (const name of ['brain', 'galaxy', 'system', 'labels', 'agora']) {
  spawnSync('magick', [`${OUT}${name}.png`, '-strip', '-colors', '160', `PNG8:${OUT}${name}.png`], { stdio: 'inherit' });
}
process.exit(0);
