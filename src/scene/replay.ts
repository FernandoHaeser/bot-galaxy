import type { SceneNode, Timeline } from "./types";

const DAY_MS = 86400000;
const MONTHS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const MIN_SPAN_DAYS = 1;

export const REPLAY_END = 1.1;

export function assignBirths(nodes: SceneNode[], botCount: number, now: number): Timeline {
  let earliest = now;
  nodes.forEach((node) => {
    earliest = Math.min(earliest, node.createdAt.getTime());
  });
  const spanDays = Math.max(MIN_SPAN_DAYS, (now - earliest) / DAY_MS);
  nodes.forEach((node) => {
    const ageDays = (now - node.createdAt.getTime()) / DAY_MS;
    node.birth = Math.min(1, Math.max(0, 1 - ageDays / spanDays));
  });
  const byBot: number[][] = Array.from({ length: botCount }, () => []);
  nodes.forEach((node, index) => byBot[node.bot].push(index));
  byBot.forEach((list) => {
    list.sort((a, b) => nodes[a].birth - nodes[b].birth || nodes[a].createdAt.getTime() - nodes[b].createdAt.getTime() || a - b);
    list.forEach((index, order) => {
      nodes[index].originFrom = order > 0 ? list[order - 1] : -1;
    });
  });
  return {
    spanDays,
    startTime: now - spanDays * DAY_MS,
    endTime: now,
    botBirth: byBot.map((list) => (list.length ? nodes[list[0]].birth : 0)),
    botBirths: byBot.map((list) => list.map((index) => nodes[index].birth)),
  };
}

export function botLevels(grow: number, timeline: Timeline, out: number[]): number[] {
  timeline.botBirths.forEach((births, bot) => {
    if (births.length === 0) {
      out[bot] = 1;
      return;
    }
    let born = 0;
    while (born < births.length && births[born] <= grow) born++;
    const fraction = born / births.length;
    out[bot] = born === 0 ? 0 : 0.12 + 0.88 * Math.pow(fraction, 0.8);
  });
  return out;
}

export function replayDate(progress: number, timeline: Timeline): Date {
  const clamped = Math.min(1, Math.max(0, progress));
  return new Date(timeline.startTime + (timeline.endTime - timeline.startTime) * clamped);
}

export function formatReplayDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, "0");
  return `${day} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}
