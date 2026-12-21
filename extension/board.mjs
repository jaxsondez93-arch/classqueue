import { reportLock } from "./reports.mjs";
import { mountToolbar } from "./toolbar.mjs";

chrome.storage.local.onChanged.addListener(({ snapshot }) => {
  if (snapshot) location.reload();
});

const { snapshot } = await chrome.storage.local.get("snapshot");

let progress = {};
try {
  progress = JSON.parse(localStorage.getItem("classqueue-progress")) ?? {};
} catch {
  localStorage.removeItem("classqueue-progress");
}
const focusedCourse = localStorage.getItem("classqueue-focus");
const targets = {};
for (const course of snapshot?.courses ?? []) {
  const scope = course.courseId ?? course.name;
  const target = localStorage.getItem(`classqueue-target:${scope}`);
  if (target !== null) targets[scope] = target;
}
globalThis.classQueue = JSON.stringify({ snapshot, progress, focusedCourse, targets });
globalThis.saveTarget = (scope, target) => {
  const key = `classqueue-target:${scope}`;
  if (target) localStorage.setItem(key, target);
  else localStorage.removeItem(key);
};
globalThis.focusClassQueue = (scope) => scope
  ? localStorage.setItem("classqueue-focus", scope)
  : localStorage.removeItem("classqueue-focus");
globalThis.saveClassQueue = (next) => localStorage.setItem("classqueue-progress", next);
function clearReport() {
  return navigator.locks.request(reportLock, { ifAvailable: true }, async lock => {
    if (!lock) return false;
    if (!confirm("Remove your saved grades, goals and checklist from this browser?")) return true;
    localStorage.removeItem("classqueue-progress");
    localStorage.removeItem("classqueue-focus");
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("classqueue-target:")) localStorage.removeItem(key);
    }
    await chrome.storage.session.remove(["notice", "reading", "syncId"]);
    await chrome.storage.local.remove("snapshot");
    return true;
  });
}

mountToolbar(snapshot, clearReport);

await import(document.getElementById("students-bootstrap").dataset.start);
