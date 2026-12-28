import { describe, expect, it } from "vitest";
import { buildSceneInput, roleLabel } from "../src/model/sceneInput";
import { buildBotPoints } from "../src/model/buildGalaxy";
import type { GalaxyData } from "../src/data/loadGalaxy";

const day = (d: number): number => Date.UTC(2026, 11, d);

function data(): GalaxyData {
  const alpha = buildBotPoints(
    "Alpha",
    [
      { number: 1, title: "Done old", doneMeans: "x", status: "done", createdAt: day(1), closedAt: day(2) },
      { number: 2, title: "Active", doneMeans: "x", status: "in_progress", createdAt: day(20), closedAt: null },
      { number: 3, title: "Blocked on you", doneMeans: "x", status: "needs_you", createdAt: day(21), closedAt: null },
      { number: 4, title: "Canceled", doneMeans: "x", status: "canceled", createdAt: day(5), closedAt: day(6) },
    ],
    [
      { id: "w1", title: "Running", state: "working", startedAt: day(22) },
      { id: "w2", title: "Finished with open pr", state: "completed", startedAt: day(10), pr: { number: 1, url: "https://example.test/p/1", state: "open" } },
    ],
    [],
    [{ date: day(3), text: "A remembered fact" }],
  );
  return { bots: [{ name: "Alpha", purpose: "- **Propósito:** triage things. More text here." }, { name: "Beta", purpose: "" }], points: alpha, liveAvailable: true };
}

