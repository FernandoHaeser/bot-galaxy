import { BOTS } from '../data.js';

const DAY_MS = 86400000;
const MONTHS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

export const REPLAY_END = 1.1;

export function assignBirths(nodes, now) {
  let spanDays = 0;
  nodes.forEach((node) => {
    if (node.kind === 'item') spanDays = Math.max(spanDays, node.ageDays);
  });
  nodes.forEach((node) => {
    node.birth = Math.min(1, Math.max(0, 1 - node.ageDays / spanDays));
  });
  const byBot = BOTS.map(() => []);
  nodes.forEach((node, index) => byBot[node.bot].push(index));
  byBot.forEach((list) => {
    list.sort((a, b) => nodes[a].birth - nodes[b].birth);
    list.forEach((index, order) => {
      nodes[index].originFrom = order > 0 ? list[order - 1] : -1;
    });
  });
  return {
    spanDays,
    startTime: now - spanDays * DAY_MS,
    endTime: now,
    botBirth: byBot.map((list) => nodes[list[0]].birth),
    botBirths: byBot.map((list) => list.map((index) => nodes[index].birth))
  };
}

export function botLevels(grow, timeline, out) {
  timeline.botBirths.forEach((births, bot) => {
    let born = 0;
    while (born < births.length && births[born] <= grow) born++;
    const fraction = born / births.length;
    out[bot] = born === 0 ? 0 : 0.12 + 0.88 * Math.pow(fraction, 0.8);
  });
  return out;
}

export function replayDate(progress, timeline) {
  const clamped = Math.min(1, Math.max(0, progress));
  return new Date(timeline.startTime + (timeline.endTime - timeline.startTime) * clamped);
}

export function formatReplayDate(date) {
  const day = String(date.getDate()).padStart(2, '0');
  return `${day} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}
