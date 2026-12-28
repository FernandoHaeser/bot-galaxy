import "../tests/support/obsidianShim";
import { loadGalaxy } from "../src/data/loadGalaxy";
import { buildSceneInput } from "../src/model/sceneInput";
import { createInterface, type InterfaceElements } from "../src/scene/dom";
import { createGalaxyScene, type GalaxyScene, type SceneAssets, type SceneSettings } from "../src/scene/GalaxyScene";
import { createAssets, disposeAssets } from "../src/view/assets";
import { registerFonts } from "../src/view/fonts";
import { createFixtureRunner, type DemoFixture } from "../tests/support/fixtureRunner";
import bots from "../tests/fixtures/demo/bots.json";
import itemsDispatcher from "../tests/fixtures/demo/items-Dispatcher.json";
import itemsLeader from "../tests/fixtures/demo/items-Leader.json";
import itemsBuilder from "../tests/fixtures/demo/items-Builder.json";
import itemsReviewer from "../tests/fixtures/demo/items-Reviewer.json";
import itemsTutor from "../tests/fixtures/demo/items-Tutor.json";
import itemsRunner from "../tests/fixtures/demo/items-Runner.json";
import itemsScout from "../tests/fixtures/demo/items-Scout.json";
import workDispatcher from "../tests/fixtures/demo/work-Dispatcher.json";
import workLeader from "../tests/fixtures/demo/work-Leader.json";
import workBuilder from "../tests/fixtures/demo/work-Builder.json";
import workReviewer from "../tests/fixtures/demo/work-Reviewer.json";
import workTutor from "../tests/fixtures/demo/work-Tutor.json";
import workRunner from "../tests/fixtures/demo/work-Runner.json";
import workScout from "../tests/fixtures/demo/work-Scout.json";

const fixture: DemoFixture = {
  bots,
  items: { Dispatcher: itemsDispatcher, Leader: itemsLeader, Builder: itemsBuilder, Reviewer: itemsReviewer, Tutor: itemsTutor, Runner: itemsRunner, Scout: itemsScout },
  work: { Dispatcher: workDispatcher, Leader: workLeader, Builder: workBuilder, Reviewer: workReviewer, Tutor: workTutor, Runner: workRunner, Scout: workScout },
};

interface OpenOptions {
  width?: number;
  height?: number;
  settings?: Partial<SceneSettings>;
  still?: boolean;
  extraActiveBots?: number;
}

interface Session {
  pane: HTMLElement;
  elements: InterfaceElements;
  assets: SceneAssets;
  scene: GalaxyScene;
}

let session: Session | null = null;

async function open(options: OpenOptions = {}): Promise<void> {
  if (session) throw new Error("already open");
  await registerFonts(document);
  const pane = document.createElement("div");
  pane.className = "pane view-content bot-galaxy-view";
  pane.style.width = `${options.width ?? window.innerWidth}px`;
  pane.style.height = `${options.height ?? window.innerHeight}px`;
  document.getElementById("host")?.appendChild(pane);
  const root = pane.appendChild(document.createElement("div"));
  const elements = createInterface(root);
  const assets = createAssets();
  const settings: SceneSettings = { layout: "brain", labels: "minimal", quality: "auto", showIntro: false, ...options.settings };
  const scene = createGalaxyScene({ elements, assets, settings, onSettingsChange: () => undefined, still: options.still });
  session = { pane, elements, assets, scene };
  const data = await loadGalaxy({
    run: createFixtureRunner(fixture),
    botsDir: "/bots",
    listFolders: async () => [],
    readFiles: async () => ({ journal: [], memory: [] }),
  });
  const extra = options.extraActiveBots ?? 0;
  if (extra > 0) {
    const now = Date.now();
    for (let index = 0; index < extra; index += 1) {
      const name = `Extra ${index + 1}`;
      data.bots.push({ name, purpose: `Synthetic active bot ${index + 1}` });
      data.points.push({
        id: `${name}:work:w`,
        bot: name,
        kind: "worker",
        status: "live",
        title: `Synthetic working task ${index + 1}`,
        rawStatus: "working",
        detail: "Worker working",
        date: now - 600_000,
        createdAt: now - 600_000,
      });
    }
  }
  scene.setData(buildSceneInput(data, {}, Date.now()));
  scene.setVisible(true);
}

function close(): unknown {
  if (!session) return null;
  session.scene.dispose();
  disposeAssets(session.assets);
  const after = session.scene.stats();
  session.pane.remove();
  session = null;
  return { memory: after.memory, running: after.running, canvases: document.querySelectorAll("canvas").length };
}

function current(): Session {
  if (!session) throw new Error("not open");
  return session;
}

(window as unknown as Record<string, unknown>).harness = {
  open,
  close,
  isOpen: () => session !== null,
  scene: () => current().scene,
  stats: () => current().scene.stats(),
  setVisible: (visible: boolean) => current().scene.setVisible(visible),
  resizePane: (width: number, height: number) => {
    current().pane.style.width = `${width}px`;
    current().pane.style.height = `${height}px`;
  },
  heap: () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0,
};
