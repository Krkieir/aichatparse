import type { Page } from "playwright";
import type { ChatSummary, ExtractedChatPayload, ProviderId } from "../types.js";

export interface ListChatsOptions {
  limit?: number;
}

export interface ExtractChatOptions {
  downloadAssets: boolean;
}

export interface ProviderAdapter {
  readonly provider: ProviderId;
  listChats(page: Page, options?: ListChatsOptions): Promise<ChatSummary[]>;
  extractChat(
    page: Page,
    summary: ChatSummary,
    options?: ExtractChatOptions,
  ): Promise<ExtractedChatPayload>;
}
