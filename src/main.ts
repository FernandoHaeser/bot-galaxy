import { Plugin, WorkspaceLeaf } from "obsidian";
import { BotGalaxySettingTab } from "./settings";
import { normalizeSettings, type BotGalaxySettings } from "./settingsModel";
import { unregisterFonts } from "./view/assets";
import { GalaxyView, VIEW_TYPE, type ViewSettingsChange } from "./view/GalaxyView";

export default class BotGalaxyPlugin extends Plugin {
  settings: BotGalaxySettings = normalizeSettings(null);

  async onload(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
    this.registerView(VIEW_TYPE, (leaf) => new GalaxyView(leaf, () => this.settings, (change) => void this.persistFromView(change)));
    this.addRibbonIcon("orbit", "Open Bot Galaxy", () => void this.openView());
    this.addCommand({ id: "open-bot-galaxy", name: "Open Bot Galaxy", callback: () => void this.openView() });
    this.addCommand({
      id: "log-diagnostics",
      name: "Log diagnostics to the console",
      callback: () =>
        void this.withView((view) => {
          console.log("[bot-galaxy] diagnostics", view.diagnostics());
        }),
    });
    this.addSettingTab(new BotGalaxySettingTab(this.app, this));
  }

  onunload(): void {
    this.app.workspace.detachLeavesOfType(VIEW_TYPE);
    unregisterFonts();
  }

  private async persistFromView(change: ViewSettingsChange): Promise<void> {
    this.settings = normalizeSettings({ ...this.settings, ...change });
    await this.saveData(this.settings);
  }

  async persist(): Promise<void> {
    this.settings = normalizeSettings(this.settings);
    await this.saveData(this.settings);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof GalaxyView) view.applySettings();
    }
  }

  private async openView(): Promise<GalaxyView | null> {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf: WorkspaceLeaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
    return leaf.view instanceof GalaxyView ? leaf.view : null;
  }

  private async withView(action: (view: GalaxyView) => void | Promise<void>): Promise<void> {
    const view = await this.openView();
    if (view) await action(view);
  }
}
