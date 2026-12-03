//! Local SQLite FTS5 index, File Watcher, graph builder, and EmbeddingEngine trait.
//!
//! Full-text indexing uses external-content FTS5 tables (`messages_fts`, `chats_fts`)
//! with `tokenize = 'unicode61 remove_diacritics 0'` and Rust-side `ё -> е` normalization.

pub const SCHEMA_SQL: &str = include_str!("../schema.sql");
