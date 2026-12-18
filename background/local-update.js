// Only unpacked developer installations need to refresh after an external update.
const alarmName = "iamiko-local-version";

async function reloadIfUpdated() {
  const response = await fetch(chrome.runtime.getURL("manifest.json"), {cache:"no-store"});
  if (!response.ok) return;
  const disk = await response.json();
  if (disk.version === chrome.runtime.getManifest().version) return;
  const panels = await chrome.runtime.getContexts({contextTypes:["SIDE_PANEL"]});
  if (!panels.length) chrome.runtime.reload();
}

async function schedule() {
  const info = await chrome.management.getSelf();
  if (info.installType !== "development") return;
  await chrome.alarms.create(alarmName, {periodInMinutes:5});
}

chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === alarmName) reloadIfUpdated().catch(console.error);
});
