// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInterface } from "../src/scene/dom";
import { createIntro } from "../src/scene/intro";
import { createOverlay } from "../src/scene/overlay";
import type { SceneBot } from "../src/scene/types";
import { trackTimers } from "./support/timerTracker";

afterEach(() => vi.restoreAllMocks());

const settle = (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 30));

describe("intro dispose", () => {
  it("leaves no pending timer and never finishes layout after dispose", async () => {
    const context = new Proxy({}, { get: (_target, key) => (typeof key === "string" ? () => undefined : undefined), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const tracker = trackTimers(window);
    const canvas = document.createElement("canvas");
    const keyTarget = document.createElement("div");
    document.body.append(canvas, keyTarget);
    const onIgnite = vi.fn();
    const onFinish = vi.fn();
    const intro = createIntro({ canvas, reducedMotion: false, onIgnite, onFinish, getSize: () => ({ width: 800, height: 600 }), keyTarget });
    const started = intro.start();
    await Promise.resolve();
    expect(tracker.pending()).toBeGreaterThan(0);
    intro.dispose();
    expect(tracker.pending()).toBe(0);
    await started;
    await settle();
    expect(tracker.pending()).toBe(0);
    expect(intro.active).toBe(false);
    expect(onIgnite).not.toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();
  });
});

describe("overlay dispose", () => {
  it("cancels the measurement frame and the refresh timer", async () => {
    const tracker = trackTimers(window);
    const host = document.createElement("div");
    document.body.append(host);
    const elements = createInterface(host);
    const bots: SceneBot[] = [{ name: "Alpha", role: "role", color: "#ffc15e" }];
    const overlay = createOverlay({
      elements,
      bots,
      nodes: [],
      counts: [0],
      overflow: [],
      omittedBots: 0,
      handlers: { onFocus: () => undefined, onFlyToNode: () => undefined, onFlyToBot: () => undefined, onCloseCard: () => undefined },
    });
    expect(tracker.pending()).toBeGreaterThan(0);
    overlay.dispose();
    expect(tracker.pending()).toBe(0);
    await settle();
    expect(tracker.pending()).toBe(0);
  });
});
