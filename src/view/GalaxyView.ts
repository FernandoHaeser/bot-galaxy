import { ItemView, WorkspaceLeaf } from "obsidian";
import { createGalaxyLoader, type GalaxyData, type GalaxyLoader } from "../data/loadGalaxy";
import { buildSceneInput } from "../model/sceneInput";
import { bindHostEvents, hostOf, type HostBinding } from "../scene/host";
import { createInterface, type InterfaceElements } from "../scene/dom";
import { createGalaxyScene, type GalaxyScene, type SceneAssets, type SceneSettings } from "../scene/GalaxyScene";
import type { BotGalaxySettings } from "../settingsModel";
import { listBotFolders, readBotFiles, readBotMeta } from "../sources/botFiles";
import { createRunner, resolveOrcaPath } from "../sources/orcaClient";
import { resolveDir } from "../sources/paths";
import { isViewActive } from "./activity";
import { createAssets, disposeAssets } from "./assets";
import { registerFonts } from "./fonts";

export const VIEW_TYPE = "bot-galaxy-view";

const LIVE_UNAVAILABLE_MESSAGE = "orca indisponível: mostrando só o histórico dos arquivos";
const NO_BOTS_MESSAGE = "Nenhum bot encontrado. Confira o caminho do orca e a pasta de bots nas configurações do plugin.";
const WEBGL_MESSAGE = "WebGL indisponível nesta janela.";

export type ViewSettingsChange = Partial<Pick<BotGalaxySettings, "showIntro" | "layout" | "labels" | "quality">>;

function toSceneSettings(settings: BotGalaxySettings): SceneSettings {
  return { layout: settings.layout, labels: settings.labels, quality: settings.quality, showIntro: settings.showIntro };
}

function loaderSignature(settings: BotGalaxySettings): string {
  return `${settings.orcaPath}\n${settings.botsDir}\n${settings.pollSeconds}\n${JSON.stringify(settings.colors)}`;
}

