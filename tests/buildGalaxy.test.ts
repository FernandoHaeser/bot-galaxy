import { describe, expect, it } from "vitest";
import { buildBotPoints, isLivePoint, isLiveState } from "../src/model/buildGalaxy";
import type { OrcaItem, OrcaWork } from "../src/sources/orcaClient";
import type { JournalEntry, MemoryFact } from "../src/model/types";

const day = (d: number): number => Date.UTC(2026, 11, d);

function item(overrides: Partial<OrcaItem> & { number: number }): OrcaItem {
  return {
    title: `Item ${overrides.number}`,
    doneMeans: "criterion",
    status: "in_progress",
    createdAt: day(1),
    closedAt: null,
    ...overrides,
  };
}

function work(overrides: Partial<OrcaWork> & { id: string }): OrcaWork {
  return { title: "Worker", state: "working", startedAt: day(2), ...overrides };
}

function journal(date: number, itemNumber: number | undefined, status: string, title = "Entry"): JournalEntry {
  return { date, itemNumber, status, title };
}

describe("items", () => {
  it("maps done, canceled and open items", () => {
    const points = buildBotPoints(
      "Alpha",
      [
        item({ number: 1, status: "done", createdAt: day(1), closedAt: day(5) }),
        item({ number: 2, status: "canceled", createdAt: day(1), closedAt: day(6) }),
        item({ number: 3, status: "in_progress", createdAt: day(3) }),
        item({ number: 4, status: "waiting", createdAt: day(4) }),
      ],
      [],
      [],
      [],
    );
    const byId = new Map(points.map((p) => [p.id, p]));
    expect(byId.get("Alpha:item:1")).toMatchObject({ kind: "item", status: "done", date: day(5) });
    expect(byId.get("Alpha:item:2")).toMatchObject({ status: "canceled", date: day(6) });
    expect(byId.get("Alpha:item:3")).toMatchObject({ status: "active", rawStatus: "in_progress", date: day(3) });
    expect(byId.get("Alpha:item:4")).toMatchObject({ status: "active", rawStatus: "waiting", date: day(4) });
  });

  it("carries url, dates and doneMeans for the detail panel", () => {
    const [point] = buildBotPoints(
      "Alpha",
      [item({ number: 1, status: "done", closedAt: day(5), url: "https://example.test/x", doneMeans: "ship it" })],
      [],
      [],
      [],
    );
    expect(point).toMatchObject({
      url: "https://example.test/x",
      itemNumber: 1,
      createdAt: day(1),
      closedAt: day(5),
      doneMeans: "ship it",
      detail: "ship it",
    });
  });
});

describe("live items", () => {
  const liveOf = (status: string): boolean => {
    const [point] = buildBotPoints("Alpha", [item({ number: 1, status })], [], [], []);
    return isLivePoint(point);
  };

  it("treats in_progress, needs_you and waiting items as live", () => {
    expect(liveOf("in_progress")).toBe(true);
    expect(liveOf("needs_you")).toBe(true);
    expect(liveOf("waiting")).toBe(true);
  });

  it("does not treat closed or other items as live", () => {
    expect(liveOf("done")).toBe(false);
    expect(liveOf("canceled")).toBe(false);
    expect(liveOf("snoozed")).toBe(false);
    expect(liveOf("open")).toBe(false);
  });

  it("keeps the closed date for done items and the creation date for live ones", () => {
    const points = buildBotPoints(
      "Alpha",
      [item({ number: 1, status: "done", createdAt: day(1), closedAt: day(5) }), item({ number: 2, status: "needs_you", createdAt: day(3) })],
      [],
      [],
      [],
    );
    expect(points.map((point) => point.date)).toEqual([day(5), day(3)]);
  });
});

describe("journal", () => {
  it("does not add a point for an entry whose item exists", () => {
    const points = buildBotPoints("Alpha", [item({ number: 7 })], [], [journal(day(3), 7, "done")], []);
    expect(points).toHaveLength(1);
    expect(points[0].kind).toBe("item");
  });

  it("adds a journal point for an unknown item number", () => {
    const points = buildBotPoints("Alpha", [item({ number: 7 })], [], [journal(day(9), 99, "done", "Old work")], []);
    expect(points).toHaveLength(2);
    const entry = points.find((p) => p.kind === "journal");
    expect(entry).toMatchObject({ title: "Old work", date: day(9), itemNumber: 99, status: "done" });
  });

  it("uses every journal entry when items are unavailable", () => {
    const points = buildBotPoints("Alpha", null, null, [journal(day(1), 1, "done"), journal(day(2), undefined, "done")], []);
    expect(points).toHaveLength(2);
    expect(points.every((p) => p.kind === "journal")).toBe(true);
  });

  it("collapses two lines of one item into the later one", () => {
    const points = buildBotPoints(
      "Alpha",
      [],
      [],
      [journal(day(2), 7, "done", "First"), journal(day(8), 7, "done", "Second")],
      [],
    );
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ date: day(8), title: "Second" });
  });

  it("lets a later done line win over an earlier open line", () => {
    const points = buildBotPoints(
      "Alpha",
      [],
      [],
      [journal(day(2), 7, "open"), journal(day(5), 7, "done")],
      [],
    );
    expect(points).toHaveLength(1);
    expect(points[0].status).toBe("done");
  });

  it("gives the same result when the file order is reversed for different dates", () => {
    const forward = buildBotPoints("Alpha", [], [], [journal(day(2), 7, "open"), journal(day(5), 7, "done")], []);
    const reversed = buildBotPoints("Alpha", [], [], [journal(day(5), 7, "done"), journal(day(2), 7, "open")], []);
    expect(reversed[0].status).toBe(forward[0].status);
    expect(reversed[0].date).toBe(forward[0].date);
  });

  it("breaks date ties by later file order", () => {
    const points = buildBotPoints(
      "Alpha",
      [],
      [],
      [journal(day(5), 7, "open", "Earlier"), journal(day(5), 7, "done", "Later")],
      [],
    );
    expect(points).toHaveLength(1);
    expect(points[0].title).toBe("Later");
  });

  it("keeps lines without an item number as separate points", () => {
    const points = buildBotPoints(
      "Alpha",
      [],
      [],
      [journal(day(2), undefined, "done", "A"), journal(day(2), undefined, "done", "A")],
      [],
    );
    expect(points).toHaveLength(2);
    expect(new Set(points.map((p) => p.id)).size).toBe(2);
  });

  it("never marks a journal point as live", () => {
    const [point] = buildBotPoints("Alpha", [], [], [journal(day(2), 7, "in_progress")], []);
    expect(isLivePoint(point)).toBe(false);
  });
});

