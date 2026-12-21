import { collectReport } from "./collect.mjs";
import { mergeReports } from "./reports.mjs";

import { origin, gradesUrls, isGrades } from "./skyward.mjs";

let syncingTab;

async function updateAction({ id: tabId, url }) {
  const busy = syncingTab === tabId;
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
  if (syncingTab !== undefined) return;
  if (isGrades(tab.url)) await syncGrades(tab);
  else if (tab.url?.startsWith(`${origin}/`)) await setNotice("guidance");
  else await chrome.storage.session.remove("notice");
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type === "readingClass" && sender.tab && sender.tab.id === syncingTab) {
    const { current, total } = message;
    chrome.storage.session.set({ reading: { current, total } }).then(() => respond(true), () => respond(false));
    return true;
  }
  if (message.type === "sync" && sender.url === chrome.runtime.getURL("index.html")) {
    chrome.tabs.get(message.tabId).then(async tab => {
      if (tab.active && isGrades(tab.url) && syncingTab === undefined) await syncGrades(tab, message.retry);
      respond(true);
    }).catch(() => respond(false));
    return true;
  }
});

function setNotice(notice) {
  return chrome.storage.session.set({ notice, reading: null });
}

async function syncGrades(tab, retry = false) {
  syncingTab = tab.id;
  try {
    await setNotice("syncing");
    refreshAction(tab);
    const { snapshot: previous } = await chrome.storage.local.get("snapshot");
    const retryPlan = retry && previous?.pending?.length ? {
      courses: previous.courses.map(c => c.courseId),
      pending: previous.pending.map(c => c.courseId),
    } : null;
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: collectReport, args: [gradesUrls, retryPlan],
    });
    if (!result?.snapshot) return await setNotice(result?.notice ?? "failed");
    if (!result.snapshot.courses.length) return await setNotice("failed");
    const report = mergeReports(result, previous);
    await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    await chrome.storage.local.set({
      snapshot: { capturedAt: new Date().toISOString(), ...report },
    });
    await setNotice(result.notice);
  } catch {
    await setNotice("failed");
  } finally {
    syncingTab = undefined;
    refreshTab(tab.id);
  }
}
