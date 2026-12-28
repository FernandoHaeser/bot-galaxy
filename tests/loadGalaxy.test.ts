import { describe, expect, it } from "vitest";
import { createGalaxyLoader, loadGalaxy, slugify, type LoadDeps } from "../src/data/loadGalaxy";
import type { Runner } from "../src/sources/orcaClient";
import type { JournalEntry, MemoryFact } from "../src/model/types";

const day = (d: number): number => Date.UTC(2026, 11, d);

interface FakeBot {
  name: string;
  items?: Array<{ number: number; status?: string; title?: string }>;
  work?: Array<{ id: string; state?: string; title?: string }>;
  delayMs?: number;
  failItems?: boolean;
  failWork?: boolean;
}

function envelope(result: unknown): string {
  return JSON.stringify({ ok: true, result });
}

function fakeRunner(bots: FakeBot[], tracker?: { active: number; max: number }): Runner {
  return async (args) => {
    if (tracker) {
      tracker.active += 1;
      tracker.max = Math.max(tracker.max, tracker.active);
    }
    try {
      if (args[1] === "list") {
        return envelope({ bots: bots.map((bot) => ({ name: bot.name, specialty: `${bot.name} purpose` })) });
      }
      const botName = args[args.indexOf("--bot") + 1];
      const bot = bots.find((entry) => entry.name === botName);
      if (!bot) throw new Error("unknown bot");
      if (bot.delayMs !== undefined) await new Promise((resolve) => setTimeout(resolve, bot.delayMs));
      if (args[1] === "item") {
        if (bot.failItems) throw new Error("items failed");
        return envelope({
          items: (bot.items ?? []).map((item) => ({
            number: item.number,
            title: item.title ?? `Item ${item.number}`,
            doneMeans: "",
            status: item.status ?? "done",
            createdAt: day(1),
            closedAt: day(2),
            links: [],
          })),
        });
      }
      if (bot.failWork) throw new Error("work failed");
      return envelope({
        items: (bot.work ?? []).map((work) => ({
          id: work.id,
          title: work.title ?? "Worker",
          state: work.state ?? "working",
          startedAt: day(3),
          pr: null,
        })),
      });
    } finally {
      if (tracker) tracker.active -= 1;
    }
  };
}

interface Files {
  journal?: JournalEntry[];
  memory?: MemoryFact[];
  metaName?: string;
}

function makeDeps(run: Runner, folders: Record<string, Files>, extra: Partial<LoadDeps> = {}): LoadDeps {
  return {
    run,
    botsDir: "/bots",
    listFolders: async () => Object.keys(folders).sort(),
    readFiles: async (_dir, folder) => ({
      journal: folders[folder]?.journal ?? [],
      memory: folders[folder]?.memory ?? [],
    }),
    readMeta: async (_dir, folder) => (folders[folder]?.metaName ? { name: folders[folder].metaName as string } : null),
    ...extra,
  };
}

const failingRunner: Runner = async () => {
  throw new Error("spawn orca ENOENT");
};

