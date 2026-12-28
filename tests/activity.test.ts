import { describe, expect, it } from "vitest";
import { isViewActive } from "../src/view/activity";

describe("isViewActive", () => {
  it("is active only when shown, visible and focused", () => {
    expect(isViewActive({ shown: true, documentHidden: false, windowFocused: true })).toBe(true);
  });

  it("is inactive when the window lost focus even if the document is visible", () => {
    expect(isViewActive({ shown: true, documentHidden: false, windowFocused: false })).toBe(false);
  });

  it("is inactive when the tab is not shown or the document is hidden", () => {
    expect(isViewActive({ shown: false, documentHidden: false, windowFocused: true })).toBe(false);
    expect(isViewActive({ shown: true, documentHidden: true, windowFocused: true })).toBe(false);
  });
});
