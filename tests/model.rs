use classqueue::model::{
    Assignment, Course, Lane, Progress, actionable, class_assignments, display_points, order_next,
};

#[test]
fn focusing_a_class_excludes_other_classes_from_the_queue() {
    let entries: Vec<Assignment> = serde_json::from_str(
        r#"[
        {"key":"a","course":"Science","courseId":"S1","title":"Essay","due":"","points":"0 / 10","missing":true},
        {"key":"b","course":"Science","courseId":"S2","title":"Lab","due":"","points":"- / 10","missing":true}
    ]"#,
    )
    .unwrap();
    let visible = class_assignments(&entries, Some("S2"));
    assert_eq!(visible.len(), 1);
    assert_eq!(visible[0].title, "Lab");
    assert!(class_assignments(&entries, Some("Math")).is_empty());
    assert_eq!(class_assignments(&entries, None).len(), 2);
}

#[test]
fn do_next_orders_known_dates_within_missing_and_unscored_work() {
    let entries: Vec<Assignment> = serde_json::from_str(
        r#"[
        {"key":"yearless","title":"Yearless","due":"1/1","points":"- / 10","missing":true},
        {"key":"new-year","title":"New year","due":"1/2/2027","points":"- / 10","missing":true},
        {"key":"unscored","title":"Unscored","due":"11/30/2026","points":"- / 10","missing":false},
        {"key":"invalid","title":"Invalid","due":"2/29/2027","points":"- / 10","missing":true},
        {"key":"earlier","title":"Earlier","due":" 2026-12-31 ","points":"- / 10","missing":true},
        {"key":"same-day","title":"Same day","due":"12/31/2026","points":"- / 10","missing":true},
        {"key":"short-year","title":"Short year","due":"1/1/26","points":"- / 10","missing":true},
        {"key":"blank","title":"Blank","due":"","points":"- / 10","missing":false}
    ]"#,
    )
    .unwrap();
    let mut queue = entries.iter().collect::<Vec<_>>();
    order_next(&mut queue);
    assert_eq!(
        queue
            .iter()
            .map(|entry| entry.key.as_str())
            .collect::<Vec<_>>(),
        [
            "earlier",
            "same-day",
            "new-year",
            "yearless",
            "invalid",
            "short-year",
            "unscored",
            "blank"
        ]
    );
}

#[test]
fn scored_work_only_stays_on_the_board_if_missing_or_manually_moved() {
    let entries: Vec<Assignment> = serde_json::from_str(
        r#"[
        {"key":"a","title":"A","due":"","points":"- / 10","missing":true},
        {"key":"b","title":"B","due":"","points":"- / 10","missing":true},
        {"key":"c","title":"C","due":"","points":"0 / 10","missing":false}
    ]"#,
    )
    .unwrap();
    let mut progress = Progress::new();
    assert!(actionable(&entries[0], &progress));
    assert!(!actionable(&entries[2], &progress));
    progress.insert("c".into(), Lane::Working);
    assert!(actionable(&entries[2], &progress));
    progress.insert("c".into(), Lane::TurnedIn);
    assert!(actionable(&entries[2], &progress));
}

#[test]
fn grade_badges_use_one_mark_without_changing_reported_precision() {
    for (raw, expected) in [
        ("D minus\nD-", "D-"),
        ("A plus A+", "A+"),
        ("C+", "C+"),
        ("B", "B"),
        ("Not graded", "Not graded"),
        ("", ""),
    ] {
        let course: Course = serde_json::from_value(serde_json::json!({
            "name": "Art", "grade": raw, "percent": "60.69 %"
        }))
        .unwrap();
        assert_eq!(course.grade_label(), expected);
        assert_eq!(course.percent_label(), "60.69%");
    }
}

#[test]
fn summarizes_points_without_losing_unrepresented_scores() {
    for (input, summary, reported) in [
        ("0 / 10", "0 / 10 pts", None),
        ("- / 10", "10 pts possible", None),
        ("7.5 / 1,000", "7.5 / 1000 pts", None),
        ("8 / 10 Points", "8 / 10 pts", None),
        ("", "Points possible unknown", None),
        ("— / --", "Points possible unknown", None),
        ("8 / --", "Points possible unknown", Some("8 / --")),
        ("Excused / 10", "10 pts possible", Some("Excused / 10")),
        ("Incomplete", "Points possible unknown", Some("Incomplete")),
    ] {
        let points = display_points(input);
        assert_eq!(points.summary, summary);
        assert_eq!(points.reported, reported);
    }
}
