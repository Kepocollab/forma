//! OpenUI Lang program for a parsed plan, byte for byte with `src/plan/planProgram.ts`.

use super::dates::iso_for_day;
use super::names::pascal;
use super::prompt::{ParsedPlan, TaskSpec};
use crate::json::quote;

struct Slot {
    start: i64,
    end: i64,
}

/// Forward pass (start = latest predecessor end + 1, inclusive end). Parser output only
/// references earlier tasks, so one ordered pass is a topological pass.
fn schedule(tasks: &[TaskSpec]) -> Vec<Slot> {
    let mut slots: Vec<Slot> = Vec::with_capacity(tasks.len());
    for task in tasks {
        let start = task
            .after
            .iter()
            .filter_map(|dep| tasks.iter().position(|other| other.id == *dep))
            .filter(|index| *index < slots.len())
            .map(|index| slots[index].end + 1)
            .fold(1, i64::max);
        let days = if task.fixed { 1 } else { task.days };
        slots.push(Slot { start, end: start + days - 1 });
    }
    slots
}

fn sink(tasks: &[TaskSpec], slots: &[Slot]) -> usize {
    let has_successor = |id: &str| tasks.iter().any(|task| task.after.iter().any(|dep| dep == id));
    let mut sink = tasks.len() - 1;
    for (index, task) in tasks.iter().enumerate() {
        if has_successor(&task.id) {
            continue;
        }
        if has_successor(&tasks[sink].id) || slots[index].end >= slots[sink].end {
            sink = index;
        }
    }
    sink
}

fn critical(tasks: &[TaskSpec], slots: &[Slot], index: usize, out: &mut Vec<usize>) {
    if out.contains(&index) {
        return;
    }
    out.push(index);
    for dep in &tasks[index].after {
        if let Some(parent) = tasks.iter().position(|task| task.id == *dep) {
            if slots[parent].end + 1 == slots[index].start {
                critical(tasks, slots, parent, out);
            }
        }
    }
}

fn default_selection(tasks: &[TaskSpec], slots: &[Slot]) -> String {
    let mut path = Vec::new();
    critical(tasks, slots, sink(tasks, slots), &mut path);
    let mut best: Option<&TaskSpec> = None;
    for (index, task) in tasks.iter().enumerate() {
        if !path.contains(&index) || task.fixed {
            continue;
        }
        if best.map_or(true, |top| task.days > top.days) {
            best = Some(task);
        }
    }
    best.or(tasks.first()).map(|task| task.id.clone()).unwrap_or_default()
}

fn block_scale(tasks: &[TaskSpec]) -> i64 {
    let longest = tasks.iter().map(|task| if task.fixed { 1 } else { task.days }).fold(1, i64::max);
    (longest * 4 + 2).div_euclid(3).max(8)
}

pub fn statement_name(id: &str) -> String {
    format!("t{}", pascal(id))
}

pub fn build_plan_program(plan: &ParsedPlan) -> String {
    let slots = schedule(&plan.tasks);
    let release_day = slots.iter().map(|slot| slot.end).fold(0, i64::max);
    let baseline = iso_for_day(&plan.start, release_day);
    let refs: Vec<String> = plan.tasks.iter().map(|task| statement_name(&task.id)).collect();
    let mut lines = vec![
        "root = Surface([plan])".to_string(),
        format!(
            "plan = ProjectPlan({}, {}, [{}], $view, $selected, {}, {}, {}, $order)",
            quote(&plan.title),
            quote(&plan.start),
            refs.join(", "),
            quote(&baseline),
            quote(plan.lang),
            block_scale(&plan.tasks)
        ),
        "$view = \"diagram\"".to_string(),
        format!("$selected = {}", quote(&default_selection(&plan.tasks, &slots))),
        "$order = \"\"".to_string(),
    ];
    for task in &plan.tasks {
        let name = pascal(&task.id);
        if !task.fixed {
            lines.push(format!("$d{name} = {}", task.days));
        }
        lines.push(format!("$s{name} = {}", quote(task.status)));
        let days = if task.fixed { "1".to_string() } else { format!("$d{name}") };
        let after: Vec<String> = task.after.iter().map(|dep| quote(dep)).collect();
        lines.push(format!(
            "{} = PlanTask({}, {}, {days}, [{}], $s{name}, {}{})",
            statement_name(&task.id),
            quote(&task.id),
            quote(&task.name),
            after.join(", "),
            quote(task.icon),
            if task.fixed { ", true" } else { "" }
        ));
    }
    lines.join("\n")
}
