import { useSyncExternalStore } from 'react';

/** A next step the chat offers when idle: `label` on the chip, `text` put in the message box on click. Never a price. */
export type StudioChatChip = { label: string; text: string };

let chips: readonly StudioChatChip[] = [];
const listeners = new Set<() => void>();

export function subscribeStudioChatChips(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function studioChatChips(): readonly StudioChatChip[] {
  return chips;
}

/** The Studio editor publishes the next steps for the open film, in priority order. An empty list clears them. */
export function setStudioChatChips(next: readonly StudioChatChip[]): void {
  chips = next.filter((chip) => chip.label.trim() !== '' && chip.text.trim() !== '');
  listeners.forEach((listener) => listener());
}

export function useStudioChatChips(): readonly StudioChatChip[] {
  return useSyncExternalStore(subscribeStudioChatChips, studioChatChips, studioChatChips);
}
