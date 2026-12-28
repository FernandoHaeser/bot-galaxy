// @vitest-environment jsdom
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInterface } from "../src/scene/dom";
import { createOverlay } from "../src/scene/overlay";
import type { SceneBot } from "../src/scene/types";

let fontGate: Promise<void> = Promise.resolve();

const registerFontsMock = vi.fn(async (doc: Document) => {
  void doc;
  await fontGate;
});

vi.mock("../src/view/fonts", () => ({
  registerFonts: (doc: Document) => registerFontsMock(doc),
  unregisterFonts: () => undefined,
}));

vi.mock("../src/view/assets", () => ({
  createAssets: () => ({}),
  disposeAssets: () => undefined,
}));

vi.mock("../src/data/loadGalaxy", () => ({
  createGalaxyLoader: () => ({ load: async () => null, cancel: () => undefined }),
}));

const sceneLog: Array<{ win: Window; id: number; disposed: boolean }> = [];

vi.mock("../src/scene/GalaxyScene", () => ({
  createGalaxyScene: (options: { elements: { root: HTMLElement } }) => {
    const win = options.elements.root.ownerDocument.defaultView as Window;
    const entry = { win, id: win.setInterval(() => undefined, 1000), disposed: false };
    sceneLog.push(entry);
    return {
      setVisible: () => undefined,
      applySettings: () => undefined,
      setData: () => undefined,
      dispose: () => {
        entry.disposed = true;
        win.clearInterval(entry.id);
      },
    };
  },
}));

const REFRESH_INTERVAL_MS = 15000;

const settings = {
  orcaPath: "",
  botsDir: "~/.orca/bots",
  colors: {},
  pollSeconds: 30,
  showIntro: false,
  layout: "brain" as const,
  labels: "minimal" as const,
  quality: "auto" as const,
};

interface Shell {
  doc: Document;
  win: Window;
}

function shell(doc: Document): Shell {
  const win = doc.defaultView as Window;
  doc.hasFocus = () => true;
  return { doc, win };
}

function elementIn(target: Shell): HTMLElement {
  const element = target.doc.createElement("div") as unknown as HTMLElement & Record<string, unknown>;
  element.win = target.win;
  element.isShown = () => true;
  element.empty = () => element.replaceChildren();
  element.addClass = () => undefined;
  element.removeClass = () => undefined;
  element.createDiv = (): HTMLDivElement => {
    const child = target.doc.createElement("div") as unknown as HTMLElement & Record<string, unknown>;
    child.onWindowMigrated = (callback: (win: Window) => void) => {
      migrate = callback;
      return () => undefined;
    };
    element.appendChild(child);
    return child as unknown as HTMLDivElement;
  };
  target.doc.body.appendChild(element);
  return element as HTMLElement;
}

let migrate: (win: Window) => void = () => undefined;

const flush = async (): Promise<void> => {
  for (let index = 0; index < 20; index += 1) await new Promise((resolve) => setTimeout(resolve, 5));
};