describe("loadGalaxy", () => {
  it("falls back to files only when the runner throws", async () => {
    const result = await loadGalaxy(
      makeDeps(failingRunner, {
        alpha: { journal: [{ date: day(5), itemNumber: 1, status: "done", title: "From journal" }] },
      }),
    );
    expect(result.liveAvailable).toBe(false);
    expect(result.bots.map((bot) => bot.name)).toEqual(["alpha"]);
    expect(result.points.map((p) => p.title)).toEqual(["From journal"]);
  });

  it("keeps a bot with no files and zero points", async () => {
    const result = await loadGalaxy(makeDeps(failingRunner, { empty: {} }));
    expect(result.bots.map((bot) => bot.name)).toEqual(["empty"]);
    expect(result.points).toEqual([]);
  });

  it("does not call the runner again when the bot list fails", async () => {
    let calls = 0;
    const run: Runner = async () => {
      calls += 1;
      throw new Error("down");
    };
    await loadGalaxy(makeDeps(run, { alpha: {}, beta: {} }));
    expect(calls).toBe(1);
  });

  it("tags points with the right bot", async () => {
    const run = fakeRunner([
      { name: "Alpha", items: [{ number: 1 }] },
      { name: "Beta", items: [{ number: 1 }, { number: 2 }], work: [{ id: "w" }] },
    ]);
    const result = await loadGalaxy(makeDeps(run, { alpha: { metaName: "Alpha" }, beta: { metaName: "Beta" } }));
    expect(result.liveAvailable).toBe(true);
    expect(result.points.filter((p) => p.bot === "Alpha")).toHaveLength(1);
    expect(result.points.filter((p) => p.bot === "Beta")).toHaveLength(3);
    expect(result.bots.map((bot) => [bot.name, bot.purpose])).toEqual([
      ["Alpha", "Alpha purpose"],
      ["Beta", "Beta purpose"],
    ]);
  });

  it("merges a cli bot with its local folder by bot.json name", async () => {
    const run = fakeRunner([{ name: "Operário", items: [] }]);
    const result = await loadGalaxy(
      makeDeps(run, {
        operario: {
          metaName: "Operário",
          memory: [{ date: day(4), text: "fact" }],
        },
      }),
    );
    expect(result.bots.map((bot) => bot.name)).toEqual(["Operário"]);
    expect(result.points).toHaveLength(1);
    expect(result.points[0]).toMatchObject({ bot: "Operário", kind: "memory" });
  });

  it("falls back to the slug when bot.json is missing", async () => {
    const run = fakeRunner([{ name: "Líder Prime", items: [] }]);
    const result = await loadGalaxy(makeDeps(run, { "lider-prime": { memory: [{ date: day(4), text: "fact" }] } }));
    expect(result.bots.map((bot) => bot.name)).toEqual(["Líder Prime"]);
    expect(result.points).toHaveLength(1);
  });

  it("draws a cli-only bot without file history", async () => {
    const run = fakeRunner([{ name: "Remote", items: [{ number: 1 }] }]);
    const result = await loadGalaxy(makeDeps(run, {}));
    expect(result.bots.map((bot) => bot.name)).toEqual(["Remote"]);
    expect(result.points).toHaveLength(1);
  });

  it("keeps item points when the work call fails", async () => {
    const run = fakeRunner([{ name: "Alpha", items: [{ number: 1 }], failWork: true }]);
    const result = await loadGalaxy(makeDeps(run, {}));
    expect(result.liveAvailable).toBe(true);
    expect(result.points.map((p) => p.kind)).toEqual(["item"]);
  });

  it("uses journal entries when the items call fails", async () => {
    const run = fakeRunner([{ name: "Alpha", failItems: true, work: [{ id: "w" }] }]);
    const result = await loadGalaxy(
      makeDeps(run, { alpha: { metaName: "Alpha", journal: [{ date: day(5), itemNumber: 9, status: "done", title: "J" }] } }),
    );
    expect(result.points.map((p) => p.kind).sort()).toEqual(["journal", "worker"]);
  });

  it("limits concurrent cli processes to three", async () => {
    const tracker = { active: 0, max: 0 };
    const bots: FakeBot[] = Array.from({ length: 7 }, (_, i) => ({
      name: `Bot${i}`,
      items: [{ number: 1 }],
      delayMs: 5,
    }));
    await loadGalaxy(makeDeps(fakeRunner(bots, tracker), {}));
    expect(tracker.max).toBeLessThanOrEqual(3);
    expect(tracker.max).toBeGreaterThan(1);
  });

  it("returns a partial result when a bot is slower than the deadline", async () => {
    const run = fakeRunner([
      { name: "Fast", items: [{ number: 1 }] },
      { name: "Slow", items: [{ number: 1 }], delayMs: 400 },
    ]);
    const started = Date.now();
    const result = await loadGalaxy(
      makeDeps(
        run,
        { slow: { metaName: "Slow", journal: [{ date: day(6), itemNumber: 5, status: "done", title: "Slow journal" }] } },
        { deadlineMs: 60 },
      ),
    );
    expect(Date.now() - started).toBeLessThan(350);
    expect(result.liveAvailable).toBe(true);
    expect(result.points.filter((p) => p.bot === "Fast" && p.kind === "item")).toHaveLength(1);
    expect(result.points.filter((p) => p.bot === "Slow").map((p) => p.title)).toEqual(["Slow journal"]);
  });
});