describe("workers", () => {
  it("shows a running worker as live", () => {
    const [point] = buildBotPoints("Alpha", [], [work({ id: "w1", title: "Doing it" })], [], []);
    expect(point).toMatchObject({ id: "Alpha:work:w1", kind: "worker", status: "live", title: "Doing it", date: day(2) });
    expect(isLivePoint(point)).toBe(true);
  });

  it("links the pr of a working worker", () => {
    const [point] = buildBotPoints(
      "Alpha",
      [],
      [work({ id: "w2", state: "working", pr: { number: 4, url: "https://example.test/pr/4", state: "open" } })],
      [],
      [],
    );
    expect(point).toMatchObject({ status: "live", url: "https://example.test/pr/4" });
  });

  it("does not keep a completed worker live just because its pr is open", () => {
    const points = buildBotPoints(
      "Alpha",
      [],
      [work({ id: "w3", state: "completed", pr: { number: 4, url: "https://example.test/pr/4", state: "open" } })],
      [],
      [],
    );
    expect(points).toEqual([]);
  });

  it("drops a completed worker without an open pr", () => {
    const points = buildBotPoints(
      "Alpha",
      [],
      [
        work({ id: "a", state: "completed" }),
        work({ id: "b", state: "stopped", pr: { number: 1, url: "https://example.test/pr/1", state: "merged" } }),
      ],
      [],
      [],
    );
    expect(points).toEqual([]);
  });

  it("treats only the exact working state as live", () => {
    expect(isLiveState("working")).toBe(true);
    for (const state of ["ready", "running", "already_stopped", "stopped", "completed", "mystery", "Working", ""]) {
      expect(isLiveState(state)).toBe(false);
      expect(buildBotPoints("Alpha", [], [work({ id: "x", state })], [], [])).toEqual([]);
    }
  });

  it("never shows a non-working worker as live, with or without an open pull request", () => {
    const openPr = { number: 7, url: "https://example.test/p/7", state: "open" };
    for (const state of ["ready", "running", "already_stopped", "stopped", "completed"]) {
      const withPr = buildBotPoints("Alpha", [], [work({ id: "a", state, pr: openPr })], [], []);
      const withoutPr = buildBotPoints("Alpha", [], [work({ id: "b", state })], [], []);
      expect(withPr.filter(isLivePoint)).toEqual([]);
      expect(withoutPr.filter(isLivePoint)).toEqual([]);
    }
    const live = buildBotPoints("Alpha", [], [work({ id: "c", state: "working", pr: openPr })], [], []);
    expect(live.filter(isLivePoint)).toHaveLength(1);
  });

  it("skips workers when the work list is unavailable", () => {
    expect(buildBotPoints("Alpha", [], null, [], [])).toEqual([]);
  });
});

describe("memory", () => {
  it("creates a fact point with the title cut at 120 chars", () => {
    const text = "x".repeat(200);
    const memory: MemoryFact[] = [{ date: day(4), text }];
    const [point] = buildBotPoints("Alpha", [], [], [], memory);
    expect(point).toMatchObject({ kind: "memory", status: "fact", date: day(4), detail: text, id: "Alpha:memory:" + day(4) + ":0" });
    expect(point.title).toHaveLength(120);
  });
});

describe("ids", () => {
  it("builds stable ids", () => {
    const points = buildBotPoints(
      "Alpha",
      [item({ number: 1 })],
      [work({ id: "w" })],
      [journal(day(3), undefined, "done")],
      [{ date: day(4), text: "fact" }],
    );
    expect(points.map((p) => p.id)).toEqual([
      "Alpha:item:1",
      "Alpha:work:w",
      `Alpha:journal:${day(3)}:0`,
      `Alpha:memory:${day(4)}:0`,
    ]);
  });
});
