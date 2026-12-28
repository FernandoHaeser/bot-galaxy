import { buildBotPoints } from "../model/buildGalaxy";
import type { BotInfo, GalaxyPoint, JournalEntry, MemoryFact } from "../model/types";
import {
  fetchBots,
  fetchItems,
  fetchWork,
  OrcaUnavailableError,
  type OrcaItem,
  type OrcaWork,
  type Runner,
} from "../sources/orcaClient";

const DEFAULT_DEADLINE_MS = 45_000;
const DEFAULT_CONCURRENCY = 3;

export interface LoadDeps {
  run: Runner;
  botsDir: string;
  readFiles: (botsDir: string, folder: string) => Promise<{ journal: JournalEntry[]; memory: MemoryFact[] }>;
  listFolders: (botsDir: string) => Promise<string[]>;
  readMeta?: (botsDir: string, folder: string) => Promise<{ name: string } | null>;
  deadlineMs?: number;
  concurrency?: number;
}

export interface GalaxyData {
  bots: BotInfo[];
  points: GalaxyPoint[];
  liveAvailable: boolean;
}

interface BotEntry {
  name: string;
  purpose: string;
  folder?: string;
  fromCli: boolean;
}

interface LiveSlot {
  items: OrcaItem[] | null;
  work: OrcaWork[] | null;
}

export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const queue: Array<() => void> = [];
  const release = (): void => {
    active -= 1;
    const next = queue.shift();
    if (next) next();
  };
  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const start = (): void => {
        active += 1;
        task().then(resolve, reject).finally(release);
      };
      if (active < limit) start();
      else queue.push(start);
    });
}

type Local = { folder: string; name: string };
type Files = { journal: JournalEntry[]; memory: MemoryFact[] };
type Limiter = <T>(task: () => Promise<T>) => Promise<T>;

async function discoverLocals(deps: LoadDeps, state: LoadState, signal: AbortSignal): Promise<void> {
  let folders: string[];
  try {
    folders = await deps.listFolders(deps.botsDir);
  } catch {
    folders = [];
  }
  if (signal.aborted) return;
  state.locals = folders.map((folder) => ({ folder, name: folder }));
  await Promise.all(
    state.locals.map(async (local) => {
      if (signal.aborted) return;
      try {
        const meta = deps.readMeta ? await deps.readMeta(deps.botsDir, local.folder) : null;
        if (meta) local.name = meta.name;
      } catch {
        local.name = local.folder;
      }
      if (signal.aborted) return;
      try {
        state.filesByFolder.set(local.folder, await deps.readFiles(deps.botsDir, local.folder));
      } catch {
        state.filesByFolder.set(local.folder, { journal: [], memory: [] });
      }
    }),
  );
}

function mergeBots(cliBots: BotInfo[] | null, locals: Local[]): BotEntry[] {
  const entries = new Map<string, BotEntry>();
  const usedFolders = new Set<string>();
  for (const cli of cliBots ?? []) {
    const byName = locals.find((local) => local.name === cli.name && !usedFolders.has(local.folder));
    const bySlug = locals.find((local) => local.folder === slugify(cli.name) && !usedFolders.has(local.folder));
    const match = byName ?? bySlug;
    if (match) usedFolders.add(match.folder);
    entries.set(cli.name, { name: cli.name, purpose: cli.purpose, folder: match?.folder, fromCli: true });
  }
  for (const local of locals) {
    if (usedFolders.has(local.folder) || entries.has(local.name)) continue;
    entries.set(local.name, { name: local.name, purpose: "", folder: local.folder, fromCli: false });
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

interface LoadState {
  cliBots: BotInfo[] | null;
  slots: Map<string, LiveSlot>;
  anySuccess: boolean;
  locals: Local[] | null;
  filesByFolder: Map<string, Files>;
}

async function fetchLive(limited: Runner, state: LoadState): Promise<void> {
  try {
    state.cliBots = await fetchBots(limited);
  } catch {
    return;
  }
  const bots = state.cliBots;
  for (const bot of bots) state.slots.set(bot.name, { items: null, work: null });
  await Promise.all(
    bots.flatMap((bot) => {
      const slot = state.slots.get(bot.name) as LiveSlot;
      return [
        fetchItems(limited, bot.name).then(
          (items) => {
            slot.items = items;
            state.anySuccess = true;
          },
          () => undefined,
        ),
        fetchWork(limited, bot.name).then(
          (work) => {
            slot.work = work;
            state.anySuccess = true;
          },
          () => undefined,
        ),
      ];
    }),
  );
}

async function runLoad(deps: LoadDeps, limit: Limiter, controller: AbortController): Promise<GalaxyData> {
  const deadlineMs = deps.deadlineMs ?? DEFAULT_DEADLINE_MS;
  const signal = controller.signal;
  const limited: Runner = (args) =>
    limit(async () => {
      if (signal.aborted) throw new OrcaUnavailableError("load aborted");
      return deps.run(args, signal);
    });
  const state: LoadState = { cliBots: null, slots: new Map(), anySuccess: false, locals: null, filesByFolder: new Map() };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const stop = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, deadlineMs);
    onAbort = resolve;
    signal.addEventListener("abort", onAbort, { once: true });
  });
  const work = Promise.all([fetchLive(limited, state), discoverLocals(deps, state, signal)]);
  await Promise.race([work, stop]);
  if (timer) clearTimeout(timer);
  if (onAbort) signal.removeEventListener("abort", onAbort);
  controller.abort();

  const cliBots = state.cliBots;
  const entries = mergeBots(cliBots, state.locals ?? []);
  const liveAvailable = cliBots !== null && (cliBots.length === 0 || state.anySuccess);
  const points: GalaxyPoint[] = [];
  for (const entry of entries) {
    const files = (entry.folder !== undefined ? state.filesByFolder.get(entry.folder) : undefined) ?? { journal: [], memory: [] };
    const slot = state.slots.get(entry.name);
    points.push(...buildBotPoints(entry.name, slot?.items ?? null, slot?.work ?? null, files.journal, files.memory));
  }
  points.sort((a, b) => a.bot.localeCompare(b.bot) || a.date - b.date || a.id.localeCompare(b.id));

  return {
    bots: entries.map((entry) => ({ name: entry.name, purpose: entry.purpose })),
    points,
    liveAvailable,
  };
}

export function loadGalaxy(deps: LoadDeps): Promise<GalaxyData> {
  return runLoad(deps, createLimiter(deps.concurrency ?? DEFAULT_CONCURRENCY), new AbortController());
}

export interface GalaxyLoader {
  load(): Promise<GalaxyData | null>;
  cancel(): void;
  isBusy(): boolean;
}

export function createGalaxyLoader(deps: LoadDeps): GalaxyLoader {
  const limit = createLimiter(deps.concurrency ?? DEFAULT_CONCURRENCY);
  let generation = 0;
  let busy = false;
  let controller: AbortController | null = null;
  return {
    async load() {
      if (busy) return null;
      busy = true;
      generation += 1;
      const mine = generation;
      const own = new AbortController();
      controller = own;
      try {
        const data = await runLoad(deps, limit, own);
        return mine === generation ? data : null;
      } finally {
        if (mine === generation) {
          busy = false;
          controller = null;
        }
      }
    },
    cancel() {
      generation += 1;
      busy = false;
      controller?.abort();
      controller = null;
    },
    isBusy() {
      return busy;
    },
  };
}