describe("createGalaxyLoader", () => {
  it("skips a load while another is in flight", async () => {
    const run = fakeRunner([{ name: "Alpha", items: [{ number: 1 }], delayMs: 30 }]);
    const loader = createGalaxyLoader(makeDeps(run, {}));
    const first = loader.load();
    expect(loader.isBusy()).toBe(true);
    expect(await loader.load()).toBeNull();
    expect(await first).not.toBeNull();
    expect(loader.isBusy()).toBe(false);
  });

  it("ignores a result that arrives after cancel", async () => {
    const run = fakeRunner([{ name: "Alpha", items: [{ number: 1 }], delayMs: 30 }]);
    const loader = createGalaxyLoader(makeDeps(run, {}));
    const pending = loader.load();
    loader.cancel();
    expect(await pending).toBeNull();
    expect(loader.isBusy()).toBe(false);
  });

  it("allows a new load after cancel and the old result stays dropped", async () => {
    const run = fakeRunner([{ name: "Alpha", items: [{ number: 1 }], delayMs: 30 }]);
    const loader = createGalaxyLoader(makeDeps(run, {}));
    const stale = loader.load();
    loader.cancel();
    const fresh = loader.load();
    expect(await stale).toBeNull();
    expect(await fresh).not.toBeNull();
  });
});

describe("slugify", () => {
  it("strips accents and joins words with dashes", () => {
    expect(slugify("Líder Prime")).toBe("lider-prime");
    expect(slugify("Operário")).toBe("operario");
  });
});

function abortableRunner(bots: FakeBot[], tracker: { active: number; max: number; aborted: number; started: number }): Runner {
  return (args, signal) =>
    new Promise<string>((resolve, reject) => {
      tracker.started += 1;
      tracker.active += 1;
      tracker.max = Math.max(tracker.max, tracker.active);
      const finish = (): void => {
        tracker.active -= 1;
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        finish();
        const inner = fakeRunner(bots);
        inner(args).then(resolve, reject);
      }, 40);
      const onAbort = (): void => {
        clearTimeout(timer);
        tracker.aborted += 1;
        finish();
        reject(new Error("aborted"));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });
}

describe("cancel and shared limiter", () => {
  const bots: FakeBot[] = Array.from({ length: 6 }, (_, i) => ({ name: `Bot${i}`, items: [{ number: 1 }] }));

  it("kills in-flight and queued commands on cancel", async () => {
    const tracker = { active: 0, max: 0, aborted: 0, started: 0 };
    const loader = createGalaxyLoader(makeDeps(abortableRunner(bots, tracker), {}));
    const pending = loader.load();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(tracker.active).toBeGreaterThan(0);
    loader.cancel();
    expect(tracker.active).toBe(0);
    expect(await pending).toBeNull();
    const startedAtCancel = tracker.started;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(tracker.started).toBe(startedAtCancel);
  });

  it("never exceeds three processes across hide and show", async () => {
    const tracker = { active: 0, max: 0, aborted: 0, started: 0 };
    const loader = createGalaxyLoader(makeDeps(abortableRunner(bots, tracker), {}));
    const first = loader.load();
    await new Promise((resolve) => setTimeout(resolve, 10));
    loader.cancel();
    expect(tracker.active).toBe(0);
    const second = loader.load();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(loader.isBusy()).toBe(true);
    expect(await loader.load()).toBeNull();
    expect(await first).toBeNull();
    expect(await second).not.toBeNull();
    expect(tracker.max).toBeLessThanOrEqual(3);
  });

  it("shares the limiter even when the runner ignores the abort signal", async () => {
    const tracker = { active: 0, max: 0 };
    const slow = fakeRunner(
      Array.from({ length: 6 }, (_, i) => ({ name: `Bot${i}`, items: [{ number: 1 }], delayMs: 30 })),
      tracker,
    );
    const loader = createGalaxyLoader(makeDeps(slow, {}));
    const first = loader.load();
    await new Promise((resolve) => setTimeout(resolve, 10));
    loader.cancel();
    const second = loader.load();
    await Promise.all([first, second]);
    expect(tracker.max).toBeLessThanOrEqual(3);
  });
});

