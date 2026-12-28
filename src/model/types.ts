export type PointKind = "item" | "worker" | "journal" | "memory";
export type PointStatus = "open" | "active" | "done" | "canceled" | "live" | "fact";

export interface GalaxyPoint {
  id: string;
  bot: string;
  kind: PointKind;
  status: PointStatus;
  rawStatus?: string;
  title: string;
  detail: string;
  date: number;
  url?: string;
  itemNumber?: number;
  createdAt?: number;
  closedAt?: number | null;
  doneMeans?: string;
}

export interface BotInfo {
  name: string;
  purpose: string;
}

export interface JournalEntry {
  date: number;
  itemNumber?: number;
  status: string;
  title: string;
}

export interface MemoryFact {
  date: number;
  text: string;
}
