import { describe, expect, it } from "vitest";
import { assignBirths, botLevels, formatReplayDate, replayDate } from "../src/scene/replay";
import type { SceneNode } from "../src/scene/types";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 28, 12);

function node(bot: number, daysAgo: number): SceneNode {
  return {
    kind: "item",
    bot,
    title: `Item ${bot}/${daysAgo}`,
    status: "done",
    stateLabel: "concluído",
    detail: "",
    ageDays: daysAgo,
    createdAt: new Date(NOW - daysAgo * DAY),
    position: [0, 0, 0],
    galaxy: [0, 0, 0],
    galaxyRadius: 0,
    system: [0, 0, 0, 0],
    moon: false,
    brightness: 1,
    previous: -1,
    target: -1,
    birth: 0,
    originFrom: -1,
    spriteKind: 0,
  };
}

describe("assignBirths", () => {
  it("orders births by the real creation dates", () => {
    const nodes = [node(0, 2), node(0, 40), node(1, 10), node(1, 25)];
    const timeline = assignBirths(nodes, 2, NOW);
    expect(timeline.spanDays).toBeCloseTo(40, 5);
    expect(timeline.startTime).toBe(NOW - 40 * DAY);
    expect(nodes[1].birth).toBe(0);
    expect(nodes[0].birth).toBeGreaterThan(nodes[2].birth);
    expect(nodes[2].birth).toBeGreaterThan(nodes[3].birth);
    expect(nodes[3].birth).toBeGreaterThan(nodes[1].birth);
    expect(nodes[0].birth).toBeCloseTo(1 - 2 / 40, 5);
  });

  it("chains each bot from its previous item in birth order", () => {
    const nodes = [node(0, 2), node(0, 40), node(0, 10)];
    assignBirths(nodes, 1, NOW);
    expect(nodes[1].originFrom).toBe(-1);
    expect(nodes[2].originFrom).toBe(1);
    expect(nodes[0].originFrom).toBe(2);
  });

  it("gives every bot its first birth and keeps empty bots at zero", () => {
    const nodes = [node(0, 30), node(0, 5), node(2, 12)];
    const timeline = assignBirths(nodes, 3, NOW);
    expect(timeline.botBirth[0]).toBe(0);
    expect(timeline.botBirth[1]).toBe(0);
    expect(timeline.botBirth[2]).toBeCloseTo(1 - 12 / 30, 5);
    expect(timeline.botBirths[1]).toEqual([]);
    expect(timeline.botBirths[0]).toEqual([...timeline.botBirths[0]].sort((a, b) => a - b));
  });

  it("does not divide by zero when everything is new", () => {
    const nodes = [node(0, 0)];
    const timeline = assignBirths(nodes, 1, NOW);
    expect(Number.isFinite(nodes[0].birth)).toBe(true);
    expect(timeline.spanDays).toBeGreaterThan(0);
  });
});

describe("botLevels", () => {
  it("grows with the number of born items and shows empty bots fully", () => {
    const nodes = [node(0, 30), node(0, 15), node(0, 1), node(2, 20)];
    const timeline = assignBirths(nodes, 3, NOW);
    const early = botLevels(0.05, timeline, [0, 0, 0]);
    const late = botLevels(1.1, timeline, [0, 0, 0]);
    expect(early[0]).toBeGreaterThan(0);
    expect(early[2]).toBe(0);
    expect(late[0]).toBeCloseTo(1, 5);
    expect(late[1]).toBe(1);
    expect(late[0]).toBeGreaterThan(early[0]);
  });
});

describe("replay dates", () => {
  it("maps progress to the real history window", () => {
    const nodes = [node(0, 40), node(0, 1)];
    const timeline = assignBirths(nodes, 1, NOW);
    expect(replayDate(0, timeline).getTime()).toBe(timeline.startTime);
    expect(replayDate(1, timeline).getTime()).toBe(NOW);
    expect(replayDate(5, timeline).getTime()).toBe(NOW);
    expect(replayDate(-1, timeline).getTime()).toBe(timeline.startTime);
  });

  it("formats dates in Portuguese month abbreviations", () => {
    expect(formatReplayDate(new Date(2026, 11, 5))).toBe("05 DEZ 2026");
    expect(formatReplayDate(new Date(2026, 1, 14))).toBe("14 FEV 2026");
  });
});
