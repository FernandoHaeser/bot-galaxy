import { hydrateIcons } from "./icons";

const SVG_NS = "http://www.w3.org/2000/svg";

type Attributes = Record<string, string>;

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  attributes: Attributes = {},
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function iconSlot(name: string): HTMLSpanElement {
  return make("span", "icon-slot", { "data-icon": name, "aria-hidden": "true" });
}

export interface InterfaceElements {
  root: HTMLElement;
  stage: HTMLElement;
  links: SVGSVGElement;
  tags: HTMLElement;
  agora: HTMLElement;
  agoraList: HTMLElement;
  agoraSummary: HTMLElement;
  toolbar: HTMLElement;
  qualityButton: HTMLButtonElement;
  qualityLabel: HTMLElement;
  labelsButton: HTMLButtonElement;
  labelsLabel: HTMLElement;
  introToggle: HTMLInputElement;
  growButton: HTMLButtonElement;
  growLabel: HTMLElement;
  layouts: HTMLElement;
  layoutButtons: HTMLButtonElement[];
  replay: HTMLElement;
  replayDate: HTMLElement;
  replayTrack: HTMLElement;
  replayFill: HTMLElement;
  replayPause: HTMLButtonElement;
  replaySkip: HTMLButtonElement;
  introCanvas: HTMLCanvasElement;
  introHint: HTMLElement;
  hint: HTMLElement;
  ring: HTMLElement;
  selectionRing: HTMLElement;
  tooltip: HTMLElement;
  card: HTMLElement;
  cardBot: HTMLElement;
  cardTitle: HTMLElement;
  cardFacts: HTMLElement;
  cardLink: HTMLElement;
  cardClose: HTMLButtonElement;
  status: HTMLElement;
  empty: HTMLElement;
}

const LAYOUT_LABELS: Array<[string, string]> = [
  ["brain", "cérebro"],
  ["galaxy", "galáxia"],
  ["system", "sistema"],
];

