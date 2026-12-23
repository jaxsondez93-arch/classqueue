use crate::model::{
    Assignment, DisplayedPoints, Lane, Progress, actionable, display_points, lane, order_next,
};
use crate::{Dashboard, INK, MINT, PAPER, SUBTLE, SURFACE, WARNING, browser_call, link};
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
        let note = match (active, first.missing) {
            (Lane::Working, true) => "Missing in Skyward",
            (Lane::Working, false) => "",
            (_, true) => "Check that late work is accepted.",
            _ => "Already submitted? Mark it turned in here.",
        };
        section = section.child(
            banner_frame(title, &first.title)
                .child(assignment_info(
                    first,
                    display_points(&first.points),
                    show_course,
                    ui,
                    true,
                ))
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
                        .child(assignment_info(
                            entry,
                            display_points(&entry.points),
                            show_course,
                            ui,
                            false,
                        ))
                        .child(entry.missing.then(|| {
                            text("Missing in Skyward")
                                .text_sm()
                                .text_color(rgb(WARNING))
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
    banner_frame(label, title).child(text(context.to_owned()).text_sm().text_color(rgb(0x183643)))
}

fn banner_frame(label: &str, title: &str) -> View {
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
}

pub fn assignment_info(
    entry: &Assignment,
    points: DisplayedPoints<'_>,
    show_course: bool,
    ui: Dashboard,
    featured: bool,
) -> impl IntoElement {
    let due = if entry.due.is_empty() {
        "No due date".into()
    } else {
        format!("Due {}", entry.due)
    };
    let summary = if !show_course || entry.course.is_empty() {
        format!("{due}  /  {points}")
    } else {
        format!("{}  /  {due}  /  {points}", entry.course)
    };
    let color = if featured { 0x183643 } else { SUBTLE };
    let summary = text(summary).text_sm().text_color(rgb(color));
    let category = entry
        .category
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty());
    let percent = points.percent();
    let absent = entry.absent.then(|| {
        text("Absent in Skyward")
            .text_sm()
            .text_color(rgb(if featured { color } else { WARNING }))
    });
    if category.is_none()
        && points.reported.is_none()
        && percent.is_none()
        && entry.letter_grade.is_none()
        && entry.attempts.is_none()
    {
        return if absent.is_some() {
            view().gap_1().child(summary).child(absent).into_element()
        } else {
            summary.into_element()
        };
    }

    let open = ui
        .expanded_detail
        .with(|key| key.as_deref() == Some(entry.key.as_str()));
    let label = if open { "Hide details" } else { "Details" };
    let key = entry.key.clone();
    view()
        .gap_1()
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .child(summary.flex_1().min_w(px(0.0)))
                .child(
                    button()
                        .flex_none()
                        .h(px(26.0))
                        .justify_center()
                        .accessibility_label(SharedString::from(format!(
                            "{label} for {}",
                            entry.title
                        )))
                        .accessibility_state(AccessibilityState {
                            expanded: Some(open),
                            ..AccessibilityState::default()
                        })
                        .on_press(move || ui.expanded_detail.set((!open).then(|| key.clone())))
                        .child(
                            text(label)
                                .text_size(px(12.0))
                                .font_weight(FontWeight::BOLD)
                                .text_color(rgb(if featured { INK } else { MINT })),
                        ),
                ),
        )
        .child(absent)
        .child(open.then(|| {
            let detail = |value: String| text(value).text_sm().text_color(rgb(color));
            view()
                .gap_1()
                .child(category.map(|name| detail(format!("Category: {name}"))))
                .child(percent.map(|percent| detail(format!("Score: {percent:.2}%"))))
                .child(
                    entry
                        .letter_grade
                        .as_deref()
                        .map(|grade| detail(format!("Letter grade: {grade}"))),
                )
                .child(
                    entry
                        .attempts
                        .as_deref()
                        .map(|attempts| detail(format!("Attempts: {attempts}"))),
                )
                .child(
                    points
                        .reported
                        .map(|reported| detail(format!("Skyward reports: {reported}"))),
                )
        }))
        .into_element()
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
