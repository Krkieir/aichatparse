use std::fs::{self, File};
use std::io::Write;
use std::path::Path;

use crate::CoreError;

/// Atomically writes `bytes` to `target`:
/// 1. Ensures parent directory exists.
/// 2. Writes to `<target>.tmp`.
/// 3. Calls `sync_all()` on the temporary file.
/// 4. Atomically renames `<target>.tmp` -> `<target>`.
pub fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), CoreError> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }

    let tmp_name = match target.file_name().and_then(|n| n.to_str()) {
        Some(name) => format!(".{name}.tmp"),
        None => ".tmp".to_string(),
    };
    let tmp_path = target.with_file_name(tmp_name);

    {
        let mut file = File::create(&tmp_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }

    fs::rename(&tmp_path, target)?;
    Ok(())
}
