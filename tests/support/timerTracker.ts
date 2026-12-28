import { vi } from "vitest";

interface Record {
  kind: "timeout" | "interval" | "frame";
  fired: boolean;
  cleared: boolean;
}

export interface TimerTracker {
  pending(): number;
  clearedUnknown(): number;
}

export function trackTimers(win: Window): TimerTracker {
  const records = new Map<number, Record>();
  let clearedUnknown = 0;
  const realSetTimeout = win.setTimeout.bind(win);
  const realSetInterval = win.setInterval.bind(win);
  const realRaf = win.requestAnimationFrame.bind(win);
  const realClearTimeout = win.clearTimeout.bind(win);
  const realClearInterval = win.clearInterval.bind(win);
  const realCancelFrame = win.cancelAnimationFrame.bind(win);

  vi.spyOn(win, "setTimeout").mockImplementation(((callback: () => void, delay?: number) => {
    const record: Record = { kind: "timeout", fired: false, cleared: false };
    const id = realSetTimeout(() => {
      record.fired = true;
      callback();
    }, delay) as unknown as number;
    records.set(id, record);
    return id;
  }) as unknown as typeof win.setTimeout);
  vi.spyOn(win, "setInterval").mockImplementation(((callback: () => void, delay?: number) => {
    const id = realSetInterval(callback, delay) as unknown as number;
    records.set(id, { kind: "interval", fired: false, cleared: false });
    return id;
  }) as unknown as typeof win.setInterval);
  vi.spyOn(win, "requestAnimationFrame").mockImplementation(((callback: FrameRequestCallback) => {
    const record: Record = { kind: "frame", fired: false, cleared: false };
    const id = realRaf((time) => {
      record.fired = true;
      callback(time);
    });
    records.set(id, record);
    return id;
  }) as typeof win.requestAnimationFrame);

  const markCleared = (id: number | undefined): void => {
    const record = id === undefined ? undefined : records.get(id);
    if (record) record.cleared = true;
    else clearedUnknown += 1;
  };
  vi.spyOn(win, "clearTimeout").mockImplementation(((id?: number) => {
    markCleared(id);
    realClearTimeout(id);
  }) as typeof win.clearTimeout);
  vi.spyOn(win, "clearInterval").mockImplementation(((id?: number) => {
    markCleared(id);
    realClearInterval(id);
  }) as typeof win.clearInterval);
  vi.spyOn(win, "cancelAnimationFrame").mockImplementation(((id: number) => {
    markCleared(id);
    realCancelFrame(id);
  }) as typeof win.cancelAnimationFrame);

  return {
    pending: () => [...records.values()].filter((record) => !record.cleared && (record.kind === "interval" || !record.fired)).length,
    clearedUnknown: () => clearedUnknown,
  };
}
