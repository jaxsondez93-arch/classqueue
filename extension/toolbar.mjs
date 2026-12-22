import { isSyncPending } from "./reports.mjs";
import { origin, isGrades } from "./skyward.mjs";

function updateTime(snapshot) {
  const time = document.getElementById("freshness");
  const date = new Date(snapshot?.capturedAt);
  if (!Number.isFinite(date.valueOf())) {
    time.textContent = "Not synced yet";
    return;
  }
  time.dateTime = date.toISOString();
  time.title = date.toLocaleString();
  const minutes = Math.max(0, Math.floor((Date.now() - date) / 60000));
  const age = minutes < 1 ? "just now" : minutes < 60 ? `${minutes}m ago`
    : minutes < 1440 ? `${Math.floor(minutes / 60)}h ago` : `${Math.floor(minutes / 1440)}d ago`;
  time.textContent = `${snapshot.pending?.length ? "Partial sync" : "Synced"} ${age}`;
}

async function openSkyward(tab) {
  const tabs = await chrome.tabs.query({ windowId: tab.windowId, url: `${origin}/*` });
  const grades = tabs.find(t => isGrades(t.url));
  if (grades) return chrome.tabs.update(grades.id, { active: true });
  if (!tab.url?.startsWith(`${origin}/`)) {
    if (tabs.length) return chrome.tabs.update(tabs[0].id, { active: true });
    return chrome.tabs.create({ windowId: tab.windowId, url: origin });
  }
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const grading = Array.from(document.links).find(a => a.origin === location.origin &&
        a.getClientRects().length && a.innerText.trim() === "Grading");
      grading?.click();
      return Boolean(grading);
    },
  });
  if (!result) await chrome.storage.session.set({ notice: "guidance" });
}

export function mountDemoToolbar() {
  for (const id of ["freshness", "sync", "options"]) document.getElementById(id).hidden = true;
  for (const id of ["demo-mode", "exit-demo"]) document.getElementById(id).hidden = false;
}

