import type { Browser, Page } from "playwright";

export interface CdpConnection {
  browser: Browser;
  page: Page;
  closePageOnExit: boolean;
}

/**
 * Connects to an already-running Chrome instance over CDP (--remote-debugging-port=9222).
 * Uses the existing default BrowserContext so live user cookies/auth are preserved.
 * Uses dynamic import so CLI flags like --help do not fail on platforms where
 * playwright-core's browser registry check is unsupported (e.g. Android).
 */
export async function connectOverCdp(cdpUrl: string): Promise<CdpConnection> {
  const { chromium } = await import("playwright");
  const browser = await chromium.connectOverCDP(cdpUrl);
  const contexts = browser.contexts();
  const context = contexts[0];
  if (!context) {
    await browser.close();
    throw new Error(`No browser context found at CDP endpoint: ${cdpUrl}`);
  }

  const page = await context.newPage();
  return {
    browser,
    page,
    closePageOnExit: true,
  };
}
