import assert from "node:assert/strict";
import test from "node:test";
import { classQueueBrowser } from "./harness.mjs";

const grades = "https://skyq.alpinedistrict.org/Student/Grading/StudentSection/FamilyAccess";

function gradebook(slow) {
  const classes = [
    ["algebra", "Algebra", `
      <tr><td><a data-assignment-id="worksheet">Unscored worksheet</a></td><td>11/30/2026</td><td>- / 10</td><td>—</td><td>--</td><td>Absent</td></tr>
      <tr aria-label="Not absent"><td><a data-assignment-id="test">Algebra test</a></td><td></td><td>8 / 10</td><td>A-</td><td>2 / 3</td><td></td></tr>
      <tr><td><a data-assignment-id="late">Later missing worksheet</a></td><td>1/2/2027</td><td>0 / 10</td><td></td><td></td><td>Missing</td></tr>`],
    ["geometry", "Geometry", `
      <tr aria-label="Missing assignment"><td><a data-assignment-id="quiz">Missing quiz</a></td><td>12/31/2026</td><td>0 / 10</td><td></td><td></td><td></td></tr>
      <tr aria-label="Not missing"><td><a data-assignment-id="project">Café project</a><span title="Absent"></span></td><td></td><td>0 / 10</td><td>0%</td><td>0</td><td></td></tr>`],
  ];
  return `<!doctype html>
    <table><tbody>${classes.map(([id, name]) => {
      const showReport = slow ? "" : `document.getElementById('${id}').hidden = false`;
      return `<tr>
        <td class="studentGradesClassCell" data-studentid="demo" data-studentsectionid="${id}">${name}</td>
        <td><a class="progressReportBreakdownGradeMarkCode" href="#" onclick="event.preventDefault(); ${showReport}">B</a></td>
      </tr>`;
    }).join("")}</tbody></table>
    ${classes.map(([id, , rows]) => `<section id="${id}" class="detailsPanel" hidden>
      <button data-click-action="detailsPanel.close" onclick="this.parentElement.hidden = true">Close</button>
      <div class="grademarkWithPercentage__container"><span class="gradeMarkLabel">B</span></div>
      <div class="decorativeLabel header labelColor">88%</div>
      <div class="GradeBucketAssignmentsSegmentedInnerContainer"><div class="browse">
        <table><thead><tr class="unlockedHeaderTableRow"><th>Description</th><th>Due Date</th><th>Points Earned</th><th>Letter Grade</th><th>Attempts</th><th>Status</th></tr></thead></table>
        <table class="unlockedBrowseTable"><tbody>${rows}</tbody></table>
      </div></div>
    </section>`).join("")}`;
}

async function openGrades(context, render) {
  await context.route("https://skyq.alpinedistrict.org/**", route => route.request().url() === grades
    ? route.fulfill({ contentType: "text/html; charset=utf-8", body: render() })
    : route.abort());
  const skyward = context.pages()[0];
  await skyward.goto(grades);
  return skyward;
}

async function startSync(skyward, panel, label = "Sync") {
  // Invoke the real button without taking focus away from the source Grades tab.
  await skyward.bringToFront();
  await panel.locator("#sync:enabled")
    .and(panel.getByRole("button", { name: label, exact: true }))
    .evaluate(button => button.click());
}

