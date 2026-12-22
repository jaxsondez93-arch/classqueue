pub mod automatic;
mod goal;
pub mod model;
pub mod planner;
mod planner_ui;
mod queue;
mod review;

use model::{Board, Course, Lane, Progress};
use nsh_base::{button, input};
use nsh_core::prelude::*;
use std::rc::Rc;

const INK: u32 = 0x101423;
const PAPER: u32 = 0xf5f6ff;
const SUBTLE: u32 = 0xaab4ca;
const MINT: u32 = 0x78ebca;
const WARNING: u32 = 0xffce91;
const SURFACE: u32 = 0x1c2336;

#[native_module("classqueue/app")]
fn native(registry: &mut Registry) {
    registry.register::<App>();
}

#[derive(Clone, Copy)]
struct Dashboard {
    focus: Signal<Option<String>>,
    choosing: Signal<bool>,
    planning: Signal<bool>,
    reviewing: Signal<bool>,
    review_query: Signal<String>,
    review_by_loss: Signal<bool>,
    expanded_detail: Signal<Option<String>>,
    lane: Signal<Option<Lane>>,
    missing_only: Signal<bool>,
    progress: Signal<Progress>,
    error: Signal<bool>,
}

impl Dashboard {
    fn select(self, scope: Option<&str>) {
        let saved = browser_call("focusClassQueue", &[scope.unwrap_or_default().to_owned()]);
        self.error.set(!saved);
        if saved {
            self.focus.set(scope.map(str::to_owned));
            self.choosing.set(false);
            self.planning.set(false);
            self.reviewing.set(false);
            self.review_query.set(String::new());
            self.review_by_loss.set(false);
            self.expanded_detail.set(None);
            self.lane.set(None);
            self.missing_only.set(false);
        }
    }
}

#[component]
pub fn App() -> impl IntoElement {
    let loaded = load_board();
    let unreadable = loaded.is_err();
    let board = loaded.unwrap_or_default();
    let content = board.snapshot.map(|mut snapshot| {
        snapshot
            .assignments
            .sort_by(|a, b| (a.scope(), !a.missing).cmp(&(b.scope(), !b.missing)));
        let courses = snapshot.courses;
        let entries = Rc::new(snapshot.assignments);
        let pending = snapshot.pending;
        let targets = signal(board.targets);
        let ui = Dashboard {
            focus: signal(
                board
                    .focused_course
                    .filter(|scope| courses.iter().any(|c| c.scope() == scope)),
            ),
            choosing: signal(false),
            planning: signal(false),
            reviewing: signal(false),
            review_query: signal(String::new()),
            review_by_loss: signal(false),
            expanded_detail: signal(None),
            lane: signal(None),
            missing_only: signal(false),
            progress: signal(board.progress),
            error: signal(false),
        };
        dynamic(move || {
            ui.progress.with(|state| {
                let mut page = view().gap_3().child(ui.error.get().then(|| {
                    text("Couldn't save that change. Try again.").text_color(rgb(WARNING))
                }));
                if ui.choosing.get() {
                    return page
                        .child(review::classes(&courses, &pending, &entries, state, ui))
                        .into_element();
                }
                let selected = ui.focus.get();
                let visible = model::class_assignments(&entries, selected.as_deref());
                let focused = courses
                    .iter()
                    .find(|c| Some(c.scope()) == selected.as_deref());
                page = page.child(navigation(focused, courses.len(), ui));
                if let Some(course) = focused {
                    let target =
                        targets.with(|map| map.get(course.scope()).cloned().unwrap_or_default());
                    page = page.child(course_header(
                        course,
                        &target,
                        ui.planning,
                        course.has_older_report(&pending),
                    ));
                    if ui.planning.get() {
                        return page
                            .child(goal::panel(course, visible, state, targets))
                            .into_element();
                    }
                }
                let reviewing = ui.reviewing.get();
                let graded_count = review::count_scored(visible, state);
                page = page.child((reviewing || graded_count > 0).then(|| {
                    let label = if reviewing {
                        "Back to work queue".to_owned()
                    } else {
                        format!("Review graded work ({graded_count})")
                    };
                    view()
                        .flex_row()
                        .child(link(label, move || ui.reviewing.set(!reviewing)))
                }));
                if reviewing {
                    return page
                        .child(review::scored(&entries, ui, graded_count))
                        .into_element();
                }

                let has_work = visible.iter().any(|e| model::actionable(e, state));
                page.child(queue::board(visible, state, ui, selected.is_none()))
                    .child(
                        (focused.is_none() && !has_work)
                            .then(|| review::grades(&courses, &pending, ui)),
                    )
                    .into_element()
            })
        })
    });
    scroll().flex_1().bg(rgb(INK)).child(
        view()
            .p_4()
            .gap_3()
            .text_color(rgb(PAPER))
            .child(content.is_none().then(|| welcome(unreadable)))
            .child(content),
    )
}

