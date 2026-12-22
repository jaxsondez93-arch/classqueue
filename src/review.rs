use crate::model::{
    Assignment, Course, PendingCourse, Progress, actionable, class_assignments, count_open_missing,
};
use crate::{
    Dashboard, MINT, PAPER, SUBTLE, SURFACE, WARNING, action, field, link, queue::details,
};
use nsh_base::button;
use nsh_core::element::ImageSrc;
use nsh_core::prelude::*;
use std::rc::Rc;

pub fn classes(
    courses: &[Course],
    pending: &[PendingCourse],
    entries: &[Assignment],
    state: &Progress,
    ui: Dashboard,
) -> View {
    view()
        .gap_3()
        .child(
            view()
                .flex_row()
                .items_center()
                .justify_between()
                .child(
                    text("Choose a class")
                        .text_xl()
                        .font_weight(FontWeight::BOLD),
                )
                .child(link("Cancel", move || ui.choosing.set(false))),
        )
        .child(action("All classes", move || ui.select(None)))
        .child(course_list(courses, pending, ui, |scope| {
            count_open_missing(class_assignments(entries, Some(scope)), state)
        }))
}

pub fn grades(courses: &[Course], pending: &[PendingCourse], ui: Dashboard) -> View {
    view().child((!courses.is_empty()).then(|| {
        view()
            .gap_2()
            .child(text("Your classes").text_lg().font_weight(FontWeight::BOLD))
            .child(
                text("Pick a class to set a goal or check a score.")
                    .text_sm()
                    .text_color(rgb(SUBTLE)),
            )
            .child(course_list(courses, pending, ui, |_| 0))
    }))
}

fn grade_ring(grade: &str, percent: &str) -> View {
    let color = match grade.as_bytes().first() {
        Some(b'A') => MINT,
        Some(b'B') => 0x83d5ff,
        Some(b'C') => 0xbdb2ff,
        Some(b'D') => 0xffc48e,
        Some(b'F') => 0xff9cb0,
        _ => SUBTLE,
    };
    let value = percent
        .trim_end_matches('%')
        .parse::<f32>()
        .unwrap_or(0.0)
        .clamp(0.0, 100.0);
    let ring = ImageSrc::svg_markup(&format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44" fill="none" stroke-width="3">
          <circle cx="22" cy="22" r="20" stroke="#37415b" fill="#141a2b"/>
          <circle cx="22" cy="22" r="20" stroke="#{color:06x}" pathLength="100" stroke-dasharray="{value} 100" stroke-linecap="round" transform="rotate(-90 22 22)"/>
        </svg>"##
    ));
    view()
        .size(px(44.0))
        .flex_none()
        .items_center()
        .justify_center()
        .child(
            image(ring)
                .absolute()
                .inset_0()
                .accessibility_elements_hidden(true),
        )
        .child(
            text(grade.to_owned())
                .text_base()
                .font_weight(FontWeight::BOLD)
                .text_color(rgb(color)),
        )
}

fn course_warning(label: impl Into<SharedString>) -> View {
    view()
        .bg(rgb(0x3d2b24))
        .rounded(px(8.0))
        .px_2()
        .py_1()
        .child(
            text(label.into())
                .text_size(px(12.0))
                .text_color(rgb(WARNING)),
        )
}

fn course_list(
    courses: &[Course],
    pending: &[PendingCourse],
    ui: Dashboard,
    count_missing: impl Fn(&str) -> usize,
) -> View {
    view().gap_2().child(
        courses
            .iter()
            .map(|course| {
                let scope = course.scope();
                let missing = count_missing(scope);
                let older = course.has_older_report(pending);
                let scope = scope.to_owned();
                let grade = course.grade_label();
                let percent = course.percent_label();
                let long_mark = grade.chars().count() > 2;
                let badge = if grade.is_empty() || long_mark {
                    "-"
                } else {
                    grade
                };
                button()
                    .flex_row()
                    .items_center()
                    .gap_2()
                    .p_3()
                    .bg(rgb(SURFACE))
                    .rounded(px(16.0))
                    .on_press(move || ui.select(Some(&scope)))
                    .child(grade_ring(badge, &percent))
                    .child(
                        view()
                            .flex_1()
                            .min_w(px(0.0))
                            .pl_1()
                            .gap_1()
                            .child(
                                text(course.name.clone())
                                    .text_sm()
                                    .font_weight(FontWeight::BOLD)
                                    .text_color(rgb(PAPER)),
                            )
                            .child(
                                long_mark.then(|| {
                                    text(grade.to_owned()).text_sm().text_color(rgb(SUBTLE))
                                }),
                            )
                            .child((missing > 0 || older).then(|| {
                                view()
                                    .flex_row()
                                    .flex_wrap()
                                    .gap_1()
                                    .child(
                                        (missing > 0)
                                            .then(|| course_warning(format!("{missing} missing"))),
                                    )
                                    .child(older.then(|| course_warning("Older report")))
                            })),
                    )
                    .child(text(percent).text_sm().text_color(rgb(PAPER)))
                    .child(image("./icons/chevron.svg").size(px(14.0)))
            })
            .collect::<Vec<_>>(),
    )
}

fn graded<'a>(
    entries: &'a [Assignment],
    state: &'a Progress,
) -> impl Iterator<Item = &'a Assignment> {
    entries
        .iter()
        .filter(move |entry| !actionable(entry, state))
}

fn title_matches(title: &str, query: &str) -> bool {
    if query.is_empty() {
        return true;
    }
    if title.is_ascii() {
        title
            .as_bytes()
            .windows(query.len())
            .any(|part| part.eq_ignore_ascii_case(query.as_bytes()))
    } else {
        title.to_lowercase().contains(query)
    }
}

fn scored_cards(entries: &[Assignment], ui: Dashboard) -> View {
    let query = ui.review_query.with(|query| query.trim().to_lowercase());
    let cards = ui.focus.with(|scope| {
        ui.progress.with(|state| {
            graded(class_assignments(entries, scope.as_deref()), state)
                .filter(|entry| title_matches(&entry.title, &query))
                .map(|entry| {
                    view()
                        .bg(rgb(SURFACE))
                        .rounded(px(12.0))
                        .p_3()
                        .gap_1()
                        .child(text(entry.title.clone()).font_weight(FontWeight::BOLD))
                        .child(
                            text(details(entry, scope.is_none()))
                                .text_sm()
                                .text_color(rgb(SUBTLE)),
                        )
                })
                .collect::<Vec<_>>()
        })
    });
    if cards.is_empty() {
        view().child(text("No graded assignments match your search.").text_color(rgb(SUBTLE)))
    } else {
        view().gap_2().child(cards)
    }
}

pub fn count_scored(entries: &[Assignment], state: &Progress) -> usize {
    graded(entries, state).count()
}

pub fn scored(entries: &Rc<Vec<Assignment>>, ui: Dashboard, count: usize) -> View {
    let entries = Rc::clone(entries);
    view()
        .gap_2()
        .child(
            text(format!("Graded work ({count})"))
                .text_xl()
                .font_weight(FontWeight::BOLD),
        )
        .child(field(
            "Search graded assignments",
            ui.review_query,
            KeyboardType::Default,
        ))
        .child(
            text("A zero is a score. Check with your teacher before redoing work.")
                .text_sm()
                .text_color(rgb(SUBTLE)),
        )
        .child(dynamic(move || scored_cards(&entries, ui).into_element()))
}
