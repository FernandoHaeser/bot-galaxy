import { launch, PAGE, sleep } from './lib.mjs';

const failures = [];
let checks = 0;

function check(name, condition, detail) {
  checks += 1;
  if (condition) {
    console.log(`  ok   ${name}`);
    return;
  }
  failures.push(`${name}: ${detail}`);
  console.log(`  FAIL ${name} (${detail})`);
}

const browser = await launch({});
const { ev, send, logs } = browser;

async function reload() {
  await send('Page.navigate', { url: PAGE });
  await sleep(1200);
}

async function open(settings) {
  await ev(`harness.open({settings:${JSON.stringify({ layout: 'brain', ...settings })}}).then(()=>1)`);
  await sleep(1800);
}

async function close() {
  await ev('harness.close()');
}

async function snap() {
  return JSON.parse(
    await ev(`JSON.stringify({frames:harness.stats().frames,running:harness.stats().running,replay:harness.scene().debug.replayState(),flight:harness.scene().debug.flightState()})`),
  );
}

async function unfocus() {
  await ev(`window.__realFocus=window.__realFocus||document.hasFocus.bind(document);document.hasFocus=()=>false;window.dispatchEvent(new Event('blur'))`);
  await sleep(400);
}

async function refocus() {
  await ev(`document.hasFocus=window.__realFocus;window.dispatchEvent(new Event('focus'))`);
}

async function clickSelector(selector) {
  await ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
}

try {
  console.log('replay clock');
  await reload();
  await open({});
  await clickSelector('.bgx-grow');
  await sleep(1500);
  await unfocus();
  const replayBefore = await snap();
  await sleep(2500);
  const replayDuring = await snap();
  check('no frames rendered while unfocused', replayDuring.frames === replayBefore.frames, `${replayBefore.frames} -> ${replayDuring.frames}`);
  check('render loop reports stopped while unfocused', replayDuring.running === false, `running=${replayDuring.running}`);
  check('replay progress unchanged while unfocused', replayDuring.replay.progress === replayBefore.replay.progress, `${replayBefore.replay.progress} -> ${replayDuring.replay.progress}`);
  check('replay still active while unfocused', replayDuring.replay.active === true, `active=${replayDuring.replay.active}`);
  await refocus();
  await sleep(1500);
  const replayAfter = await snap();
  const advance = replayAfter.replay.progress - replayDuring.replay.progress;
  check('frames render again after refocus', replayAfter.frames > replayDuring.frames + 30, `${replayDuring.frames} -> ${replayAfter.frames}`);
  check('replay progress resumes after refocus', advance > 0.02, `advance=${advance.toFixed(4)}`);
  check('replay does not catch up for the suspended time', advance < 0.17, `advance=${advance.toFixed(4)}`);
  await close();

  console.log('explicitly paused replay');
  await reload();
  await open({});
  await clickSelector('.bgx-grow');
  await sleep(1200);
  await clickSelector('.bgx-replay .icon-button');
  await sleep(500);
  const pausedBefore = await snap();
  check('replay is paused by the button', pausedBefore.replay.paused === true && pausedBefore.replay.active === true, JSON.stringify(pausedBefore.replay));
  await unfocus();
  await sleep(1500);
  const pausedUnfocused = await snap();
  const framesAtUnfocus = pausedUnfocused.frames;
  await sleep(1500);
  const pausedStillUnfocused = await snap();
  check('paused replay renders nothing while unfocused', pausedStillUnfocused.frames === framesAtUnfocus, `${framesAtUnfocus} -> ${pausedStillUnfocused.frames}`);
  await refocus();
  await sleep(1500);
  const pausedAfter = await snap();
  check('paused replay stays paused after refocus', pausedAfter.replay.paused === true && pausedAfter.replay.progress === pausedBefore.replay.progress, `${pausedBefore.replay.progress} -> ${pausedAfter.replay.progress}`);
  check('rendering resumes after refocus while paused', pausedAfter.frames > pausedStillUnfocused.frames, `${pausedStillUnfocused.frames} -> ${pausedAfter.frames}`);
  await clickSelector('.bgx-replay .icon-button');
  await sleep(1000);
  const unpaused = await snap();
  check('replay advances again after explicit resume', unpaused.replay.progress > pausedAfter.replay.progress + 0.02, `${pausedAfter.replay.progress} -> ${unpaused.replay.progress}`);
  await close();

  console.log('camera flight');
  await reload();
  await open({});
  await ev(`document.querySelector('.bgx-agora .activity-row').click()`);
  await sleep(250);
  const flightStart = await snap();
  check('flight started', flightStart.flight.active === true, JSON.stringify(flightStart.flight));
  await unfocus();
  const flightBefore = await snap();
  await sleep(2500);
  const flightDuring = await snap();
  check('flight frozen while unfocused', flightDuring.flight.active === true && flightDuring.flight.elapsed === flightBefore.flight.elapsed, `${flightBefore.flight.elapsed} -> ${flightDuring.flight.elapsed}`);
  check('no frames rendered during suspended flight', flightDuring.frames === flightBefore.frames, `${flightBefore.frames} -> ${flightDuring.frames}`);
  await refocus();
  await sleep(300);
  const flightResumed = await snap();
  check('flight continues from where it stopped', flightResumed.flight.active ? flightResumed.flight.elapsed > flightDuring.flight.elapsed : true, `${flightDuring.flight.elapsed} -> ${JSON.stringify(flightResumed.flight)}`);
  check('flight did not jump to its end', flightResumed.flight.active === true || flightDuring.flight.elapsed + 300 >= flightDuring.flight.duration, `${JSON.stringify(flightResumed.flight)}`);
  await sleep(2500);
  const flightEnd = await snap();
  check('flight finishes after refocus', flightEnd.flight.active === false || flightEnd.flight.elapsed >= flightEnd.flight.duration, JSON.stringify(flightEnd.flight));
  await close();

  console.log('intro');
  await reload();
  await open({ showIntro: true });
  await sleep(600);
  await unfocus();
  const introBefore = await snap();
  await sleep(2500);
  const introDuring = await snap();
  check('intro active before suspend', introBefore.replay.intro === true, JSON.stringify(introBefore.replay));
  check('intro clock frozen while unfocused', introDuring.replay.introTime === introBefore.replay.introTime && introDuring.replay.intro === true, `${introBefore.replay.introTime} -> ${introDuring.replay.introTime}`);
  check('no frames rendered during suspended intro', introDuring.frames === introBefore.frames, `${introBefore.frames} -> ${introDuring.frames}`);
  await refocus();
  await sleep(1000);
  const introAfter = await snap();
  const introAdvance = introAfter.replay.introTime - introDuring.replay.introTime;
  check('intro clock resumes after refocus', introAdvance > 0.3, `advance=${introAdvance.toFixed(3)}`);
  check('intro does not catch up for the suspended time', introAdvance < 1.6, `advance=${introAdvance.toFixed(3)}`);
  check('frames render again after refocus (intro)', introAfter.frames > introDuring.frames + 20, `${introDuring.frames} -> ${introAfter.frames}`);
  await close();

  const consoleErrors = logs.filter((line) => /^error:|^EXC:/.test(line));
  check('no console errors or exceptions', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (error) {
  failures.push(`check crashed: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  browser.close();
}

console.log(`\n${checks - failures.length}/${checks} checks passed`);
if (failures.length > 0) {
  console.error(`\nFAILED:\n${failures.map((line) => ` - ${line}`).join('\n')}`);
  process.exit(1);
}
process.exit(0);
