import assert from "node:assert/strict";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";

const grades = "https://skyq.alpinedistrict.org/Student/Grading/StudentSection/FamilyAccess";

function gradebook(slow) {
  const showReport = slow ? "" : "document.querySelector('.detailsPanel').hidden = false";
  return `<!doctype html>
    <table><tbody><tr>
      <td class="studentGradesClassCell" data-studentid="demo" data-studentsectionid="geometry">Geometry</td>
      <td><a class="progressReportBreakdownGradeMarkCode" href="#" onclick="event.preventDefault(); ${showReport}">B</a></td>
    </tr></tbody></table>
    <section class="detailsPanel" hidden>
      <button data-click-action="detailsPanel.close" onclick="this.parentElement.hidden = true">Close</button>
      <div class="GradeBucketAssignmentsSegmentedInnerContainer"><div class="browse">
        <table><thead><tr class="unlockedHeaderTableRow"><th>Description</th><th>Points Earned</th></tr></thead></table>
        <table class="unlockedBrowseTable"><tbody>
          <tr aria-label="Missing assignment"><td><a data-assignment-id="quiz">Missing quiz</a></td><td>0 / 10</td></tr>
          <tr aria-label="Not missing"><td><a data-assignment-id="project">Graded project</a></td><td>0 / 10</td></tr>
        </tbody></table>
      </div></div>
    </section>`;
}

test("the packaged extension keeps saved work through cancellation and clears it on request", { timeout: 25_000 }, async t => {
  const extension = resolve(process.env.CLASSQUEUE_EXTENSION_DIR ?? "dist/ClassQueue");
  await access(join(extension, "manifest.json"));
  const profile = await mkdtemp(join(tmpdir(), "classqueue-test-"));
  let context;
  t.after(async () => {
    try {
      await context?.close();
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  });

  context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    viewport: { width: 320, height: 680 },
  });
  context.setDefaultTimeout(5_000);
  let worker = context.serviceWorkers()[0];
  worker ??= await context.waitForEvent("serviceworker");
  const extensionPage = `chrome-extension://${new URL(worker.url()).hostname}/index.html`;

  let slow = false;
  await context.route("https://skyq.alpinedistrict.org/**", route => route.request().url() === grades
    ? route.fulfill({ contentType: "text/html", body: gradebook(slow) })
    : route.abort());
  const skyward = context.pages()[0];
  await skyward.goto(grades);
  const panel = await context.newPage();
  await panel.goto(extensionPage);

  // The panel uses the active tab as its source. Invoke its real button without focusing the panel tab.
  const startSync = async () => {
    await skyward.bringToFront();
    await panel.locator("#sync:enabled").evaluate(button => button.click());
  };
  await panel.getByText("One class at a time.", { exact: true }).waitFor();
  await startSync();
  await panel.getByText("Missing quiz", { exact: true }).waitFor();
  assert.equal(await panel.getByText("Graded project", { exact: true }).count(), 0);
  await panel.getByRole("button", { name: "Review graded work" }).click();
  await panel.getByText("Graded project", { exact: true }).waitFor();
  await panel.getByRole("button", { name: "Start", exact: true }).click();
  await panel.getByText("IN PROGRESS", { exact: true }).waitFor();

  slow = true;
  await startSync();
  await panel.getByText("Reading class 1 of 1: Geometry. Keep Grades open.", { exact: true }).waitFor();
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
