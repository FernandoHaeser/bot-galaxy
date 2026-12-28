import { isLivePoint } from "./buildGalaxy";
import type { GalaxyData } from "../data/loadGalaxy";
import type { GalaxyPoint } from "./types";
import type { SceneInput, SceneItem, SceneOverflowBot, SceneOverflowEntry, SceneWorker } from "../scene/types";
import { MAX_BOTS } from "../scene/regions";

export const BOT_PALETTE = [
  "#ffc15e",
  "#ff6f61",
  "#ff7ad9",
  "#b58cff",
  "#4d8dff",
  "#5ee0b8",
  "#8fd14f",
  "#4fd1d9",
  "#ff9f43",
  "#d6d6d6",
];

const MAX_POINTS_PER_BOT = 160;
const ROLE_LIMIT = 44;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function defaultBotColor(index: number): string {
  return BOT_PALETTE[((index % BOT_PALETTE.length) + BOT_PALETTE.length) % BOT_PALETTE.length];
}

export function roleLabel(purpose: string): string {
  const plain = purpose
    .replace(/[`*_#>]/g, "")
    .replace(/^\s*-\s+/, "")
    .replace(/^[\p{L} ]{3,16}:\s*/u, "")
    .replace(/\s+/g, " ")
    .trim();
  const firstSentence = plain.split(/(?<=[.!?])\s/)[0] ?? plain;
  const sentence = firstSentence.replace(/[.!?]+$/, "");
  if (sentence.length <= ROLE_LIMIT) return sentence;
  return `${sentence.slice(0, ROLE_LIMIT - 1).trimEnd()}…`;
}

function itemStateLabel(point: GalaxyPoint): string {
  if (point.kind === "journal") return "diário";
  if (point.kind === "memory") return "memória";
  if (point.status === "canceled") return "cancelado";
  if (point.status === "done") return "concluído";
  if (point.rawStatus === "needs_you") return "precisa de você";
  if (point.rawStatus === "waiting") return "aguardando";
  if (point.rawStatus === "in_progress") return "em andamento";
  return "aberto";
}

function recentFirst(points: GalaxyPoint[]): GalaxyPoint[] {
  return [...points].sort((a, b) => b.date - a.date || a.id.localeCompare(b.id));
}

export function buildSceneInput(data: GalaxyData, colors: Record<string, string>, now: number): SceneInput {
  const pointsByBot = new Map<string, GalaxyPoint[]>();
  for (const point of data.points) {
    const list = pointsByBot.get(point.bot) ?? [];
    list.push(point);
    pointsByBot.set(point.bot, list);
  }
  const hasLiveWork = (name: string): boolean => (pointsByBot.get(name) ?? []).some((point) => point.kind !== "journal" && point.kind !== "memory" && isLivePoint(point));
  const ranked = [...data.bots].sort(
    (a, b) =>
      Number(hasLiveWork(b.name)) - Number(hasLiveWork(a.name)) ||
      (pointsByBot.get(b.name)?.length ?? 0) - (pointsByBot.get(a.name)?.length ?? 0) ||
      a.name.localeCompare(b.name),
  );
  const kept = ranked.slice(0, MAX_BOTS).sort((a, b) => a.name.localeCompare(b.name));
  const botIndex = new Map(kept.map((bot, index) => [bot.name, index]));
  const undrawn = ranked.slice(MAX_BOTS);
  const overflowBots = undrawn.filter((bot) => hasLiveWork(bot.name)).sort((a, b) => a.name.localeCompare(b.name));
  const overflow: SceneOverflowBot[] = overflowBots.map((bot, position) => {
    const live = (pointsByBot.get(bot.name) ?? []).filter((point) => (point.kind === "worker" || point.kind === "item") && isLivePoint(point));
    const entries: SceneOverflowEntry[] = recentFirst(live).map((point) => ({
      kind: point.kind === "worker" ? "worker" : "item",
      title: point.title,
      startedAt: point.createdAt ?? point.date,
      stateLabel: point.kind === "worker" ? "worker" : itemStateLabel(point),
    }));
    return {
      name: bot.name,
      role: roleLabel(bot.purpose),
      color: HEX_COLOR.test(colors[bot.name] ?? "") ? colors[bot.name] : defaultBotColor(MAX_BOTS + position),
      entries,
    };
  });
  const omittedBots = undrawn.length - overflow.length;

  const bots = kept.map((bot, index) => ({
    name: bot.name,
    role: roleLabel(bot.purpose),
    color: HEX_COLOR.test(colors[bot.name] ?? "") ? colors[bot.name] : defaultBotColor(index),
  }));

  const items: SceneItem[] = [];
  const workers: SceneWorker[] = [];
  for (const bot of kept) {
    const index = botIndex.get(bot.name) as number;
    const own = pointsByBot.get(bot.name) ?? [];
    const liveWorkers = own.filter((point) => point.kind === "worker" && isLivePoint(point));
    const isLiveItem = (point: GalaxyPoint): boolean => point.kind === "item" && isLivePoint(point);
    const nonWorkers = own.filter((point) => point.kind !== "worker");
    const liveItems = recentFirst(nonWorkers.filter(isLiveItem));
    const past = recentFirst(nonWorkers.filter((point) => !isLiveItem(point))).slice(0, MAX_POINTS_PER_BOT);
    const history = [...liveItems, ...past];
    for (const point of history) {
      const live = point.kind === "item" && isLivePoint(point);
      items.push({
        bot: index,
        title: point.title,
        status: live ? "in-progress" : "done",
        createdAt: point.createdAt ?? point.date,
        detail: point.detail,
        url: point.url,
        stateLabel: itemStateLabel(point),
      });
    }
    for (const point of liveWorkers) {
      workers.push({ bot: index, title: point.title, startedAt: point.createdAt ?? point.date, detail: point.detail, url: point.url });
    }
  }
  return { bots, items, workers, overflow, omittedBots, now };
}
