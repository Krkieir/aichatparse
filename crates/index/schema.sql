PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Метаданные чатов + кэш файлового состояния для инкрементальной синхронизации
-- Примечание: нормализация "ё -> е" выполняется на стороне Rust при индексации и поиске.
CREATE TABLE IF NOT EXISTS chats (
    chat_id            TEXT PRIMARY KEY,
    external_id        TEXT NOT NULL,
    provider           TEXT NOT NULL,
    title              TEXT NOT NULL,
    custom_title       TEXT,
    model              TEXT,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL,
    source_url         TEXT,
    content_hash       TEXT NOT NULL,
    message_count      INTEGER NOT NULL DEFAULT 0,
    attachment_count   INTEGER NOT NULL DEFAULT 0,
    widget_count       INTEGER NOT NULL DEFAULT 0,
    chat_mtime_ns      INTEGER NOT NULL,
    chat_size_bytes    INTEGER NOT NULL,
    ann_mtime_ns       INTEGER,
    ann_size_bytes     INTEGER,
    notes_md           TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_chats_provider ON chats(provider);
CREATE INDEX IF NOT EXISTS idx_chats_updated_at ON chats(updated_at DESC);

-- Сообщения для быстрого доступа и external-content FTS5
CREATE TABLE IF NOT EXISTS messages (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id            TEXT NOT NULL REFERENCES chats(chat_id) ON DELETE CASCADE,
    node_id            TEXT NOT NULL,
    role               TEXT NOT NULL,
    is_active_branch   INTEGER NOT NULL DEFAULT 1,
    timestamp          TEXT,
    thinking           TEXT NOT NULL DEFAULT '',
    content_md         TEXT NOT NULL DEFAULT '',
    UNIQUE(chat_id, node_id)
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_id ON messages(chat_id);

-- External-content FTS5 по сообщениям (O(1) обновление по rowid, без дублирования текста)
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
    content_md,
    thinking,
    content = 'messages',
    content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 0'
);

CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
    INSERT INTO messages_fts(rowid, content_md, thinking)
    VALUES (new.id, new.content_md, new.thinking);
END;

CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
    INSERT INTO messages_fts(messages_fts, rowid, content_md, thinking)
    VALUES ('delete', old.id, old.content_md, old.thinking);
END;

CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
    INSERT INTO messages_fts(messages_fts, rowid, content_md, thinking)
    VALUES ('delete', old.id, old.content_md, old.thinking);
    INSERT INTO messages_fts(rowid, content_md, thinking)
    VALUES (new.id, new.content_md, new.thinking);
END;

-- External-content FTS5 по метаданным и заметкам чата
CREATE VIRTUAL TABLE IF NOT EXISTS chats_fts USING fts5(
    title,
    custom_title,
    notes_md,
    content = 'chats',
    content_rowid = 'rowid',
    tokenize = 'unicode61 remove_diacritics 0'
);

CREATE TRIGGER IF NOT EXISTS chats_ai AFTER INSERT ON chats BEGIN
    INSERT INTO chats_fts(rowid, title, custom_title, notes_md)
    VALUES (new.rowid, new.title, COALESCE(new.custom_title, ''), new.notes_md);
END;

CREATE TRIGGER IF NOT EXISTS chats_ad AFTER DELETE ON chats BEGIN
    INSERT INTO chats_fts(chats_fts, rowid, title, custom_title, notes_md)
    VALUES ('delete', old.rowid, old.title, COALESCE(old.custom_title, ''), old.notes_md);
END;

CREATE TRIGGER IF NOT EXISTS chats_au AFTER UPDATE ON chats BEGIN
    INSERT INTO chats_fts(chats_fts, rowid, title, custom_title, notes_md)
    VALUES ('delete', old.rowid, old.title, COALESCE(old.custom_title, ''), old.notes_md);
    INSERT INTO chats_fts(rowid, title, custom_title, notes_md)
    VALUES (new.rowid, new.title, COALESCE(new.custom_title, ''), new.notes_md);
END;

-- Теги из annotations/
CREATE TABLE IF NOT EXISTS chat_tags (
    chat_id TEXT NOT NULL REFERENCES chats(chat_id) ON DELETE CASCADE,
    tag     TEXT NOT NULL,
    PRIMARY KEY (chat_id, tag)
);

CREATE INDEX IF NOT EXISTS idx_chat_tags_tag ON chat_tags(tag);

-- Рёбра графа связей.
-- Для неориентированных рёбер ('semantic', 'tag') канонический порядок: source_chat_id < target_chat_id.
CREATE TABLE IF NOT EXISTS graph_edges (
    source_chat_id TEXT NOT NULL REFERENCES chats(chat_id) ON DELETE CASCADE,
    target_chat_id TEXT NOT NULL REFERENCES chats(chat_id) ON DELETE CASCADE,
    edge_type      TEXT NOT NULL, -- 'semantic' | 'manual' | 'tag'
    weight         REAL NOT NULL,
    label          TEXT,
    PRIMARY KEY (source_chat_id, target_chat_id, edge_type),
    CHECK (edge_type NOT IN ('semantic', 'tag') OR source_chat_id < target_chat_id)
);

CREATE INDEX IF NOT EXISTS idx_graph_edges_target ON graph_edges(target_chat_id);

-- Задел под Фазу 5 (локальные векторы: fastembed-rs / sqlite-vec)
CREATE TABLE IF NOT EXISTS embedding_meta (
    chat_id      TEXT NOT NULL REFERENCES chats(chat_id) ON DELETE CASCADE,
    node_id      TEXT NOT NULL,
    model_name   TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    dim          INTEGER NOT NULL,
    vector_blob  BLOB NOT NULL,
    PRIMARY KEY (chat_id, node_id, model_name)
);
