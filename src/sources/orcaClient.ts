import { spawn } from "child_process";
import * as path from "path";
import type { BotInfo } from "../model/types";
import { expandHome } from "./paths";

export type Runner = (args: string[], signal?: AbortSignal) => Promise<string>;

export interface OrcaItem {
  number: number;
  title: string;
  doneMeans: string;
  status: string;
  createdAt: number;
  closedAt: number | null;
  url?: string;
}

export interface OrcaWork {
  id: string;
  title: string;
  state: string;
  startedAt: number;
  pr?: { number: number; url: string; state: string };
}

export class OrcaUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrcaUnavailableError";
  }
}

const EXTRA_PATH_ENTRIES = ["~/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"];
const MAX_PAGES = 100;
const COMMAND_TIMEOUT_MS = 15_000;
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;
const KILL_GRACE_MS = 2000;

export function resolveOrcaPath(setting: string, env: NodeJS.ProcessEnv): string {
  const configured = setting.trim();
  if (configured) return expandHome(configured);
  const fromEnv = env.ORCA_CLI_COMMAND?.trim();
  if (fromEnv) return expandHome(fromEnv);
  return "orca";
}

export function buildEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const inherited = (base.PATH ?? "").split(path.delimiter).filter(Boolean);
  const merged: string[] = [];
  for (const entry of [...inherited, ...EXTRA_PATH_ENTRIES]) {
    const resolved = path.resolve(expandHome(entry));
    if (!merged.includes(resolved)) merged.push(resolved);
  }
  return { ...base, PATH: merged.join(path.delimiter) };
}

export function createRunner(orcaPath: string, baseEnv: NodeJS.ProcessEnv = process.env): Runner {
  const env = buildEnv(baseEnv);
  return (args, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error("aborted"));
        return;
      }
      const child = spawn(orcaPath, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      const chunks: Buffer[] = [];
      let size = 0;
      let failure: Error | null = null;
      let settled = false;
      let killTimer: number | undefined;

      const cleanup = (): void => {
        window.clearTimeout(timeoutTimer);
        if (killTimer) window.clearTimeout(killTimer);
        signal?.removeEventListener("abort", onAbort);
      };
      const settle = (action: () => void): void => {
        if (settled) return;
        settled = true;
        cleanup();
        action();
      };
      const terminate = (reason: Error): void => {
        if (failure) return;
        failure = reason;
        child.kill("SIGTERM");
        killTimer = window.setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);
      };
      const onAbort = (): void => terminate(new Error("aborted"));
      const timeoutTimer = window.setTimeout(() => terminate(new Error("orca timed out")), COMMAND_TIMEOUT_MS);

      signal?.addEventListener("abort", onAbort, { once: true });
      child.stdout.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_OUTPUT_BYTES) terminate(new Error("orca output too large"));
        else chunks.push(chunk);
      });
      child.stderr.resume();
      child.on("error", (error) => settle(() => reject(error)));
      child.on("exit", () => {
        if (!failure) return;
        const reason = failure;
        child.stdout.destroy();
        child.stderr.destroy();
        settle(() => reject(reason));
      });
      child.on("close", (code) =>
        settle(() => {
          if (failure) reject(failure);
          else if (code === 0) resolve(Buffer.concat(chunks).toString("utf8"));
          else reject(new Error(`orca exited with code ${code}`));
        }),
      );
    });
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function callJson(run: Runner, args: string[]): Promise<JsonRecord> {
  let stdout: string;
  try {
    stdout = await run(args);
  } catch (error) {
    throw new OrcaUnavailableError(error instanceof Error ? error.message : "orca failed");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new OrcaUnavailableError("orca did not return JSON");
  }
  if (!isRecord(parsed) || parsed.ok !== true || !isRecord(parsed.result)) {
    throw new OrcaUnavailableError("orca returned an error envelope");
  }
  return parsed.result;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function isHttps(value: unknown): value is string {
  return typeof value === "string" && /^https:\/\/\S+$/.test(value);
}

function linkUrl(link: unknown): string | undefined {
  if (isHttps(link)) return link;
  if (!isRecord(link)) return undefined;
  if (isHttps(link.url)) return link.url;
  if (isRecord(link.pr) && isHttps(link.pr.url)) return link.pr.url;
  if (isHttps(link.ref)) return link.ref;
  return undefined;
}

function firstUrl(links: unknown): string | undefined {
  if (!Array.isArray(links)) return undefined;
  for (const link of links) {
    const url = linkUrl(link);
    if (url) return url;
  }
  return undefined;
}

export async function fetchBots(run: Runner): Promise<BotInfo[]> {
  const result = await callJson(run, ["bot", "list", "--json"]);
  if (!Array.isArray(result.bots)) throw new OrcaUnavailableError("bot list has no bots");
  const bots: BotInfo[] = [];
  for (const entry of result.bots) {
    if (!isRecord(entry) || typeof entry.name !== "string" || !entry.name) continue;
    bots.push({ name: entry.name, purpose: asString(entry.specialty).replace(/\s+/g, " ").trim() });
  }
  return bots;
}

function toItem(raw: unknown): OrcaItem | null {
  if (!isRecord(raw) || typeof raw.number !== "number") return null;
  return {
    number: raw.number,
    title: asString(raw.title),
    doneMeans: asString(raw.doneMeans),
    status: asString(raw.status),
    createdAt: asNumber(raw.createdAt),
    closedAt: typeof raw.closedAt === "number" ? raw.closedAt : null,
    url: firstUrl(raw.links),
  };
}

export async function fetchItems(run: Runner, bot: string): Promise<OrcaItem[]> {
  const baseArgs = ["bot", "item", "list", "--bot", bot, "--all", "--json"];
  const byNumber = new Map<number, OrcaItem>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const args = cursor ? [...baseArgs, "--cursor", cursor] : baseArgs;
    const result = await callJson(run, args);
    if (!Array.isArray(result.items)) throw new OrcaUnavailableError("item list has no items");
    for (const raw of result.items) {
      const item = toItem(raw);
      if (item && !byNumber.has(item.number)) byNumber.set(item.number, item);
    }
    const next = result.nextCursor;
    if (typeof next !== "string" || !next || seenCursors.has(next)) break;
    seenCursors.add(next);
    cursor = next;
  }
  return [...byNumber.values()];
}

function toWork(raw: unknown): OrcaWork | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  const work: OrcaWork = {
    id: raw.id,
    title: asString(raw.title),
    state: asString(raw.state),
    startedAt: asNumber(raw.startedAt),
  };
  if (isRecord(raw.pr) && isHttps(raw.pr.url)) {
    work.pr = { number: asNumber(raw.pr.number), url: raw.pr.url, state: asString(raw.pr.state) };
  }
  return work;
}

export async function fetchWork(run: Runner, bot: string): Promise<OrcaWork[]> {
  const result = await callJson(run, ["bot", "work", "list", "--bot", bot, "--json"]);
  if (!Array.isArray(result.items)) throw new OrcaUnavailableError("work list has no items");
  const work: OrcaWork[] = [];
  for (const raw of result.items) {
    const parsed = toWork(raw);
    if (parsed) work.push(parsed);
  }
  return work;
}
