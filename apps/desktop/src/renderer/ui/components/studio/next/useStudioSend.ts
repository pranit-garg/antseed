import { useUiSelector } from '../../../hooks/useUiSelector';
import { studioCardBlock, type StudioCardBlock } from './cardScope';
import { studioSendBlock, studioSendReason } from './studioPrices';

/** How a Studio panel, sheet or card sends one message to the project chat. */
export type StudioSend = {
  /** Why nothing can be sent now, or null when the chat can take a message. */
  blocked: StudioCardBlock;
  /** The words to show beside a button that cannot send, or null. */
  reason: string | null;
  /** Sends the message. False when the chat did not take it. */
  send: (text: string) => boolean;
};

/**
 * One way to send from the Studio controls: the same rule as the quote and plan cards (studioCardBlock) decides
 * whether the chat can take a message, and `deliver` is the editor's own path into the project chat.
 */
export function useStudioSend({ canSend, deliver }: { canSend: boolean; deliver: (text: string) => boolean }): StudioSend {
  const chat = useUiSelector((state) => studioCardBlock(state));
  const blocked = studioSendBlock(chat, canSend);
  return {
    blocked,
    reason: studioSendReason(blocked),
    send: (text) => (blocked === null ? deliver(text) : false),
  };
}
