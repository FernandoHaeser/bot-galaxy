export type LayoutSetting = "brain" | "galaxy" | "system";
export type LabelsSetting = "minimal" | "all";
export type QualitySetting = "auto" | "high" | "medium" | "low";

export interface BotGalaxySettings {
  orcaPath: string;
  botsDir: string;
  colors: Record<string, string>;
  pollSeconds: number;
  showIntro: boolean;
  layout: LayoutSetting;
  labels: LabelsSetting;
  quality: QualitySetting;
}

export const LAYOUT_OPTIONS: LayoutSetting[] = ["brain", "galaxy", "system"];
export const LABELS_OPTIONS: LabelsSetting[] = ["minimal", "all"];
export const QUALITY_OPTIONS: QualitySetting[] = ["auto", "high", "medium", "low"];

export const DEFAULT_SETTINGS: BotGalaxySettings = {
  orcaPath: "",
  botsDir: "~/.orca/bots",
  colors: {},
  pollSeconds: 30,
  showIntro: true,
  layout: "brain",
  labels: "minimal",
  quality: "auto",
};

export const MIN_POLL_SECONDS = 10;
export const MAX_POLL_SECONDS = 60;

function pickOption<T extends string>(value: unknown, options: T[], fallback: T): T {
  return typeof value === "string" && (options as string[]).includes(value) ? (value as T) : fallback;
}

export function normalizeSettings(raw: unknown): BotGalaxySettings {
  const source = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const orcaPath = typeof source.orcaPath === "string" ? source.orcaPath.trim() : DEFAULT_SETTINGS.orcaPath;
  const botsDirRaw = typeof source.botsDir === "string" ? source.botsDir.trim() : "";
  const colors: Record<string, string> = {};
  if (typeof source.colors === "object" && source.colors !== null) {
    for (const [name, value] of Object.entries(source.colors)) {
      if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) colors[name] = value;
    }
  }
  const poll = typeof source.pollSeconds === "number" && Number.isFinite(source.pollSeconds) ? source.pollSeconds : DEFAULT_SETTINGS.pollSeconds;
  return {
    orcaPath,
    botsDir: botsDirRaw || DEFAULT_SETTINGS.botsDir,
    colors,
    pollSeconds: Math.min(MAX_POLL_SECONDS, Math.max(MIN_POLL_SECONDS, Math.round(poll))),
    showIntro: typeof source.showIntro === "boolean" ? source.showIntro : DEFAULT_SETTINGS.showIntro,
    layout: pickOption(source.layout, LAYOUT_OPTIONS, DEFAULT_SETTINGS.layout),
    labels: pickOption(source.labels, LABELS_OPTIONS, DEFAULT_SETTINGS.labels),
    quality: pickOption(source.quality, QUALITY_OPTIONS, DEFAULT_SETTINGS.quality),
  };
}
