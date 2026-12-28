import * as fs from "fs";
import * as path from "path";
import type { JournalEntry, MemoryFact } from "../model/types";

const DATE_PREFIX = /^-\s+(\d{4})-(\d{2})-(\d{2})(?=\s|$)/;
const ITEM_NUMBER = /#\s*(\d+)/;
const FROM_SUFFIX = /\s+·\s+from:.*$/;

function parseDate(match: RegExpMatchArray): number | null {
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const time = Date.UTC(year, month - 1, day);
  const check = new Date(time);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return time;
}

function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}

export function parseJournal(text: string): JournalEntry[] {
  const entries: JournalEntry[] = [];
  for (const line of splitLines(text)) {
    const match = line.match(DATE_PREFIX);
    if (!match) continue;
    const date = parseDate(match);
    if (date === null) continue;
    const parts = line.slice(match[0].length).split("|").map((part) => part.trim());
    if (parts.length < 4 || parts[0] !== "") continue;
    const itemMatch = parts[1].match(ITEM_NUMBER);
    const title = parts.slice(3).join(" | ").trim();
    if (!title) continue;
    entries.push({
      date,
      itemNumber: itemMatch ? Number(itemMatch[1]) : undefined,
      status: parts[2],
      title,
    });
  }
  return entries;
}

export function parseMemory(text: string): MemoryFact[] {
  const facts: MemoryFact[] = [];
  for (const line of splitLines(text)) {
    const match = line.match(DATE_PREFIX);
    if (!match) continue;
    const date = parseDate(match);
    if (date === null) continue;
    const body = line.slice(match[0].length).replace(FROM_SUFFIX, "").trim();
    if (!body) continue;
    facts.push({ date, text: body });
  }
  return facts;
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function safeRead(root: string, file: string): Promise<string | null> {
  try {
    const realRoot = await fs.promises.realpath(root);
    const realFile = await fs.promises.realpath(file);
    if (!isInside(realRoot, realFile)) return null;
    const stat = await fs.promises.stat(realFile);
    if (!stat.isFile()) return null;
    return await fs.promises.readFile(realFile, "utf8");
  } catch {
    return null;
  }
}

async function safeList(root: string, dir: string): Promise<string[]> {
  try {
    const realRoot = await fs.promises.realpath(root);
    const realDir = await fs.promises.realpath(dir);
    if (!isInside(realRoot, realDir)) return [];
    const names = await fs.promises.readdir(realDir);
    return names.filter((name) => name.endsWith(".md")).sort();
  } catch {
    return [];
  }
}

export async function readBotFiles(
  botsDir: string,
  folder: string,
): Promise<{ journal: JournalEntry[]; memory: MemoryFact[] }> {
  const botDir = path.resolve(botsDir, folder);
  if (!isInside(path.resolve(botsDir), botDir) || botDir === path.resolve(botsDir)) {
    return { journal: [], memory: [] };
  }
  const memoryText = await safeRead(botsDir, path.join(botDir, "MEMORY.md"));
  const journalDir = path.join(botDir, "memory", "journal");
  const journalFiles = await safeList(botsDir, journalDir);
  const journal: JournalEntry[] = [];
  for (const name of journalFiles) {
    const text = await safeRead(botsDir, path.join(journalDir, name));
    if (text !== null) journal.push(...parseJournal(text));
  }
  return { journal, memory: memoryText === null ? [] : parseMemory(memoryText) };
}

export async function listBotFolders(botsDir: string): Promise<string[]> {
  try {
    const entries = await fs.promises.readdir(botsDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => entry.name)
      .filter((name) => !name.startsWith("."))
      .sort();
  } catch {
    return [];
  }
}

export async function readBotMeta(botsDir: string, folder: string): Promise<{ name: string } | null> {
  const text = await safeRead(botsDir, path.join(botsDir, folder, "bot.json"));
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && typeof (parsed as { name?: unknown }).name === "string") {
      return { name: (parsed as { name: string }).name };
    }
    return null;
  } catch {
    return null;
  }
}
