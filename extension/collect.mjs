export async function collectReport(gradesUrls, retryPlan, syncId) {
  const staysOnGrades = () => gradesUrls.includes(`${location.origin}${location.pathname.replace(/\/$/, "")}`);
  if (!staysOnGrades()) return { notice: "noReport" };

  const visible = (node) => node.getClientRects().length > 0 &&
    getComputedStyle(node).visibility === "visible";
  const label = (node) => node?.innerText.trim() ?? "";
  const findVisible = (root, selector) => Array.from(root.querySelectorAll(selector)).find(visible);
  const panelSelector = '.detailsPanel:has([data-click-action="detailsPanel.close"])';
  let frame;
  let interrupted = false;
  const panel = () => findVisible(frame.contentDocument, panelSelector);
  const reportLink = "a.progressReportBreakdownGradeMarkCode";

  class ReportTimeout extends Error {}

  function waitFor(read, optional = false) {
    return new Promise((resolve, reject) => {
      const deadline = Date.now() + (optional ? 6000 : 15000);
      function poll() {
        try {
          if (interrupted) throw new Error("Sync interrupted");
          if (!staysOnGrades()) throw new Error("Left Skyward Grades");
          const value = read();
          if (value) resolve(value);
          else if (Date.now() >= deadline) {
            if (optional) resolve(null);
            else reject(new ReportTimeout());
          }
          else setTimeout(poll, 80);
        } catch (error) { reject(error); }
      }
      poll();
    });
  }

  async function closeReport(openPanel) {
    openPanel.querySelector('[data-click-action="detailsPanel.close"]').click();
    await waitFor(() => !panel());
  }

  function emptyAssignments(grid) {
    return /^[ \t]*no (?:records to display|assignments(?: found| to display)?)\.?[ \t]*$/im.test(label(grid))
      ? { assignments: [], categories: [] } : null;
  }

  function assignmentFlags(row, status) {
    let missing = false;
    let absent = false;
    const mark = text => {
      switch (text?.trim().toLowerCase()) {
        case "missing":
        case "missing assignment":
          missing = true;
          break;
        case "absent":
        case "absent assignment":
          absent = true;
          break;
      }
    };
    const markLabels = node => {
      mark(node.getAttribute("title"));
      mark(node.getAttribute("aria-label"));
    };
    mark(status);
    markLabels(row);
    if (!missing || !absent) {
      for (const node of row.querySelectorAll("[title], [aria-label]")) {
        markLabels(node);
        if (missing && absent) break;
      }
    }
    return { missing, absent };
  }

  function readAssignments(openPanel, course, courseId) {
    const grid = findVisible(openPanel, ".GradeBucketAssignmentsSegmentedInnerContainer .browse");
    if (!grid) return null;
    const body = findVisible(grid, ".unlockedBrowseTable");
    const header = grid.querySelector(".unlockedHeaderTableRow");
    if (!body || !header) return emptyAssignments(grid);

    // Skyward renders the unlocked grid's headers and rows in separate tables.
    const columns = Array.from(header.cells, (cell) => label(cell).toLowerCase());
    const description = columns.indexOf("description");
    const due = columns.indexOf("due date");
    const points = columns.indexOf("points earned");
    if (description < 0) return emptyAssignments(grid);
    const letter = columns.findIndex(name => name === "letter grade" || name === "grade mark");
    const grade = letter < 0 ? columns.indexOf("grade") : letter;
    const attempts = columns.findIndex(name => name === "attempts" || name === "attempt count" || name === "number of attempts");
    const status = columns.findIndex(name => name === "status" || name === "assignment status");

    const assignments = [];
    const categories = [];
    let category = null;
    for (const section of body.tBodies) {
      for (const row of Array.from(section.rows).filter(visible)) {
        const cell = row.cells[description];
        const group = cell?.querySelector('[data-click-action="progressreport.descriptionPopup"]');
        if (group) {
          category = label(group) || null;
          const totals = label(row.cells[points]).match(/^\s*([\d,]+(?:\.\d+)?)\s*\/\s*([\d,]+(?:\.\d+)?)\s*$/);
          if (category && totals) {
            categories.push({
              name: category,
              earned: Number(totals[1].replaceAll(",", "")),
              possible: Number(totals[2].replaceAll(",", "")),
              weight: null,
            });
          }
          continue;
        }
        const link = cell?.querySelector("a[data-assignment-id]");
        if (!link?.dataset.assignmentId) continue;
        const title = label(cell);
        if (!title) continue;
        const { missing, absent } = assignmentFlags(row, label(row.cells[status]));
        const mark = label(row.cells[grade]);
        const count = label(row.cells[attempts]);
        const key = JSON.stringify([link.dataset.studentSectionId || courseId, link.dataset.assignmentId]);
        assignments.push({
          key, course, courseId, title, category, missing, absent,
          due: label(row.cells[due]), points: label(row.cells[points]),
          letterGrade: /^[a-z][+-]?$/i.test(mark) ? mark : undefined,
          attempts: /^\d+(?:\s*\/\s*\d+|\s+of\s+\d+)?$/i.test(count) ? count : undefined,
        });
      }
    }
    return assignments.length || categories.length ? { assignments, categories } : emptyAssignments(grid);
  }

  async function readWeights(openPanel, categories) {
    const button = findVisible(openPanel, '[data-click-action="progressreport.viewGradeBucketCalculation"]');
    if (!button || !categories.length) return;
    button.click();
    let dialog;
    try {
      dialog = await waitFor(() => findVisible(frame.contentDocument, ".messageBox.skywardContentPanel"), true);
      if (!dialog) return;
      const grid = await waitFor(() => {
        const header = dialog.querySelector(".unlockedHeaderTableRow");
        const body = findVisible(dialog, ".unlockedBrowseTable");
        return header && body ? { header, body } : null;
      }, true);
      if (!grid) return;
      const columns = Array.from(grid.header.cells, (cell) => label(cell).toLowerCase());
      const name = columns.indexOf("category description");
      const adjusted = columns.indexOf("adjusted weight");
      if (name < 0 || adjusted < 0) return;
      for (const row of Array.from(grid.body.querySelectorAll("tbody tr")).filter(visible)) {
        const text = label(row.cells[adjusted]);
        if (!/^\d+(?:\.\d+)?\s*%?$/.test(text)) continue;
        const weight = Number(text.replace("%", "").trim());
        const category = categories.find((item) => item.name === label(row.cells[name]));
        if (category && weight <= 100) category.weight = weight;
      }
    } finally {
      const close = dialog?.querySelector(".modalContentFooter__button");
      if (close && visible(dialog)) {
        close.click();
        await waitFor(() => !visible(dialog));
      }
    }
  }

  const worker = chrome.runtime.connect({ name: `read-report:${syncId}` });
  worker.onDisconnect.addListener(() => { interrupted = true; });
  try {
    const classSelector = ".studentGradesClassCell[data-studentid]";
    const selectedStudent = () => {
      const selected = findVisible(document, ".familyAccessHeaderSelectTile.selected[data-studentid]");
      if (selected) return selected.dataset.studentid;
      const owners = new Set(Array.from(document.querySelectorAll(classSelector)).filter(visible).map(c => c.dataset.studentid));
      return owners.size === 1 ? [...owners][0] : null;
    };
    const latest = cell => Array.from(cell.closest("tr").querySelectorAll(reportLink)).filter(visible).at(-1);
    if (!await waitFor(() => findVisible(document, classSelector), true)) return { notice: "noReport" };
    const student = selectedStudent();
    if (!student) return { notice: "selectStudent" };

    const reports = new Map();
    for (const cell of document.querySelectorAll(classSelector)) {
      const courseId = cell.dataset.studentsectionid;
      if (!visible(cell) || cell.dataset.studentid !== student || !courseId || reports.has(courseId)) continue;
      const link = latest(cell);
      if (link) reports.set(courseId, { name: cell.dataset.coursedescription || label(cell), mark: label(link) });
    }
    if (!reports.size) return { notice: "noReport" };

    function openGradebook() {
      // At sidebar widths Skyward opens grade links in new windows instead of inline panels.
      const view = document.createElement("iframe");
      view.inert = true;
      view.tabIndex = -1;
      view.style.cssText = "position:fixed;left:-1600px;top:0;width:1360px;height:860px;pointer-events:none";
      view.src = location.href;
      document.body.append(view);
      return view;
    }

    function reportFor(courseId, mark) {
      const doc = frame.contentDocument;
      if (!doc) return null;
      for (const cell of doc.querySelectorAll(classSelector)) {
        if (cell.dataset.studentid !== student || cell.dataset.studentsectionid !== courseId || !visible(cell)) continue;
        const link = latest(cell);
        if (link && label(link) === mark) return link;
      }
      return null;
    }

    const courses = [];
    const assignments = new Map();
    const pending = [];
    const ids = Array.from(reports.keys());
    let queue = ids;
    if (retryPlan) {
      const missed = new Set(retryPlan.pending);
      const saved = new Set(missed);
      for (const id of retryPlan.courses) saved.add(id);
      if (saved.size === ids.length && ids.every(id => saved.has(id))) {
        queue = ids.filter(id => missed.has(id));
      }
    }
    for (const [index, courseId] of queue.entries()) {
      if (interrupted) return { notice: "interrupted" };
      if (!staysOnGrades() || selectedStudent() !== student) return { notice: "selectStudent" };
      const { name, mark } = reports.get(courseId);
      const active = await chrome.runtime.sendMessage({
        type: "readingClass", syncId, current: index + 1, total: queue.length, name,
      });
      if (!active) return { notice: "interrupted" };
      frame ??= openGradebook();
      let loaded = false;
      try {
        const link = await waitFor(() => reportFor(courseId, mark));
        link.click();
        const open = await waitFor(panel);
        const report = await waitFor(() => readAssignments(open, name, courseId));
        const grade = label(open.querySelector(".grademarkWithPercentage__container .gradeMarkLabel"));
        const percent = Array.from(open.querySelectorAll(".decorativeLabel.header.labelColor"), label)
          .find(value => /^\d+(?:\.\d+)?\s*%$/.test(value)) || "";
        courses.push({ name, grade, percent, courseId, categories: report.categories });
        for (const assignment of report.assignments) assignments.set(assignment.key, assignment);
        loaded = true;
        await readWeights(open, report.categories);
        if (open.isConnected && visible(open)) await closeReport(open);
      } catch (error) {
        if (!(error instanceof ReportTimeout)) throw error;
        if (!loaded) pending.push({ courseId, name });
        frame.remove();
        frame = null;
      }
    }
    if (!staysOnGrades() || selectedStudent() !== student) return { notice: "selectStudent" };
    return {
      notice: pending.length ? "partial" : "synced",
      ids,
      snapshot: { courses, assignments: Array.from(assignments.values()), pending },
    };
  } finally {
    worker.disconnect();
    frame?.remove();
  }
}
