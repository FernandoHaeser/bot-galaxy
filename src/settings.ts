import {
  App,
  Notice,
  PluginSettingTab,
  Setting,
  requireApiVersion,
  type SettingControl,
  type SettingDefinition,
  type SettingDefinitionItem,
} from "obsidian";
import type BotGalaxyPlugin from "./main";
import { defaultBotColor } from "./model/sceneInput";
import {
  MAX_POLL_SECONDS,
  MIN_POLL_SECONDS,
  type BotGalaxySettings,
} from "./settingsModel";
import { listBotFolders, readBotMeta } from "./sources/botFiles";
import { createRunner, fetchBots, resolveOrcaPath } from "./sources/orcaClient";
import { resolveDir } from "./sources/paths";

interface SettingRow {
  name: string;
  desc?: string;
  control?: SettingControl;
  render?: (setting: Setting) => void;
}

type ControlKey = "pollSeconds" | "showIntro" | "layout" | "labels" | "quality";

const CONTROL_KEYS: readonly string[] = ["pollSeconds", "showIntro", "layout", "labels", "quality"] satisfies ControlKey[];

export class BotGalaxySettingTab extends PluginSettingTab {
  private botNames: string[] = [];
  private refreshingBotNames = false;

  constructor(
    app: App,
    private readonly plugin: BotGalaxyPlugin,
  ) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    void this.refreshBotNames();
    const toDefinition = (row: SettingRow): SettingDefinition => {
      if (row.render) return { name: row.name, desc: row.desc, render: row.render };
      if (row.control) return { name: row.name, desc: row.desc, control: row.control };
      return { name: row.name, desc: row.desc };
    };
    return [
      ...this.settingRows().map(toDefinition),
      {
        type: "group",
        heading: "Bot colors",
        items: this.botNames.map((name, index) => toDefinition({ name, render: (setting) => this.renderBotColor(setting, name, index) })),
      },
    ];
  }

  private settingRows(): SettingRow[] {
    return [
      { name: "Orca executable", desc: "Path of the orca command line tool. Empty uses ORCA_CLI_COMMAND, then orca on the PATH.", render: (setting) => this.renderOrcaPath(setting) },
      { name: "Bots folder", desc: "Folder where the Orca bot history files are read from.", render: (setting) => this.renderBotsDir(setting) },
      {
        name: "Refresh interval",
        desc: "Seconds between live updates while the view is visible.",
        control: {
          type: "slider",
          key: "pollSeconds",
          min: MIN_POLL_SECONDS,
          max: MAX_POLL_SECONDS,
          step: 5,
          displayFormat: (value) => String(value),
        },
      },
      {
        name: "Show intro",
        desc: "Play the hands animation before the first view of the galaxy.",
        control: { type: "toggle", key: "showIntro" },
      },
      {
        name: "Default mode",
        desc: "Layout used when the view opens.",
        control: { type: "dropdown", key: "layout", options: { brain: "Cérebro", galaxy: "Galáxia", system: "Sistema" } },
      },
      {
        name: "Labels",
        desc: "Minimal shows one highlight at a time; all shows every bot name and callout.",
        control: { type: "dropdown", key: "labels", options: { minimal: "Mínimo", all: "Todos" } },
      },
      {
        name: "Quality",
        desc: "Auto measures the GPU frame time and lowers the level when it is above 11 ms.",
        control: { type: "dropdown", key: "quality", options: { auto: "Auto", high: "Alta", medium: "Média", low: "Baixa" } },
      },
    ];
  }

  getControlValue(key: string): unknown {
    if (!CONTROL_KEYS.includes(key)) return undefined;
    return (this.plugin.settings as unknown as Record<string, unknown>)[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    if (!CONTROL_KEYS.includes(key)) return;
    this.plugin.settings = { ...this.plugin.settings, [key]: value };
    await this.plugin.persist();
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    for (const row of this.settingRows()) {
      const setting = new Setting(containerEl).setName(row.name);
      if (row.desc) setting.setDesc(row.desc);
      if (row.render) row.render(setting);
      else if (row.control) this.addLegacyControl(setting, row.control);
    }
    new Setting(containerEl).setName("Bot colors").setHeading();
    void this.renderLegacyColors(containerEl);
  }

  private addLegacyControl(setting: Setting, control: SettingControl): void {
    const settings = this.plugin.settings as unknown as Record<string, unknown>;
    const save = async (value: unknown): Promise<void> => this.setControlValue(control.key, value);
    if (control.type === "slider") {
      setting.addSlider((slider) =>
        slider
          .setLimits(control.min, control.max, control.step)
          .setValue(Number(settings[control.key]))
          .onChange(save),
      );
    } else if (control.type === "toggle") {
      setting.addToggle((toggle) => toggle.setValue(settings[control.key] === true).onChange(save));
    } else if (control.type === "dropdown") {
      setting.addDropdown((dropdown) =>
        dropdown
          .addOptions(control.options)
          .setValue(String(settings[control.key]))
          .onChange(save),
      );
    }
  }

  private renderOrcaPath(setting: Setting): void {
    const describe = (): void => {
      setting.setDesc(`Resolved: ${resolveOrcaPath(this.plugin.settings.orcaPath, process.env)}`);
    };
    describe();
    setting
      .addText((text) =>
        text
          .setPlaceholder("orca")
          .setValue(this.plugin.settings.orcaPath)
          .onChange(async (value) => {
            this.plugin.settings = { ...this.plugin.settings, orcaPath: value.trim() };
            describe();
            await this.plugin.persist();
          }),
      )
      .addButton((button) =>
        button.setButtonText("Test connection").onClick(async () => {
          try {
            const run = createRunner(resolveOrcaPath(this.plugin.settings.orcaPath, process.env));
            const bots = await fetchBots(run);
            new Notice(`Orca reachable: ${bots.length} bots.`);
          } catch (error) {
            new Notice(`Orca unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
          }
        }),
      );
  }

  private renderBotsDir(setting: Setting): void {
    const describe = (): void => {
      setting.setDesc(`Resolved: ${resolveDir(this.plugin.settings.botsDir)}`);
    };
    describe();
    setting.addText((text) =>
      text.setValue(this.plugin.settings.botsDir).onChange(async (value) => {
        this.plugin.settings = { ...this.plugin.settings, botsDir: value.trim() || "~/.orca/bots" };
        describe();
        await this.plugin.persist();
      }),
    );
  }

  private renderBotColor(setting: Setting, name: string, index: number): void {
    const fallback = defaultBotColor(index);
    let reset: (() => void) | undefined;
    setting
      .addColorPicker((picker) => {
        picker.setValue(this.plugin.settings.colors[name] ?? fallback).onChange(async (value) => {
          this.plugin.settings = { ...this.plugin.settings, colors: { ...this.plugin.settings.colors, [name]: value } };
          await this.plugin.persist();
        });
        reset = () => picker.setValue(fallback);
      })
      .addExtraButton((button) =>
        button.setIcon("rotate-ccw").setTooltip("Reset color").onClick(async () => {
          const colors: BotGalaxySettings["colors"] = { ...this.plugin.settings.colors };
          delete colors[name];
          this.plugin.settings = { ...this.plugin.settings, colors };
          await this.plugin.persist();
          reset?.();
        }),
      );
  }

  private async loadBotNames(): Promise<string[]> {
    const botsDir = resolveDir(this.plugin.settings.botsDir);
    const folders = await listBotFolders(botsDir);
    const names: string[] = [];
    for (const folder of folders) {
      const meta = await readBotMeta(botsDir, folder);
      names.push(meta?.name ?? folder);
    }
    return names.sort((a, b) => a.localeCompare(b));
  }

  private async refreshBotNames(): Promise<void> {
    if (this.refreshingBotNames) return;
    this.refreshingBotNames = true;
    try {
      const names = await this.loadBotNames();
      if (names.join("\n") !== this.botNames.join("\n")) {
        this.botNames = names;
        if (requireApiVersion("1.13.0")) this.update();
      }
    } finally {
      this.refreshingBotNames = false;
    }
  }

  private async renderLegacyColors(containerEl: HTMLElement): Promise<void> {
    const names = await this.loadBotNames();
    names.forEach((name, index) => this.renderBotColor(new Setting(containerEl).setName(name), name, index));
  }
}
