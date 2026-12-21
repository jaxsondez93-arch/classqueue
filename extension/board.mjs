import { reportLock } from "./reports.mjs";
import { mountToolbar } from "./toolbar.mjs";

chrome.storage.local.onChanged.addListener(({ snapshot }) => {
  if (snapshot) location.reload();
});

const { snapshot } = await chrome.storage.local.get("snapshot");

const progressKey = "classqueue-progress";
const progressPrefix = `${progressKey}:`;
function storeLane(key, lane) {
  const item = progressPrefix + key;
  if (lane === "Next") localStorage.removeItem(item);
  else localStorage.setItem(item, lane);
}

if (localStorage.getItem(progressKey) !== null) {
  await navigator.locks.request(progressKey, () => {
    let previous;
    try {
      previous = JSON.parse(localStorage.getItem(progressKey));
    } catch {
      localStorage.removeItem(progressKey);
      return;
    }
    for (const key in previous) {
      const lane = previous[key];
      if (lane === "Working" || lane === "TurnedIn") storeLane(key, lane);
    }
    localStorage.removeItem(progressKey);
  });
}

let progress = Object.create(null);
for (let i = 0; i < localStorage.length; i++) {
  const key = localStorage.key(i);
  if (key?.startsWith(progressPrefix)) {
    const lane = localStorage.getItem(key);
    if (lane !== null) progress[key.slice(progressPrefix.length)] = lane;
  }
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
globalThis.saveClassQueue = (next) => {
  const updated = JSON.parse(next);
  // Other windows may have moved items since this panel loaded.
  for (const key in updated) {
    if (updated[key] !== progress[key]) storeLane(key, updated[key]);
  }
  progress = updated;
};
function clearReport() {
  return navigator.locks.request(reportLock, { ifAvailable: true }, async lock => {
    if (!lock) return false;
    if (!confirm("Remove your saved grades, goals and checklist from this browser?")) return true;
    await navigator.locks.request(progressKey, () => {
      localStorage.removeItem(progressKey);
      localStorage.removeItem("classqueue-focus");
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(progressPrefix) || key.startsWith("classqueue-target:")) localStorage.removeItem(key);
      }
    });
    await chrome.storage.session.remove(["notice", "reading", "syncId", "failure"]);
    await chrome.storage.local.remove("snapshot");
    return true;
  });
}

mountToolbar(snapshot, clearReport);

await import(document.getElementById("students-bootstrap").dataset.start);
