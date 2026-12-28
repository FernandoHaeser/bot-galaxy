// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderCard, formatElapsed, statusLabel } from "../src/scene/card";
import { createInterface } from "../src/scene/dom";
import type { SceneBot, SceneNode } from "../src/scene/types";

const MALICIOUS = "<img src=x onerror=alert(1)>";
const NOW = Date.UTC(2026, 11, 28, 12);

const bots: SceneBot[] = [{ name: "Alpha", role: "role", color: "#ffc15e" }];

function node(overrides: Partial<SceneNode> = {}): SceneNode {
  return {
    kind: "item",
    bot: 0,
    title: "Plain title",
    status: "done",
    stateLabel: "concluído",
    detail: "criterion",
    ageDays: 3,
    createdAt: new Date(Date.UTC(2026, 11, 25)),
    position: [0, 0, 0],
    galaxy: [0, 0, 0],
    galaxyRadius: 0,
    system: [0, 0, 0, 0],
    moon: false,
    brightness: 1,
    previous: -1,
    target: -1,
    birth: 0,
    originFrom: -1,
    spriteKind: 0,
    ...overrides,
  };
}

function render(nodes: SceneNode[], index = 0): HTMLElement {
  const host = document.createElement("div");
  const elements = createInterface(host);
  renderCard(elements, nodes, bots, index, NOW);
  return elements.card;
}

describe("renderCard", () => {
  it("renders text only, with the same element structure as a benign title", () => {
    const benign = render([node()]);
    const hostile = render([node({ title: MALICIOUS, detail: MALICIOUS, url: `https://example.test/${MALICIOUS}`, stateLabel: MALICIOUS })]);
    expect(hostile.querySelectorAll("*").length).toBeGreaterThanOrEqual(benign.querySelectorAll("*").length - 1);
    expect(hostile.querySelector("img")).toBeNull();
    expect(hostile.innerHTML).not.toContain("<img");
    expect(hostile.textContent).toContain(MALICIOUS);
  });

  it("shows the linked item for a worker", () => {
    const nodes = [node({ title: "Target item", status: "in-progress", stateLabel: "em andamento" }), node({ kind: "worker", status: "running", title: "Worker", target: 0 })];
    const card = render(nodes, 1);
    expect(card.textContent).toContain("Trabalhando em: Target item");
    expect(card.hidden).toBe(false);
  });

  it("links an item to the previous one", () => {
    const nodes = [node({ title: "Older" }), node({ title: "Newer", previous: 0 })];
    expect(render(nodes, 1).textContent).toContain("Ligado a: Older");
    expect(render(nodes, 0).textContent).toContain("Primeiro item deste bot");
  });
});

describe("formatElapsed", () => {
  it("uses minutes, hours and days", () => {
    expect(formatElapsed(30_000)).toBe("1 min");
    expect(formatElapsed(14 * 60_000)).toBe("14 min");
    expect(formatElapsed(3 * 3_600_000)).toBe("3 h");
    expect(formatElapsed(5 * 86_400_000)).toBe("5 d");
  });
});

describe("statusLabel", () => {
  it("labels workers as running and items by their state", () => {
    expect(statusLabel(node({ kind: "worker", status: "running" }))).toBe("worker rodando");
    expect(statusLabel(node({ stateLabel: "aguardando" }))).toBe("aguardando");
  });
});
