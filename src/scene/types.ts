export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];

export interface SceneBot {
  name: string;
  role: string;
  color: string;
}

export type SceneItemStatus = "in-progress" | "done";

export interface SceneItem {
  bot: number;
  title: string;
  status: SceneItemStatus;
  createdAt: number;
  detail: string;
  url?: string;
  stateLabel: string;
}

export interface SceneWorker {
  bot: number;
  title: string;
  startedAt: number;
  detail: string;
  url?: string;
}

export interface SceneOverflowEntry {
  kind: "item" | "worker";
  title: string;
  startedAt: number;
  stateLabel: string;
}

export interface SceneOverflowBot {
  name: string;
  role: string;
  color: string;
  entries: SceneOverflowEntry[];
}

export interface SceneInput {
  bots: SceneBot[];
  items: SceneItem[];
  workers: SceneWorker[];
  overflow: SceneOverflowBot[];
  omittedBots: number;
  now: number;
}

export interface SceneNode {
  kind: "item" | "worker";
  bot: number;
  title: string;
  status: "in-progress" | "done" | "running";
  stateLabel: string;
  detail: string;
  url?: string;
  ageDays: number;
  createdAt: Date;
  position: Vec3;
  galaxy: Vec3;
  galaxyRadius: number;
  system: Vec4;
  moon: boolean;
  brightness: number;
  previous: number;
  target: number;
  birth: number;
  originFrom: number;
  spriteKind: number;
}

export interface SceneLink {
  from: number;
  to: number;
  bot: number;
  kind: "chain" | "worker" | "web";
  brightness: number;
  trailBase: number;
  trailSpan: number;
  control: Vec3;
  controlGalaxy: Vec3;
  cross: boolean;
}

export interface Timeline {
  spanDays: number;
  startTime: number;
  endTime: number;
  botBirth: number[];
  botBirths: number[][];
}
