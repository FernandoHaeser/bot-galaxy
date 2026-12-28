import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type BotGalaxyPlugin from "./main";
import { defaultBotColor } from "./model/sceneInput";
import {
  MAX_POLL_SECONDS,
  MIN_POLL_SECONDS,
  type LabelsSetting,
  type LayoutSetting,
  type QualitySetting,
} from "./settingsModel";
import { listBotFolders, readBotMeta } from "./sources/botFiles";
import { createRunner, fetchBots, resolveOrcaPath } from "./sources/orcaClient";
import { resolveDir } from "./sources/paths";

export class BotGalaxySettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: BotGalaxyPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const settings = this.plugin.settings;

    const orcaSetting = new Setting(containerEl)
      .setName("Orca executable")
      .setDesc(`Resolved: ${resolveOrcaPath(settings.orcaPath, process.env)}`)
      .addText((text) =>
        text
          .setPlaceholder("orca")
          .setValue(settings.orcaPath)
          .onChange(async (value) => {
            settings.orcaPath = value.trim();
            orcaSetting.setDesc(`Resolved: ${resolveOrcaPath(settings.orcaPath, process.env)}`);
            await this.plugin.persist();
          }),
      )
      .addButton((button) =>
        button.setButtonText("Test connection").onClick(async () => {
          try {
            const run = createRunner(resolveOrcaPath(settings.orcaPath, process.env));
            const bots = await fetchBots(run);
            new Notice(`Orca reachable: ${bots.length} bots.`);
          } catch (error) {
            new Notice(`Orca unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
          }
        }),
      );

    const dirSetting = new Setting(containerEl)
      .setName("Bots folder")
      .setDesc(`Resolved: ${resolveDir(settings.botsDir)}`)
      .addText((text) =>
        text.setValue(settings.botsDir).onChange(async (value) => {
          settings.botsDir = value.trim() || "~/.orca/bots";
          dirSetting.setDesc(`Resolved: ${resolveDir(settings.botsDir)}`);
          await this.plugin.persist();
        }),
      );

    new Setting(containerEl)
      .setName("Refresh interval")
      .setDesc("Seconds between live updates while the view is visible.")
      .addSlider((slider) =>
        slider
          .setLimits(MIN_POLL_SECONDS, MAX_POLL_SECONDS, 5)
          .setValue(settings.pollSeconds)
          .setDynamicTooltip()
          .onChange(async (value) => {
            settings.pollSeconds = value;
            await this.plugin.persist();
          }),
      );

    new Setting(containerEl)
      .setName("Show intro")
      .setDesc("Play the hands animation before the first view of the galaxy.")
      .addToggle((toggle) =>
        toggle.setValue(settings.showIntro).onChange(async (value) => {
          settings.showIntro = value;
          await this.plugin.persist();
        }),
      );

    new Setting(containerEl)
      .setName("Default mode")
      .setDesc("Layout used when the view opens.")
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({ brain: "Cérebro", galaxy: "Galáxia", system: "Sistema" })
          .setValue(settings.layout)
          .onChange(async (value) => {
            settings.layout = value as LayoutSetting;
            await this.plugin.persist();
          }),
      );

    new Setting(containerEl)
      .setName("Labels")
      .setDesc("Minimal shows one highlight at a time; all shows every bot name and callout.")
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({ minimal: "Mínimo", all: "Todos" })
          .setValue(settings.labels)
          .onChange(async (value) => {
            settings.labels = value as LabelsSetting;
            await this.plugin.persist();
          }),
      );

    new Setting(containerEl)
      .setName("Quality")
      .setDesc("Auto measures the GPU frame time and lowers the level when it is above 11 ms.")
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({ auto: "Auto", high: "Alta", medium: "Média", low: "Baixa" })
          .setValue(settings.quality)
          .onChange(async (value) => {
            settings.quality = value as QualitySetting;
            await this.plugin.persist();
          }),
      );

    new Setting(containerEl).setName("Bot colors").setHeading();
    void this.renderColors(containerEl);
  }

  private async renderColors(containerEl: HTMLElement): Promise<void> {
    const settings = this.plugin.settings;
    const botsDir = resolveDir(settings.botsDir);
    const folders = await listBotFolders(botsDir);
    const names: string[] = [];
    for (const folder of folders) {
      const meta = await readBotMeta(botsDir, folder);
      names.push(meta?.name ?? folder);
    }
    names.sort((a, b) => a.localeCompare(b)).forEach((name, index) => {
      new Setting(containerEl)
        .setName(name)
        .addColorPicker((picker) =>
          picker.setValue(settings.colors[name] ?? defaultBotColor(index)).onChange(async (value) => {
            settings.colors[name] = value;
            await this.plugin.persist();
          }),
        )
        .addExtraButton((button) =>
          button.setIcon("rotate-ccw").setTooltip("Reset color").onClick(async () => {
            delete settings.colors[name];
            await this.plugin.persist();
            this.display();
          }),
        );
    });
  }
}
