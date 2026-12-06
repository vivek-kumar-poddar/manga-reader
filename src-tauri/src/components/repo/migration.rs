use crate::db::{
    DbError, DbResult, DbState, LegacyBackupPayload, MangaRecord, import_legacy_library_tx,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RawLegacyMigrationInput {
    #[serde(default)]
    pub titles: Vec<serde_json::Value>,
    #[serde(default)]
    pub settings: Option<serde_json::Value>,
}

pub fn prepare_legacy_payload(input: RawLegacyMigrationInput) -> DbResult<LegacyBackupPayload> {
    if input.titles.is_empty() && input.settings.is_none() {
        return Ok(LegacyBackupPayload {
            manga: Vec::new(),
            settings: serde_json::json!({}),
        });
    }

    let mut local_paths_by_id: HashMap<String, String> = HashMap::new();
    for item in &input.titles {
        if let Some(obj) = item.as_object() {
            if let (Some(id_val), Some(lp_val)) = (
                obj.get("id").and_then(|v| v.as_str()),
                obj.get("localPath").and_then(|v| v.as_str()),
            ) {
                let id_trim = id_val.trim();
                let lp_trim = lp_val.trim();
                if !id_trim.is_empty() && !lp_trim.is_empty() {
                    local_paths_by_id.insert(id_trim.to_string(), lp_trim.to_string());
                }
            }
        }
    }

    let raw_payload = serde_json::json!({
        "version": 2,
        "manga": input.titles,
        "settings": input.settings.unwrap_or_else(|| serde_json::json!({})),
    });

    let parsed: crate::validation::BackupPayload = serde_json::from_value(raw_payload)
        .map_err(|e| DbError::Validation(format!("Invalid backup JSON structure: {e}")))?;
    let validated =
        crate::validation::validate_backup_payload(parsed).map_err(DbError::Validation)?;
    let normalized_settings = crate::validation::normalize_settings(&validated.settings);

    let mut manga: Vec<MangaRecord> = validated.manga.into_iter().map(MangaRecord::from).collect();
    for m in &mut manga {
        if m.local_path
            .as_deref()
            .map(|s| s.trim().is_empty())
            .unwrap_or(true)
        {
            if let Some(saved_lp) = local_paths_by_id.get(&m.id) {
                m.local_path = Some(saved_lp.clone());
            }
        }
    }

    Ok(LegacyBackupPayload {
        manga,
        settings: normalized_settings,
    })
}

pub async fn migrate_legacy_library(
    db: &DbState,
    input: RawLegacyMigrationInput,
) -> DbResult<bool> {
    let payload = tauri::async_runtime::spawn_blocking(move || prepare_legacy_payload(input))
        .await
        .map_err(|e| DbError::Task(format!("Legacy migration preparation failed: {e}")))??;

    db.write(move |conn| import_legacy_library_tx(conn, &payload).map(|_| true))
        .await
}
