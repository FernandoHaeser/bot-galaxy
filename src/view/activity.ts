export interface ActivityInput {
  shown: boolean;
  documentHidden: boolean;
  windowFocused: boolean;
}

export function isViewActive(input: ActivityInput): boolean {
  return input.shown && !input.documentHidden && input.windowFocused;
}
