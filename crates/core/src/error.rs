use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("Invalid relative path (path traversal rejected): {0}")]
    InvalidPath(String),

    #[error("Unsupported schema version {found} for {entity} (max supported: {max_supported})")]
    UnsupportedSchemaVersion {
        entity: &'static str,
        found: u32,
        max_supported: u32,
    },
}
