import type { InterfaceElements } from './dom';
import { hostOf } from './host';
import { formatDate, formatElapsed, gemIcon as makeGemIcon, renderCard, statusLabel } from './card';
import { pixelIcon } from './icons';
import type { SceneBot, SceneNode, SceneOverflowBot } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TAG_DISTANCE = 30;
const CALLOUT_DISTANCE = 84;
const CALLOUT_TURN = 0.9;
const BOX_GAP = 8;
const OBSTACLE_PAD = 8;
const VIEWPORT_TOP = 10;
const VIEWPORT_BOTTOM = 76;
const REFRESH_MS = 15000;
const SMOOTH_RATE = 8;
const MAX_SPEED = 700;
const RELAX_PASSES = 6;
const SIDE_FLIP_THRESHOLD = 0.3;
const LEVEL_UP_MS = 1100;
const SPOT_INTERVAL_MS = 5000;
const SPOT_FADE_MS = 240;
const SPOT_TITLE_MAX = 32;
const SPOT_GAP = 22;
const SPOT_SIDE_MARGIN = 8;
const SPOT_SWITCH_BIAS = 140;
const TAG_LINGER_MS = 420;
const RING_ITEM_SIZE = 30;
const RING_WORKER_SIZE = 42;

const TYPE_INTERVAL_MS = 26;
const TYPE_START_DELAY_MS = 160;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Anchor {
  x: number;
  y: number;
  visible: boolean;
}

interface Typer {
  typed: HTMLElement;
  untyped: HTMLElement;
  text: string;
  count: number;
  timer: number;
}

interface Box extends Rect {
  kind: 'tag' | 'callout';
  bot: number;
  node?: number;
  el: HTMLElement;
  line: SVGLineElement;
  shown: boolean;
  typer?: Typer;
  sx?: number;
  sy?: number;
  side?: number;
  hold?: number;
  anchor?: Anchor;
  levelTimer?: number;
}

interface ReplayVisibility {
  botVisible: boolean[];
  calloutsVisible: boolean;
}

interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface LabelLayout {
  width: number;
  height: number;
  center: { x: number; y: number };
  anchors: Anchor[];
  stars: Record<number, Anchor>;
  obstacles: ScreenRect[];
  bounds: { x0: number; y0: number; x1: number; y1: number };
  free: { x0: number; y0: number; width: number; height: number };
  tagBot: number;
}

interface OverlayHandlers {
  onFocus: (bot: number) => void;
  onFlyToNode: (index: number) => void;
  onFlyToBot: (bot: number, nodeIndex: number) => void;
  onCloseCard: () => void;
}

