import { hostOf } from './host';
import handsJson from '../../assets/intro-hands.json';

interface TipPosition {
  col: number;
  row: number;
}

interface HandsData {
  ramp: string;
  split_column: number;
  left_tip: TipPosition;
  right_tip: TipPosition;
  left: string[];
  right: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseTip(value: unknown): TipPosition {
  if (!isRecord(value) || typeof value.col !== 'number' || typeof value.row !== 'number') throw new Error('intro-hands.json has an invalid tip');
  return { col: value.col, row: value.row };
}

function parseLines(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((line) => typeof line !== 'string')) throw new Error('intro-hands.json has invalid lines');
  return value as string[];
}

function parseHandsData(value: unknown): HandsData {
  if (!isRecord(value) || typeof value.ramp !== 'string' || typeof value.split_column !== 'number') throw new Error('intro-hands.json is invalid');
  return {
    ramp: value.ramp,
    split_column: value.split_column,
    left_tip: parseTip(value.left_tip),
    right_tip: parseTip(value.right_tip),
    left: parseLines(value.left),
    right: parseLines(value.right)
  };
}

const handsData = parseHandsData(handsJson);

interface GlyphAtlas {
  atlas: HTMLCanvasElement;
  deviceCell: number;
  noiseOffset: number;
}

interface HandCell {
  col: number;
  row: number;
  level: number;
}

interface HandTexture {
  texture: HTMLCanvasElement;
  cells: HandCell[];
  columns: number;
  rows: number;
}

interface HandLayer extends HandTexture {
  originX: number;
  originY: number;
  hiddenShift: number;
}

interface DustParticle extends HandCell {
  delay: number;
  vx: number;
  vy: number;
}

interface Sparkle {
  angle: number;
  speed: number;
  life: number;
  size: number;
  hot: boolean;
}

interface FlowParticle {
  angle: number;
  burst: number;
  lag: number;
  size: number;
  tint: number;
}

interface Point2 {
  x: number;
  y: number;
}

const NOISE_GLYPHS = '01+-/\\#%&*=<>?';
const INK_DIM = [128, 104, 72];
const INK_BRIGHT = [255, 241, 214];
const GAP_HALF_COLS = 1.6;
const FLICKER_SECONDS = 0.07;
const DUST_PER_HAND = 260;
const CELL_PER_WIDTH = 190;
const CELL_PER_HEIGHT = 0.016;
const MIN_CELL = 4;
const SHAKE_CELLS = 0.35;
const ROWS_PER_SLICE = 8;

export const INTRO_TIMES = {
  reveal: 0.25,
  slideStart: 0.35,
  slideEnd: 2.7,
  charge: 2.7,
  ignite: 3.1,
  backdropFade: 0.8,
  dissolve: 0.1,
  end: 4.7
};

const SPARK_COLORS = ['#fff3d1', '#ffc468', '#ff9a2e', '#e8730f', '#b8460b'];
const SPARK_SIZE = 13;
const SPARK_ARM = 6;
const SPARK_DIAGONAL = 4;

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const mixColor = (amount: number) =>
  `rgb(${INK_DIM.map((dim, channel) => Math.round(dim + (INK_BRIGHT[channel] - dim) * amount)).join(',')})`;

function createRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildGlyphAtlas(deviceCell: number): GlyphAtlas {
  const rampGlyphs = [...handsData.ramp];
  const glyphs = [...rampGlyphs, ...NOISE_GLYPHS];
  const atlas = createEl('canvas');
  atlas.width = glyphs.length * deviceCell;
  atlas.height = deviceCell;
  const context = atlas.getContext('2d') as CanvasRenderingContext2D;
  context.font = `${deviceCell}px "Press Start 2P", ui-monospace, monospace`;
  context.textBaseline = 'top';
  const maxLevel = rampGlyphs.length - 1;
  glyphs.forEach((glyph, position) => {
    context.fillStyle = mixColor(position <= maxLevel ? position / maxLevel : 0.9);
    context.fillText(glyph, position * deviceCell, 0);
  });
  const noiseOffset = rampGlyphs.length;
  return { atlas, deviceCell, noiseOffset };
}

