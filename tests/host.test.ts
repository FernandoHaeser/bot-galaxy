import { describe, expect, it, vi } from "vitest";
import { bindHostEvents, hostOf, isHostFocused } from "../src/scene/host";
import { FakeDocument, fakeElement } from "./support/fakeHost";

describe("hostOf", () => {
  it("returns the owner document and its own window", () => {
    const main = new FakeDocument("main");
    const popout = new FakeDocument("popout");
    expect(hostOf(fakeElement(main)).doc).toBe(main);
    expect(hostOf(fakeElement(main)).win).toBe(main.defaultView);
    expect(hostOf(fakeElement(popout)).win).toBe(popout.defaultView);
  });
});

describe("isHostFocused", () => {
  it("reads the element's document, not another focused one", () => {
    const main = new FakeDocument("main");
    const popout = new FakeDocument("popout");
    popout.focused = false;
    expect(isHostFocused(fakeElement(main))).toBe(true);
    expect(isHostFocused(fakeElement(popout))).toBe(false);
    main.hidden = true;
    expect(isHostFocused(fakeElement(main))).toBe(false);
  });
});

describe("bindHostEvents", () => {
  it("listens on the owner window and document only", () => {
    const main = new FakeDocument("main");
    const popout = new FakeDocument("popout");
    const onChange = vi.fn();
    bindHostEvents(fakeElement(popout), onChange);
    expect(popout.defaultView.count("focus")).toBe(1);
    expect(popout.defaultView.count("blur")).toBe(1);
    expect(popout.count("visibilitychange")).toBe(1);
    expect(main.defaultView.count("focus")).toBe(0);
    expect(main.count("visibilitychange")).toBe(0);
    popout.defaultView.emit("focus");
    popout.emit("visibilitychange");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("moves listeners to the new window after the element migrates", () => {
    const main = new FakeDocument("main");
    const popout = new FakeDocument("popout");
    const element = { ownerDocument: main } as unknown as { ownerDocument: FakeDocument };
    const onChange = vi.fn();
    const binding = bindHostEvents(element as unknown as Element, onChange);
    element.ownerDocument = popout;
    binding.rebind();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(main.defaultView.count("focus")).toBe(0);
    expect(main.count("visibilitychange")).toBe(0);
    expect(popout.defaultView.count("focus")).toBe(1);
    expect(popout.count("visibilitychange")).toBe(1);
  });

  it("removes every listener on dispose", () => {
    const main = new FakeDocument("main");
    const binding = bindHostEvents(fakeElement(main), vi.fn());
    binding.dispose();
    expect(main.defaultView.count("focus")).toBe(0);
    expect(main.defaultView.count("blur")).toBe(0);
    expect(main.count("visibilitychange")).toBe(0);
  });
});
