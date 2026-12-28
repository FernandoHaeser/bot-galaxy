import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadGalaxy } from "../src/data/loadGalaxy";
import { buildSceneInput } from "../src/model/sceneInput";
import { assignBirths } from "../src/scene/replay";
import { createFixtureRunner, type DemoFixture } from "./support/fixtureRunner";

const dir = path.join(__dirname, "fixtures", "demo");
const read = (name: string): unknown => JSON.parse(readFileSync(path.join(dir, name), "utf8"));

function loadFixture(): DemoFixture {
  const bots = read("bots.json") as { result: { bots: Array<{ name: string }> } };
  const items: Record<string, unknown> = {};
  const work: Record<string, unknown> = {};
  for (const bot of bots.result.bots) {
    items[bot.name] = read(`items-${bot.name}.json`);
    work[bot.name] = read(`work-${bot.name}.json`);
  }
  return { bots, items, work };
}

const NOW = Date.UTC(2026, 11, 28, 18);

describe("demo orca fixture", () => {
  it("loads the seven demo bots with their specialty", async () => {
    const data = await loadGalaxy({
      run: createFixtureRunner(loadFixture()),
      botsDir: "/bots",
      listFolders: async () => [],
      readFiles: async () => ({ journal: [], memory: [] }),
    });
    expect(data.liveAvailable).toBe(true);
    expect(data.bots.map((bot) => bot.name).sort()).toEqual(["Builder", "Dispatcher", "Leader", "Reviewer", "Runner", "Scout", "Tutor"]);
  });

  it("marks the live items and the working worker as live", async () => {
    const data = await loadGalaxy({
      run: createFixtureRunner(loadFixture()),
      botsDir: "/bots",
      listFolders: async () => [],
      readFiles: async () => ({ journal: [], memory: [] }),
    });
    const input = buildSceneInput(data, {}, NOW);
    const liveItems = input.items.filter((item) => item.status === "in-progress");
    expect(liveItems.map((item) => item.title).sort()).toEqual(["Implement the settings screen", "Plan the quarterly roadmap"]);
    expect(input.workers).toHaveLength(1);
    expect(input.workers[0].title).toBe("Plan the quarterly roadmap");
    expect(input.bots[input.workers[0].bot].name).toBe("Leader");
  });
});

describe("replay on demo history", () => {
  it("orders births by the creation dates", async () => {
    const data = await loadGalaxy({
      run: createFixtureRunner(loadFixture()),
      botsDir: "/bots",
      listFolders: async () => [],
      readFiles: async () => ({ journal: [], memory: [] }),
    });
    const input = buildSceneInput(data, {}, NOW);
    expect(input.items.length).toBeGreaterThan(40);
    const nodes = input.items.map((item) => ({ bot: item.bot, createdAt: new Date(item.createdAt), birth: 0, originFrom: -1 }));
    const timeline = assignBirths(nodes as never, input.bots.length, NOW);
    const byDate = [...nodes].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    for (let i = 1; i < byDate.length; i += 1) expect(byDate[i].birth).toBeGreaterThanOrEqual(byDate[i - 1].birth);
    expect(byDate[0].birth).toBe(0);
    expect(timeline.spanDays).toBeGreaterThan(1);
  });
});