fn navigation(course: Option<&Course>, count: usize, ui: Dashboard) -> View {
    let mut row = view().flex_row().items_center().justify_between().gap_2();
    row = if course.is_some() {
        row.child(link("Back to my queue", move || ui.select(None)))
    } else {
        row.child(text("My queue").text_2xl().font_weight(FontWeight::BOLD))
    };
    row.child((count > 0).then(|| {
        button()
            .flex_row()
            .items_center()
            .gap_2()
            .bg(rgb(0x2b2e4b))
            .rounded(px(20.0))
            .px_3()
            .py_2()
            .on_press(move || ui.choosing.set(true))
            .child(
                text(format!("Classes  {count}"))
                    .text_sm()
                    .text_color(rgb(0xdcd7ff)),
            )
            .child(image("./icons/chevron.svg").size(px(14.0)))
    }))
}

fn course_header(course: &Course, target: &str, planning: Signal<bool>, older: bool) -> View {
    let status = if target.is_empty() {
        String::new()
    } else {
        format!("    Goal {target}%")
    };
    view()
        .gap_2()
        .child(
            text(course.name.clone())
                .text_xl()
                .font_weight(FontWeight::BOLD),
        )
        .child(older.then(|| {
            text("This class didn’t update. Showing an older report.")
                .text_sm()
                .text_color(rgb(WARNING))
        }))
        .child(
            view()
                .flex_row()
                .items_center()
                .justify_between()
                .gap_2()
                .child(
                    text(format!(
                        "{}  {}{status}",
                        course.grade_label(),
                        course.percent_label()
                    ))
                    .flex_1()
                    .text_color(rgb(MINT)),
                )
                .child(action(
                    if planning.get() {
                        "Show work"
                    } else {
                        "Grade plan"
                    },
                    move || planning.update(|v| *v = !*v),
                )),
        )
}

fn welcome(unreadable: bool) -> View {
    view()
        .gap_4()
        .child(queue::banner(
            "GET STARTED",
            "One class at a time.",
            "Bring your assignments here to pick what to work on first.",
        ))
        .child(
            unreadable.then(|| text("That saved report couldn't be read. Sync again from Grades.")),
        )
        .child(
            text("Connect Skyward")
                .text_xl()
                .font_weight(FontWeight::BOLD),
        )
        .child(
            [
                "Sign in to Alpine Skyward.",
                "From Home, open Grading and pick one student.",
                "Stay on the class list and tap Sync above.",
            ]
            .into_iter()
            .enumerate()
            .map(|(i, step)| {
                view()
                    .flex_row()
                    .gap_3()
                    .items_center()
                    .child(
                        text(format!("0{}", i + 1))
                            .text_color(rgb(MINT))
                            .font_weight(FontWeight::BOLD),
                    )
                    .child(text(step).flex_1())
            })
            .collect::<Vec<_>>(),
        )
        .child(
            text("Your grades stay in this browser.")
                .text_sm()
                .text_color(rgb(SUBTLE)),
        )
}

fn field(label: &'static str, value: Signal<String>, keyboard: KeyboardType) -> impl IntoElement {
    view().gap_1().child(text(label)).child(
        input()
            .label(label)
            .value(move || value.get())
            .on_change(move |text: &str| value.set(text.to_string()))
            .keyboard_type(keyboard)
            .auto_correct(false)
            .h(px(36.0))
            .bg(rgb(0x20314a))
            .rounded(px(6.0))
            .p_2()
            .text_color(rgb(0xf2f6ff)),
    )
}

fn link(label: impl Into<SharedString>, callback: impl Fn() + 'static) -> impl IntoElement {
    button().py_2().on_press(callback).child(
        text(label.into())
            .text_color(rgb(MINT))
            .font_weight(FontWeight::BOLD),
    )
}

fn action(label: impl Into<SharedString>, callback: impl Fn() + 'static) -> impl IntoElement {
    button()
        .bg(rgb(0x303c58))
        .rounded(px(11.0))
        .px_3()
        .py_2()
        .items_center()
        .on_press(callback)
        .child(
            text(label.into())
                .text_color(rgb(PAPER))
                .font_weight(FontWeight::BOLD),
        )
}

fn load_board() -> Result<Board, serde_json::Error> {
    #[cfg(target_arch = "wasm32")]
    if let Some(value) = js_sys::Reflect::get(&js_sys::global(), &"classQueue".into())
        .ok()
        .and_then(|value| value.as_string())
    {
        return serde_json::from_str(&value);
    }
    Ok(Board::default())
}

fn browser_call(_name: &str, _args: &[String]) -> bool {
    #[cfg(target_arch = "wasm32")]
    {
        use wasm_bindgen::{JsCast, JsValue};
        let Some(handler) = js_sys::Reflect::get(&js_sys::global(), &_name.into())
            .ok()
            .and_then(|value| value.dyn_into::<js_sys::Function>().ok())
        else {
            return false;
        };
        let args: js_sys::Array = _args.iter().map(|arg| JsValue::from_str(arg)).collect();
        handler.apply(&JsValue::UNDEFINED, &args).is_ok()
    }
    #[cfg(not(target_arch = "wasm32"))]
    false
}
