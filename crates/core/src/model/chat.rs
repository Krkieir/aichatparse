use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

use crate::CoreError;

pub type ChatId = String;
pub type NodeId = String;
pub type Sha256Hex = String;

pub const CURRENT_CHAT_SCHEMA: u32 = 1;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Gemini,
    ChatGpt,
    Claude,
    DeepSeek,
    Other,
}

impl Provider {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Gemini => "gemini",
            Self::ChatGpt => "chatgpt",
            Self::Claude => "claude",
            Self::DeepSeek => "deepseek",
            Self::Other => "other",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    User,
    Assistant,
    System,
    Tool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WidgetKind {
    Html,
    Svg,
    Canvas,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AttachmentRef {
    pub id: String,
    pub sha256: Sha256Hex,
    pub filename: String,
    pub mime_type: String,
    pub size_bytes: u64,
    /// Relative path inside <ARCHIVE_DIR>, e.g. "assets/media/<sha256>.png"
    pub relative_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WidgetRef {
    pub id: String,
    pub sha256: Sha256Hex,
    pub title: Option<String>,
    pub kind: WidgetKind,
    /// Relative path inside <ARCHIVE_DIR>, e.g. "widgets/<sha256>.html"
    pub relative_path: String,
    #[serde(default)]
    pub vendor_hashes: Vec<Sha256Hex>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct UnknownBlock {
    pub context: String,
    pub raw: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MessageNode {
    pub id: NodeId,
    pub parent_id: Option<NodeId>,
    pub children_ids: Vec<NodeId>,
    pub role: Role,
    pub timestamp: Option<DateTime<Utc>>,
    pub thinking: Option<String>,
    pub content_md: String,
    #[serde(default)]
    pub attachments: Vec<AttachmentRef>,
    #[serde(default)]
    pub widgets: Vec<WidgetRef>,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub metadata: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ChatDocument {
    pub schema_version: u32,
    /// Composite identifier: "<provider>_<external_id>"
    pub id: ChatId,
    /// Provider-native chat identifier
    pub external_id: String,
    pub provider: Provider,
    pub title: String,
    pub model: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub source_url: Option<String>,
    /// SHA-256 over canonical chat payload excluding `content_hash` and `updated_at`
    pub content_hash: Sha256Hex,
    pub root_ids: Vec<NodeId>,
    pub active_leaf_id: Option<NodeId>,
    /// BTreeMap guarantees deterministic key ordering in JSON serialization
    pub nodes: BTreeMap<NodeId, MessageNode>,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub metadata: Value,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unknown_blocks: Vec<UnknownBlock>,
}

/// Canonical projection of `ChatDocument` excluding `content_hash` and `updated_at`.
#[derive(Serialize)]
struct CanonicalChatView<'a> {
    schema_version: u32,
    id: &'a ChatId,
    external_id: &'a str,
    provider: Provider,
    title: &'a str,
    model: &'a Option<String>,
    created_at: &'a DateTime<Utc>,
    source_url: &'a Option<String>,
    root_ids: &'a Vec<NodeId>,
    active_leaf_id: &'a Option<NodeId>,
    nodes: &'a BTreeMap<NodeId, MessageNode>,
    #[serde(skip_serializing_if = "Value::is_null")]
    metadata: &'a Value,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    unknown_blocks: &'a Vec<UnknownBlock>,
}

impl ChatDocument {
    /// Computes deterministic SHA-256 over canonical chat content without `content_hash` and `updated_at`.
    pub fn compute_content_hash(&self) -> Result<Sha256Hex, CoreError> {
        let view = CanonicalChatView {
            schema_version: self.schema_version,
            id: &self.id,
            external_id: &self.external_id,
            provider: self.provider,
            title: &self.title,
            model: &self.model,
            created_at: &self.created_at,
            source_url: &self.source_url,
            root_ids: &self.root_ids,
            active_leaf_id: &self.active_leaf_id,
            nodes: &self.nodes,
            metadata: &self.metadata,
            unknown_blocks: &self.unknown_blocks,
        };
        let canonical_json = serde_json::to_vec(&view)?;
        let digest = Sha256::digest(&canonical_json);
        Ok(hex::encode(digest))
    }

    pub fn refresh_content_hash(&mut self) -> Result<(), CoreError> {
        self.content_hash = self.compute_content_hash()?;
        Ok(())
    }
}
