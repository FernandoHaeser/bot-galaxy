import { afterEach, describe, expect, it } from "vitest";
import * as os from "os";
import * as path from "path";
import { readFileSync } from "fs";
import * as fs from "fs";
import {
  OrcaUnavailableError,
  buildEnv,
  fetchBots,
  fetchItems,
  createRunner,
  fetchWork,
  resolveOrcaPath,
  type Runner,
} from "../src/sources/orcaClient";

const fixture = (name: string): string => readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("fetchBots", () => {
  it("maps name and specialty", async () => {
    const run: Runner = async (args) => {
      expect(args).toEqual(["bot", "list", "--json"]);
      return fixture("bots.json");
    };
    expect(await fetchBots(run)).toEqual([
      { name: "Alpha", purpose: "Synthetic bot that plans things." },
      { name: "Beta", purpose: "Synthetic bot that reviews things." },
    ]);
  });

  it("rejects when result.bots is missing", async () => {
    const run: Runner = async () => JSON.stringify({ ok: true, result: {} });
    await expect(fetchBots(run)).rejects.toBeInstanceOf(OrcaUnavailableError);
  });
});

describe("fetchItems", () => {
  it("follows nextCursor and dedups by number", async () => {
    const calls: string[][] = [];
    const run: Runner = async (args) => {
      calls.push(args);
      return args.includes("--cursor") ? fixture("items-page2.json") : fixture("items-page1.json");
    };
    const items = await fetchItems(run, "Alpha");
    expect(calls[0]).toEqual(["bot", "item", "list", "--bot", "Alpha", "--all", "--json"]);
    expect(calls[1]).toEqual(["bot", "item", "list", "--bot", "Alpha", "--all", "--json", "--cursor", "c2"]);
    expect(items.map((item) => item.number).sort()).toEqual([1, 2, 3]);
  });

  it("extracts only https urls from links", async () => {
    const run: Runner = async (args) =>
      args.includes("--cursor") ? fixture("items-page2.json") : fixture("items-page1.json");
    const items = await fetchItems(run, "Alpha");
    const byNumber = new Map(items.map((item) => [item.number, item]));
    expect(byNumber.get(1)?.url).toBe("https://example.test/owner/repo/pull/5");
    expect(byNumber.get(2)?.url).toBeUndefined();
    expect(byNumber.get(3)?.url).toBe("https://example.test/direct-link");
  });

  it("keeps dates and criterion", async () => {
    const run: Runner = async () => fixture("items-page2.json").replace('"nextCursor"', '"x"');
    const items = await fetchItems(run, "Alpha");
    const canceled = items.find((item) => item.number === 3);
    expect(canceled).toMatchObject({ createdAt: 1770000000000, closedAt: 1771000000000, status: "canceled" });
  });

  it("stops when the cursor repeats", async () => {
    let calls = 0;
    const run: Runner = async () => {
      calls += 1;
      return JSON.stringify({ ok: true, result: { items: [], nextCursor: "same" } });
    };
    await fetchItems(run, "Alpha");
    expect(calls).toBeLessThanOrEqual(2);
  });

  it("rejects with OrcaUnavailableError when the runner rejects", async () => {
    const run: Runner = async () => {
      throw new Error("spawn orca ENOENT");
    };
    await expect(fetchItems(run, "Alpha")).rejects.toBeInstanceOf(OrcaUnavailableError);
  });

  it("rejects on non-JSON output", async () => {
    const run: Runner = async () => "not json";
    await expect(fetchItems(run, "Alpha")).rejects.toBeInstanceOf(OrcaUnavailableError);
  });

  it("rejects on ok:false envelope", async () => {
    const run: Runner = async () => JSON.stringify({ ok: false, error: { message: "nope" } });
    await expect(fetchItems(run, "Alpha")).rejects.toBeInstanceOf(OrcaUnavailableError);
  });

  it("rejects when result.items is missing", async () => {
    const run: Runner = async () => JSON.stringify({ ok: true, result: { counts: {} } });
    await expect(fetchItems(run, "Alpha")).rejects.toBeInstanceOf(OrcaUnavailableError);
  });
});

