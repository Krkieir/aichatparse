import { readFile } from "node:fs/promises";
import type { ProviderId, SyncState } from "./types.js";
import { writeAtomic } from "./utils/io.js";

export async function loadSyncState(statePath: string, provider: ProviderId): Promise<SyncState> {
  try {
    const raw = await readFile(statePath, "utf8");
    const parsed = JSON.parse(raw) as SyncState;
    if (parsed && typeof parsed === "object" && parsed.chats) {
      return parsed;
    }
  } catch {
    // Missing or unreadable state starts fresh
  }

  return {
    version: 1,
    provider,
    lastRunAt: null,
    chats: {},
  };
}

export async function saveSyncState(statePath: string, state: SyncState): Promise<void> {
  state.lastRunAt = new Date().toISOString();
  await writeAtomic(statePath, JSON.stringify(state, null, 2));
}
