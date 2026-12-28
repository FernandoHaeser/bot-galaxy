const root = globalThis as Record<string, unknown>;

if (typeof root.window === "undefined") root.window = globalThis;

interface ElementInfo {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string>;
  title?: string;
  type?: string;
  value?: string;
}

if (typeof document !== "undefined") {
  root.activeDocument = document;
  root.createEl = (tag: string, info?: ElementInfo | string): HTMLElement => {
    const options: ElementInfo = typeof info === "string" ? { cls: info } : (info ?? {});
    const node = document.createElement(tag);
    if (options.cls) node.className = Array.isArray(options.cls) ? options.cls.join(" ") : options.cls;
    if (options.text !== undefined) node.textContent = options.text;
    if (options.title) node.title = options.title;
    for (const [name, value] of Object.entries(options.attr ?? {})) node.setAttribute(name, value);
    return node;
  };
  root.createDiv = (info?: ElementInfo | string): HTMLElement => (root.createEl as (tag: string, info?: ElementInfo | string) => HTMLElement)("div", info);
}
