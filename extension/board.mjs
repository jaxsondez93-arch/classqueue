import { reportLock } from "./reports.mjs";
import { mountDemoToolbar, mountToolbar } from "./toolbar.mjs";

const progressKey = "classqueue-progress";
const progressPrefix = `${progressKey}:`;

function storeLane(storage, key, lane) {
  const item = progressPrefix + key;
  if (lane === "Next") storage.removeItem(item);
  else storage.setItem(item, lane);
}

function mountBoard(snapshot, progress, storage) {
  const focusedCourse = storage.getItem("classqueue-focus");
  const targets = {};
  for (const course of snapshot?.courses ?? []) {
    const scope = course.courseId ?? course.name;
    const target = storage.getItem(`classqueue-target:${scope}`);
    if (target !== null) targets[scope] = target;
  }
  globalThis.classQueue = JSON.stringify({ snapshot, progress, focusedCourse, targets });
  globalThis.saveTarget = (scope, target) => {
    const key = `classqueue-target:${scope}`;
    if (target) storage.setItem(key, target);
    else storage.removeItem(key);
  };
  globalThis.focusClassQueue = (scope) => scope
    ? storage.setItem("classqueue-focus", scope)
    : storage.removeItem("classqueue-focus");
  globalThis.saveClassQueue = (next) => {
    const updated = JSON.parse(next);
    // In the live board, other windows may have moved items since this panel loaded.
    for (const key in updated) {
      if (updated[key] !== progress[key]) storeLane(storage, key, updated[key]);
    }
    progress = updated;
  };
}

async function mountSavedBoard() {
  chrome.storage.local.onChanged.addListener(({ snapshot }) => {
    if (snapshot) location.reload();
  });

  const { snapshot } = await chrome.storage.local.get("snapshot");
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
        if (lane === "Working" || lane === "TurnedIn") storeLane(localStorage, key, lane);
      }
      localStorage.removeItem(progressKey);
    });
  }

  const progress = Object.create(null);
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(progressPrefix)) {
      const lane = localStorage.getItem(key);
      if (lane !== null) progress[key.slice(progressPrefix.length)] = lane;
    }
  }
  mountBoard(snapshot, progress, localStorage);
  mountToolbar(snapshot, clearReport);
}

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

if (new URLSearchParams(location.search).has("demo")) {
  const { demoReport } = await import("./demo-report.mjs");
  const temporary = new Map();
  mountBoard(demoReport(), Object.create(null), {
    getItem: key => temporary.get(key) ?? null,
    setItem: (key, value) => temporary.set(key, value),
    removeItem: key => temporary.delete(key),
  });
  mountDemoToolbar();
} else {
  await mountSavedBoard();
}

await import(document.getElementById("students-bootstrap").dataset.start);
