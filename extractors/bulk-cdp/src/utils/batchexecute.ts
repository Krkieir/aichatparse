import type { ChatSummary, MessageNodeJson, UnknownBlock } from "../types.js";

export interface BatchExecuteFrame {
  rpcId: string;
  payload: unknown;
  rawFrame: unknown[];
}

/**
 * Parses Google's `batchexecute` response format:
 * - Strips anti-XSSI prefix `)]}'`
 * - Handles length-prefixed chunks or newline-delimited JSON arrays
 * - Extracts `wrb.fr` RPC envelopes and parses their inner JSON payload string
 */
export function parseBatchExecuteResponse(rawText: string): BatchExecuteFrame[] {
  let text = rawText.trim();
  if (text.startsWith(")]}'")) {
    const firstNewline = text.indexOf("\n");
    text = firstNewline === -1 ? "" : text.slice(firstNewline + 1).trim();
  }
  if (!text) return [];

  const frames: BatchExecuteFrame[] = [];
  const lines = text.split("\n");

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^\d+$/.test(line)) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(line);
      collectWrbFrames(parsed, frames);
    } catch {
      // Ignore non-JSON framing lines
    }
  }

  return frames;
}

function collectWrbFrames(node: unknown, out: BatchExecuteFrame[]): void {
  if (!Array.isArray(node)) return;

  if (node[0] === "wrb.fr" && typeof node[1] === "string") {
    const rpcId = node[1];
    let payload: unknown = node[2];
    if (typeof node[2] === "string") {
      try {
        payload = JSON.parse(node[2]);
      } catch {
        payload = node[2];
      }
    }
    out.push({ rpcId, payload, rawFrame: node });
    return;
  }

  for (const child of node) {
    if (Array.isArray(child)) {
      collectWrbFrames(child, out);
    }
  }
}

/**
 * Best-effort extraction of Gemini chat list from `MaZiqc` payload.
 * Never throws on unexpected schema changes; returns extracted items + unknown blocks.
 */
export function extractGeminiChatList(payload: unknown): {
  chats: ChatSummary[];
  unknownBlocks: UnknownBlock[];
} {
  const chats: ChatSummary[] = [];
  const unknownBlocks: UnknownBlock[] = [];
  const seen = new Set<string>();

  function walk(node: unknown): void {
    if (!Array.isArray(node)) return;

    // Gemini chat list items typically look like: ["c_<hex>", "Title", ...]
    if (
      typeof node[0] === "string" &&
      node[0].startsWith("c_") &&
      typeof node[1] === "string" &&
      node[1].trim().length > 0
    ) {
      const externalId = node[0];
      if (!seen.has(externalId)) {
        seen.add(externalId);
        chats.push({
          externalId,
          title: node[1].trim(),
          updatedAt: extractIsoTimestamp(node) ?? new Date().toISOString(),
          sourceUrl: `https://gemini.google.com/app/${externalId}`,
        });
      }
      return;
    }

    for (const child of node) {
      if (Array.isArray(child)) walk(child);
    }
  }

  if (Array.isArray(payload)) {
    walk(payload);
  } else if (payload !== null && payload !== undefined) {
    unknownBlocks.push({ context: "MaZiqc.root", raw: payload });
  }

  return { chats, unknownBlocks };
}

/**
 * Best-effort extraction of Gemini conversation turns from `hNvQHb` payload.
 * Preserves unknown structures in `unknownBlocks` so no data is silently lost.
 */
