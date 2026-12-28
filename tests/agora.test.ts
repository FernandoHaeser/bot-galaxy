// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { createInterface } from "../src/scene/dom";
import { createOverlay } from "../src/scene/overlay";
import type { SceneBot, SceneOverflowBot } from "../src/scene/types";

const MALICIOUS = "<img src=x onerror=alert(1)>";
const bots: SceneBot[] = [{ name: "Drawn", role: "role", color: "#ffc15e" }];

function overflowBot(name: string, title: string): SceneOverflowBot {
  return { name, role: `${name} role`, color: "#4d8dff", entries: [{ kind: "worker", title, startedAt: Date.now() - 120_000, stateLabel: "worker" }] };
}

let disposers: Array<() => void> = [];

function mount(overflow: SceneOverflowBot[], omittedBots: number) {
  const host = document.createElement("div");
  const elements = createInterface(host);
  const overlay = createOverlay({
    elements,
    bots,
    nodes: [],
    counts: [0],
    overflow,
    omittedBots,
    handlers: { onFocus: () => undefined, onFlyToNode: () => undefined, onFlyToBot: () => undefined, onCloseCard: () => undefined },
  });
  disposers.push(() => overlay.dispose());
  return elements;
}

afterEach(() => {
  disposers.forEach((dispose) => dispose());
  disposers = [];
});

describe("Agora overflow", () => {
  it("lists every active bot that is not drawn, with a count line", () => {
    const elements = mount([overflowBot("Extra1", "First extra work"), overflowBot("Extra2", "Second extra work")], 0);
    const text = elements.agoraList.textContent ?? "";
    expect(text).toContain("+2 fora da cena");
    expect(text).toContain("Extra1");
    expect(text).toContain("Extra2");
    expect(text).toContain("First extra work");
    expect(text).toContain("Second extra work");
    expect(elements.agoraSummary.textContent).toBe("2 de 3 ativos");
  });

  it("counts inactive omitted bots in the total but not in the overflow line", () => {
    const elements = mount([overflowBot("Extra1", "Only extra")], 4);
    expect(elements.agoraList.textContent).toContain("+1 fora da cena");
    expect(elements.agoraSummary.textContent).toBe("1 de 6 ativos");
  });

  it("shows no overflow line when every active bot is drawn", () => {
    const elements = mount([], 3);
    expect(elements.agoraList.textContent ?? "").not.toContain("fora da cena");
  });

  it("renders overflow titles as text only", () => {
    const elements = mount([overflowBot(MALICIOUS, MALICIOUS)], 0);
    expect(elements.agoraList.querySelector("img")).toBeNull();
    expect(elements.agoraList.textContent).toContain(MALICIOUS);
  });
});