describe("fetchWork", () => {
  it("always passes --bot and maps pr when present", async () => {
    const run: Runner = async (args) => {
      expect(args).toEqual(["bot", "work", "list", "--bot", "Alpha", "--json"]);
      return fixture("work.json");
    };
    const work = await fetchWork(run, "Alpha");
    expect(work).toHaveLength(3);
    expect(work[0].pr).toBeUndefined();
    expect(work[1].pr).toEqual({ number: 9, url: "https://example.test/owner/repo/pull/9", state: "open" });
    expect(work[2].pr).toBeUndefined();
  });

  it("rejects when the runner fails", async () => {
    const run: Runner = async () => {
      throw new Error("boom");
    };
    await expect(fetchWork(run, "Alpha")).rejects.toBeInstanceOf(OrcaUnavailableError);
  });
});

describe("executable lookup", () => {
  it("prefers the setting, then ORCA_CLI_COMMAND, then orca", () => {
    expect(resolveOrcaPath("/custom/orca", { ORCA_CLI_COMMAND: "/env/orca" })).toBe("/custom/orca");
    expect(resolveOrcaPath("", { ORCA_CLI_COMMAND: "/env/orca" })).toBe("/env/orca");
    expect(resolveOrcaPath("", {})).toBe("orca");
  });

  it("expands a tilde in the setting", () => {
    expect(resolveOrcaPath("~/bin/orca", {})).toBe(path.join(os.homedir(), "bin/orca"));
  });

  it("extends a minimal PATH with the standard bin directories", () => {
    const env = buildEnv({ PATH: "/usr/bin" });
    const entries = (env.PATH ?? "").split(path.delimiter);
    expect(entries).toContain(path.join(os.homedir(), ".local/bin"));
    expect(entries).toContain("/opt/homebrew/bin");
    expect(entries).toContain("/usr/local/bin");
    expect(entries).toContain("/usr/bin");
    expect(entries.some((entry) => entry.startsWith("~"))).toBe(false);
  });

  it("builds a PATH even when none is set", () => {
    const env = buildEnv({});
    expect(env.PATH).toContain(path.join(os.homedir(), ".local/bin"));
  });
});

describe("inherited PATH", () => {
  it("expands a tilde in inherited entries and resolves them", () => {
    const env = buildEnv({ PATH: ["~/custom/bin", "/usr/bin", "/usr/bin"].join(path.delimiter) });
    const entries = (env.PATH ?? "").split(path.delimiter);
    expect(entries).toContain(path.join(os.homedir(), "custom/bin"));
    expect(entries.some((entry) => entry.startsWith("~"))).toBe(false);
    expect(entries.filter((entry) => entry === "/usr/bin")).toHaveLength(1);
  });
});

describe("createRunner", () => {
  const originalHome = process.env.HOME;
  const created: string[] = [];

  afterEach(() => {
    process.env.HOME = originalHome;
    for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it("finds orca in the home .local/bin with a minimal env", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "galaxy-home-"));
    created.push(home);
    fs.mkdirSync(path.join(home, ".local/bin"), { recursive: true });
    const script = path.join(home, ".local/bin/orca");
    fs.writeFileSync(script, '#!/bin/sh\necho "fake-orca $@"\n');
    fs.chmodSync(script, 0o755);
    process.env.HOME = home;
    const run = createRunner("orca", { PATH: "/usr/bin:/bin" });
    expect((await run(["bot", "list"])).trim()).toBe("fake-orca bot list");
  });

  it("kills the process when the signal aborts", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "galaxy-home-"));
    created.push(home);
    const script = path.join(home, "orca");
    fs.writeFileSync(script, "#!/bin/sh\nsleep 30\n");
    fs.chmodSync(script, 0o755);
    const controller = new AbortController();
    const run = createRunner(script, { PATH: "/usr/bin:/bin" });
    const pending = run([], controller.signal);
    setTimeout(() => controller.abort(), 50);
    const started = Date.now();
    await expect(pending).rejects.toBeDefined();
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
