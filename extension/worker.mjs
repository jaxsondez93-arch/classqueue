import { collectReport } from "./collect.mjs";
import { isSyncPending, mergeReports, reportLock } from "./reports.mjs";

import { origin, gradesUrls, isGrades } from "./skyward.mjs";

let activeSync;

async function updateAction({ id: tabId, url }) {
  const busy = activeSync?.tabId === tabId;
  const ready = isGrades(url);
  await Promise.all([
    chrome.action.setBadgeText({ tabId, text: busy ? "..." : ready ? "SYNC" : "" }),
    chrome.action.setBadgeBackgroundColor({ tabId, color: "#197047" }),
    chrome.action.setTitle({ tabId, title: busy ? "ClassQueue: syncing Skyward" : ready
      ? "ClassQueue: click to sync all classes" : "Open ClassQueue" }),
  ]);
}

chrome.tabs.onUpdated.addListener((_, change, tab) => {
  if (change.url || change.status === "complete") refreshAction(tab);
});
chrome.tabs.onActivated.addListener(({ tabId }) => refreshTab(tabId));
chrome.runtime.onInstalled.addListener(async () => {
  for (const tab of await chrome.tabs.query({})) refreshAction(tab);
});

function handleTabError(error) {
  if (!/No tab with id|Invalid tab ID/i.test(error.message)) {
    console.warn("ClassQueue could not update its toolbar badge.");
  }
}

function refreshAction(tab) {
  updateAction(tab).catch(handleTabError);
}

function refreshTab(tabId) {
  chrome.tabs.get(tabId).then(refreshAction, handleTabError);
}

chrome.action.onClicked.addListener(async (tab) => {
  await chrome.sidePanel.open({ windowId: tab.windowId });
  if (activeSync) return;
  if (isGrades(tab.url)) await startSync(tab);
  else if (tab.url?.startsWith(`${origin}/`)) await setNotice("guidance");
  else await setNotice(null);
});

chrome.runtime.onConnect.addListener(async (port) => {
  if (port.name.startsWith("read-report:")) {
    if (activeSync?.phase === "reading" && port.name === `read-report:${activeSync.id}` &&
        port.sender?.tab?.id === activeSync.tabId) {
      activeSync.reader = port;
    } else {
      port.disconnect();
    }
    return;
  }
  if (port.name !== "sync-status" || port.sender?.url !== chrome.runtime.getURL("index.html")) return;
  const { notice } = await chrome.storage.session.get("notice");
  if (isSyncPending(notice) && !activeSync) await setNotice("interrupted");
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type === "readingClass") {
    if (activeSync?.phase !== "reading" || sender.tab?.id !== activeSync.tabId || message.syncId !== activeSync.id) {
      respond(false);
      return;
    }
    const { current, total, name } = message;
    chrome.storage.session.set({ reading: { current, total, name } }).then(() => respond(true), () => respond(false));
    return true;
  }
  if (sender.url !== chrome.runtime.getURL("index.html")) return;
  if (message.type === "cancelSync") {
    if (activeSync?.phase !== "reading" || message.syncId !== activeSync.id) {
      respond(false);
      return;
    }
    activeSync.phase = "cancelling";
    const status = setNotice("cancelling", { syncId: activeSync.id });
    activeSync.reader?.disconnect();
    status.then(() => respond(true), () => respond(false));
    return true;
  }
  if (message.type === "sync") {
    chrome.tabs.get(message.tabId).then(tab => {
      if (!tab.active || !isGrades(tab.url) || activeSync) return respond(false);
      return startSync(tab, message.retry, respond);
    }).catch(() => respond(false));
    return true;
  }
});

function setNotice(notice, { syncId = null, failure = null } = {}) {
  return chrome.storage.session.set({ notice, syncId, failure, reading: null });
}

function startSync(tab, retry, respond) {
  return navigator.locks.request(reportLock, { ifAvailable: true }, lock => {
    if (!lock) return respond?.(false);
    const completion = syncGrades(tab, retry);
    respond?.(true);
    return completion;
  });
}

async function syncGrades(tab, retry = false) {
  const syncId = crypto.randomUUID();
  const run = { tabId: tab.id, id: syncId, phase: "reading" };
  activeSync = run;
  try {
    await setNotice("syncing", { syncId });
    refreshAction(tab);
    const { snapshot: previous } = await chrome.storage.local.get("snapshot");
    if (run.phase === "cancelling") return await setNotice("cancelled");
    const retryPlan = retry && previous?.pending?.length ? {
      courses: previous.courses.map(c => c.courseId),
      pending: previous.pending.map(c => c.courseId),
    } : null;
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: collectReport, args: [gradesUrls, retryPlan, syncId],
    });
    if (run.phase === "cancelling") return await setNotice("cancelled");
    if (!result?.snapshot) return await setNotice(result?.notice ?? "failed");
    if (!result.snapshot.courses.length) {
      return await setNotice("failed", {
        failure: {
          classes: result.snapshot.pending.map(course => course.name).join(", "),
          missedOnly: result.snapshot.pending.length < result.ids.length,
        },
      });
    }
    run.phase = "saving";
    await setNotice("saving", { syncId });
    const report = mergeReports(result, previous);
    await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    await chrome.storage.local.set({
      snapshot: { capturedAt: new Date().toISOString(), ...report },
    });
    await setNotice(result.notice);
  } catch {
    await setNotice(run.phase === "cancelling" ? "cancelled" : "failed");
  } finally {
    activeSync = undefined;
    refreshTab(tab.id);
  }
}
