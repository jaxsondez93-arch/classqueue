use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub type Progress = BTreeMap<String, Lane>;

#[derive(Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
pub enum Lane {
    #[default]
    Next,
    Working,
    TurnedIn,
}

impl Lane {
    pub const ALL: [Self; 3] = [Self::Next, Self::Working, Self::TurnedIn];

    pub fn title(self) -> &'static str {
        match self {
            Self::Next => "Do Next",
            Self::Working => "Working On",
            Self::TurnedIn => "Turned In",
        }
    }
}

pub fn lane(entry: &Assignment, progress: &Progress) -> Lane {
    progress.get(&entry.key).copied().unwrap_or_default()
}

pub fn order_next(entries: &mut [&Assignment]) {
    entries.sort_by_cached_key(|entry| {
        let due = due_date(&entry.due);
        (!entry.missing, due.is_none(), due)
    });
}

fn due_date(text: &str) -> Option<NaiveDate> {
    let date = text.trim();
    let (year, format) = if let Some((_, year)) = date.rsplit_once('/') {
        (year, "%m/%d/%Y")
    } else {
        (date.split_once('-')?.0, "%Y-%m-%d")
    };
    if year.len() != 4 || !year.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    NaiveDate::parse_from_str(date, format).ok()
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    #[serde(default)]
    pub targets: BTreeMap<String, String>,
    pub focused_course: Option<String>,
    pub snapshot: Option<Snapshot>,
    #[serde(default)]
    pub progress: Progress,
}

#[derive(Deserialize)]
pub struct Snapshot {
    #[serde(default)]
    pub courses: Vec<Course>,
    pub assignments: Vec<Assignment>,
    #[serde(default)]
    pub pending: Vec<PendingCourse>,
}

#[derive(Deserialize)]
pub struct PendingCourse {
    #[serde(rename = "courseId")]
    course_id: String,
}

#[derive(Deserialize)]
pub struct Course {
    #[serde(default)]
    pub categories: Vec<Category>,
    #[serde(default, rename = "courseId")]
    pub course_id: Option<String>,
    pub name: String,
    pub grade: String,
    pub percent: String,
}

#[derive(Deserialize)]
pub struct Category {
    pub name: String,
    pub earned: f64,
    pub possible: f64,
    pub weight: Option<f64>,
}

#[derive(Deserialize)]
pub struct Assignment {
    pub category: Option<String>,
    #[serde(default, rename = "courseId")]
    pub course_id: Option<String>,
    pub key: String,
    pub title: String,
    #[serde(default)]
    pub course: String,
    pub due: String,
    pub points: String,
    pub missing: bool,
}

impl Assignment {
    pub fn scope(&self) -> &str {
        self.course_id.as_deref().unwrap_or(&self.course)
    }
}

impl Course {
    pub fn scope(&self) -> &str {
        self.course_id.as_deref().unwrap_or(&self.name)
    }

    pub fn has_older_report(&self, pending: &[PendingCourse]) -> bool {
        self.course_id
            .as_ref()
            .is_some_and(|id| pending.iter().any(|course| &course.course_id == id))
    }

    pub fn grade_label(&self) -> &str {
        let grade = self.grade.trim();
        match grade.as_bytes() {
            [.., b'A'..=b'F', b'+' | b'-'] => &grade[grade.len() - 2..],
            _ => grade,
        }
    }

    pub fn percent_label(&self) -> String {
        self.percent.split_whitespace().collect()
    }
}

pub fn class_assignments<'a>(sorted: &'a [Assignment], course: Option<&str>) -> &'a [Assignment] {
    let Some(course) = course else { return sorted };
    let start = sorted.partition_point(|entry| entry.scope() < course);
    let len = sorted[start..].partition_point(|entry| entry.scope() == course);
    &sorted[start..start + len]
}

pub fn count_open_missing(entries: &[Assignment], progress: &Progress) -> usize {
    entries
        .iter()
        .filter(|entry| entry.missing && lane(entry, progress) != Lane::TurnedIn)
        .count()
}

pub fn actionable(entry: &Assignment, progress: &Progress) -> bool {
    entry.missing
        || lane(entry, progress) != Lane::Next
        || entry
            .points
            .split_once('/')
            .and_then(|(earned, _)| score(earned))
            .is_none()
}

pub struct DisplayedPoints<'a> {
    pub summary: String,
    pub reported: Option<&'a str>,
}

pub fn display_points(raw: &str) -> DisplayedPoints<'_> {
    let raw = raw.trim();
    let (earned, possible) = raw.split_once('/').unwrap_or((raw, ""));
    let normalized = possible.trim().to_ascii_lowercase();
    let maximum = normalized
        .strip_suffix("points")
        .or_else(|| normalized.strip_suffix("pts."))
        .or_else(|| normalized.strip_suffix("pts"))
        .unwrap_or(&normalized);
    let (summary, show_reported) = match score(maximum).filter(|value| *value >= 0.0) {
        Some(maximum) => match score(earned) {
            Some(earned) => (format!("{earned} / {maximum} pts"), false),
            None => (
                format!("{maximum} pts possible"),
                !score_placeholder(earned),
            ),
        },
        None => (
            "Points possible unknown".into(),
            !score_placeholder(earned) || !score_placeholder(possible),
        ),
    };
    DisplayedPoints {
        summary,
        reported: show_reported.then_some(raw),
    }
}

fn score_placeholder(text: &str) -> bool {
    matches!(text.trim(), "" | "-" | "--" | "–" | "—")
}

fn score(text: &str) -> Option<f64> {
    let value: f64 = text.trim().replace(',', "").parse().ok()?;
    value.is_finite().then_some(value)
}