export function createInterface(root: HTMLElement): InterfaceElements {
  root.classList.add("bgx");
  root.replaceChildren();

  const stage = make("div", "bgx-stage");
  const links = document.createElementNS(SVG_NS, "svg");
  links.setAttribute("class", "bgx-links");
  links.setAttribute("aria-hidden", "true");
  const tags = make("div", "bgx-tags");

  const agoraSummary = make("span", "summary");
  const agoraHeader = make("header");
  agoraHeader.append(make("span", "blink-dot", { "aria-hidden": "true" }), make("h1", "", {}, "Agora"), agoraSummary);
  const agoraList = make("ul", "bgx-agora-list");
  const agora = make("aside", "bgx-agora px-frame thick", { "aria-label": "Agora" });
  agora.append(agoraHeader, agoraList);

  const qualityLabel = make("span", "bgx-quality-label", {}, "auto");
  const qualityButton = make("button", "bgx-quality", {
    type: "button",
    "aria-label": "Qualidade gráfica",
    title:
      "Clique para alternar: auto, alta, média, baixa. No auto, o plugin mede o tempo real de cada quadro na GPU e baixa um nível se passar de 11 ms; sobe de volta se houver folga por vários minutos.",
  });
  qualityButton.append(make("span", "", {}, "Qualidade:"), " ", qualityLabel);

  const labelsLabel = make("span", "bgx-labels-label", {}, "mínimo");
  const labelsButton = make("button", "bgx-labels", {
    type: "button",
    "aria-label": "Rótulos na cena",
    "aria-pressed": "false",
    title: "Rótulos na cena: mínimo mostra um destaque por vez e os nomes dos bots só ao passar o mouse; todos mostra caixas e nomes de todos os bots.",
  });
  labelsButton.append(make("span", "", {}, "Rótulos:"), " ", labelsLabel);

  const introToggle = make("input", "", { type: "checkbox" });
  const introLabel = make("label", "bgx-intro-toggle");
  introLabel.append(introToggle, make("span", "box", { "aria-hidden": "true" }), make("span", "", {}, "Mostrar intro"));

  const growLabel = make("span", "bgx-grow-label", {}, "Ver crescer");
  const growButton = make("button", "game-button bgx-grow", { type: "button" });
  growButton.append(iconSlot("play"), growLabel);

  const toolbar = make("div", "bgx-toolbar");
  toolbar.append(qualityButton, labelsButton, introLabel, growButton);

  const layouts = make("nav", "bgx-layouts px-frame", { "aria-label": "Layout" });
  layouts.style.setProperty("--tabs", "3");
  layouts.append(make("span", "thumb", { "aria-hidden": "true" }));
  const layoutButtons = LAYOUT_LABELS.map(([layout, label]) => {
    const button = make("button", "", { type: "button", "data-layout": layout, "aria-pressed": "false" });
    button.append(iconSlot(layout), make("span", "", {}, label));
    layouts.append(button);
    return button;
  });

  const replayDate = make("span", "bgx-replay-date");
  const replayFill = make("span", "bgx-replay-fill");
  const replayTrack = make("span", "bgx-replay-track");
  replayTrack.append(replayFill);
  const replayPause = make("button", "icon-button", { type: "button", "aria-label": "Pausar" });
  const replaySkip = make("button", "icon-button", { type: "button", "aria-label": "Pular replay" });
  replaySkip.append(iconSlot("skip"));
  const replay = make("div", "bgx-replay px-frame thick", { "aria-label": "Replay do histórico" });
  replay.hidden = true;
  replay.append(replayDate, replayTrack, replayPause, replaySkip);

  const introCanvas = make("canvas", "bgx-intro", { "aria-hidden": "true" });
  introCanvas.hidden = true;
  const introHint = make("p", "bgx-intro-hint px-frame", {}, "clique ou tecle para pular");
  introHint.hidden = true;

  const hint = make("div", "bgx-hint");
  hint.append(iconSlot("move"), make("span", "", {}, "Arraste para girar, role para aproximar"));

  const ring = make("div", "bgx-ring");
  ring.hidden = true;
  const selectionRing = make("div", "bgx-selection-ring");
  selectionRing.hidden = true;
  const tooltip = make("div", "bgx-tooltip px-frame", { role: "tooltip" });
  tooltip.hidden = true;

  const cardBot = make("span", "bgx-card-bot");
  const cardTitle = make("h2", "bgx-card-title");
  const cardFacts = make("dl", "bgx-card-facts");
  const cardLink = make("p", "bgx-card-link");
  const cardEsc = make("p", "bgx-card-esc");
  cardEsc.append(make("kbd", "", {}, "ESC"), " fecha");
  const cardClose = make("button", "bgx-card-close", { type: "button", "aria-label": "Fechar detalhes" });
  cardClose.append(iconSlot("close"));
  const card = make("section", "bgx-card px-frame thick", { "aria-label": "Detalhes do item" });
  card.hidden = true;
  card.append(cardBot, cardTitle, cardFacts, cardLink, cardEsc, cardClose);

  const status = make("p", "bgx-status");
  status.hidden = true;
  const empty = make("p", "bgx-empty px-frame thick");
  empty.hidden = true;

  root.append(stage, links, tags, agora, toolbar, layouts, replay, introCanvas, introHint, hint, ring, selectionRing, tooltip, card, status, empty);
  hydrateIcons(root);

  return {
    root,
    stage,
    links,
    tags,
    agora,
    agoraList,
    agoraSummary,
    toolbar,
    qualityButton,
    qualityLabel,
    labelsButton,
    labelsLabel,
    introToggle,
    growButton,
    growLabel,
    layouts,
    layoutButtons,
    replay,
    replayDate,
    replayTrack,
    replayFill,
    replayPause,
    replaySkip,
    introCanvas,
    introHint,
    hint,
    ring,
    selectionRing,
    tooltip,
    card,
    cardBot,
    cardTitle,
    cardFacts,
    cardLink,
    cardClose,
    status,
    empty,
  };
}