export class GalaxyView extends ItemView {
  private scene: GalaxyScene | null = null;
  private assets: SceneAssets | null = null;
  private elements: InterfaceElements | null = null;
  private loader: GalaxyLoader | null = null;
  private intersection: IntersectionObserver | null = null;
  private hostBinding: HostBinding | null = null;
  private stopMigration: (() => void) | null = null;
  private mountGeneration = 0;
  private cancelMountFrame: (() => void) | null = null;
  private workspaceEventsBound = false;
  private pollTimer: number | null = null;
  private pollWindow: Window = window;
  private visible = false;
  private closed = true;
  private appliedSignature = "";
  private lastData: GalaxyData | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly getSettings: () => BotGalaxySettings,
    private readonly onViewSettingsChange: (change: ViewSettingsChange) => void,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Bot Galaxy";
  }

  getIcon(): string {
    return "orbit";
  }

  async onOpen(): Promise<void> {
    this.closed = false;
    await this.mount();
  }

  private async mount(): Promise<void> {
    const generation = ++this.mountGeneration;
    this.contentEl.empty();
    this.contentEl.addClass("bot-galaxy-view");
    const root = this.contentEl.createDiv();
    const elements = createInterface(root);
    this.elements = elements;
    elements.status.hidden = false;
    elements.status.textContent = "carregando…";
    this.stopMigration = root.onWindowMigrated(() => void this.handleWindowMigrated());

    try {
      await registerFonts(root.ownerDocument);
    } catch (error) {
      console.error("[bot-galaxy] could not load the bundled fonts", error);
    }
    if (this.closed || generation !== this.mountGeneration) return;
    await new Promise<void>((resolve) => {
      const win = hostOf(root).win;
      const handle = win.requestAnimationFrame(() => {
        this.cancelMountFrame = null;
        resolve();
      });
      this.cancelMountFrame = () => {
        win.cancelAnimationFrame(handle);
        this.cancelMountFrame = null;
        resolve();
      };
    });
    if (this.closed || generation !== this.mountGeneration) return;

    try {
      this.assets = createAssets();
      this.scene = createGalaxyScene({
        elements,
        assets: this.assets,
        settings: toSceneSettings(this.getSettings()),
        onSettingsChange: (change) => this.onViewSettingsChange(change),
      });
    } catch (error) {
      console.error("[bot-galaxy] could not create the scene", error);
      this.releaseScene();
      elements.status.hidden = true;
      elements.empty.hidden = false;
      elements.empty.textContent = WEBGL_MESSAGE;
      return;
    }
    elements.status.hidden = true;

    this.appliedSignature = loaderSignature(this.getSettings());
    this.rebuildLoader();
    this.hostBinding = bindHostEvents(root, () => this.evaluateVisibility());
    this.intersection = new IntersectionObserver(() => this.evaluateVisibility());
    this.intersection.observe(root);
    if (!this.workspaceEventsBound) {
      this.workspaceEventsBound = true;
      this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.evaluateVisibility()));
      this.registerEvent(this.app.workspace.on("layout-change", () => this.evaluateVisibility()));
    }
    this.evaluateVisibility();
  }

  private teardownMount(): void {
    this.cancelMountFrame?.();
    this.stopPolling();
    this.loader?.cancel();
    this.loader = null;
    this.intersection?.disconnect();
    this.intersection = null;
    this.hostBinding?.dispose();
    this.hostBinding = null;
    this.stopMigration?.();
    this.stopMigration = null;
    this.releaseScene();
    this.elements = null;
    this.visible = false;
  }

  async onClose(): Promise<void> {
    this.closed = true;
    this.mountGeneration += 1;
    this.teardownMount();
    this.lastData = null;
    this.contentEl.empty();
    this.contentEl.removeClass("bot-galaxy-view");
  }

  private releaseScene(): void {
    this.scene?.dispose();
    this.scene = null;
    if (this.assets) disposeAssets(this.assets);
    this.assets = null;
  }

  applySettings(): void {
    if (this.closed) return;
    const settings = this.getSettings();
    this.scene?.applySettings(toSceneSettings(settings));
    const signature = loaderSignature(settings);
    if (signature === this.appliedSignature) return;
    this.appliedSignature = signature;
    this.loader?.cancel();
    this.rebuildLoader();
    if (this.visible) {
      this.stopPolling();
      this.startPolling();
      void this.refresh();
    }
  }

  private rebuildLoader(): void {
    const settings = this.getSettings();
    const run = createRunner(resolveOrcaPath(settings.orcaPath, process.env));
    this.loader = createGalaxyLoader({
      run,
      botsDir: resolveDir(settings.botsDir),
      readFiles: readBotFiles,
      listFolders: listBotFolders,
      readMeta: readBotMeta,
    });
  }

  private async handleWindowMigrated(): Promise<void> {
    if (this.closed) return;
    this.teardownMount();
    await this.mount();
  }

  private evaluateVisibility(): void {
    if (this.closed || !this.scene) return;
    const { doc } = hostOf(this.containerEl);
    this.setVisible(isViewActive({ shown: this.containerEl.isShown(), documentHidden: doc.hidden, windowFocused: doc.hasFocus() }));
  }

  private setVisible(next: boolean): void {
    if (next === this.visible) return;
    this.visible = next;
    this.scene?.setVisible(next);
    if (next) {
      this.startPolling();
      void this.refresh();
    } else {
      this.stopPolling();
      this.loader?.cancel();
    }
  }

  private startPolling(): void {
    if (this.pollTimer !== null) return;
    const seconds = this.getSettings().pollSeconds;
    this.pollWindow = this.containerEl.win;
    this.pollTimer = this.pollWindow.setInterval(() => void this.refresh(), seconds * 1000);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) this.pollWindow.clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  private async refresh(): Promise<void> {
    if (this.closed || !this.visible || !this.loader) return;
    const data = await this.loader.load();
    if (data === null || this.closed) return;
    this.applyData(data);
  }

  private applyData(data: GalaxyData): void {
    const scene = this.scene;
    const elements = this.elements;
    if (!scene || !elements) return;
    this.lastData = data;
    const input = buildSceneInput(data, this.getSettings().colors, Date.now());
    elements.empty.hidden = input.bots.length > 0;
    elements.empty.textContent = input.bots.length > 0 ? "" : NO_BOTS_MESSAGE;
    elements.status.hidden = data.liveAvailable;
    elements.status.textContent = data.liveAvailable ? "" : LIVE_UNAVAILABLE_MESSAGE;
    scene.setData(input);
  }
}
