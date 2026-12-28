import { afterEach, describe, expect, it } from "vitest";
import { registerFonts, unregisterFonts } from "../src/view/fonts";
import { FakeDocument } from "./support/fakeHost";

const asDocument = (doc: FakeDocument): Document => doc as unknown as Document;

afterEach(() => unregisterFonts());

describe("font registration per document", () => {
  it("registers on each document's own font set with that window's FontFace", async () => {
    const main = new FakeDocument("main");
    const popout = new FakeDocument("popout");
    await registerFonts(asDocument(main));
    await registerFonts(asDocument(popout));
    expect(main.fonts.faces.size).toBe(2);
    expect(popout.fonts.faces.size).toBe(2);
    expect([...main.fonts.faces].every((face) => face.owner === "main")).toBe(true);
    expect([...popout.fonts.faces].every((face) => face.owner === "popout")).toBe(true);
  });

  it("does not register twice on the same document", async () => {
    const main = new FakeDocument("main");
    await registerFonts(asDocument(main));
    await registerFonts(asDocument(main));
    expect(main.fonts.faces.size).toBe(2);
  });

  it("removes exactly what was added from one document", async () => {
    const main = new FakeDocument("main");
    const popout = new FakeDocument("popout");
    await registerFonts(asDocument(main));
    await registerFonts(asDocument(popout));
    unregisterFonts(asDocument(popout));
    expect(popout.fonts.faces.size).toBe(0);
    expect(main.fonts.faces.size).toBe(2);
    await registerFonts(asDocument(popout));
    expect(popout.fonts.faces.size).toBe(2);
  });

  it("removes from every document when called without one", async () => {
    const main = new FakeDocument("main");
    const popout = new FakeDocument("popout");
    await registerFonts(asDocument(main));
    await registerFonts(asDocument(popout));
    unregisterFonts();
    expect(main.fonts.faces.size).toBe(0);
    expect(popout.fonts.faces.size).toBe(0);
  });
});