describe("buildSceneInput", () => {
  it("maps bots in name order with colors and short roles", () => {
    const input = buildSceneInput(data(), { Beta: "#123456" }, day(25));
    expect(input.bots.map((bot) => bot.name)).toEqual(["Alpha", "Beta"]);
    expect(input.bots[1].color).toBe("#123456");
    expect(input.bots[0].color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(input.bots[0].role).toBe("triage things");
  });

  it("marks only live items as in-progress and keeps closed ones done", () => {
    const input = buildSceneInput(data(), {}, day(25));
    const byTitle = new Map(input.items.map((item) => [item.title, item]));
    expect(byTitle.get("Active")?.status).toBe("in-progress");
    expect(byTitle.get("Blocked on you")?.status).toBe("in-progress");
    expect(byTitle.get("Done old")?.status).toBe("done");
    expect(byTitle.get("Canceled")?.status).toBe("done");
    expect(byTitle.get("A remembered fact")?.stateLabel).toBe("memória");
  });

  it("creates workers only for working workers", () => {
    const input = buildSceneInput(data(), {}, day(25));
    expect(input.workers.map((worker) => worker.title)).toEqual(["Running"]);
  });

  it("ignores invalid colors and keeps the default", () => {
    const input = buildSceneInput(data(), { Alpha: "red" }, day(25));
    expect(input.bots[0].color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("caps the number of bots", () => {
    const many: GalaxyData = {
      bots: Array.from({ length: 14 }, (_, index) => ({ name: `Bot ${String(index).padStart(2, "0")}`, purpose: "" })),
      points: [],
      liveAvailable: true,
    };
    expect(buildSceneInput(many, {}, day(1)).bots).toHaveLength(10);
  });
});

describe("roleLabel", () => {
  it("strips markdown and cuts long text", () => {
    expect(roleLabel("PO e tech lead dos projetos pessoais (fora de `~/work`): tratar tudo com cuidado e muita calma sempre")).toMatch(/…$/);
    expect(roleLabel("Tutor de estudos, guia o estudante.")).toBe("Tutor de estudos, guia o estudante");
    expect(roleLabel("")).toBe("");
  });
});

describe("buildSceneInput live work under the history cap", () => {
  function overflowData(liveStatus: string): GalaxyData {
    const items = [{ number: 1, title: "Old live item", doneMeans: "x", status: liveStatus, createdAt: day(1), closedAt: null }];
    const memory = Array.from({ length: 160 }, (_, index) => ({ date: day(2) + index * 60_000, text: `Newer fact ${index}` }));
    const points = buildBotPoints("Alpha", items, [], [], memory);
    return { bots: [{ name: "Alpha", purpose: "" }], points, liveAvailable: true };
  }

  for (const status of ["in_progress", "needs_you", "waiting"]) {
    it(`keeps an old ${status} item when 160 newer points exist`, () => {
      const input = buildSceneInput(overflowData(status), {}, day(28));
      const live = input.items.filter((item) => item.status === "in-progress");
      expect(live.map((item) => item.title)).toEqual(["Old live item"]);
      expect(input.items.filter((item) => item.status === "done")).toHaveLength(160);
    });
  }

  it("keeps every live item and caps only the history", () => {
    const items = Array.from({ length: 5 }, (_, index) => ({ number: index + 1, title: `Live ${index}`, doneMeans: "x", status: "in_progress", createdAt: day(1) + index, closedAt: null }));
    const memory = Array.from({ length: 200 }, (_, index) => ({ date: day(3) + index * 60_000, text: `Fact ${index}` }));
    const points = buildBotPoints("Alpha", items, [], [], memory);
    const input = buildSceneInput({ bots: [{ name: "Alpha", purpose: "" }], points, liveAvailable: true }, {}, day(28));
    expect(input.items.filter((item) => item.status === "in-progress")).toHaveLength(5);
    expect(input.items.filter((item) => item.status === "done")).toHaveLength(160);
  });
});

describe("buildSceneInput bot selection with live work", () => {
  const doneItem = (number: number) => ({ number, title: `Done ${number}`, doneMeans: "x", status: "done", createdAt: day(1), closedAt: day(2) });

  function inactiveBot(name: string) {
    return buildBotPoints(name, [doneItem(1), doneItem(2)], [], [], []);
  }

  function dataFor(bots: Array<{ name: string; points: ReturnType<typeof inactiveBot> }>): GalaxyData {
    return { bots: bots.map((bot) => ({ name: bot.name, purpose: `${bot.name} purpose` })), points: bots.flatMap((bot) => bot.points), liveAvailable: true };
  }

  const inactiveBots = Array.from({ length: 10 }, (_, index) => ({ name: `Idle${String(index).padStart(2, "0")}`, points: inactiveBot(`Idle${String(index).padStart(2, "0")}`) }));

  it("draws a low-volume bot with a working worker behind ten inactive bots", () => {
    const working = buildBotPoints("Zed", [], [{ id: "w1", title: "Only worker", state: "working", startedAt: day(20) }], [], []);
    const input = buildSceneInput(dataFor([...inactiveBots, { name: "Zed", points: working }]), {}, day(25));
    expect(input.bots).toHaveLength(10);
    expect(input.bots.map((bot) => bot.name)).toContain("Zed");
    expect(input.workers.map((worker) => worker.title)).toEqual(["Only worker"]);
    expect(input.overflow).toEqual([]);
    expect(input.omittedBots).toBe(1);
  });

  it("draws a low-volume bot with a needs_you item behind ten inactive bots", () => {
    const blocked = buildBotPoints("Zed", [{ number: 1, title: "Needs a decision", doneMeans: "x", status: "needs_you", createdAt: day(20), closedAt: null }], [], [], []);
    const input = buildSceneInput(dataFor([...inactiveBots, { name: "Zed", points: blocked }]), {}, day(25));
    expect(input.bots.map((bot) => bot.name)).toContain("Zed");
    const live = input.items.filter((item) => item.status === "in-progress");
    expect(live.map((item) => item.title)).toEqual(["Needs a decision"]);
    expect(input.omittedBots).toBe(1);
  });

  it("keeps all twelve active bots reachable: ten drawn, two listed as overflow", () => {
    const active = Array.from({ length: 12 }, (_, index) => {
      const name = `Live${String(index).padStart(2, "0")}`;
      const points = buildBotPoints(
        name,
        index % 2 === 0 ? [{ number: 1, title: `${name} item`, doneMeans: "x", status: "waiting", createdAt: day(10), closedAt: null }] : [],
        index % 2 === 1 ? [{ id: `w${index}`, title: `${name} worker`, state: "working", startedAt: day(12) }] : [],
        [],
        [],
      );
      return { name, points };
    });
    const input = buildSceneInput(dataFor([...active, ...inactiveBots.slice(0, 3)]), {}, day(25));
    expect(input.bots).toHaveLength(10);
    expect(input.overflow).toHaveLength(2);
    const names = new Set([...input.bots.map((bot) => bot.name), ...input.overflow.map((bot) => bot.name)]);
    for (const bot of active) expect(names.has(bot.name)).toBe(true);
    expect(input.omittedBots).toBe(3);
    for (const bot of input.overflow) {
      expect(bot.entries.length).toBeGreaterThan(0);
      expect(bot.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    const liveDrawn = input.items.filter((item) => item.status === "in-progress").length + input.workers.length;
    const liveOverflow = input.overflow.reduce((sum, bot) => sum + bot.entries.length, 0);
    expect(liveDrawn + liveOverflow).toBe(12);
  });

  it("ranks live bots before historical volume and historical volume among the rest", () => {
    const busyHistory = Array.from({ length: 30 }, (_, index) => doneItem(index + 1));
    const bots = [
      { name: "Veteran", points: buildBotPoints("Veteran", busyHistory, [], [], []) },
      ...inactiveBots.slice(0, 9),
      { name: "Zed", points: buildBotPoints("Zed", [], [{ id: "w1", title: "Live", state: "working", startedAt: day(20) }], [], []) },
    ];
    const input = buildSceneInput(dataFor(bots), {}, day(25));
    expect(input.bots.map((bot) => bot.name)).toContain("Zed");
    expect(input.bots.map((bot) => bot.name)).toContain("Veteran");
    expect(input.bots.map((bot) => bot.name)).not.toContain("Idle08");
  });
});
