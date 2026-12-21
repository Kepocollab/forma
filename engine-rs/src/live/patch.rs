//! Patch-mode prompt construction for `POST /api/live` (`mode: "patch"`).

use crate::json::Json;

pub(crate) const PATCH_ADDENDUM: &str = "\
PATCH MODE — surgical refinement of the current surface (the previous assistant message).\n\
Return ONLY the 2-6 OpenUI Lang statements that change or are added (plus the updated container statement, e.g. `root = Surface([...])` or its board line, if you add a child reference) so the host can merge them into the living surface in place.\n\
NEVER repeat untouched statements, NEVER wrap in Markdown fences or add prose, and preserve existing `$state` variable names across all 36 Outils unless you intentionally add new ones.\n\
NEVER drop untouched children from `root = Surface([...])`. When refining an existing block, patch its existing variable names in place: update `WeightedMatrix` criteria/candidates by their existing statement names (keeping untouched `MatrixCriterion`/`MatrixCandidate` rows), `BudgetSplit` slices by their existing `BudgetSlice` names, `NotebookBoard` lines in place, any `ChecklistBoard`/`TimelineBoard`/`DataTable` row under its existing statement name, id, and `$binding`, and any TRAIT Canvas block (`TranslateCard`, `GlossCard`, `InkScene`/`InkPath`/`InkCallout`, `ScatterPlot`/`ScatterPoint`, `StepFlow`/`FlowNode`, `AnnotatedExcerpt`/`TextSpan`, `AxisCompare`/`AxisRow`, `LiveFormula`/`FormulaVar`) preserving its `$focus`/`$selected`/`$active`/`$values` state variable.\n\
When patching a component whose array items were written inline, keep every unchanged item inline or declare every symbol referenced in the array.\n\
Do not reattach a patched child row to `root`.\n\
Match the user domain and units verbatim, and keep every statement on a single line.";

const MAX_STATE_CHARS: usize = 6_000;

fn field<'a>(payload: &'a Json, key: &str) -> &'a str {
    payload.get(key).and_then(Json::as_str).map(str::trim).unwrap_or("")
}
/// The natural-language instruction: `instruction`, else `label`, else prompt.
pub(crate) fn instruction_of<'a>(payload: &'a Json, prompt: &'a str) -> &'a str {
    let instruction = field(payload, "instruction");
    if !instruction.is_empty() {
        return instruction;
    }
    let label = field(payload, "label");
    if !label.is_empty() {
        label
    } else {
        prompt
    }
}

pub(crate) fn is_patch(payload: &Json) -> bool {
    field(payload, "mode") == "patch"
}
/// Serialized live `$state` (clipped), or empty when absent/empty.
pub(crate) fn serialize_live_state(payload: &Json) -> String {
    match payload.get("liveState") {
        Some(Json::Obj(entries)) if !entries.is_empty() => clip(&payload.get("liveState").unwrap().to_json_string()),
        _ => String::new(),
    }
}
/// Concise user message combining instruction, patch id and live state.
pub(crate) fn patch_user_message(payload: &Json, prompt: &str) -> String {
    let mut parts = vec![format!("Patch the current surface in place: {}", instruction_of(payload, prompt))];
    let patch_id = field(payload, "patchId");
    if !patch_id.is_empty() {
        parts.push(format!("Patch id: {patch_id}"));
    }
    let state = serialize_live_state(payload);
    if !state.is_empty() {
        parts.push(format!("Live $state: {state}"));
    }
    parts.push("Return only the changed or added OpenUI Lang statements (plus the updated container statement if you add a child), with no fences or prose.".to_string());
    parts.join("\n")
}
fn clip(text: &str) -> String {
    if text.chars().count() <= MAX_STATE_CHARS {
        return text.to_string();
    }
    let mut out: String = text.chars().take(MAX_STATE_CHARS).collect();
    out.push('…');
    out
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn patch_message_combines_instruction_id_and_state() {
        let payload = Json::parse(r#"{"mode":"patch","patchId":"add-train-option","instruction":"Add a threshold session","liveState":{"$weeklyKm":32}}"#).unwrap();
        assert!(is_patch(&payload));
        let message = patch_user_message(&payload, "ignored");
        assert!(message.contains("Add a threshold session"), "{message}");
        assert!(message.contains("Patch id: add-train-option"), "{message}");
        assert!(message.contains("\"$weeklyKm\":32"), "{message}");
        assert!(PATCH_ADDENDUM.contains("NEVER repeat untouched statements"));
        assert!(!PATCH_ADDENDUM.contains("SectionGrid"));
        assert!(!PATCH_ADDENDUM.contains("SpatialBoard"));
        assert!(!PATCH_ADDENDUM.contains("$layout"));
        assert!(PATCH_ADDENDUM.contains("WeightedMatrix"));
        assert!(PATCH_ADDENDUM.contains("BudgetSplit"));
        assert!(PATCH_ADDENDUM.contains("NotebookBoard"));
        for sym in ["TranslateCard", "GlossCard", "InkScene", "ScatterPlot", "StepFlow", "AnnotatedExcerpt", "AxisCompare", "LiveFormula", "$focus", "$selected", "$active", "$values"] {
            assert!(PATCH_ADDENDUM.contains(sym), "missing {sym}");
        }
    }
    #[test] fn label_falls_back_when_instruction_missing_and_state_clips() {
        let payload = Json::parse(r#"{"label":"Switch to euros","liveState":{"$x":1}}"#).unwrap();
        assert_eq!(instruction_of(&payload, "prompt"), "Switch to euros");
        let big = Json::parse(&format!(r#"{{"liveState":{{"$blob":"{}"}}}}"#, "x".repeat(7_000))).unwrap();
        assert!(serialize_live_state(&big).chars().count() <= MAX_STATE_CHARS + 1);
    }
}