async function buildHandTexture(lines: string[], atlas: GlyphAtlas, pause: () => Promise<void>, isDisposed: () => boolean): Promise<HandTexture> {
  const deviceCell = atlas.deviceCell;
  const columns = Math.max(...lines.map((line) => line.length));
  const texture = createEl('canvas');
  texture.width = columns * deviceCell;
  texture.height = lines.length * deviceCell;
  const context = texture.getContext('2d') as CanvasRenderingContext2D;
  const cells: HandCell[] = [];
  for (let row = 0; row < lines.length; row++) {
    const line = lines[row];
    for (let col = 0; col < line.length; col++) {
      const level = handsData.ramp.indexOf(line[col]);
      if (level <= 0) continue;
      context.drawImage(atlas.atlas, level * deviceCell, 0, deviceCell, deviceCell, col * deviceCell, row * deviceCell, deviceCell, deviceCell);
      cells.push({ col, row, level });
    }
    if (row % ROWS_PER_SLICE === ROWS_PER_SLICE - 1) {
      await pause();
      if (isDisposed()) break;
    }
  }
  return { texture, cells, columns, rows: lines.length };
}

function buildSpark() {
  const sprite = createEl('canvas');
  sprite.width = SPARK_SIZE;
  sprite.height = SPARK_SIZE;
  const context = sprite.getContext('2d') as CanvasRenderingContext2D;
  const middle = (SPARK_SIZE - 1) / 2;
  const plot = (x: number, y: number, color: string|CanvasGradient|CanvasPattern) => {
    context.fillStyle = color;
    context.fillRect(middle + x, middle + y, 1, 1);
  };
  for (let reach = 1; reach <= SPARK_ARM; reach++) {
    const color = SPARK_COLORS[Math.min(SPARK_COLORS.length - 1, Math.floor((reach - 1) * 0.8) + 1)];
    plot(reach, 0, color);
    plot(-reach, 0, color);
    plot(0, reach, color);
    plot(0, -reach, color);
  }
  for (let reach = 1; reach <= SPARK_DIAGONAL; reach++) {
    const color = SPARK_COLORS[Math.min(SPARK_COLORS.length - 1, reach + 1)];
    plot(reach, reach, color);
    plot(-reach, reach, color);
    plot(reach, -reach, color);
    plot(-reach, -reach, color);
  }
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) plot(x, y, SPARK_COLORS[1]);
  plot(0, 0, SPARK_COLORS[0]);
  plot(1, 0, SPARK_COLORS[0]);
  plot(-1, 0, SPARK_COLORS[0]);
  plot(0, 1, SPARK_COLORS[0]);
  plot(0, -1, SPARK_COLORS[0]);
  return sprite;
}

export interface IntroOptions {
  canvas: HTMLCanvasElement;
  reducedMotion: boolean;
  onIgnite: (offset: number) => void;
  onFinish: (skipped: boolean) => void;
  getSize: () => { width: number; height: number };
  keyTarget: HTMLElement;
}