export function mountToolbar(snapshot, clearReport) {
  if (!snapshot) {
    const entry = document.getElementById("demo-entry");
    entry.prepend(document.getElementById("try-demo"));
    entry.hidden = false;
  }
  const sync = document.getElementById("sync");
  const syncAll = document.getElementById("sync-all");
  const cancel = document.getElementById("cancel-sync");
  const feedback = document.getElementById("feedback");
  const settings = document.getElementById("settings");
  const clear = document.getElementById("clear");
  const options = document.getElementById("options");
  const instructions = "In Skyward, choose Home (the house icon), then Grading. Stay on the class list.";
  const missed = snapshot?.pending?.map(c => c.name).join(", ");
  let retryMissed = Boolean(missed);
  let version = 0;
  let syncWatch;
  let lostSync;

  function watchSync(busy, syncId) {
    if (busy && syncWatch && syncWatch.syncId === syncId) return;
    const previous = syncWatch;
    syncWatch = undefined;
    previous?.port.disconnect();
    if (!busy) return;
    const port = chrome.runtime.connect({ name: "sync-status" });
    syncWatch = { port, syncId };
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (syncWatch?.port !== port) return;
      syncWatch = undefined;
      lostSync = syncId;
      refreshToolbar();
    });
  }

  async function refresh() {
    const current = ++version;
    const [[tab], { notice, reading, syncId, failure }] = await Promise.all([
      chrome.tabs.query({ currentWindow: true, active: true }),
      chrome.storage.session.get(["notice", "reading", "syncId", "failure"]),
    ]);
    if (current !== version || !tab) return;
    const pending = isSyncPending(notice);
    const lost = pending && lostSync !== undefined && lostSync === syncId;
    const busy = pending && !lost;
    const interrupted = notice === "interrupted" || lost;
    watchSync(busy, syncId);
    const ready = isGrades(tab.url);
    const skyward = tab.url?.startsWith(`${origin}/`);
    sync.disabled = syncAll.disabled = clear.disabled = busy;
    cancel.hidden = !busy || notice === "saving";
    cancel.disabled = notice !== "syncing";
    retryMissed = notice === "failed" ? Boolean(failure?.missedOnly) : Boolean(missed);
    syncAll.hidden = !ready || !retryMissed;
    sync.dataset.mode = busy || ready ? "sync" : "open";
    const label = busy ? "Syncing" : ready ? (interrupted || notice === "failed" || missed ? "Retry" : "Sync")
      : skyward ? "Find Grades" : "Open Skyward";
    sync.querySelector("span").textContent = label;
    sync.title = ready && !busy
      ? retryMissed ? "Retry classes that didn't update" : "Sync all classes for the selected student"
      : label;
    feedback.dataset.busy = busy;
    const status = busy
      ? notice === "cancelling" ? "Cancelling sync…"
        : notice === "saving" ? "Saving report…"
        : reading ? `Reading class ${reading.current} of ${reading.total}${reading.name ? `: ${reading.name}` : ""}. Keep Grades open.`
        : "Finding classes. Keep Grades open."
      : interrupted ? `Sync was interrupted. ${snapshot ? "Saved grades kept. " : ""}Retry from Grades.`
      : notice === "cancelled" ? `Sync cancelled.${snapshot ? " Saved grades kept." : ""}`
      : notice === "failed" ? `Couldn't read ${failure?.classes || "Grades"}. ${snapshot ? "Saved grades kept. " : ""}${retryMissed ? "Retry missed classes." : "Retry all classes."}`
      : ready && notice === "selectStudent" ? "Select one student at the top of Grades, then sync again."
      : notice === "noReport" && ready ? "No reports found. Check the student and grading period, then sync again."
      : notice === "guidance" && skyward && !ready ? instructions
      : missed ? `Not updated: ${missed}. Any saved scores for these classes are older. Retry from Grades.`
      : "";
    if (feedback.textContent !== status) feedback.textContent = status;
  }

  function showError() {
    feedback.dataset.busy = false;
    feedback.textContent = "Can't reach Skyward. Open Grading in Alpine Skyward and try again.";
  }
  sync.onclick = syncAll.onclick = async (event) => {
    const all = event.currentTarget === syncAll;
    const retry = !all && retryMissed;
    const previousLoss = lostSync;
    settings.hidden = true;
    options.setAttribute("aria-expanded", "false");
    sync.disabled = syncAll.disabled = true;
    try {
      const [tab] = await chrome.tabs.query({ currentWindow: true, active: true });
      if (isGrades(tab.url)) {
        const accepted = await chrome.runtime.sendMessage({ type: "sync", tabId: tab.id, retry });
        if (!accepted) throw new Error("Sync unavailable");
      } else if (!all) {
        await openSkyward(tab);
      }
      await refresh();
    } catch {
      if (lostSync !== previousLoss) {
        refreshToolbar();
      } else {
        sync.disabled = syncAll.disabled = false;
        showError();
      }
    }
  };
  cancel.onclick = () => {
    const syncId = syncWatch?.syncId;
    if (!syncId) return refreshToolbar();
    cancel.disabled = true;
    chrome.runtime.sendMessage({ type: "cancelSync", syncId }).then(refreshToolbar, refreshToolbar);
  };
  options.onclick = () => {
    settings.hidden = !settings.hidden;
    options.setAttribute("aria-expanded", String(!settings.hidden));
  };
  clear.hidden = !snapshot;
  clear.onclick = async () => {
    try {
      if (!await clearReport()) {
        feedback.textContent = "Wait for the current sync or clear to finish, then try again.";
      }
    } catch {
      feedback.textContent = "Could not clear this report.";
    }
  };
  const refreshToolbar = () => refresh().catch(showError);
  chrome.tabs.onActivated.addListener(refreshToolbar);
  chrome.tabs.onUpdated.addListener((_, change, tab) => {
    if (tab.active && (change.url || change.status === "complete")) refreshToolbar();
  });
  chrome.storage.session.onChanged.addListener(refreshToolbar);
  updateTime(snapshot);
  if (snapshot) setInterval(() => updateTime(snapshot), 30000);
  refreshToolbar();
}
