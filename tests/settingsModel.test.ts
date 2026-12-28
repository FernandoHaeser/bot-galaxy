import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, normalizeSettings } from "../src/settingsModel";

describe("normalizeSettings", () => {
  it("returns defaults for missing or invalid data", () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings("x")).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it("has the documented defaults", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      orcaPath: "",
      botsDir: "~/.orca/bots",
      colors: {},
      pollSeconds: 30,
      showIntro: true,
      layout: "brain",
      labels: "minimal",
      quality: "auto",
    });
  });

  it("keeps valid values", () => {
    const result = normalizeSettings({
      orcaPath: "/x/orca",
      botsDir: "/y",
      colors: { Alpha: "#ff0000" },
      pollSeconds: 45,
    });
    expect(result).toEqual({
      ...DEFAULT_SETTINGS,
      orcaPath: "/x/orca",
      botsDir: "/y",
      colors: { Alpha: "#ff0000" },
      pollSeconds: 45,
    });
  });

  it("clamps the poll interval to 10-60 seconds", () => {
    expect(normalizeSettings({ pollSeconds: 1 }).pollSeconds).toBe(10);
    expect(normalizeSettings({ pollSeconds: 9999 }).pollSeconds).toBe(60);
    expect(normalizeSettings({ pollSeconds: "abc" }).pollSeconds).toBe(30);
  });

  it("drops colors that are not hex", () => {
    expect(normalizeSettings({ colors: { A: "#abc123", B: "red", C: 5 } }).colors).toEqual({ A: "#abc123" });
  });

  it("falls back to the default bots dir when empty", () => {
    expect(normalizeSettings({ botsDir: "  " }).botsDir).toBe("~/.orca/bots");
  });

  it("keeps valid view options and drops invalid ones", () => {
    const valid = normalizeSettings({ showIntro: false, layout: "system", labels: "all", quality: "medium" });
    expect(valid).toMatchObject({ showIntro: false, layout: "system", labels: "all", quality: "medium" });
    const invalid = normalizeSettings({ showIntro: "no", layout: "flat", labels: 3, quality: "ultra" });
    expect(invalid).toMatchObject({ showIntro: true, layout: "brain", labels: "minimal", quality: "auto" });
  });
});
