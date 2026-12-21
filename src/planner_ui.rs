use std::rc::Rc;

use crate::field;
use crate::model::{Assignment, Course};
use crate::planner::{self, Scenario, Status};
use nsh_core::prelude::view as ui_view;
use nsh_core::prelude::*;

pub fn view(course: &Course, visible: &[Assignment], target: Signal<String>) -> impl IntoElement {
    let name = course.name.clone();
    let known_items = Rc::new(planner::known_items(course, visible));
    let open = signal(false);
    let weighted = signal(false);
    let earned = signal(String::new());
    let completed = signal(String::new());
    let remaining = signal(String::new());
    let rest = signal(String::new());
    let share = signal(String::new());
    dynamic(move || {
        let known_items = Rc::clone(&known_items);
        let is_weighted = weighted.get();
        ui_view().gap_2()
            .child(crate::action(if open.get() { "Hide grade planner" } else { "Try a manual scenario" }, move || open.update(|value| *value = !*value)))
            .child(open.get().then(|| {
                ui_view().gap_2()
                    .child(text(format!("Grade scenario: {name}")).text_xl())
                    .child(text("Enter your teacher's cutoff for a B, passing, or your own goal.").text_color(rgb(0xa6b4c9)))
                    .child(crate::action(if is_weighted { "Switch to points scenario" } else { "Switch to weighted scenario" }, move || weighted.update(|value| *value = !*value)))
                    .child(if is_weighted {
                        ui_view().gap_2()
                            .child(text("Use the remaining tests and quizzes' share of the entire final grade, not the whole category weight.").text_color(rgb(0xa6b4c9)))
                            .child(field("Expected average on everything else (%)", rest, KeyboardType::Decimal))
                            .child(field("Remaining tests' share of final grade (%)", share, KeyboardType::Decimal))
                    } else {
                        ui_view().gap_2()
                            .child(text("Use only if every point counts equally. Include all remaining work, not just tests and quizzes.").text_color(rgb(0xa6b4c9)))
                            .child(field("Points earned so far", earned, KeyboardType::Decimal))
                            .child(field("Completed points possible so far", completed, KeyboardType::Decimal))
                            .child(field("All remaining points possible", remaining, KeyboardType::Decimal))
                    })
                    .child(dynamic(move || {
                        let number = |value: Signal<String>| value.get().trim().parse::<f64>().ok();
                        let result = if is_weighted {
                            match (number(target), number(rest), number(share)) {
                                (Some(t), Some(r), Some(s)) => Some(planner::weighted_plan(t, r, s)),
                                _ => None,
                            }
                        } else {
                            match (number(target), number(earned), number(completed), number(remaining)) {
                                (Some(t), Some(e), Some(c), Some(r)) => Some(planner::plan(Scenario { target_percent: t, earned_points: e, completed_points: c, remaining_points: r })),
                                _ => None,
                            }
                        };
                        let mut section = ui_view().gap_2();
                        match result {
                            None => section = section.child(text("Enter all values to calculate; unknown totals mean no estimate.").text_color(rgb(0xf8d69a))),
                            Some(Err(_)) => section = section.child(text("Use 0-100 for percentages, nonnegative points and a positive remaining total.").text_color(rgb(0xf8d69a))),
                            Some(Ok(plan)) => {
                                let message = match plan.status {
                                    Status::AlreadyMet => "Target is already secured under these assumptions (0% needed).".to_string(),
                                    Status::Attainable => format!("Aim for at least {:.2}% on the remaining work.", (100.0 * plan.required_percent).ceil() / 100.0),
                                    Status::Impossible => format!("Even 100% isn't enough in this scenario: {:.2}% needed. Ask about other work that can still count.", plan.required_percent),
                                };
                                section = section.child(text(message).text_color(rgb(if plan.status == Status::Impossible { 0xf8d69a } else { 0x79e6bd })))
                                    .child(text("Possible tests and quizzes without scores. Check what still counts with your teacher.").text_color(rgb(0xa6b4c9)));
                                if known_items.is_empty() {
                                    section = section.child(text("No matching unscored items found; future work may be missing from the report."));
                                }
                                for item in known_items.iter() {
                                    let due = if item.due.is_empty() { "due date unknown".to_string() } else { format!("due {}", item.due) };
                                    let points = item.possible_points.map_or("points unknown".to_string(), |p| format!("{p} points possible"));
                                    section = section.child(text(format!("{} | {due}; {points}", item.title)));
                                }
                            }
                        }
                        section.into_element()
                    }))
            })).into_element()
    })
}
