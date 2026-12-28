import type { InterfaceElements } from "./dom";
import { pixelIcon } from "./icons";
import type { SceneBot, SceneNode } from "./types";

const DETAIL_LIMIT = 240;

export function formatDate(date: Date): string {
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatElapsed(milliseconds: number): string {
  const minutes = Math.max(1, Math.round(milliseconds / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h`;
  return `${Math.round(hours / 24)} d`;
}

export function statusLabel(node: SceneNode): string {
  if (node.kind === "worker") return "worker rodando";
  return node.stateLabel;
}

export function isLiveNode(node: SceneNode): boolean {
  return node.kind === "worker" || node.status === "in-progress";
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function gemIcon(bots: SceneBot[], bot: number, scale = 2): SVGSVGElement {
  const svg = pixelIcon(`gem${bot % 6}`, { scale, className: "gem-icon" });
  svg.style.setProperty("--bot-color", bots[bot].color);
  return svg;
}

export function statusChip(node: SceneNode): HTMLElement {
  return element("span", isLiveNode(node) ? "chip chip-worker" : "chip", statusLabel(node));
}

type CardElements = Pick<InterfaceElements, "card" | "cardTitle" | "cardBot" | "cardFacts" | "cardLink">;

export function renderCard(elements: CardElements, nodes: SceneNode[], bots: SceneBot[], index: number, now: number): void {
  const node = nodes[index];
  elements.cardTitle.textContent = node.title;
  elements.cardBot.replaceChildren(gemIcon(bots, node.bot, 1), bots[node.bot].name);
  elements.cardFacts.replaceChildren();
  const facts: Array<[string, string | HTMLElement]> =
    node.kind === "worker"
      ? [
          ["Status", statusChip(node)],
          ["Início", `há ${formatElapsed(now - node.createdAt.getTime())}`],
          ["Bot", bots[node.bot].name],
        ]
      : [
          ["Status", statusChip(node)],
          ["Data", formatDate(node.createdAt)],
          ["Bot", bots[node.bot].name],
        ];
  for (const [label, value] of facts) {
    const term = element("dt", "", label);
    const detail = element("dd");
    detail.append(value);
    elements.cardFacts.append(term, detail);
  }
  const linked = node.kind === "worker" ? nodes[node.target] : node.previous >= 0 ? nodes[node.previous] : undefined;
  const lines: string[] = [];
  if (node.detail) lines.push(node.detail.slice(0, DETAIL_LIMIT));
  if (node.kind === "worker") lines.push(linked ? `Trabalhando em: ${linked.title}` : "Sem item vinculado");
  else lines.push(linked ? `Ligado a: ${linked.title}` : "Primeiro item deste bot");
  if (node.url) lines.push(node.url);
  elements.cardLink.replaceChildren();
  lines.forEach((line, position) => {
    if (position > 0) elements.cardLink.append(document.createElement("br"));
    elements.cardLink.append(document.createTextNode(line));
  });
  elements.card.style.setProperty("--bot-color", bots[node.bot].color);
  elements.card.hidden = false;
}