test("the packaged extension keeps saved work through cancellation and clears it on request", { timeout: 25_000 }, async t => {
  const { context, origin } = await classQueueBrowser(t);

  let slow = false;
  const skyward = await openGrades(context, () => gradebook(slow));
  const panel = await context.newPage();
  await panel.goto(`${origin}/index.html`);
  await panel.getByText("One class at a time.", { exact: true }).waitFor();
  await startSync(skyward, panel);
  await panel.getByText("Missing quiz", { exact: true }).waitFor();
  await panel.bringToFront();
  const button = name => panel.getByRole("button", { name, exact: true });
  const text = value => panel.getByText(value, { exact: true });
  const absent = text("Absent in Skyward");
  await text("Unscored worksheet").waitFor();
  await text("START HERE / MISSING").waitFor();
  await absent.waitFor();
  assert.equal(await button("Details for Unscored worksheet").count(), 0);
  await button("Show missing only (2)").click();
  await text("Unscored worksheet").waitFor({ state: "hidden" });
  await text("Later missing worksheet").waitFor();
  await button("Show all work (3)").click();
  const project = panel.getByText("Café project", { exact: true });
  const algebra = panel.getByText("Algebra test", { exact: true });
  assert.equal(await project.count(), 0);
  await panel.getByRole("button", { name: "Review graded work" }).click();
  await project.waitFor();
  await algebra.waitFor();
  const search = panel.getByRole("textbox", { name: "Search graded assignments" });
  await search.fill("  CAFÉ  ");
  await algebra.waitFor({ state: "hidden" });
  await project.waitFor();
  await absent.waitFor();
  await button("Details for Café project").click();
  await text("Attempts: 0").waitFor();
  assert.equal(await panel.getByText(/^Letter grade:/).count(), 0);
  assert.equal(await text("Missing quiz").count(), 0);
  await search.fill("TeSt");
  await project.waitFor({ state: "hidden" });
  await algebra.waitFor();
  assert.equal(await absent.count(), 0);
  await button("Details for Algebra test").click();
  await text("Letter grade: A-").waitFor();
  await text("Attempts: 2 / 3").waitFor();
  await search.fill("no match");
  await panel.getByText("No graded assignments match your search.", { exact: true }).waitFor();
  await search.fill("");
  await project.waitFor();
  await algebra.waitFor();
  await panel.getByRole("button", { name: "Back to work queue" }).click();
  await panel.getByRole("button", { name: "Start", exact: true }).first().click();
  await panel.getByText("IN PROGRESS", { exact: true }).waitFor();
  await panel.getByText("Missing quiz", { exact: true }).waitFor();
  assert.equal(await panel.getByText("Later missing worksheet", { exact: true }).count(), 0);

  slow = true;
  await startSync(skyward, panel);
  await panel.getByText("Reading class 1 of 2: Algebra. Keep Grades open.", { exact: true }).waitFor();
  await skyward.locator("iframe").waitFor({ state: "attached" });
  await panel.getByRole("button", { name: "Cancel sync" }).click();
  await panel.getByText("Sync cancelled. Saved grades kept.", { exact: true }).waitFor();
  await skyward.locator("iframe").waitFor({ state: "detached" });
  await panel.bringToFront();
  await panel.reload();
  await text("Missing quiz").waitFor();
  await text("IN PROGRESS").waitFor();
  await text("Missing in Skyward").waitFor();

  await button("Settings and help").click();
  const confirm = panel.waitForEvent("dialog").then(dialog => dialog.accept());
  await Promise.all([panel.getByRole("button", { name: "Clear saved report" }).click(), confirm]);
  await panel.getByText("One class at a time.", { exact: true }).waitFor();
  assert.equal(await panel.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("classqueue-progress"))), false);
});

test("a retained grade is marked older until its class is retried", { timeout: 25_000 }, async t => {
  const { context, origin } = await classQueueBrowser(t);
  const skyward = await openGrades(context, () => gradebook(false));
  const panel = await context.newPage();
  await panel.goto(`${origin}/manifest.json`);
  await panel.evaluate(() => chrome.storage.local.set({
    snapshot: {
      capturedAt: "2026-12-18T16:00:00Z",
      courses: [
        { courseId: "algebra", name: "Algebra", grade: "A", percent: "93%" },
        { courseId: "geometry", name: "Geometry", grade: "C", percent: "74%" },
      ],
      assignments: [
        { key: "old-problem", courseId: "geometry", course: "Geometry", title: "Saved problem set", due: "", points: "- / 10", missing: false },
      ],
      pending: [{ courseId: "geometry", name: "Geometry" }],
    },
  }));
  await panel.goto(`${origin}/index.html`);

  const freshness = panel.locator("#freshness");
  const classes = panel.getByRole("button", { name: /^Classes\s+2$/ });
  const course = name => panel.getByRole("button").filter({ has: panel.getByText(name, { exact: true }) });
  const older = panel.getByText("Older report", { exact: true });
  const warning = panel.getByText("This class didn’t update. Showing an older report.", { exact: true });
  await freshness.filter({ hasText: /^Partial sync / }).waitFor();
  await classes.click();
  await course("Geometry").getByText("74%", { exact: true }).waitFor();
  await course("Geometry").getByText("Older report", { exact: true }).waitFor();
  assert.equal(await course("Algebra").getByText("Older report", { exact: true }).count(), 0);

  await course("Geometry").click();
  await warning.waitFor();
  await panel.getByText(/^C\s+74%$/).waitFor();
  await panel.getByText("Saved problem set", { exact: true }).waitFor();
  await startSync(skyward, panel, "Retry");

  await freshness.filter({ hasText: /^Synced / }).waitFor();
  await panel.getByText(/^B\s+88%$/).waitFor();
  assert.equal(await warning.count(), 0);
  await classes.click();
  await course("Geometry").getByText("88%", { exact: true }).waitFor();
  await course("Algebra").getByText("93%", { exact: true }).waitFor();
  assert.equal(await older.count(), 0);
});
