import assert from "node:assert/strict";
import test from "node:test";
import { classQueueBrowser } from "./harness.mjs";

const grades = "https://skyq.alpinedistrict.org/Student/Grading/StudentSection/FamilyAccess";

function gradebook(slow) {
  const classes = [
    ["algebra", "Algebra", `
      <tr><td><a data-assignment-id="worksheet">Unscored worksheet</a></td><td>11/30/2026</td><td>- / 10</td></tr>
      <tr><td><a data-assignment-id="test">Algebra test</a></td><td></td><td>8 / 10</td></tr>
      <tr aria-label="Missing"><td><a data-assignment-id="late">Later missing worksheet</a></td><td>1/2/2027</td><td>0 / 10</td></tr>`],
    ["geometry", "Geometry", `
      <tr aria-label="Missing assignment"><td><a data-assignment-id="quiz">Missing quiz</a></td><td>12/31/2026</td><td>0 / 10</td></tr>
      <tr aria-label="Not missing"><td><a data-assignment-id="project">Café project</a></td><td></td><td>0 / 10</td></tr>`],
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
      <div class="GradeBucketAssignmentsSegmentedInnerContainer"><div class="browse">
        <table><thead><tr class="unlockedHeaderTableRow"><th>Description</th><th>Due Date</th><th>Points Earned</th></tr></thead></table>
        <table class="unlockedBrowseTable"><tbody>${rows}</tbody></table>
      </div></div>
    </section>`).join("")}`;
}

test("the packaged extension keeps saved work through cancellation and clears it on request", { timeout: 25_000 }, async t => {
  const { context, origin } = await classQueueBrowser(t);

  let slow = false;
  await context.route("https://skyq.alpinedistrict.org/**", route => route.request().url() === grades
    ? route.fulfill({ contentType: "text/html; charset=utf-8", body: gradebook(slow) })
    : route.abort());
  const skyward = context.pages()[0];
  await skyward.goto(grades);
  const panel = await context.newPage();
  await panel.goto(`${origin}/index.html`);

  // The panel uses the active tab as its source. Invoke its real button without focusing the panel tab.
  const startSync = async () => {
    await skyward.bringToFront();
    await panel.locator("#sync:enabled").evaluate(button => button.click());
  };
  await panel.getByText("One class at a time.", { exact: true }).waitFor();
  await startSync();
  await panel.getByText("Missing quiz", { exact: true }).waitFor();
  await panel.getByText("Unscored worksheet", { exact: true }).waitFor();
  await panel.getByText("START HERE / MISSING", { exact: true }).waitFor();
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
  assert.equal(await panel.getByText("Missing quiz", { exact: true }).count(), 0);
  await search.fill("TeSt");
  await project.waitFor({ state: "hidden" });
  await algebra.waitFor();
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
  await startSync();
  await panel.getByText("Reading class 1 of 2: Algebra. Keep Grades open.", { exact: true }).waitFor();
  await skyward.locator("iframe").waitFor({ state: "attached" });
  await panel.getByRole("button", { name: "Cancel sync" }).click();
  await panel.getByText("Sync cancelled. Saved grades kept.", { exact: true }).waitFor();
  await skyward.locator("iframe").waitFor({ state: "detached" });
  await panel.reload();
  await panel.getByText("Missing quiz", { exact: true }).waitFor();
  await panel.getByText("IN PROGRESS", { exact: true }).waitFor();

  await panel.getByRole("button", { name: "Settings and help" }).click();
  const confirm = panel.waitForEvent("dialog").then(dialog => dialog.accept());
  await Promise.all([panel.getByRole("button", { name: "Clear saved report" }).click(), confirm]);
  await panel.getByText("One class at a time.", { exact: true }).waitFor();
  assert.equal(await panel.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("classqueue-progress"))), false);
});