beforeEach(() => {
  sceneLog.length = 0;
  fontGate = Promise.resolve();
  registerFontsMock.mockClear();
  vi.stubGlobal("IntersectionObserver", class {
    observe(): void {}
    disconnect(): void {}
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("window migration", () => {
  it("disposes the scene in the old window, registers fonts in the new document and rebuilds there", async () => {
    const { GalaxyView } = await import("../src/view/GalaxyView");
    const a = shell(document);
    const b = shell(new JSDOM("", { pretendToBeVisual: true }).window.document);
    const aSet = vi.spyOn(a.win, "setInterval");
    const aClear = vi.spyOn(a.win, "clearInterval");
    const bClear = vi.spyOn(b.win, "clearInterval");
    const aAdd = vi.spyOn(a.win, "addEventListener");
    const aRemove = vi.spyOn(a.win, "removeEventListener");

    const view = new GalaxyView({} as never, () => settings, () => undefined);
    view.contentEl = elementIn(a);
    view.containerEl = view.contentEl;
    await view.onOpen();
    await flush();
    expect(registerFontsMock).toHaveBeenLastCalledWith(a.doc);
    expect(sceneLog).toHaveLength(1);

    view.contentEl = elementIn(b);
    view.containerEl = view.contentEl;
    migrate(b.win);
    await flush();

    expect(registerFontsMock.mock.calls.map(([doc]) => doc)).toEqual([a.doc, b.doc]);
    expect(sceneLog).toHaveLength(2);
    expect(sceneLog[0].disposed).toBe(true);
    expect(sceneLog[1].win).toBe(b.win);
    expect(sceneLog[1].disposed).toBe(false);

    const sceneIntervalInA = sceneLog[0].id;
    expect(aSet.mock.results.map((result) => result.value as number)).toContain(sceneIntervalInA);
    expect(aClear.mock.calls.map(([id]) => id)).toContain(sceneIntervalInA);
    expect(bClear).not.toHaveBeenCalled();
    expect(aAdd.mock.calls.length).toBe(aRemove.mock.calls.length);

    await view.onClose();
    expect(sceneLog[1].disposed).toBe(true);
    expect(bClear).toHaveBeenCalledWith(sceneLog[1].id);
  });
});

describe("migration during a pending mount", () => {
  async function openPending() {
    const { GalaxyView } = await import("../src/view/GalaxyView");
    const a = shell(document);
    const b = shell(new JSDOM("", { pretendToBeVisual: true }).window.document);
    const view = new GalaxyView({} as never, () => settings, () => undefined);
    view.contentEl = elementIn(a);
    view.containerEl = view.contentEl;
    return { view, a, b };
  }

  it("while fonts load: ends mounted once in the final window with its fonts", async () => {
    let release: () => void = () => undefined;
    fontGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { view, a, b } = await openPending();
    const opening = view.onOpen();
    await Promise.resolve();
    view.contentEl = elementIn(b);
    view.containerEl = view.contentEl;
    migrate(b.win);
    release();
    await opening;
    await flush();
    expect(registerFontsMock.mock.calls.map(([doc]) => doc)).toEqual([a.doc, b.doc]);
    expect(sceneLog).toHaveLength(1);
    expect(sceneLog[0].win).toBe(b.win);
    expect(sceneLog[0].disposed).toBe(false);
    await view.onClose();
    expect(sceneLog[0].disposed).toBe(true);
  });

  it("while waiting for the first frame: cancels that frame and mounts once in the new window", async () => {
    const { view, a, b } = await openPending();
    const aCancel = vi.spyOn(a.win, "cancelAnimationFrame");
    const opening = view.onOpen();
    for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
    expect(sceneLog).toHaveLength(0);
    view.contentEl = elementIn(b);
    view.containerEl = view.contentEl;
    migrate(b.win);
    await opening;
    await flush();
    expect(aCancel).toHaveBeenCalledTimes(1);
    expect(registerFontsMock.mock.calls.map(([doc]) => doc)).toEqual([a.doc, b.doc]);
    expect(sceneLog).toHaveLength(1);
    expect(sceneLog[0].win).toBe(b.win);
    await view.onClose();
  });

  it("onClose while mounting mounts nothing", async () => {
    let release: () => void = () => undefined;
    fontGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { view } = await openPending();
    const opening = view.onOpen();
    await Promise.resolve();
    await view.onClose();
    release();
    await opening;
    await flush();
    expect(sceneLog).toHaveLength(0);
  });

  it("onClose while waiting for the first frame mounts nothing and cancels the frame", async () => {
    const { view, a } = await openPending();
    const aCancel = vi.spyOn(a.win, "cancelAnimationFrame");
    const opening = view.onOpen();
    for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
    await view.onClose();
    await opening;
    await flush();
    expect(aCancel).toHaveBeenCalledTimes(1);
    expect(sceneLog).toHaveLength(0);
  });
});

describe("overlay timers", () => {
  it("clears every timer on the window that created it, even after the root moved", () => {
    const a = shell(document);
    const b = shell(new JSDOM("", { pretendToBeVisual: true }).window.document);
    const aSet = vi.spyOn(a.win, "setInterval");
    const aClear = vi.spyOn(a.win, "clearInterval");
    const bClear = vi.spyOn(b.win, "clearInterval");
    const bClearTimeout = vi.spyOn(b.win, "clearTimeout");
    const host = a.doc.createElement("div");
    a.doc.body.appendChild(host);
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
    const created = aSet.mock.calls.flatMap((call, index) => (call[1] === REFRESH_INTERVAL_MS ? [aSet.mock.results[index].value as number] : []));
    expect(created.length).toBeGreaterThan(0);
    b.doc.body.appendChild(host);
    overlay.dispose();
    expect(aClear.mock.calls.map(([id]) => id)).toEqual(expect.arrayContaining(created));
    expect(bClear).not.toHaveBeenCalled();
    expect(bClearTimeout).not.toHaveBeenCalled();
  });
});