export function extractGeminiTurns(payload: unknown): {
  nodes: Record<string, MessageNodeJson>;
  rootIds: string[];
  activeLeafId: string | null;
  unknownBlocks: UnknownBlock[];
} {
  const nodes: Record<string, MessageNodeJson> = {};
  const rootIds: string[] = [];
  const unknownBlocks: UnknownBlock[] = [];
  let prevNodeId: string | null = null;

  if (!Array.isArray(payload)) {
    if (payload !== null && payload !== undefined) {
      unknownBlocks.push({ context: "hNvQHb.root", raw: payload });
    }
    return { nodes, rootIds, activeLeafId: null, unknownBlocks };
  }

  // Locate turn array in hNvQHb positional payload: payload[0] is typically array of turns
  const turnsCandidate = Array.isArray(payload[0]) ? payload[0] : payload;

  for (let i = 0; i < turnsCandidate.length; i++) {
    const turn = turnsCandidate[i];
    if (!Array.isArray(turn)) {
      unknownBlocks.push({ context: `hNvQHb.turn[${i}]`, raw: turn });
      continue;
    }

    const userText = extractFirstString(turn[2]);
    const assistantCandidates = extractAssistantCandidates(turn[3]);

    if (userText !== null) {
      const userId = `u_${i}`;
      nodes[userId] = {
        id: userId,
        parent_id: prevNodeId,
        children_ids: [],
        role: "user",
        timestamp: extractIsoTimestamp(turn) ?? null,
        thinking: null,
        content_md: userText,
        attachments: [],
        widgets: [],
      };
      const prevNode = prevNodeId ? nodes[prevNodeId] : undefined;
      if (prevNode) {
        prevNode.children_ids.push(userId);
      } else {
        rootIds.push(userId);
      }
      prevNodeId = userId;
    }

    if (assistantCandidates.length > 0) {
      const parentForAssistant = prevNodeId;
      let activeBranchId: string | null = null;

      for (let b = 0; b < assistantCandidates.length; b++) {
        const cand = assistantCandidates[b]!;
        const assistantId = `a_${i}_${b}`;
        nodes[assistantId] = {
          id: assistantId,
          parent_id: parentForAssistant,
          children_ids: [],
          role: "assistant",
          timestamp: extractIsoTimestamp(turn) ?? null,
          thinking: cand.thinking,
          content_md: cand.contentMd,
          attachments: [],
          widgets: [],
        };
        const parentNode = parentForAssistant ? nodes[parentForAssistant] : undefined;
        if (parentNode) {
          parentNode.children_ids.push(assistantId);
        } else if (b === 0) {
          rootIds.push(assistantId);
        }
        if (b === 0) {
          activeBranchId = assistantId;
        }
      }
      if (activeBranchId) {
        prevNodeId = activeBranchId;
      }
    } else if (userText === null) {
      unknownBlocks.push({ context: `hNvQHb.turn[${i}].unrecognized`, raw: turn });
    }
  }

  return {
    nodes,
    rootIds,
    activeLeafId: prevNodeId,
    unknownBlocks,
  };
}

function extractFirstString(val: unknown): string | null {
  if (typeof val === "string") return val;
  if (Array.isArray(val)) {
    for (const item of val) {
      const found = extractFirstString(item);
      if (found !== null && found.trim().length > 0) return found;
    }
  }
  return null;
}

function extractAssistantCandidates(
  val: unknown,
): Array<{ contentMd: string; thinking: string | null }> {
  const results: Array<{ contentMd: string; thinking: string | null }> = [];
  if (!Array.isArray(val)) return results;

  // Gemini stores candidate responses as nested arrays: [[rcid, [markdownText], ...], ...]
  const candidatesList = Array.isArray(val[0]) && Array.isArray(val[0][0]) ? val[0] : val;
  for (const cand of candidatesList) {
    if (!Array.isArray(cand)) continue;
    const text = extractFirstString(cand[1]) ?? extractFirstString(cand);
    if (text && text.trim().length > 0) {
      const thinking = typeof cand[37] === "string" ? cand[37] : null;
      results.push({ contentMd: text, thinking });
    }
  }
  return results;
}

function extractIsoTimestamp(node: unknown): string | null {
  if (!Array.isArray(node)) return null;
  for (const item of node) {
    if (Array.isArray(item) && typeof item[0] === "number" && item[0] > 1_600_000_000) {
      const ms = item[0] > 1e12 ? item[0] : item[0] * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
  }
  return null;
}
