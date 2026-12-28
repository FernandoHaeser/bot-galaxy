type Listener = () => void;

export class FakeTarget {
  readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  emit(type: string): void {
    this.listeners.get(type)?.forEach((listener) => listener());
  }
}

export class FakeFontFace {
  loaded = false;

  constructor(
    readonly family: string,
    readonly source: string,
    readonly owner: string,
  ) {}

  load(): Promise<FakeFontFace> {
    this.loaded = true;
    return Promise.resolve(this);
  }
}

export class FakeFontSet {
  readonly faces = new Set<FakeFontFace>();

  add(face: FakeFontFace): void {
    this.faces.add(face);
  }

  delete(face: FakeFontFace): boolean {
    return this.faces.delete(face);
  }
}

export class FakeWindow extends FakeTarget {
  readonly FontFace: new (family: string, source: string) => FakeFontFace;

  constructor(readonly name: string) {
    super();
    const owner = name;
    this.FontFace = class extends FakeFontFace {
      constructor(family: string, source: string) {
        super(family, source, owner);
      }
    };
  }
}

export class FakeDocument extends FakeTarget {
  hidden = false;
  focused = true;
  readonly fonts = new FakeFontSet();
  readonly defaultView: FakeWindow;

  constructor(name: string) {
    super();
    this.defaultView = new FakeWindow(name);
  }

  hasFocus(): boolean {
    return this.focused;
  }
}

export function fakeElement(doc: FakeDocument): Element {
  return { ownerDocument: doc } as unknown as Element;
}
