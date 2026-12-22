use crate::model::{Assignment, Category, Course, Progress};
use crate::{SUBTLE, SURFACE, action, automatic, browser_call, field, planner_ui};
use nsh_core::prelude::*;
use std::collections::BTreeMap;

pub fn panel(
    course: &Course,
    entries: &[Assignment],
    state: &Progress,
    targets: Signal<BTreeMap<String, String>>,
) -> impl IntoElement {
    let scope = course.scope().to_owned();
    let saved = targets.with(|map| map.get(&scope).cloned().unwrap_or_default());
    let draft = signal(saved.clone());
    let error = signal(None::<&str>);
    let expanded = signal(false);
    let categories = course.categories.clone();
    view()
        .bg(rgb(0x162135))
        .rounded(px(14.0))
        .p_3()
        .gap_2()
        .child(text("Grade plan").text_xl().font_weight(FontWeight::BOLD))
        .child(field("My goal (%)", draft, KeyboardType::Decimal))
        .child(action("Save goal", move || {
            let value = draft.get().trim().to_owned();
            if !value.is_empty()
                && !value
                    .parse::<f64>()
                    .is_ok_and(|n| (0.0..=100.0).contains(&n))
            {
                error.set(Some("Enter a percentage from 0 to 100."));
            } else if browser_call("saveTarget", &[scope.clone(), value.clone()]) {
                error.set(None);
                targets.update(|map| {
                    map.insert(scope.clone(), value);
                });
            } else {
                error.set(Some("Could not save this goal in this browser."));
            }
        }))
        .child(dynamic(move || {
            view()
                .child(error.get().map(|e| text(e).text_color(rgb(0xf8d69a))))
                .into_element()
        }))
        .child(match saved.parse::<f64>() {
            Ok(target) => summary(target, automatic::forecast(course, entries, state, target)),
            Err(_) => view().child(text(
                "Use your teacher's cutoff for passing or a B. Save to see your plan.",
            )),
        })
        .child((!categories.is_empty()).then(|| {
            dynamic(move || {
                view()
                    .gap_2()
                    .child(action(
                        if expanded.get() {
                            "Hide grade breakdown"
                        } else {
                            "Grade breakdown"
                        },
                        move || expanded.update(|v| *v = !*v),
                    ))
                    .child(expanded.get().then(|| breakdown(&categories)))
                    .into_element()
            })
        }))
        .child(planner_ui::view(course, entries, draft))
}

fn breakdown(categories: &[Category]) -> View {
    view().gap_2().child(
        categories
            .iter()
            .map(|category| {
                let grade = category.grade();
                let points = if let Some(grade) = &grade {
                    format!(
                        "{} / {} pts · {:.2}%",
                        category.earned, category.possible, grade.percent
                    )
                } else {
                    format!(
                        "{} / {} pts · No percentage",
                        category.earned, category.possible
                    )
                };
                let weight = category.weight.map_or_else(
                    || "Adjusted weight: not reported".into(),
                    |weight| format!("Adjusted weight: {weight}%"),
                );
                view()
                    .gap_1()
                    .rounded(px(10.0))
                    .bg(rgb(SURFACE))
                    .p_2()
                    .child(text(category.name.clone()).font_weight(FontWeight::BOLD))
                    .child(text(points).text_sm())
                    .child(text(weight).text_sm().text_color(rgb(SUBTLE)))
                    .child(
                        grade
                            .and_then(|grade| grade.contribution)
                            .map(|contribution| {
                                text(format!(
                                    "Grade contribution: {contribution:.2} percentage points"
                                ))
                                .text_sm()
                                .text_color(rgb(SUBTLE))
                            }),
                    )
            })
            .collect::<Vec<_>>(),
    )
}

fn summary(target: f64, result: Result<automatic::Forecast, String>) -> View {
    let section = view()
        .gap_2()
        .child(text(format!("Saved goal: {target}%")).text_color(rgb(0x79e6bd)));
    let plan = match result {
        Ok(plan) => plan,
        Err(reason) => return section.child(text(reason).text_color(rgb(0xf8d69a))),
    };
    let tasks = match plan.minimum {
        None => {
            "Even full credit on this work falls short. Ask about additional options.".to_owned()
        }
        Some(items) if items.is_empty() => "No additional work needed in this scenario.".to_owned(),
        Some(items) => format!(
            "Fewest assignments at full credit: {}\n- {}",
            items.len(),
            items.join("\n- ")
        ),
    };
    section
        .child(text(tasks))
        .child(plan.tests_needed.map(|needed| {
            if needed > 100.0 {
                text("Even 100% on the listed tests and quizzes falls short in this scenario.")
                    .text_color(rgb(0xf8d69a))
            } else {
                text(format!(
                    "Tests alone: aim for {:.2}% on each unscored test or quiz.",
                    (needed * 100.0).ceil() / 100.0
                ))
                .text_color(rgb(0x79e6bd))
            }
        }))
        .child(text(plan.assumptions).text_sm().text_color(rgb(0xa6b4c9)))
}
