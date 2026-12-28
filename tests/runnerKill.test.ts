import { afterEach, describe, expect, it } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createGalaxyLoader } from "../src/data/loadGalaxy";
import { createRunner } from "../src/sources/orcaClient";

const BOTS = JSON.stringify({
  ok: true,
  result: { bots: Array.from({ length: 6 }, (_, i) => ({ name: `Bot${i}`, specialty: "x" })) },
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe("process slots with a child that ignores SIGTERM", () => {
  const dirs: string[] = [];
  const seen = new Set<number>();

  afterEach(() => {
    for (const pid of seen) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        continue;
      }
    }
    seen.clear();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  function readPids(dir: string): number[] {
    return fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".pid"))
      .map((name) => Number(name.replace(".pid", "")));
  }

  it("holds the slot until the child exits and kills the stuck child within 3 seconds", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "galaxy-kill-"));
    dirs.push(dir);
    const pidDir = path.join(dir, "pids");
    fs.mkdirSync(pidDir);
    const script = path.join(dir, "orca");
    fs.writeFileSync(
      script,
      `#!/bin/sh
if [ "$2" = "list" ]; then
  echo '${BOTS}'
  exit 0
fi
echo $$ > "$PIDDIR/$$.pid"
trap '' TERM
while true; do sleep 0.2; done
`,
    );
    fs.chmodSync(script, 0o755);
    const run = createRunner(script, { PATH: "/usr/bin:/bin", PIDDIR: pidDir });
    const loader = createGalaxyLoader({
      run,
      botsDir: dir,
      listFolders: async () => [],
      readFiles: async () => ({ journal: [], memory: [] }),
      deadlineMs: 30_000,
    });

    void loader.load();
    const waitStart = Date.now();
    while (readPids(pidDir).length < 3 && Date.now() - waitStart < 4000) await sleep(20);
    const firstWave = readPids(pidDir);
    expect(firstWave).toHaveLength(3);
    firstWave.forEach((pid) => seen.add(pid));

    const cancelledAt = Date.now();
    loader.cancel();
    void loader.load();

    let maxAlive = 0;
    let stuckGoneAt = 0;
    while (Date.now() - cancelledAt < 3500) {
      const pids = readPids(pidDir);
      pids.forEach((pid) => seen.add(pid));
      const liveNow = pids.filter(alive).length;
      maxAlive = Math.max(maxAlive, liveNow);
      if (!stuckGoneAt && firstWave.every((pid) => !alive(pid))) stuckGoneAt = Date.now();
      await sleep(25);
    }
    loader.cancel();

    expect(maxAlive).toBeLessThanOrEqual(3);
    expect(stuckGoneAt).toBeGreaterThan(0);
    expect(stuckGoneAt - cancelledAt).toBeLessThan(3000);

    const drainStart = Date.now();
    while (readPids(pidDir).some(alive) && Date.now() - drainStart < 3500) await sleep(50);
    expect(readPids(pidDir).filter(alive)).toEqual([]);
  }, 20_000);
});