export function createIntro({ canvas, reducedMotion, onIgnite, onFinish, getSize, keyTarget }: IntroOptions) {
  const { doc: ownerDocument, win: ownerWindow } = hostOf(canvas);
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  const spark = buildSpark();
  const random = createRandom(1503);
  let hands!: { left: HandLayer; right: HandLayer };
  let atlas!: GlyphAtlas;
  let cell = 10;
  let width = 0;
  let height = 0;
  let ratio = 1;
  let dust!: { left: DustParticle[]; right: DustParticle[] };
  let sparkles!: Sparkle[];
  let flow!: FlowParticle[];
  let clock = 0;
  let running = false;
  let ignited = false;
  let finished = false;
  let fixedTime: number|null = null;
  let layoutDirty = true;
  let building = false;
  let disposed = false;
  const pendingPauses = new Map<number, () => void>();

  function pause(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
      const handle = ownerWindow.setTimeout(() => {
        pendingPauses.delete(handle);
        resolve();
      }, milliseconds);
      pendingPauses.set(handle, resolve);
    });
  }

  async function layout() {
    building = true;
    layoutDirty = false;
    ratio = ownerWindow.devicePixelRatio || 1;
    const size = getSize();
    width = size.width;
    height = size.height;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.imageSmoothingEnabled = false;
    const deviceCell = Math.max(MIN_CELL, Math.round(Math.min(width / CELL_PER_WIDTH, height * CELL_PER_HEIGHT) * ratio));
    cell = deviceCell / ratio;
    atlas = buildGlyphAtlas(deviceCell);
    const centerX = width / 2;
    const centerY = height / 2;
    const gap = GAP_HALF_COLS * cell;
    const tipMiddleRow = (handsData.left_tip.row + handsData.right_tip.row) / 2;
    const originY = centerY - tipMiddleRow * cell;
    const leftBuilt = await buildHandTexture(handsData.left, atlas, () => pause(0), () => disposed);
    if (disposed) {
      building = false;
      return;
    }
    const rightBuilt = await buildHandTexture(handsData.right, atlas, () => pause(0), () => disposed);
    if (disposed) {
      building = false;
      return;
    }
    const leftOriginX = centerX - gap - handsData.left_tip.col * cell;
    const rightOriginX = centerX + gap - (handsData.right_tip.col - handsData.split_column) * cell;
    hands = {
      left: { ...leftBuilt, originX: leftOriginX, originY, hiddenShift: leftOriginX + leftBuilt.columns * cell + cell },
      right: { ...rightBuilt, originX: rightOriginX, originY, hiddenShift: width - rightOriginX + cell }
    };
    seedDust();
    await pause(0);
    if (disposed) {
      building = false;
      return;
    }
    warmUpTextures();
    building = false;
  }

  function warmUpTextures() {
    context.globalAlpha = 0.01;
    context.drawImage(hands.left.texture, 0, 0, 16, 16);
    context.drawImage(hands.right.texture, 0, 0, 16, 16);
    context.drawImage(atlas.atlas, 0, 0, 16, 4);
    context.globalAlpha = 1;
    context.clearRect(0, 0, 16, 16);
  }

  function seedDust() {
    const pick = (built: HandTexture) => {
      const picks: DustParticle[] = [];
      for (let count = 0; count < DUST_PER_HAND && built.cells.length; count++) {
        const source = built.cells[Math.floor(random() * built.cells.length)];
        picks.push({
          col: source.col,
          row: source.row,
          level: source.level,
          delay: random() * 0.5,
          vx: (random() - 0.5) * 60,
          vy: -20 - random() * 70
        });
      }
      return picks;
    };
    dust = { left: pick(hands.left), right: pick(hands.right) };
  }

  function seedEffects() {
    sparkles = Array.from({ length: 44 }, () => ({
      angle: random() * Math.PI * 2,
      speed: 140 + random() * 360,
      life: 0.5 + random() * 0.7,
      size: random() < 0.5 ? 3 : 4,
      hot: random() < 0.45
    }));
    flow = Array.from({ length: 150 }, () => ({
      angle: random() * Math.PI * 2,
      burst: 160 + random() * 380,
      lag: random() * 0.35,
      size: random() < 0.7 ? 3 : 4,
      tint: random()
    }));
  }

  function noiseGlyph(key: number, elapsed: number) {
    const slot = Math.floor(elapsed / FLICKER_SECONDS);
    const hash = Math.sin((key + 1) * 12.9898 + slot * 78.233) * 43758.5453;
    return NOISE_GLYPHS[Math.floor((hash - Math.floor(hash)) * NOISE_GLYPHS.length)];
  }

  function snap(value: number) {
    return Math.round(value * ratio) / ratio;
  }

  function drawTexture(side: HandLayer, shiftX: number, alpha: number) {
    if (alpha <= 0.01) return;
    const x = snap(side.originX + shiftX);
    if (x > width || x + side.columns * cell < 0) return;
    context.globalAlpha = alpha;
    context.drawImage(side.texture, x, snap(side.originY), side.texture.width / ratio, side.texture.height / ratio);
    context.globalAlpha = 1;
  }

  function drawDust(side: HandLayer, list: DustParticle[], elapsed: number, center: Point2) {
    const dissolveClock = elapsed - INTRO_TIMES.ignite - INTRO_TIMES.dissolve;
    if (dissolveClock <= 0) return;
    const source = atlas.deviceCell;
    const maxLevel = handsData.ramp.length - 1;
    list.forEach((particle, index) => {
      const progress = clamp01((dissolveClock - particle.delay) / 1.1);
      if (progress <= 0 || progress >= 1) return;
      let x = side.originX + particle.col * cell;
      let y = side.originY + particle.row * cell;
      const away = (x - center.x) / Math.max(width, 1);
      x += (particle.vx + away * 240) * progress;
      y += particle.vy * progress;
      let position = particle.level;
      if (progress > 0.35) {
        const glyph = progress > 0.7 ? '.' : noiseGlyph(index, elapsed);
        position = glyph === '.' ? handsData.ramp.indexOf('.') : atlas.noiseOffset + NOISE_GLYPHS.indexOf(glyph);
      }
      context.globalAlpha = (0.4 + 0.6 * (particle.level / maxLevel)) * (1 - progress);
      context.drawImage(atlas.atlas, position * source, 0, source, source, snap(x), snap(y), cell, cell);
    });
    context.globalAlpha = 1;
  }

  function drawHands(elapsed: number, center: Point2) {
    const slide = easeInOut(clamp01((elapsed - INTRO_TIMES.slideStart) / (INTRO_TIMES.slideEnd - INTRO_TIMES.slideStart)));
    const arrival = clamp01((elapsed - INTRO_TIMES.reveal) / 0.5);
    const shaking = elapsed > INTRO_TIMES.charge - 0.3 && elapsed < INTRO_TIMES.ignite;
    const shake = shaking ? Math.sin(elapsed * 90) * SHAKE_CELLS * cell : 0;
    const dissolveStart = INTRO_TIMES.ignite + INTRO_TIMES.dissolve;
    const textureAlpha = elapsed < dissolveStart ? arrival : arrival * (1 - clamp01((elapsed - dissolveStart) / 0.45));
    drawTexture(hands.left, -(1 - slide) * hands.left.hiddenShift - shake, textureAlpha);
    drawTexture(hands.right, (1 - slide) * hands.right.hiddenShift + shake, textureAlpha);
    drawDust(hands.left, dust.left, elapsed, center);
    drawDust(hands.right, dust.right, elapsed, center);
  }

  function drawSparkSprite(anchor: Point2, scale: number, alpha: number) {
    const spriteWidth = spark.width * scale;
    const spriteHeight = spark.height * scale;
    context.globalAlpha = alpha;
    context.drawImage(spark, Math.round(anchor.x - spriteWidth / 2), Math.round(anchor.y - spriteHeight / 2), spriteWidth, spriteHeight);
    context.globalAlpha = 1;
  }

  function drawSquare(x: number, y: number, size: number, color: string, alpha: number) {
    context.globalAlpha = alpha;
    context.fillStyle = color;
    context.fillRect(Math.round(x), Math.round(y), size, size);
    context.globalAlpha = 1;
  }

  function sparkScale() {
    return Math.round(Math.max(3, Math.min(7, cell * 0.6)));
  }

  function drawCharge(elapsed: number, anchor: Point2) {
    if (elapsed < INTRO_TIMES.charge) return;
    const local = (elapsed - INTRO_TIMES.charge) / (INTRO_TIMES.ignite - INTRO_TIMES.charge);
    const blink = Math.floor(elapsed * 22) % 2 === 0 ? 1 : 0.45;
    drawSquare(anchor.x - 2, anchor.y - 2, 4, '#ffc468', blink * clamp01(local * 2));
    if (local > 0.5) drawSquare(anchor.x - 1, anchor.y - 1, 2, '#fff3d1', blink);
  }

  function drawBurst(elapsed: number, anchor: Point2, center: Point2) {
    const since = elapsed - INTRO_TIMES.ignite;
    if (since < 0) return;
    const flashAlpha = Math.max(0, 1 - since / 0.4);
    if (flashAlpha > 0) {
      const radius = Math.max(width, height) * (0.25 + 0.5 * (1 - flashAlpha));
      const gradient = context.createRadialGradient(anchor.x, anchor.y, 0, anchor.x, anchor.y, radius);
      const strength = flashAlpha * flashAlpha;
      gradient.addColorStop(0, `rgba(255,246,224,${(0.95 * strength).toFixed(3)})`);
      gradient.addColorStop(0.35, `rgba(255,190,110,${(0.45 * strength).toFixed(3)})`);
      gradient.addColorStop(1, 'rgba(255,140,40,0)');
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
    }
    const sparkAlpha = 1 - clamp01((since - 0.5) / 1.1);
    const pulse = 1 + 0.18 * Math.sin(since * 40);
    const scale = Math.round(sparkScale() * (since < 0.25 ? 1 + (0.25 - since) * 3 : 1) * pulse);
    const rotate = Math.floor(since * 12) % 2 === 0;
    if (sparkAlpha > 0.01) {
      if (rotate) drawSparkSprite(anchor, scale, sparkAlpha);
      else {
        context.save();
        context.translate(anchor.x, anchor.y);
        context.rotate(Math.PI / 4);
        context.translate(-anchor.x, -anchor.y);
        drawSparkSprite(anchor, scale, sparkAlpha);
        context.restore();
      }
    }
    sparkles.forEach((sparkle) => {
      const age = since / sparkle.life;
      if (age >= 1 || age < 0) return;
      const distance = sparkle.speed * since * (1 - 0.4 * age);
      const x = anchor.x + Math.cos(sparkle.angle) * distance;
      const y = anchor.y + Math.sin(sparkle.angle) * distance;
      const visible = Math.floor((since + sparkle.angle) * 16) % 3 !== 0;
      if (visible) drawSquare(x, y, sparkle.size, sparkle.hot ? '#fff3d1' : '#ff9a2e', 1 - age);
    });
    flow.forEach((particle) => {
      const local = since - particle.lag;
      if (local < 0 || local > 1.9) return;
      const burstPhase = clamp01(local / 0.35);
      const travel = easeInOut(clamp01((local - 0.2) / 1.5));
      const burstX = anchor.x + Math.cos(particle.angle) * particle.burst * (1 - Math.pow(1 - burstPhase, 2)) * 0.5;
      const burstY = anchor.y + Math.sin(particle.angle) * particle.burst * (1 - Math.pow(1 - burstPhase, 2)) * 0.5;
      const x = burstX + (center.x - burstX) * travel;
      const y = burstY + (center.y - burstY) * travel;
      const color = particle.tint < 0.5 ? '#ffc468' : particle.tint < 0.8 ? '#ff9a2e' : '#fff3d1';
      drawSquare(x, y, particle.size, color, (1 - travel) * 0.9 + 0.1 * (1 - clamp01(local / 1.9)));
    });
  }

  function screenCenter() {
    return { x: width / 2, y: height / 2 };
  }

  function paint(elapsed: number, flowTarget: Point2 | null | undefined) {
    const anchor = screenCenter();
    context.clearRect(0, 0, width, height);
    const backdrop = elapsed < INTRO_TIMES.ignite + 0.15 ? 1 : 1 - clamp01((elapsed - INTRO_TIMES.ignite - 0.15) / INTRO_TIMES.backdropFade);
    if (backdrop > 0.001) {
      context.fillStyle = `rgba(0,0,0,${backdrop.toFixed(3)})`;
      context.fillRect(0, 0, width, height);
    }
    drawHands(elapsed, anchor);
    drawCharge(elapsed, anchor);
    drawBurst(elapsed, anchor, flowTarget || anchor);
  }

  function paintStaticFrame() {
    const anchor = screenCenter();
    context.clearRect(0, 0, width, height);
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    drawTexture(hands.left, 0, 1);
    drawTexture(hands.right, 0, 1);
    drawSparkSprite(anchor, sparkScale(), 1);
  }

  function markDirty() {
    layoutDirty = true;
  }

  function finish(skipped: boolean) {
    if (finished) return;
    finished = true;
    running = false;
    canvas.hidden = true;
    keyTarget.removeEventListener('keydown', handleKey, true);
    canvas.removeEventListener('pointerdown', handlePointer);
    onFinish(skipped);
  }

  function handlePointer() {
    finish(true);
  }

  function dispose() {
    disposed = true;
    finished = true;
    running = false;
    pendingPauses.forEach((resolve, handle) => {
      ownerWindow.clearTimeout(handle);
      resolve();
    });
    pendingPauses.clear();
    keyTarget.removeEventListener('keydown', handleKey, true);
    canvas.removeEventListener('pointerdown', handlePointer);
    canvas.hidden = true;
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    finish(true);
  }

  async function start({ time = null } = {}) {
    if (disposed) return;
    fixedTime = time;
    canvas.hidden = false;
    seedEffects();
    if (ownerDocument.fonts && ownerDocument.fonts.load) {
      await Promise.race([ownerDocument.fonts.load('10px "Press Start 2P"'), pause(900)]);
    }
    if (disposed) return;
    await layout();
    if (disposed) return;
    keyTarget.addEventListener('keydown', handleKey, true);
    canvas.addEventListener('pointerdown', handlePointer);
    clock = 0;
    running = true;
    ignited = false;
  }

  function update(deltaSeconds: number, flowTarget?: Point2 | null) {
    if (!running || finished) return;
    if (layoutDirty && !building) void layout();
    if (building || !hands) return;
    if (reducedMotion) {
      clock += deltaSeconds;
      if (!ignited) {
        ignited = true;
        onIgnite(0);
      }
      paintStaticFrame();
      if (clock >= 1) finish(false);
      return;
    }
    clock = fixedTime !== null ? fixedTime : clock + deltaSeconds;
    if (!ignited && clock >= INTRO_TIMES.ignite) {
      ignited = true;
      onIgnite(clock - INTRO_TIMES.ignite);
    }
    paint(clock, flowTarget);
    if (fixedTime === null && clock >= INTRO_TIMES.end) finish(false);
  }

  return {
    start,
    update,
    skip: () => finish(true),
    dispose,
    markDirty,
    get active() {
      return running && !finished;
    },
    get time() {
      return clock;
    }
  };
}