describe("deadline covers every source", () => {
  const never = (): Promise<never> => new Promise(() => undefined);

  it("returns within the deadline when listFolders stalls", async () => {
    const run = fakeRunner([{ name: "Alpha", items: [{ number: 1 }] }]);
    const started = Date.now();
    const result = await loadGalaxy(makeDeps(run, {}, { deadlineMs: 60, listFolders: never }));
    expect(Date.now() - started).toBeLessThan(500);
    expect(result.points.filter((p) => p.kind === "item")).toHaveLength(1);
  });

  it("returns within the deadline when readMeta stalls", async () => {
    const run = fakeRunner([{ name: "Alpha", items: [{ number: 1 }] }]);
    const started = Date.now();
    const result = await loadGalaxy(makeDeps(run, { alpha: {} }, { deadlineMs: 60, readMeta: never }));
    expect(Date.now() - started).toBeLessThan(500);
    expect(result.points.filter((p) => p.kind === "item")).toHaveLength(1);
  });

  it("returns within the deadline when readFiles stalls for one bot", async () => {
    const run = fakeRunner([
      { name: "Alpha", items: [{ number: 1 }] },
      { name: "Beta", items: [{ number: 1 }] },
    ]);
    const started = Date.now();
    const result = await loadGalaxy(
      makeDeps(
        run,
        { alpha: { metaName: "Alpha", memory: [{ date: day(2), text: "fact" }] }, beta: { metaName: "Beta" } },
        {
          deadlineMs: 80,
          readFiles: (_dir, folder) =>
            folder === "beta"
              ? never()
              : Promise.resolve({ journal: [], memory: [{ date: day(2), text: "fact" }] }),
        },
      ),
    );
    expect(Date.now() - started).toBeLessThan(500);
    expect(result.points.filter((p) => p.bot === "Alpha")).toHaveLength(2);
    expect(result.points.filter((p) => p.bot === "Beta")).toHaveLength(1);
  });

  it("clears busy after a deadline expiry", async () => {
    const loader = createGalaxyLoader(makeDeps(fakeRunner([]), {}, { deadlineMs: 40, listFolders: () => new Promise(() => undefined) }));
    const result = await loader.load();
    expect(result).not.toBeNull();
    expect(loader.isBusy()).toBe(false);
  });
});

describe("independent local discovery", () => {
  const never = (): Promise<never> => new Promise(() => undefined);

  it("keeps a healthy folder when another folder's bot.json read stalls", async () => {
    const started = Date.now();
    const result = await loadGalaxy(
      makeDeps(
        failingRunner,
        {
          alpha: { metaName: "Alpha", memory: [{ date: day(2), text: "alpha fact" }] },
          beta: { metaName: "Beta", memory: [{ date: day(3), text: "beta fact" }] },
        },
        {
          deadlineMs: 80,
          readMeta: (_dir, folder) => (folder === "beta" ? never() : Promise.resolve({ name: "Alpha" })),
        },
      ),
    );
    expect(Date.now() - started).toBeLessThan(500);
    expect(result.liveAvailable).toBe(false);
    expect(result.bots.map((bot) => bot.name)).toEqual(["Alpha", "beta"]);
    expect(result.points.filter((p) => p.bot === "Alpha").map((p) => p.title)).toEqual(["alpha fact"]);
    expect(result.points.filter((p) => p.bot === "beta")).toEqual([]);
  });

  it("never starts a file read after cancel", async () => {
    let releaseMeta: (value: { name: string }) => void = () => undefined;
    const meta = new Promise<{ name: string }>((resolve) => {
      releaseMeta = resolve;
    });
    let readCalls = 0;
    const loader = createGalaxyLoader(
      makeDeps(failingRunner, { alpha: {} }, {
        readMeta: () => meta,
        readFiles: async () => {
          readCalls += 1;
          return { journal: [], memory: [] };
        },
      }),
    );
    const pending = loader.load();
    await new Promise((resolve) => setTimeout(resolve, 10));
    loader.cancel();
    releaseMeta({ name: "Alpha" });
    expect(await pending).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(readCalls).toBe(0);
  });

  it("never fans out per-folder reads after cancel during listFolders", async () => {
    let releaseList: (value: string[]) => void = () => undefined;
    const list = new Promise<string[]>((resolve) => {
      releaseList = resolve;
    });
    let metaCalls = 0;
    const loader = createGalaxyLoader(
      makeDeps(failingRunner, {}, {
        listFolders: () => list,
        readMeta: async () => {
          metaCalls += 1;
          return null;
        },
      }),
    );
    const pending = loader.load();
    await new Promise((resolve) => setTimeout(resolve, 10));
    loader.cancel();
    releaseList(["alpha", "beta"]);
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(metaCalls).toBe(0);
  });
});