export interface OverlayOptions {
  elements: InterfaceElements;
  bots: SceneBot[];
  nodes: SceneNode[];
  counts: number[];
  overflow: SceneOverflowBot[];
  omittedBots: number;
  handlers: OverlayHandlers;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = createEl(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}


function overlaps(a: Rect, b: Rect, gap: number): boolean {
  return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}

function clampBox(box: Rect, width: number, height: number): void {
  box.x = Math.min(Math.max(box.x, 8), width - box.w - 8);
  box.y = Math.min(Math.max(box.y, VIEWPORT_TOP), height - box.h - VIEWPORT_BOTTOM);
}

function separate(box: Rect, blocker: Rect, fixed: Rect[], width: number, height: number): { x: number; y: number; clashes: number; cost: number } {
  const candidates = [
    { x: box.x, y: blocker.y + blocker.h + BOX_GAP },
    { x: box.x, y: blocker.y - box.h - BOX_GAP },
    { x: blocker.x + blocker.w + BOX_GAP, y: box.y },
    { x: blocker.x - box.w - BOX_GAP, y: box.y }
  ].map((candidate) => {
    const probe = { x: candidate.x, y: candidate.y, w: box.w, h: box.h };
    clampBox(probe, width, height);
    const clashes = fixed.filter((other) => overlaps(probe, other, BOX_GAP)).length;
    return { x: probe.x, y: probe.y, clashes, cost: Math.abs(probe.x - box.x) + Math.abs(probe.y - box.y) };
  });
  return candidates.reduce((best, candidate) =>
    candidate.clashes < best.clashes || (candidate.clashes === best.clashes && candidate.cost < best.cost) ? candidate : best
  );
}

export function createOverlay({ elements, bots, nodes, counts, overflow, omittedBots, handlers }: OverlayOptions) {
  const root = elements.root;
  const { doc: ownerDocument, win: ownerWindow } = hostOf(root);
  const gemIcon = (bot: number, scale = 2): SVGSVGElement => makeGemIcon(bots, bot, scale);
  const motionAllowed = (): boolean => !root.classList.contains('is-still') && !ownerWindow.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { agoraList, agoraSummary, tags, links, tooltip, card, cardClose, hint } = elements;

  const active = bots.map(() => ({ items: [] as number[], workers: [] as number[] }));
  nodes.forEach((node, index) => {
    if (node.kind === 'worker') active[node.bot].workers.push(index);
    else if (node.status === 'in-progress') active[node.bot].items.push(index);
  });
  active.forEach((entry) => entry.items.sort((a, b) => nodes[a].ageDays - nodes[b].ageDays));
  const primary = active.map((entry) => (entry.workers.length ? entry.workers[0] : entry.items.length ? entry.items[0] : -1));
  const isActive = (bot: number): boolean => active[bot].items.length + active[bot].workers.length > 0;

  const rowsByNode = new Map<number, HTMLButtonElement>();
  const elapsedLabels: Array<() => void> = [];
  const activeBots = bots.map((_, bot) => bot).filter(isActive);
  const idleBots = bots.map((_, bot) => bot).filter((bot) => !isActive(bot));

  function botColor(bot: number): string {
    return bots[bot].color;
  }

  function elapsedSince(node: SceneNode): string {
    return formatElapsed(Date.now() - node.createdAt.getTime());
  }

  function bindBotFocus(target: HTMLElement, bot: number): void {
    target.addEventListener('pointerenter', () => handlers.onFocus(bot));
    target.addEventListener('pointerleave', () => handlers.onFocus(-1));
    target.addEventListener('focus', () => handlers.onFocus(bot));
    target.addEventListener('blur', () => handlers.onFocus(-1));
    target.addEventListener('click', () => handlers.onFlyToBot(bot, primary[bot]));
  }

  function buildActivityRow(index: number): HTMLLIElement {
    const node = nodes[index];
    const row = element('button', 'activity-row');
    row.type = 'button';
    row.style.setProperty('--bot-color', botColor(node.bot));
    const title = element('span', 'activity-title', node.title);
    title.title = node.title;
    const chip = element('span', `chip ${node.kind === 'worker' ? 'chip-worker' : ''}`.trim(), node.kind === 'worker' ? 'worker' : 'item');
    const time = element('span', 'activity-time');
    const refresh = () => {
      time.textContent = elapsedSince(node);
    };
    refresh();
    elapsedLabels.push(refresh);
    const cursor = element('span', 'row-cursor');
    cursor.appendChild(pixelIcon('cursor', { scale: 2 }));
    row.append(cursor, title, chip, time);
    row.addEventListener('click', () => handlers.onFlyToNode(index));
    row.addEventListener('pointerenter', () => pinSpot(index));
    row.addEventListener('pointerleave', () => unpinSpot(index));
    row.addEventListener('focus', () => pinSpot(index));
    row.addEventListener('blur', () => unpinSpot(index));
    rowsByNode.set(index, row);
    const wrapper = element('li');
    wrapper.appendChild(row);
    return wrapper;
  }

  function buildBotGroup(bot: number, order: number): HTMLLIElement {
    const entry = active[bot];
    const group = element('li', 'bot');
    group.style.setProperty('--bot-color', botColor(bot));
    group.style.setProperty('--i', String(order));
    const row = element('button', 'bot-row');
    row.type = 'button';
    const name = element('span', 'bot-name');
    name.append(element('b', '', bots[bot].name), element('small', '', bots[bot].role));
    const count = element('span', 'bot-count', String(counts[bot]));
    count.title = `${counts[bot]} itens`;
    row.append(gemIcon(bot), name, count);
    bindBotFocus(row, bot);
    const list = element('ul', 'activity');
    [...entry.workers, ...entry.items].forEach((index) => list.appendChild(buildActivityRow(index)));
    group.append(row, list);
    return group;
  }

  function buildIdleLine(order: number): HTMLLIElement {
    const line = element('li', 'idle-line');
    line.style.setProperty('--i', String(order));
    const gems = element('span', 'idle-gems');
    idleBots.forEach((bot) => gems.appendChild(gemIcon(bot)));
    const names = element('span');
    idleBots.forEach((bot, position) => {
      const button = element('button', '', bots[bot].name);
      button.type = 'button';
      bindBotFocus(button, bot);
      names.appendChild(button);
      if (position < idleBots.length - 1) names.append(', ');
    });
    names.append(idleBots.length > 1 ? ' ociosos' : ' ocioso');
    line.append(gems, names);
    return line;
  }

  function buildOverflowGroup(entry: SceneOverflowBot, order: number): HTMLLIElement {
    const group = element('li', 'bot is-offscene');
    group.style.setProperty('--bot-color', entry.color);
    group.style.setProperty('--i', String(order));
    const row = element('div', 'bot-row');
    const dot = element('span', 'offscene-dot');
    dot.setAttribute('aria-hidden', 'true');
    const name = element('span', 'bot-name');
    name.append(element('b', '', entry.name), element('small', '', entry.role));
    row.append(dot, name);
    const list = element('ul', 'activity');
    entry.entries.forEach((item) => {
      const line = element('div', 'activity-row');
      const title = element('span', 'activity-title', item.title);
      title.title = item.title;
      const chip = element('span', `chip ${item.kind === 'worker' ? 'chip-worker' : ''}`.trim(), item.kind === 'worker' ? 'worker' : 'item');
      const time = element('span', 'activity-time');
      const refresh = () => {
        time.textContent = formatElapsed(Date.now() - item.startedAt);
      };
      refresh();
      elapsedLabels.push(refresh);
      line.append(element('span', 'row-cursor'), title, chip, time);
      const wrapper = element('li');
      wrapper.appendChild(line);
      list.appendChild(wrapper);
    });
    group.append(row, list);
    return group;
  }

  function buildOverflowLine(order: number): HTMLLIElement {
    const line = element('li', 'offscene-line', `+${overflow.length} fora da cena`);
    line.style.setProperty('--i', String(order));
    return line;
  }

  activeBots.forEach((bot, order) => agoraList.appendChild(buildBotGroup(bot, order)));
  if (overflow.length) {
    agoraList.appendChild(buildOverflowLine(activeBots.length));
    overflow.forEach((entry, order) => agoraList.appendChild(buildOverflowGroup(entry, activeBots.length + 1 + order)));
  }
  if (idleBots.length) agoraList.appendChild(buildIdleLine(activeBots.length + overflow.length));
  agoraSummary.textContent = `${activeBots.length + overflow.length} de ${bots.length + overflow.length + omittedBots} ativos`;
  const refreshTimer = ownerWindow.setInterval(() => elapsedLabels.forEach((refresh) => refresh()), REFRESH_MS);

  const boxes: Box[] = [];
  const makeLine = (): SVGLineElement => {
    const line = activeDocument.createElementNS(SVG_NS, 'line');
    links.appendChild(line);
    return line;
  };

  bots.forEach((bot, index) => {
    const tag = element('button', 'gem-tag');
    tag.type = 'button';
    tag.style.setProperty('--bot-color', bot.color);
    tag.classList.add('px-frame');
    tag.append(gemIcon(index, 1), element('span', 'gem-tag-name', bot.name), element('span', 'gem-tag-role', bot.role));
    bindBotFocus(tag, index);
    tags.appendChild(tag);
    boxes.push({ kind: 'tag', bot: index, el: tag, line: makeLine(), w: 0, h: 0, x: 0, y: 0, shown: false });
  });

  primary.forEach((nodeIndex, bot) => {
    if (nodeIndex < 0) return;
    const node = nodes[nodeIndex];
    const callout = element('div', 'callout px-frame');
    callout.style.setProperty('--bot-color', botColor(bot));
    callout.style.setProperty('--delay', `${bot * 90}ms`);
    callout.title = node.title;
    const kind = element('span', 'callout-kind');
    const kindText = activeDocument.createTextNode('');
    kind.append(element('span', 'blink-dot'), kindText);
    const refresh = () => {
      kindText.textContent = `${node.kind === 'worker' ? 'worker rodando' : 'em andamento'} ${elapsedSince(node)}`;
    };
    refresh();
    elapsedLabels.push(refresh);
    const titleBox = element('span', 'callout-title');
    const typed = element('span', 'typed', node.title);
    const untyped = element('span', 'untyped');
    titleBox.append(typed, untyped);
    callout.append(kind, titleBox, element('span', 'callout-more'));
    tags.appendChild(callout);
    const line = makeLine();
    line.classList.add('is-active');
    line.style.setProperty('--bot-color', botColor(bot));
    boxes.push({ kind: 'callout', bot, node: nodeIndex, el: callout, line, w: 0, h: 0, x: 0, y: 0, shown: false, typer: { typed, untyped, text: node.title, count: node.title.length, timer: 0 } });
  });

  const orderedActive = activeBots.flatMap((bot) => [...active[bot].workers, ...active[bot].items]);
  const spot = {
    el: element('div', 'spot px-frame'),
    dot: element('span', 'blink-dot'),
    title: element('span', 'spot-title'),
    line: makeLine(),
    cursor: 0,
    node: -1,
    since: 0,
    phase: 'hidden' as 'hidden' | 'in' | 'out',
    phaseSince: 0,
    pinned: -1,
    w: 0,
    h: 0,
    side: '',
    x: 0,
    y: 0,
    sx: undefined as number | undefined,
    sy: undefined as number | undefined
  };
  spot.el.append(spot.dot, spot.title);
  spot.line.classList.add('spot-line');
  tags.appendChild(spot.el);

  const rings = orderedActive.map((index) => {
    const ring = element('i', 'active-ring');
    ring.style.setProperty('--bot-color', botColor(nodes[index].bot));
    const size = nodes[index].kind === 'worker' ? RING_WORKER_SIZE : RING_ITEM_SIZE;
    ring.dataset.size = String(size);
    ring.style.setProperty('--ring', `${size}px`);
    tags.appendChild(ring);
    return { index, el: ring, shown: false };
  });

  let labelMode: string = 'minimal';
  let cardNode = -1;

  function pinSpot(index: number): void {
    if (orderedActive.includes(index)) spot.pinned = index;
  }

  function unpinSpot(index: number): void {
    if (spot.pinned === index && cardNode !== index) spot.pinned = -1;
  }

  function setLabelMode(mode: string): void {
    labelMode = mode;
    root.classList.toggle('labels-all', mode === 'all');
  }

  function truncateTitle(text: string): string {
    return text.length > SPOT_TITLE_MAX ? `${text.slice(0, SPOT_TITLE_MAX - 1)}…` : text;
  }

  function showSpotNode(index: number): void {
    const node = nodes[index];
    spot.node = index;
    spot.dot.style.background = botColor(node.bot);
    spot.el.style.setProperty('--bot-color', botColor(node.bot));
    spot.line.style.setProperty('--bot-color', botColor(node.bot));
    spot.title.textContent = truncateTitle(node.title);
    spot.el.title = node.title;
    spot.sx = undefined;
    spot.w = spot.el.offsetWidth;
    spot.h = spot.el.offsetHeight;
  }

  function measure() {
    spot.w = spot.el.offsetWidth;
    spot.h = spot.el.offsetHeight;
    boxes.forEach((box) => {
      box.w = box.el.offsetWidth;
      box.h = box.el.offsetHeight;
    });
  }
  let overlayDisposed = false;
  const measureFrame = ownerWindow.requestAnimationFrame(measure);
  if (ownerDocument.fonts) {
    void ownerDocument.fonts.ready.then(() => {
      if (!overlayDisposed) measure();
    });
  }

  function renderTyper(typer: Typer): void {
    typer.typed.textContent = typer.text.slice(0, typer.count);
    typer.untyped.textContent = typer.text.slice(typer.count);
  }

  function stopTyping(box: Box): void {
    const typer = box.typer as Typer;
    ownerWindow.clearInterval(typer.timer);
    typer.timer = 0;
    typer.count = typer.text.length;
    renderTyper(typer);
    box.el.classList.add('is-typed');
  }

  function startTyping(box: Box): void {
    const typer = box.typer as Typer;
    ownerWindow.clearInterval(typer.timer);
    if (!motionAllowed()) {
      stopTyping(box);
      return;
    }
    typer.count = 0;
    renderTyper(typer);
    box.el.classList.remove('is-typed');
    typer.timer = ownerWindow.setTimeout(() => {
      typer.timer = ownerWindow.setInterval(() => {
        typer.count++;
        renderTyper(typer);
        if (typer.count >= typer.text.length) stopTyping(box);
      }, TYPE_INTERVAL_MS);
    }, TYPE_START_DELAY_MS + box.bot * 120);
  }

  let replayState: ReplayVisibility | null = null;

  function setReplay(state: ReplayVisibility | null): void {
    replayState = state;
  }

  function triggerLevelUp(box: Box): void {
    box.el.classList.remove('is-levelup');
    void box.el.offsetWidth;
    box.el.classList.add('is-levelup');
    ownerWindow.clearTimeout(box.levelTimer);
    box.levelTimer = ownerWindow.setTimeout(() => box.el.classList.remove('is-levelup'), LEVEL_UP_MS);
  }

  function hiddenByReplay(box: Box): boolean {
    if (!replayState) return false;
    return box.kind === 'callout' ? !replayState.calloutsVisible : !replayState.botVisible[box.bot];
  }

  function setShown(box: Box, shown: boolean): void {
    if (box.shown === shown) return;
    box.shown = shown;
    if (shown && replayState && box.kind === 'tag') triggerLevelUp(box);
    if (!shown) box.sx = undefined;
    if (!shown) box.hold = 0;
    box.el.classList.toggle('is-shown', shown);
    box.line.classList.toggle('is-shown', shown);
    if (box.typer) {
      if (shown) startTyping(box);
      else {
        ownerWindow.clearInterval(box.typer.timer);
        ownerWindow.clearTimeout(box.typer.timer);
      }
    }
  }

  function desiredPosition(box: Box, anchor: Anchor, center: { x: number; y: number }): { x: number; y: number } {
    let dx = anchor.x - center.x;
    let dy = anchor.y - center.y;
    const length = Math.hypot(dx, dy) || 1;
    dx /= length;
    dy /= length;
    if (box.side === undefined || Math.abs(dx) > SIDE_FLIP_THRESHOLD) box.side = dx >= 0 ? 1 : -1;
    let distance = TAG_DISTANCE;
    if (box.kind === 'callout') {
      const turn = box.bot % 2 === 0 ? CALLOUT_TURN : -CALLOUT_TURN;
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const rx = dx * c - dy * s;
      const ry = dx * s + dy * c;
      dx = rx;
      dy = ry;
      distance = CALLOUT_DISTANCE;
    }
    const ax = anchor.x + dx * distance;
    const ay = anchor.y + dy * distance;
    return { x: box.side > 0 ? ax : ax - box.w, y: ay - box.h / 2 };
  }

  function resolveCollisions(placed: Box[], obstacles: Rect[], width: number, height: number): void {
    const fixed = [...obstacles];
    placed.forEach((box) => {
      clampBox(box, width, height);
      for (let attempt = 0; attempt < 8; attempt++) {
        const blocker = fixed.find((other) => overlaps(box, other, BOX_GAP));
        if (!blocker) break;
        const next = separate(box, blocker, fixed, width, height);
        box.x = next.x;
        box.y = next.y;
      }
      fixed.push(box);
    });
    for (let pass = 0; pass < RELAX_PASSES; pass++) {
      let moved = false;
      placed.forEach((box) => {
        const others = [...obstacles, ...placed.filter((other) => other !== box)];
        const blocker = others.find((other) => overlaps(box, other, BOX_GAP));
        if (!blocker) return;
        const next = separate(box, blocker, others, width, height);
        box.x = next.x;
        box.y = next.y;
        moved = true;
      });
      if (!moved) break;
    }
  }

  let lastLayoutTime = performance.now();

  function clampRange(value: number, low: number, high: number): number {
    return Math.max(low, Math.min(value, high));
  }

  function spotCandidates(anchor: Anchor, bounds: LabelLayout['bounds'], free: LabelLayout['free'], w: number, h: number) {
    const left = free.x0 + SPOT_SIDE_MARGIN;
    const right = free.x0 + free.width - SPOT_SIDE_MARGIN - w;
    const top = free.y0 + VIEWPORT_TOP;
    const bottom = free.y0 + free.height - VIEWPORT_BOTTOM - h;
    const alongX = clampRange(anchor.x - w / 2, left, right);
    const alongY = clampRange(anchor.y - h / 2, top, bottom);
    return [
      { side: 'right', x: bounds.x1 + SPOT_GAP, y: alongY },
      { side: 'left', x: bounds.x0 - SPOT_GAP - w, y: alongY },
      { side: 'top', x: alongX, y: bounds.y0 - SPOT_GAP - h },
      { side: 'bottom', x: alongX, y: bounds.y1 + SPOT_GAP }
    ].map((candidate) => {
      const box = { x: clampRange(candidate.x, left, Math.max(left, right)), y: clampRange(candidate.y, top, Math.max(top, bottom)), w, h };
      return { side: candidate.side, box };
    });
  }

  function placeSpot(anchor: Anchor, bounds: LabelLayout['bounds'], free: LabelLayout['free'], obstacles: Rect[]): Rect {
    const options = spotCandidates(anchor, bounds, free, spot.w, spot.h).map((option) => {
      const overBrain = overlaps(option.box, { x: bounds.x0, y: bounds.y0, w: bounds.x1 - bounds.x0, h: bounds.y1 - bounds.y0 }, 4);
      const overUi = obstacles.some((other) => overlaps(option.box, other, 4));
      const centerX = option.box.x + spot.w / 2;
      const centerY = option.box.y + spot.h / 2;
      return { ...option, invalid: overBrain || overUi, cost: Math.hypot(centerX - anchor.x, centerY - anchor.y) };
    });
    const valid = options.filter((option) => !option.invalid);
    const pool = valid.length ? valid : options;
    let best = pool.reduce((winner, option) => (option.cost < winner.cost ? option : winner));
    const current = pool.find((option) => option.side === spot.side);
    if (current && valid.length && current.cost - best.cost < SPOT_SWITCH_BIAS) best = current;
    spot.side = best.side;
    return best.box;
  }

  function advanceSpot(now: number, canRun: boolean, pinned: number): boolean {
    if (!canRun || !orderedActive.length) {
      if (spot.phase !== 'hidden') {
        spot.phase = 'hidden';
        spot.el.classList.remove('is-shown');
        spot.line.classList.remove('is-shown');
      }
      return false;
    }
    const target = pinned >= 0 ? pinned : -1;
    if (spot.phase === 'hidden') {
      showSpotNode(target >= 0 ? target : orderedActive[spot.cursor % orderedActive.length]);
      spot.phase = 'in';
      spot.phaseSince = now;
      spot.since = now;
      spot.el.classList.add('is-shown');
      spot.line.classList.add('is-shown');
      return true;
    }
    const wantsSwap = target >= 0 ? target !== spot.node : pinned < 0 && now - spot.since > SPOT_INTERVAL_MS;
    if (spot.phase === 'in' && wantsSwap) {
      spot.phase = 'out';
      spot.phaseSince = now;
      spot.el.classList.remove('is-shown');
      spot.line.classList.remove('is-shown');
    }
    const fade = motionAllowed() ? SPOT_FADE_MS : 0;
    if (spot.phase === 'out' && now - spot.phaseSince >= fade) {
      if (target >= 0) spot.cursor = Math.max(0, orderedActive.indexOf(target));
      else spot.cursor = (spot.cursor + 1) % orderedActive.length;
      showSpotNode(orderedActive[spot.cursor]);
      spot.phase = 'in';
      spot.phaseSince = now;
      spot.since = now;
      spot.el.classList.add('is-shown');
      spot.line.classList.add('is-shown');
    }
    if (pinned >= 0) spot.since = now;
    return true;
  }

  function layoutSpot({ now, animated, blend, elapsed, canRun, stars, bounds, free, screenObstacles }: { now: number; animated: boolean; blend: number; elapsed: number; canRun: boolean; stars: Record<number, Anchor>; bounds: LabelLayout['bounds']; free: LabelLayout['free']; screenObstacles: ScreenRect[] }): void {
    const running = advanceSpot(now, canRun, spot.pinned);
    if (!running) return;
    const anchor = stars[spot.node];
    if (!anchor || !anchor.visible || !spot.w) {
      spot.el.classList.remove('is-shown');
      spot.line.classList.remove('is-shown');
      return;
    }
    if (spot.phase === 'in') {
      spot.el.classList.add('is-shown');
      spot.line.classList.add('is-shown');
    }
    const obstacles = screenObstacles.map((rect: ScreenRect) => ({ x: rect.left - OBSTACLE_PAD, y: rect.top - OBSTACLE_PAD, w: rect.width + OBSTACLE_PAD * 2, h: rect.height + OBSTACLE_PAD * 2 }));
    const target = placeSpot(anchor, bounds, free, obstacles);
    let spotX = target.x;
    let spotY = target.y;
    if (spot.sx !== undefined && spot.sy !== undefined && animated) {
      const reach = MAX_SPEED * Math.max(elapsed, 1 / 240);
      const stepX = (target.x - spot.sx) * blend;
      const stepY = (target.y - spot.sy) * blend;
      const stepLength = Math.hypot(stepX, stepY);
      const scale = stepLength > reach ? reach / stepLength : 1;
      spotX = spot.sx + stepX * scale;
      spotY = spot.sy + stepY * scale;
    }
    spot.sx = spotX;
    spot.sy = spotY;
    spot.el.style.transform = `translate(${spotX.toFixed(1)}px, ${spotY.toFixed(1)}px)`;
    const nearX = clampRange(anchor.x, spotX, spotX + spot.w);
    const nearY = clampRange(anchor.y, spotY, spotY + spot.h);
    spot.line.setAttribute('x1', anchor.x.toFixed(1));
    spot.line.setAttribute('y1', anchor.y.toFixed(1));
    spot.line.setAttribute('x2', nearX.toFixed(1));
    spot.line.setAttribute('y2', nearY.toFixed(1));
  }

  let lastHoverPoll = 0;

  function pollRowHover(now: number): void {
    if (now - lastHoverPoll < 120) return;
    lastHoverPoll = now;
    let hovered = -1;
    for (const index of orderedActive) {
      const row = rowsByNode.get(index);
      if (row && (row.matches(':hover') || row.matches(':focus-visible'))) {
        hovered = index;
        break;
      }
    }
    spot.pinned = hovered >= 0 ? hovered : cardNode >= 0 && orderedActive.includes(cardNode) ? cardNode : -1;
  }

  function layoutRings(visible: boolean, stars: Record<number, Anchor>): void {
    rings.forEach((ring) => {
      const star = stars[ring.index];
      const shown = visible && star && star.visible;
      if (shown !== ring.shown) {
        ring.shown = shown;
        ring.el.classList.toggle('is-shown', Boolean(shown));
      }
      if (!shown) return;
      const size = Number(ring.el.dataset.size);
      ring.el.style.transform = `translate(${(star.x - size / 2).toFixed(1)}px, ${(star.y - size / 2).toFixed(1)}px)`;
    });
  }

  function layoutLabels({ width, height, center, anchors, stars, obstacles: screenObstacles, bounds, free, tagBot }: LabelLayout): void {
    measure();
    const minimal = labelMode === 'minimal';
    const now = performance.now();
    const placed: Box[] = [];
    boxes.forEach((box) => {
      const anchor: Anchor | undefined = box.kind === 'tag' ? anchors[box.bot] : stars[box.node ?? -1];
      let hidden = !anchor || !anchor.visible || !box.w || hiddenByReplay(box);
      if (!hidden && minimal) {
        if (box.kind === 'callout') hidden = true;
        else if (!replayState) {
          if (tagBot === box.bot) box.hold = now + TAG_LINGER_MS;
          hidden = !((box.hold ?? 0) > now);
        }
      }
      if (hidden) {
        setShown(box, false);
        return;
      }
      setShown(box, true);
      const position = desiredPosition(box, anchor, center);
      box.x = position.x;
      box.y = position.y;
      box.anchor = anchor;
      placed.push(box);
    });

    placed.sort((a, b) => (a.kind === b.kind ? a.y - b.y : a.kind === 'tag' ? -1 : 1));
    const obstacles = screenObstacles.map((rect: ScreenRect) => ({ x: rect.left - OBSTACLE_PAD, y: rect.top - OBSTACLE_PAD, w: rect.width + OBSTACLE_PAD * 2, h: rect.height + OBSTACLE_PAD * 2 }));
    resolveCollisions(placed, obstacles, width, height);

    const elapsed = Math.min((now - lastLayoutTime) / 1000, 0.1);
    lastLayoutTime = now;
    const animated = motionAllowed();
    const blend = animated ? 1 - Math.exp(-SMOOTH_RATE * elapsed) : 1;
    placed.forEach((box) => {
      let boxX = box.x;
      let boxY = box.y;
      if (box.sx !== undefined && box.sy !== undefined && animated) {
        const reach = MAX_SPEED * Math.max(elapsed, 1 / 240);
        const stepX = (box.x - box.sx) * blend;
        const stepY = (box.y - box.sy) * blend;
        const stepLength = Math.hypot(stepX, stepY);
        const scale = stepLength > reach ? reach / stepLength : 1;
        boxX = box.sx + stepX * scale;
        boxY = box.sy + stepY * scale;
      }
      box.sx = boxX;
      box.sy = boxY;
      const boxAnchor = box.anchor as Anchor;
      box.el.style.transform = `translate(${boxX.toFixed(1)}px, ${boxY.toFixed(1)}px)`;
      const nearX = Math.min(Math.max(boxAnchor.x, boxX), boxX + box.w);
      const nearY = Math.min(Math.max(boxAnchor.y, boxY), boxY + box.h);
      box.line.setAttribute('x1', boxAnchor.x.toFixed(1));
      box.line.setAttribute('y1', boxAnchor.y.toFixed(1));
      box.line.setAttribute('x2', nearX.toFixed(1));
      box.line.setAttribute('y2', nearY.toFixed(1));
    });

    const spotAllowed = minimal && !replayState && cardNode < 0 && !ownerDocument.hidden;
    pollRowHover(now);
    layoutSpot({ now, animated, blend, elapsed, canRun: spotAllowed, stars, bounds, free, screenObstacles });
    layoutRings(minimal && !replayState, stars);
  }

  function showTooltip(index: number, x: number, y: number, width: number, height: number): void {
    const node = nodes[index];
    tooltip.replaceChildren();
    const title = element('strong', '', node.title);
    const meta = element('span', 'meta');
    meta.append(gemIcon(node.bot, 1), `${bots[node.bot].name}, ${statusLabel(node)}, ${formatDate(node.createdAt)}`);
    tooltip.append(title, meta);
    tooltip.hidden = false;
    const left = Math.min(Math.max(8, x + 18), width - tooltip.offsetWidth - 8);
    const top = Math.min(Math.max(8, y - tooltip.offsetHeight - 14), height - tooltip.offsetHeight - 8);
    tooltip.style.transform = `translate(${left}px, ${top}px)`;
  }

  function hideTooltip() {
    tooltip.hidden = true;
  }

  function selectRow(index: number): void {
    rowsByNode.forEach((row, key) => row.classList.toggle('is-selected', key === index));
  }

  function openCard(index: number): void {
    renderCard(elements, nodes, bots, index, Date.now());
    root.classList.add('has-card');
    boxes.forEach((box) => box.el.classList.toggle('is-focus', box.node === index));
    cardNode = index;
    selectRow(index);
  }

  function closeCard() {
    card.hidden = true;
    root.classList.remove('has-card');
    cardNode = -1;
    spot.pinned = -1;
    selectRow(-1);
  }

  const onCardClose = () => handlers.onCloseCard();
  cardClose.addEventListener('click', onCardClose);

  function dismissHint() {
    hint.classList.add('is-hidden');
  }

  function dispose() {
    overlayDisposed = true;
    ownerWindow.cancelAnimationFrame(measureFrame);
    ownerWindow.clearInterval(refreshTimer);
    boxes.forEach((box) => {
      if (box.typer) {
        ownerWindow.clearInterval(box.typer.timer);
        ownerWindow.clearTimeout(box.typer.timer);
      }
      ownerWindow.clearTimeout(box.levelTimer);
    });
    cardClose.removeEventListener('click', onCardClose);
    closeCard();
    hideTooltip();
    agoraList.replaceChildren();
    tags.replaceChildren();
    links.replaceChildren();
    root.classList.remove('labels-all');
  }

  return { dispose, layoutLabels, setLabelMode, setReplay, showTooltip, hideTooltip, openCard, closeCard, dismissHint, primary, active, measure, orderedActive, spotState: () => ({ node: spot.node, phase: spot.phase, pinned: spot.pinned, side: spot.side, box: { x: spot.sx, y: spot.sy, w: spot.w, h: spot.h } }) };
}
