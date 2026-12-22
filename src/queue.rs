use crate::model::{Assignment, Lane, Progress, actionable, display_points, lane, order_next};
use crate::{Dashboard, INK, MINT, MISSING, PAPER, SUBTLE, SURFACE, browser_call, link};
use nsh_base::button;
use nsh_core::prelude::*;

pub fn board(entries: &[Assignment], state: &Progress, ui: Dashboard, show_course: bool) -> View {
    let mut lanes = Lane::ALL.map(|_| Vec::new());
    for entry in entries.iter().filter(|e| actionable(e, state)) {
        lanes[lane(entry, state) as usize].push(entry);
    }
    if lanes.iter().all(Vec::is_empty) {
        return banner(
            "YOUR QUEUE",
            "Nothing pending",
            "No missing or unscored work in this report. You can still check posted scores below.",
        );
    }
    let active = ui.lane.get().unwrap_or_else(|| {
        if !lanes[Lane::Working as usize].is_empty() {
            Lane::Working
        } else if !lanes[Lane::Next as usize].is_empty() {
            Lane::Next
        } else {
            Lane::TurnedIn
        }
    });
    if active == Lane::Next {
        order_next(&mut lanes[Lane::Next as usize]);
    }
    let tabs = Lane::ALL.map(|column| {
        let selected = column == active;
        button()
            .flex_1()
            .items_center()
            .gap_1()
            .rounded(px(12.0))
            .py_2()
            .bg(rgb(if selected { 0x373659 } else { SURFACE }))
            .on_press(move || ui.lane.set(Some(column)))
            .child(
                text(lanes[column as usize].len().to_string())
                    .text_lg()
                    .font_weight(FontWeight::BOLD)
                    .text_color(rgb(if selected { 0xd2c8ff } else { PAPER })),
            )
            .child(
                text(column.title())
                    .text_size(px(12.0))
                    .text_color(rgb(if selected { PAPER } else { SUBTLE })),
            )
    });
    let mut section = view().gap_3();
    let lane_cards = &lanes[active as usize];
    let missing = if active == Lane::Next {
        lane_cards.iter().take_while(|entry| entry.missing).count()
    } else {
        0
    };
    let can_filter = missing > 0 && missing < lane_cards.len();
    let filtered = can_filter && ui.missing_only.get();
    let visible = if filtered {
        &lane_cards[..missing]
    } else {
        lane_cards.as_slice()
    };
    let mut cards = visible.iter();
    if active != Lane::TurnedIn
        && let Some(first) = cards.next()
    {
        let title = match (active, first.missing) {
            (Lane::Working, _) => "IN PROGRESS",
            (_, true) => "START HERE  /  MISSING",
            _ => "UP NEXT  /  UNSCORED",
        };
        let note = if active == Lane::Working {
            ""
        } else if first.missing {
            "Check that late work is accepted."
        } else {
            "Already submitted? Mark it turned in here."
        };
        section = section.child(
            banner(title, &first.title, &details(first, show_course))
                .child((!note.is_empty()).then(|| text(note).text_sm().text_color(rgb(0x244856))))
                .child(controls(first, active, ui, true)),
        );
    }
    section = section
        .child(view().flex_row().gap_2().child(tabs))
        .child(can_filter.then(|| {
            let label = if filtered {
                format!("Show all work ({})", lane_cards.len())
            } else {
                format!("Show missing only ({missing})")
            };
            view()
                .flex_row()
                .child(link(label, move || ui.missing_only.set(!filtered)))
        }));
    if lane_cards.is_empty() {
        section = section.child(
            text(match active {
                Lane::Next => "No work waiting in Do Next.",
                Lane::Working => "Start a task from Do Next to see it here.",
                Lane::TurnedIn => "Work you mark turned in will appear here.",
            })
            .text_color(rgb(SUBTLE)),
        );
    } else if cards.len() > 0 {
        section = section.child(
            text(match active {
                Lane::Next => "Also in your queue",
                Lane::Working => "Also in progress",
                Lane::TurnedIn => "Your checklist",
            })
            .font_weight(FontWeight::BOLD),
        );
    }
    section
        .child(
            cards
                .map(|entry| {
                    view()
                        .gap_2()
                        .p_3()
                        .bg(rgb(SURFACE))
                        .rounded(px(14.0))
                        .child(text(entry.title.clone()).font_weight(FontWeight::BOLD))
                        .child(
                            text(details(entry, show_course))
                                .text_sm()
                                .text_color(rgb(SUBTLE)),
                        )
                        .child(entry.missing.then(|| {
                            text("Missing in Skyward")
                                .text_sm()
                                .text_color(rgb(MISSING))
                        }))
                        .child(controls(entry, active, ui, false))
                })
                .collect::<Vec<_>>(),
        )
        .child(
            text("Your checklist only. Submit work through school.")
                .text_size(px(12.0))
                .text_color(rgb(SUBTLE)),
        )
}

pub fn banner(label: &str, title: &str, context: &str) -> View {
    view()
        .rounded(px(20.0))
        .bg(rgb(MINT))
        .p_4()
        .gap_2()
        .text_color(rgb(INK))
        .child(
            text(label.to_owned())
                .text_size(px(11.0))
                .font_weight(FontWeight::BOLD)
                .text_color(rgb(0x225052)),
        )
        .child(
            text(title.to_owned())
                .text_2xl()
                .font_weight(FontWeight::BOLD),
        )
        .child(text(context.to_owned()).text_sm().text_color(rgb(0x183643)))
}

pub fn details(entry: &Assignment, show_course: bool) -> String {
    let due = if entry.due.is_empty() {
        "No due date".into()
    } else {
        format!("Due {}", entry.due)
    };
    let points = display_points(&entry.points);
    if !show_course || entry.course.is_empty() {
        format!("{due}  /  {points}")
    } else {
        format!("{}  /  {due}  /  {points}", entry.course)
    }
}

fn controls(entry: &Assignment, column: Lane, ui: Dashboard, featured: bool) -> View {
    let actions = match column {
        Lane::Next => [("Start", Lane::Working), ("Mark turned in", Lane::TurnedIn)],
        Lane::Working => [
            ("Mark turned in", Lane::TurnedIn),
            ("Back to do next", Lane::Next),
        ],
        Lane::TurnedIn => [("Resume", Lane::Working), ("Back to do next", Lane::Next)],
    };
    view().flex_row().flex_wrap().gap_2().child(
        actions
            .into_iter()
            .enumerate()
            .map(|(i, (label, target))| {
                let key = entry.key.clone();
                let (bg, fg) = match (featured, i) {
                    (true, 0) => (INK, PAPER),
                    (true, _) => (0xa5f5dc, INK),
                    (false, 0) => (0x494679, PAPER),
                    _ => (0x2b354e, PAPER),
                };
                button()
                    .bg(rgb(bg))
                    .rounded(px(10.0))
                    .px_3()
                    .py_2()
                    .items_center()
                    .child(
                        text(label)
                            .text_sm()
                            .font_weight(FontWeight::BOLD)
                            .text_color(rgb(fg)),
                    )
                    .on_press(move || {
                        let mut next = ui.progress.get();
                        next.insert(key.clone(), target);
                        let saved = serde_json::to_string(&next)
                            .is_ok_and(|value| browser_call("saveClassQueue", &[value]));
                        if saved {
                            ui.progress.set(next);
                            ui.lane.set((target != Lane::TurnedIn).then_some(target));
                        }
                        ui.error.set(!saved);
                    })
            })
            .collect::<Vec<_>>(),
    )
}
