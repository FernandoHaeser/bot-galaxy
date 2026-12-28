import type { OrcaItem, OrcaWork } from "../sources/orcaClient";
import type { GalaxyPoint, JournalEntry, MemoryFact, PointStatus } from "./types";

const MEMORY_TITLE_LIMIT = 120;
const DONE_WORDS = new Set(["done", "closed", "completed", "feito", "concluido", "concluído"]);
const CANCELED_WORDS = new Set(["canceled", "cancelled", "cancelado"]);

export function isLiveState(state: string): boolean {
  return state === "working";
}

const LIVE_ITEM_STATUSES = new Set(["in_progress", "needs_you", "waiting"]);

export function isLiveItemStatus(status: string): boolean {
  return LIVE_ITEM_STATUSES.has(status);
}

export function isLivePoint(point: GalaxyPoint): boolean {
  return point.status === "live" || point.status === "active";
}

function itemStatus(status: string): PointStatus {
  if (status === "done") return "done";
  if (status === "canceled") return "canceled";
  return isLiveItemStatus(status) ? "active" : "open";
}

function journalStatus(status: string): PointStatus {
  const normalized = status.trim().toLowerCase();
  if (DONE_WORDS.has(normalized)) return "done";
  if (CANCELED_WORDS.has(normalized)) return "canceled";
  return "open";
}

function itemPoint(bot: string, item: OrcaItem): GalaxyPoint {
  const status = itemStatus(item.status);
  const closed = status === "done" || status === "canceled";
  const date = closed ? (item.closedAt ?? item.createdAt) : item.createdAt;
  return {
    id: `${bot}:item:${item.number}`,
    bot,
    kind: "item",
    status,
    rawStatus: item.status,
    title: item.title,
    detail: item.doneMeans,
    date,
    url: item.url,
    itemNumber: item.number,
    createdAt: item.createdAt,
    closedAt: item.closedAt,
    doneMeans: item.doneMeans,
  };
}

function workPoint(bot: string, work: OrcaWork): GalaxyPoint | null {
  if (!isLiveState(work.state)) return null;
  const prNote = work.pr ? ` · PR #${work.pr.number} (${work.pr.state})` : "";
  return {
    id: `${bot}:work:${work.id}`,
    bot,
    kind: "worker",
    status: "live",
    title: work.title,
    rawStatus: work.state,
    detail: `Worker ${work.state}${prNote}`,
    date: work.startedAt,
    url: work.pr?.url,
    createdAt: work.startedAt,
  };
}

function journalPoint(bot: string, entry: JournalEntry, index: number): GalaxyPoint {
  return {
    id: `${bot}:journal:${entry.date}:${index}`,
    bot,
    kind: "journal",
    status: journalStatus(entry.status),
    title: entry.title,
    detail: entry.title,
    date: entry.date,
    itemNumber: entry.itemNumber,
  };
}

function journalPoints(bot: string, journal: JournalEntry[], knownNumbers: Set<number>): GalaxyPoint[] {
  const latestByNumber = new Map<number, number>();
  journal.forEach((entry, index) => {
    if (entry.itemNumber === undefined || knownNumbers.has(entry.itemNumber)) return;
    const current = latestByNumber.get(entry.itemNumber);
    if (current === undefined || entry.date >= journal[current].date) {
      latestByNumber.set(entry.itemNumber, index);
    }
  });
  const points: GalaxyPoint[] = [];
  journal.forEach((entry, index) => {
    if (entry.itemNumber === undefined) {
      points.push(journalPoint(bot, entry, index));
      return;
    }
    if (knownNumbers.has(entry.itemNumber)) return;
    if (latestByNumber.get(entry.itemNumber) === index) points.push(journalPoint(bot, entry, index));
  });
  return points;
}

function memoryPoint(bot: string, fact: MemoryFact, index: number): GalaxyPoint {
  return {
    id: `${bot}:memory:${fact.date}:${index}`,
    bot,
    kind: "memory",
    status: "fact",
    title: fact.text.slice(0, MEMORY_TITLE_LIMIT),
    detail: fact.text,
    date: fact.date,
  };
}

export function buildBotPoints(
  bot: string,
  items: OrcaItem[] | null,
  work: OrcaWork[] | null,
  journal: JournalEntry[],
  memory: MemoryFact[],
): GalaxyPoint[] {
  const points: GalaxyPoint[] = [];
  const knownNumbers = new Set<number>();
  for (const item of items ?? []) {
    knownNumbers.add(item.number);
    points.push(itemPoint(bot, item));
  }
  for (const entry of work ?? []) {
    const point = workPoint(bot, entry);
    if (point) points.push(point);
  }
  points.push(...journalPoints(bot, journal, knownNumbers));
  memory.forEach((fact, index) => points.push(memoryPoint(bot, fact, index)));
  return points;
}
