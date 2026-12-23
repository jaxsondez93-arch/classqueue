import assert from "node:assert/strict";
import test from "node:test";
import { demoReport } from "../../extension/demo-report.mjs";
import { classQueueBrowser } from "./harness.mjs";

test("the seven-class board preserves scores and checklist context while navigating", { timeout: 35_000 }, async t => {
  const { context, origin } = await classQueueBrowser(t);
  const panel = context.pages()[0];
  const snapshot = demoReport();
  snapshot.courses.find(course => course.courseId === "english").categories.push({
    name: "Oral exams", earned: 0, possible: 0, weight: null,
  });
  await panel.goto(`${origin}/manifest.json`);
  await panel.evaluate(snapshot => chrome.storage.local.set({ snapshot }), snapshot);
  await panel.goto(`${origin}/index.html`);
  const button = (name, exact = true) => panel.getByRole("button", { name, exact });
  const text = value => panel.getByText(value, { exact: true });
  const fill = (name, value) => panel.getByRole("textbox", { name }).fill(value);
  const classes = button(/^Classes\s+7$/);
  const classCard = name => panel.getByRole("button").filter({ has: text(name) });
  const expectMissing = async (name, count) => {
    const card = classCard(name);
    if (count > 0) {
      await card.getByText(`${count} missing`, { exact: true }).waitFor();
    } else {
      await card.waitFor();
      assert.equal(await card.getByText(/^\d+ missing$/).count(), 0);
    }
  };

  await text("My queue").waitFor();
  await text("Algebra II / Due 12/8/2026 / 0 / 10 pts").waitFor();
  const missingDetails = button("Details for Linear equations makeup homework");
  const hideMissingDetails = button("Hide details for Linear equations makeup homework");
  const homeworkCategory = text("Category: Homework");
  assert.equal(await homeworkCategory.count(), 0);
  await missingDetails.press("Enter");
  await homeworkCategory.waitFor();
  await text("Score: 0.00%").waitFor();
  assert.equal(await hideMissingDetails.getAttribute("aria-expanded"), "true");
  await button("Details for Linear equations upcoming quiz").click();
  await homeworkCategory.waitFor({ state: "hidden" });
  await text("Category: Quizzes").waitFor();
  await button("Hide details for Linear equations upcoming quiz").click();
  const review = button("Review graded work (36)");
  assert.ok(await review.evaluate(node => node.getBoundingClientRect().bottom <= window.innerHeight));
  await review.click();
  await fill("Search graded assignments", "cell division checkpoint quiz");
  await text("Cell division checkpoint quiz").waitFor();
  await text("Biology / Due 12/4/2026 / 9 / 10 pts").waitFor();
  await button("Details for Cell division checkpoint quiz").click();
  await text("Category: Quizzes").waitFor();
  await text("Score: 90.00%").waitFor();
  await fill("Search graded assignments", "perspective");
  await button("Sort by points lost").click();
  await text("8 pts lost").waitFor();
  const top = value => text(value).evaluate(node => node.getBoundingClientRect().top);
  assert.ok(await top("Perspective unit test") < await top("Perspective practice"));
  assert.ok(await top("Perspective practice") < await top("Perspective participation log"));
  await fill("Search graded assignments", "perspective participation log");
  await text("Perspective unit test").waitFor({ state: "hidden" });
  assert.equal(await panel.getByText(/ pts? lost$/).count(), 0);
  await text("Studio Art and Visual Design / No due date / Points possible unknown").waitFor();
  const reportedScore = text("Skyward reports: 8 / --");
  assert.equal(await reportedScore.count(), 0);
  await button("Details for Perspective participation log").click();
  await reportedScore.waitFor();
  assert.equal(await panel.getByText(/^Score: \d/).count(), 0);
  await button("Hide details for Perspective participation log").click();
  await reportedScore.waitFor({ state: "hidden" });
  await fill("Search graded assignments", "perspective");
  await button("Use report order").click();
  await text("8 pts lost").waitFor({ state: "hidden" });
  assert.ok(await top("Perspective practice") < await top("Perspective unit test"));
  assert.equal(await text("Linear equations makeup homework").count(), 0);
  await button("Back to work queue").click();
  await text("Linear equations makeup homework").waitFor();
  await button("Show missing only (7)").click();
  await text("Linear equations upcoming quiz").waitFor({ state: "hidden" });
  for (const item of snapshot.assignments.filter(item => item.missing)) {
    await text(item.title).waitFor();
  }
  await button("Show all work (20)").click();
  await text("Linear equations upcoming quiz").waitFor();
  await button("Show missing only (7)").click();
  // Shuffle the non-Algebra classes with a fixed seed, leaving the weighted Algebra plan for last.
  const order = [1, 2, 3, 4, 5, 6];
  let seed = 0xc1a55;
  for (let i = order.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (const index of [...order, 0]) {
    await classes.click();
    await text("Choose a class").waitFor();
    const { courseId, name, percent } = snapshot.courses[index];
    const missing = snapshot.assignments.filter(item => item.courseId === courseId && item.missing);
    await expectMissing(name, missing.length);
    if (percent) await classCard(name).getByText(percent, { exact: true }).waitFor();
    await classCard(name).click();
    await text(name).waitFor();
    const other = snapshot.assignments.find(item => item.courseId !== courseId && item.missing);
    for (const item of missing) await text(item.title).waitFor();
    const upcoming = snapshot.assignments.find(item => item.key === `${courseId}-upcoming`);
    await text(upcoming.title).waitFor();
    if (courseId === "art") {
      await text("Absent in Skyward").waitFor();
      assert.equal(await button(`Details for ${upcoming.title}`).count(), 0);
    }
    assert.equal(await text(other.title).count(), 0);
    if (courseId === "english") {
      await button("Grade plan").click();
      await button("Grade breakdown").click();
      await text("0 / 0 pts · No percentage").waitFor();
      await text("Adjusted weight: not reported").first().waitFor();
      assert.equal(await panel.getByText(/^Grade contribution:/).count(), 0);
      await button("Show work").click();
    }
  }

  await button("Show missing only (1)").click();
  await button("Start").first().click();
  await text("IN PROGRESS").waitFor();
  await classes.click();
  await expectMissing("Algebra II", 1);
  await button("Cancel").click();
  await button("Mark turned in").click();
  await classes.click();
  await expectMissing("Algebra II", 0);
  await button("Cancel").click();
  await button(/Turned In/).click();
  await text("Linear equations makeup homework").waitFor();
  await button("Resume").click();
  await text("IN PROGRESS").waitFor();
  await classes.click();
  await expectMissing("Algebra II", 1);
  await button("Cancel").click();
  await button("Review graded work", false).click();
  await fill("Search graded assignments", "REFLECTION");
  await button("Sort by points lost").click();
  await text("Linear equations reflection").waitFor();
  await text("No due date / 0 / 5 pts").waitFor();
  await text("5 pts lost").waitFor();
  assert.equal(await text("Algebra II / No due date / 0 / 5 pts").count(), 0);
  assert.equal(await text("Cell division reflection").count(), 0);
  await button("Back to work queue").click();
  await text("IN PROGRESS").waitFor();
  await button(/Do Next/).click();
  await text("Linear equations upcoming quiz").waitFor();
  assert.equal(await button(/^Show (missing only|all work)/).count(), 0);

  await button("Grade plan").click();
  await fill("My goal (%)", "101");
  await button("Save goal").click();
  await text("Enter a percentage from 0 to 100.").waitFor();
  await fill("My goal (%)", "80");
  await button("Save goal").click();
  await panel.getByText(/Goal 80%/).waitFor();
  await panel.getByText(/Fewest assignments at full credit: 2/).waitFor();
  await button("Grade breakdown").click();
  await text("9 / 10 pts · 90.00%").waitFor();
  await text("Adjusted weight: 40%").waitFor();
  await text("Grade contribution: 18.00 percentage points").waitFor();
  await button("Try a manual scenario").click();
  await fill("Points earned so far", "40");
  await fill("Completed points possible so far", "50");
  await fill("All remaining points possible", "50");
  await text("Aim for at least 80.00% on the remaining work.").waitFor();
  await button("Switch to weighted scenario").click();
  await fill("Expected average on everything else (%)", "75");
  await fill("Remaining tests' share of final grade (%)", "50");
  await text("Aim for at least 85.00% on the remaining work.").waitFor();

  await panel.reload();
  await text("Algebra II").waitFor();
  await panel.getByText(/Goal 80%/).waitFor();
  await text("IN PROGRESS").waitFor();
});

test("the playable demo resets independently of saved reports, goals, and checklist moves", { timeout: 25_000 }, async t => {
  const { context, origin } = await classQueueBrowser(t);
  const panel = context.pages()[0];
  const button = name => panel.getByRole("button", { name, exact: true });
  const link = name => panel.getByRole("link", { name, exact: true });
  const text = value => panel.getByText(value, { exact: true });
  const goal = panel.getByRole("textbox", { name: "My goal (%)" });
  const classes = button(/^Classes\s+7$/);
  const choose = async name => {
    await classes.click();
    await panel.getByRole("button").filter({ has: text(name) }).click();
  };

  await panel.goto(`${origin}/index.html`);
  await link("Try demo").click();
  await text("My queue").waitFor();
  await classes.waitFor();
  await text("Demo · changes aren’t saved").waitFor();
  assert.equal(await button("Sync").count(), 0);
  assert.equal(await button("Settings and help").count(), 0);
  await link("Exit demo").click();
  await text("One class at a time.").waitFor();

  // Share IDs with the demo so a storage mix-up affects the actual saved plan.
  const snapshot = {
    capturedAt: "2026-12-18T16:00:00Z",
    courses: [{ courseId: "algebra", name: "Saved Algebra", grade: "C", percent: "72%" }],
    assignments: [{
      key: "algebra-late", courseId: "algebra", course: "Saved Algebra", title: "Saved worksheet",
      due: "", points: "0 / 10", missing: true,
    }],
  };
  const storagePage = await context.newPage();
  await storagePage.goto(`${origin}/manifest.json`);
  await storagePage.evaluate(async snapshot => {
    localStorage.setItem("classqueue-focus", "algebra");
    localStorage.setItem("classqueue-progress:algebra-late", "TurnedIn");
    localStorage.setItem("classqueue-target:algebra", "72");
    await chrome.storage.local.set({ snapshot });
  }, snapshot);
  await panel.bringToFront();
  await text("Saved worksheet").waitFor();
  await button("Settings and help").click();
  await link("Try demo").click();
  await text("My queue").waitFor();

  await choose("Algebra II");
  await text("Linear equations makeup homework").waitFor();
  await button("Start").first().click();
  await text("IN PROGRESS").waitFor();
  await button("Grade plan").click();
  assert.equal(await goal.inputValue(), "");
  await goal.fill("80");
  await button("Save goal").click();
  await text("Saved goal: 80%").waitFor();

  snapshot.assignments[0].title = "Updated saved worksheet";
  await storagePage.evaluate(snapshot => chrome.storage.local.set({ snapshot }), snapshot);
  await button("Show work").click();
  await text("IN PROGRESS").waitFor();

  await panel.reload();
  await text("My queue").waitFor();
  await text("Linear equations makeup homework").waitFor();
  assert.equal(await text("IN PROGRESS").count(), 0);
  await choose("Algebra II");
  await button("Grade plan").click();
  assert.equal(await goal.inputValue(), "");
  await choose("Biology");

  await link("Exit demo").click();
  await text("Saved Algebra").waitFor();
  await text("Updated saved worksheet").waitFor();
  await panel.getByText(/Goal 72%/).waitFor();
  await button("Resume").waitFor();
});
