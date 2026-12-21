use crate::model::{Assignment, Lane, Progress, actionable, display_points, lane, recommendation};
use crate::{Dashboard, INK, MINT, PAPER, SUBTLE, SURFACE, browser_call};
use nsh_base::button;
use nsh_core::prelude::*;

pub fn board(entries: &[Assignment], state: &Progress, ui: Dashboard) -> View {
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
        recommendation(entries, state).map_or_else(
            || {
                if lanes[Lane::Next as usize].is_empty() {
                    Lane::TurnedIn
                } else {
                    Lane::Next
                }
            },
            |e| lane(e, state),
        )
    });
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
    let cards = &lanes[active as usize];
    let featured = match active {
        Lane::Next => cards.iter().position(|entry| entry.missing).unwrap_or(0),
        Lane::Working => 0,
        Lane::TurnedIn => cards.len(),
    };
    if let Some(first) = cards.get(featured) {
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
            banner(title, &first.title, &details(first))
                .child((!note.is_empty()).then(|| text(note).text_sm().text_color(rgb(0x244856))))
                .child(controls(first, active, ui, true)),
        );
    }
    section = section.child(view().flex_row().gap_2().child(tabs));
    if cards.is_empty() {
        section = section.child(
            text(match active {
                Lane::Next => "No work waiting in Do Next.",
                Lane::Working => "Start a task from Do Next to see it here.",
                Lane::TurnedIn => "Work you mark turned in will appear here.",
            })
            .text_color(rgb(SUBTLE)),
        );
    } else if cards.len() > usize::from(featured < cards.len()) {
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
                .iter()
                .enumerate()
                .filter(|(index, _)| *index != featured)
                .map(|(_, entry)| {
                    view()
                        .gap_2()
                        .p_3()
                        .bg(rgb(SURFACE))
                        .rounded(px(14.0))
                        .child(text(entry.title.clone()).font_weight(FontWeight::BOLD))
                        .child(text(details(entry)).text_sm().text_color(rgb(SUBTLE)))
                        .child(entry.missing.then(|| {
                            text("Missing in Skyward")
                                .text_sm()
                                .text_color(rgb(0xffce91))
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
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .child(
                    view()
                        .flex_1()
                        .min_w(px(0.0))
                        .gap_2()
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
                        ),
                )
                .child(image("./icons/flight.svg").size(px(74.0))),
        )
        .child(text(context.to_owned()).text_sm().text_color(rgb(0x183643)))
}

pub fn details(entry: &Assignment) -> String {
    let due = if entry.due.is_empty() {
        "No due date".into()
    } else {
        format!("Due {}", entry.due)
    };
    let points = display_points(&entry.points);
    if entry.course.is_empty() {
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
