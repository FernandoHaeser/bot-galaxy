import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  listBotFolders,
  parseJournal,
  parseMemory,
  readBotFiles,
  readBotMeta,
  safeRead,
} from "../src/sources/botFiles";
import { expandHome, resolveDir } from "../src/sources/paths";

describe("parseJournal", () => {
  it("parses a standard line", () => {
    expect(parseJournal("- 2026-12-14 | item #11 | done | Portfolio review")).toEqual([
      { date: Date.UTC(2026, 11, 14), itemNumber: 11, status: "done", title: "Portfolio review" },
    ]);
  });

  it("keeps extra pipes in the title", () => {
    const [entry] = parseJournal("- 2026-12-14 | item #3 | done | A | B");
    expect(entry.title).toBe("A | B");
  });

  it("skips lines without a leading date and headings", () => {
    const text = ["# Journal 2026-12", "", "plain text", "- no date | item #1 | done | x"].join("\n");
    expect(parseJournal(text)).toEqual([]);
  });

  it("handles CRLF input", () => {
    const text = "- 2026-12-14 | item #1 | done | One\r\n- 2026-12-15 | item #2 | open | Two\r\n";
    const entries = parseJournal(text);
    expect(entries.map((e) => e.title)).toEqual(["One", "Two"]);
  });

  it("handles accents and lines without an item number", () => {
    const [entry] = parseJournal("- 2026-12-14 | sem item | feito | Revisão do currículo");
    expect(entry.itemNumber).toBeUndefined();
    expect(entry.title).toBe("Revisão do currículo");
    expect(entry.status).toBe("feito");
  });

  it("skips invalid calendar dates and short lines", () => {
    expect(parseJournal("- 2026-13-45 | item #1 | done | x")).toEqual([]);
    expect(parseJournal("- 2026-12-14")).toEqual([]);
    expect(parseJournal("- 2026-12-14 | item #1")).toEqual([]);
  });
});

describe("parseMemory", () => {
  it("strips the from suffix", () => {
    expect(parseMemory("- 2026-12-21 Advisor retired. · from: another agent")).toEqual([
      { date: Date.UTC(2026, 11, 21), text: "Advisor retired." },
    ]);
  });

  it("skips headings and lines without a date, handles CRLF", () => {
    const text = "# Memory\r\n\r\n- 2026-12-01 Fact one\r\n- not a fact\r\n";
    expect(parseMemory(text)).toEqual([{ date: Date.UTC(2026, 11, 1), text: "Fact one" }]);
  });

  it("skips an empty fact", () => {
    expect(parseMemory("- 2026-12-01   ")).toEqual([]);
  });
});

describe("paths", () => {
  it("expands a leading tilde only", () => {
    expect(expandHome("~/.orca/bots")).toBe(path.join(os.homedir(), ".orca/bots"));
    expect(expandHome("/a/~/b")).toBe("/a/~/b");
    expect(expandHome("~")).toBe(os.homedir());
  });

  it("resolves the default bots dir under the home dir", () => {
    expect(resolveDir("~/.orca/bots")).toBe(path.resolve(os.homedir(), ".orca/bots"));
  });
});

describe("file reading", () => {
  let root: string;
  let outside: string;

  beforeEach(async () => {
    root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "galaxy-bots-"));
    outside = await fs.promises.mkdtemp(path.join(os.tmpdir(), "galaxy-outside-"));
  });

  afterEach(async () => {
    await fs.promises.rm(root, { recursive: true, force: true });
    await fs.promises.rm(outside, { recursive: true, force: true });
  });

  it("returns empty results when files are missing", async () => {
    await fs.promises.mkdir(path.join(root, "alpha"));
    expect(await readBotFiles(root, "alpha")).toEqual({ journal: [], memory: [] });
  });

  it("returns empty results for a folder that does not exist", async () => {
    expect(await readBotFiles(root, "ghost")).toEqual({ journal: [], memory: [] });
  });

  it("reads memory and journal files in name order", async () => {
    const journalDir = path.join(root, "alpha", "memory", "journal");
    await fs.promises.mkdir(journalDir, { recursive: true });
    await fs.promises.writeFile(path.join(journalDir, "2026-12.md"), "- 2026-12-02 | item #2 | done | Two\n");
    await fs.promises.writeFile(path.join(journalDir, "2026-11.md"), "- 2026-11-02 | item #1 | done | One\n");
    await fs.promises.writeFile(path.join(journalDir, "notes.txt"), "- 2026-12-09 | item #9 | done | Ignored\n");
    await fs.promises.writeFile(path.join(root, "alpha", "MEMORY.md"), "- 2026-12-05 Synthetic fact\n");
    const result = await readBotFiles(root, "alpha");
    expect(result.journal.map((e) => e.title)).toEqual(["One", "Two"]);
    expect(result.memory.map((m) => m.text)).toEqual(["Synthetic fact"]);
  });

  it("skips a symlink that points outside the bots dir", async () => {
    const botDir = path.join(root, "alpha");
    await fs.promises.mkdir(path.join(botDir, "memory", "journal"), { recursive: true });
    await fs.promises.writeFile(path.join(outside, "secret.md"), "- 2026-12-01 TOP-SECRET\n");
    await fs.promises.symlink(path.join(outside, "secret.md"), path.join(botDir, "MEMORY.md"));
    await fs.promises.symlink(
      path.join(outside, "secret.md"),
      path.join(botDir, "memory", "journal", "leak.md"),
    );
    const result = await readBotFiles(root, "alpha");
    expect(result).toEqual({ journal: [], memory: [] });
    expect(await safeRead(root, path.join(botDir, "MEMORY.md"))).toBeNull();
  });

  it("allows a symlink that stays inside the bots dir", async () => {
    const botDir = path.join(root, "alpha");
    await fs.promises.mkdir(botDir, { recursive: true });
    await fs.promises.writeFile(path.join(root, "shared.md"), "- 2026-12-01 Shared fact\n");
    await fs.promises.symlink(path.join(root, "shared.md"), path.join(botDir, "MEMORY.md"));
    expect((await readBotFiles(root, "alpha")).memory).toHaveLength(1);
  });

  it("rejects folder names that escape the root", async () => {
    await fs.promises.writeFile(path.join(outside, "MEMORY.md"), "- 2026-12-01 Leak\n");
    const relative = path.relative(root, outside);
    expect(await readBotFiles(root, relative)).toEqual({ journal: [], memory: [] });
  });

  it("lists only directories and sorts them", async () => {
    await fs.promises.mkdir(path.join(root, "b"));
    await fs.promises.mkdir(path.join(root, "a"));
    await fs.promises.writeFile(path.join(root, "file.txt"), "x");
    expect(await listBotFolders(root)).toEqual(["a", "b"]);
  });

  it("returns no folders when the root is missing", async () => {
    expect(await listBotFolders(path.join(root, "nope"))).toEqual([]);
  });

  it("reads only the name from bot.json", async () => {
    await fs.promises.mkdir(path.join(root, "operario"));
    await fs.promises.writeFile(
      path.join(root, "operario", "bot.json"),
      JSON.stringify({ name: "Operário", secret: "x" }),
    );
    expect(await readBotMeta(root, "operario")).toEqual({ name: "Operário" });
  });

  it("returns null for a missing or malformed bot.json", async () => {
    await fs.promises.mkdir(path.join(root, "x"));
    expect(await readBotMeta(root, "x")).toBeNull();
    await fs.promises.writeFile(path.join(root, "x", "bot.json"), "not json");
    expect(await readBotMeta(root, "x")).toBeNull();
  });
});
