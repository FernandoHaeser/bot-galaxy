import type { Runner } from "../../src/sources/orcaClient";

export interface DemoFixture {
  bots: unknown;
  items: Record<string, unknown>;
  work: Record<string, unknown>;
}

export function createFixtureRunner(fixture: DemoFixture): Runner {
  return async (args) => {
    if (args[1] === "list") return JSON.stringify(fixture.bots);
    const bot = args[args.indexOf("--bot") + 1];
    const source = args[1] === "item" ? fixture.items : fixture.work;
    const payload = source[bot];
    if (payload === undefined) throw new Error(`no fixture for ${args.join(" ")}`);
    return JSON.stringify(payload);
  };
}
