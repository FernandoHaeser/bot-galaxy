export class ItemView {
  contentEl!: HTMLElement;
  containerEl!: HTMLElement;
  app = { workspace: { on: () => ({}) } };

  constructor(public leaf: unknown) {}

  registerEvent(): void {}
}

export class WorkspaceLeaf {}
