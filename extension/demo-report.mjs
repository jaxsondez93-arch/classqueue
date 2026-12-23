const subjects = [
  ["algebra", "Algebra II", "Linear equations", "C", "74.85%"],
  ["biology", "Biology", "Cell division", "C+", "77.35%"],
  ["english", "English Literature", "Poetry", "B+", "88.6%"],
  ["history", "World History", "Trade routes", "C+", "77.3%"],
  ["computing", "Computer Science", "Loops", "A", "95.5%"],
  ["spanish", "Spanish II", "Travel vocabulary", "B-", "81.9%"],
  ["art", "Studio Art and Visual Design", "Perspective", "", ""],
];

export function demoReport() {
  return {
    capturedAt: "2026-12-18T16:00:00Z",
    courses: subjects.map(([courseId, name, , grade, percent], index) => ({
      courseId, name, grade, percent,
      categories: courseId === "art" ? [] : [
        { name: "Homework", earned: 8, possible: 20, weight: index < 2 ? 20 : null },
        { name: "Quizzes", earned: 9, possible: 10, weight: index < 2 ? 20 : null },
        { name: "Tests", earned: 42, possible: 50, weight: index < 2 ? 40 : null },
        { name: "Projects", earned: 17, possible: 20, weight: index < 2 ? 15 : null },
        { name: "Other", earned: 5, possible: index === 0 ? 10 : 5, weight: index < 2 ? 5 : null },
      ],
    })),
    assignments: subjects.flatMap(([courseId, course, topic], index) => [
      ["practice", `${topic} practice`, "Homework", "12/2/2026", "8 / 10"],
      ["quiz", `${topic} checkpoint quiz`, "Quizzes", "12/4/2026", "9 / 10", false, { letterGrade: "A-", attempts: "2" }],
      ["test", `${topic} unit test`, "Tests", "12/10/2026", "42 / 50"],
      ["project", `${topic}: annotated group project and presentation`, "Projects", "12/14/2026", "17 / 20"],
      ["participation", `${topic} participation log`, courseId === "art" ? null : "Other", "", courseId === "art" ? "8 / --" : "5 / 5"],
      ["late", `${topic} makeup homework`, "Homework", `12/${8 + index}/2026`, courseId === "art" ? "- / 10" : "0 / 10", courseId !== "art"],
      ["upcoming", `${topic} upcoming quiz`, courseId === "art" ? null : "Quizzes", index === 6 ? "" : `1/${3 + index}/2027`, "- / 10", false, courseId === "art" ? { absent: true } : undefined],
      ["reflection", `${topic} reflection`, "Other", "", index === 0 ? "0 / 5" : "- / 5", courseId === "biology"],
    ].map(([id, title, category, due, points, missing = false, reported]) => ({
      key: `${courseId}-${id}`, courseId, course, title, category, due, points, missing, ...reported,
    }))),
    pending: [],
  };
}
