export interface Host {
  doc: Document;
  win: Window;
}

export function hostOf(element: Element): Host {
  const doc = element.ownerDocument;
  return { doc, win: doc.defaultView ?? window };
}

export function isHostFocused(element: Element): boolean {
  const { doc } = hostOf(element);
  return !doc.hidden && doc.hasFocus();
}

export interface HostBinding {
  rebind: () => void;
  dispose: () => void;
}

export function bindHostEvents(element: Element, onChange: () => void): HostBinding {
  let bound: Host | null = null;
  const unbind = (): void => {
    if (!bound) return;
    bound.win.removeEventListener("focus", onChange);
    bound.win.removeEventListener("blur", onChange);
    bound.doc.removeEventListener("visibilitychange", onChange);
    bound = null;
  };
  const bind = (): void => {
    bound = hostOf(element);
    bound.win.addEventListener("focus", onChange);
    bound.win.addEventListener("blur", onChange);
    bound.doc.addEventListener("visibilitychange", onChange);
  };
  bind();
  return {
    rebind: () => {
      unbind();
      bind();
      onChange();
    },
    dispose: unbind,
  };
}
