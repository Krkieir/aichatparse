# AI Archive (`aichatparse`)

Локальная offline-first и cross-platform система для полной выгрузки, структурированного хранения, поиска и визуализации истории чатов из веб-интерфейсов нейросетей.

Архитектурная спецификация: [ARCHITECTURE.md](./ARCHITECTURE.md).

## Структура

- `crates/core` — доменная модель (`ChatDocument`, `MessageNode`, `ChatAnnotation`, `Manifest`), атомарный File-First I/O, парсеры, экспорт в Markdown.
- `crates/widgets` — Vendor Harvester, HTML-рерайтер, изолированный Axum-сервер виджетов (отдельный origin + `sandbox="allow-scripts allow-same-origin"` + `connect-src 'none'`).
- `crates/index` — локальный индекс `cache.sqlite` (external-content FTS5 `unicode61 remove_diacritics 0`, File Watcher, расчёт графа, трейт `EmbeddingEngine`).
- `crates/mcp` — встроенный MCP-сервер (`stdio` и `HTTP/SSE`).
- `crates/server` — опциональный headless Axum веб-сервер (`rust-embed` UI + `/api/v1/ingest`).
- `extractors/bulk-cdp` — сборщик истории через Chrome DevTools Protocol (TypeScript + Playwright).
