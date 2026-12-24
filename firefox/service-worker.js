"use strict";

const HOST_NAME = "com.rcsaver.helper";
const REQUIRED_PROTOCOL = 1;
const HISTORY_KEY = "rc_history";
const MAX_HISTORY = 1000;

let nativePort = null;
let reqSeq = 0;
const pending = new Map(); // id -> { resolve, reject, timer }
const activeJobs = new Set();
const REOPEN_TABS_KEY = "rc_reopen_tabs";

let helperState = {
  status: "unknown", // unknown | not_found | update_needed | setup | connected
  helperVersion: null,
  protocolVersion: null,
  os: null,
  arch: null,
  toolsReady: false,
  autoUpdateYtdlp: true,
  defaultFolderId: "downloads",
  lastError: null,
};

function nextId() {
  reqSeq += 1;
  return `r_${Date.now()}_${reqSeq}`;
}

function broadcast(msg) {
  try { Promise.resolve(chrome.runtime.sendMessage(msg)).catch(() => {}); } catch {}
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (tab.id && tab.url && /^https?:\/\//i.test(tab.url)) {
        try { Promise.resolve(chrome.tabs.sendMessage(tab.id, msg)).catch(() => {}); } catch {}
      }
    }
  });
}

function setHelperState(patch) {
  helperState = { ...helperState, ...patch };
  broadcast({ type: "RC_HELPER_STATE", state: helperState });
}

function rejectAllPending(code, message) {
  for (const [, entry] of pending) {
    clearTimeout(entry.timer);
    entry.reject({ code, message });
  }
  pending.clear();
}

function connectNative() {
  if (nativePort) return nativePort;
  try {
    const port = chrome.runtime.connectNative(HOST_NAME);
    nativePort = port;

    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.event) {
        if (msg.event === "progress" && msg.data && msg.data.id) {
          if (msg.data.stage === "done" || msg.data.stage === "failed") {
            activeJobs.delete(msg.data.id);
          } else {
            activeJobs.add(msg.data.id);
          }
        }
        broadcast({ type: "RC_HELPER_EVENT", id: msg.id, event: msg.event, data: msg.data });
        return;
      }
      if (msg.id && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        activeJobs.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.ok) {
          entry.resolve(msg.data || {});
        } else {
          entry.reject(msg.error || { code: "INTERNAL", message: "Unknown helper error" });
        }
      }
    });

    port.onDisconnect.addListener(() => {
      const errText = chrome.runtime.lastError ? chrome.runtime.lastError.message : "Disconnected from helper";
      nativePort = null;
      activeJobs.clear();
      const notFound = /not found|no such native|forbidden|native messaging host/i.test(errText);
      rejectAllPending(notFound ? "HOST_NOT_FOUND" : "DISCONNECTED", errText);
      setHelperState({
        status: notFound ? "not_found" : "not_found",
        lastError: errText,
      });
    });

    return port;
  } catch (err) {
    nativePort = null;
    setHelperState({ status: "not_found", lastError: String(err && err.message ? err.message : err) });
    return null;
  }
}

function sendHelperCmd(cmd, args = {}, timeoutMs = 60000, explicitId = null) {
  const port = connectNative();
  if (!port) {
    return Promise.reject({ code: "HOST_NOT_FOUND", message: "RC Saver helper is not installed." });
  }
  const id = explicitId || nextId();
  return new Promise((resolve, reject) => {
    const timer = timeoutMs > 0
      ? setTimeout(() => {
          if (pending.has(id)) {
            pending.delete(id);
            reject({ code: "TIMEOUT", message: `Helper timed out on ${cmd}` });
          }
        }, timeoutMs)
      : null;

    pending.set(id, { resolve, reject, timer });
    try {
      port.postMessage({ id, cmd, args });
    } catch (err) {
      if (timer) clearTimeout(timer);
      pending.delete(id);
      reject({ code: "DISCONNECTED", message: String(err && err.message ? err.message : err) });
    }
  });
}

async function probeHelper() {
  try {
    const res = await sendHelperCmd("ping", {}, 5000);
    if (res.protocol_version !== REQUIRED_PROTOCOL) {
      setHelperState({
        status: "update_needed",
        helperVersion: res.helper_version || "unknown",
        protocolVersion: res.protocol_version,
        os: res.os || null,
        arch: res.arch || null,
        toolsReady: !!res.tools_ready,
        lastError: null,
      });
      return helperState;
    }
    const status = res.tools_ready ? "connected" : "setup";
    setHelperState({
      status,
      helperVersion: res.helper_version || "1.0.0",
      protocolVersion: res.protocol_version,
      os: res.os || null,
      arch: res.arch || null,
      toolsReady: !!res.tools_ready,
      autoUpdateYtdlp: res.auto_update_ytdlp !== false,
      defaultFolderId: res.default_folder_id || "downloads",
      lastError: null,
    });
    return helperState;
  } catch (err) {
    setHelperState({
      status: "not_found",
      lastError: err && err.message ? err.message : "Helper not found",
    });
    return helperState;
  }
}

async function getCookiesForUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return [];
    const list = await chrome.cookies.getAll({ url: u.href });
    const host = u.hostname.toLowerCase();
    const hostParts = host.split(".");
    const baseDomain = hostParts.length >= 2 ? hostParts.slice(-2).join(".") : host;
    const domains = new Set([baseDomain]);
    // Short links (youtu.be) and nocookie embeds need youtube.com session cookies when login is requested.
    if (host === "youtu.be" || host.endsWith(".youtu.be") || host.includes("youtube-nocookie.com")) {
      domains.add("youtube.com");
    }
    const domainLists = await Promise.all([...domains].map((d) => chrome.cookies.getAll({ domain: d })));
    const domainList = domainLists.flat();

    const seen = new Set();
    const out = [];
    for (const c of [...list, ...domainList]) {
      const key = `${c.domain}|${c.path}|${c.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        domain: c.domain,
        include_sub: !c.hostOnly,
        path: c.path || "/",
        secure: !!c.secure,
        expiration: c.expirationDate ? Math.floor(c.expirationDate) : 0,
        name: c.name,
        value: c.value,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function appendHistory(entry) {
  const data = await chrome.storage.local.get(HISTORY_KEY);
  const list = Array.isArray(data[HISTORY_KEY]) ? data[HISTORY_KEY] : [];
  list.unshift({
    id: entry.id || nextId(),
    title: entry.title || entry.file || "Untitled",
    url: entry.url || "",
    format: entry.format || "",
    quality: entry.quality || "",
    resolution: entry.resolution || "",
    aspect_ratio: entry.aspect_ratio || "",
    duration: Number(entry.duration) || 0,
    video_codec: entry.video_codec || "",
    video_bitrate: entry.video_bitrate || "",
    audio_codec: entry.audio_codec || "",
    audio_bitrate: entry.audio_bitrate || "",
    fps: entry.fps || "",
    thumbnail: entry.thumbnail || "",
    author: entry.author || "",
    source: entry.source || "",
    file: entry.file || "",
    size_bytes: Number(entry.size_bytes) || 0,
    folder_id: entry.folder_id || "downloads",
    folder_label: entry.folder_label || "",
    parent_file: entry.parent_file || "",
    parent_folder_id: entry.parent_folder_id || "",
    trim_start: typeof entry.trim_start === "number" ? entry.trim_start : null,
    trim_end: typeof entry.trim_end === "number" ? entry.trim_end : null,
    convert_mode: entry.convert_mode || "",
    status: entry.status || "done",
    error: entry.error || "",
    timestamp: Number(entry.timestamp) || Date.now(),
  });
  const trimmed = list.slice(0, MAX_HISTORY);
  await chrome.storage.local.set({ [HISTORY_KEY]: trimmed });
  return trimmed;
}

async function togglePanelOnTab(tab) {
  if (!tab || !tab.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    chrome.tabs.create({ url: chrome.runtime.getURL("pages/standalone.html") });
    return;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "RC_TOGGLE_PANEL" });
  } catch {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content/panel.js"],
      });
      await chrome.tabs.sendMessage(tab.id, { type: "RC_OPEN_PANEL" });
    } catch {
      chrome.tabs.create({ url: chrome.runtime.getURL("pages/standalone.html") });
    }
  }
}

let cachedDisplayMode = "overlay";
chrome.storage.local.get("rc_display_mode", (res) => {
  if (res && res.rc_display_mode) cachedDisplayMode = res.rc_display_mode;
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.rc_display_mode && changes.rc_display_mode.newValue) {
    cachedDisplayMode = changes.rc_display_mode.newValue;
  }
});

chrome.action.onClicked.addListener((tab) => {
  if (cachedDisplayMode === "sidebar") {
    if (typeof browser !== "undefined" && browser.sidebarAction && typeof browser.sidebarAction.toggle === "function") {
      browser.sidebarAction.toggle();
      return;
    }
    if (chrome.sidePanel && typeof chrome.sidePanel.open === "function" && tab && tab.windowId) {
      chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => togglePanelOnTab(tab));
      return;
    }
  }
  if (cachedDisplayMode === "window") {
    chrome.windows.create({
      url: chrome.runtime.getURL("pages/standalone.html"),
      type: "popup",
      width: 1040,
      height: 640,
    });
    return;
  }
  togglePanelOnTab(tab);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-panel") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  togglePanelOnTab(tab);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false;

  (async () => {
    try {
      switch (msg.type) {
        case "RC_PROBE": {
          const st = await probeHelper();
          sendResponse({ ok: true, state: st });
          return;
        }
        case "RC_GET_ACTIVE_TAB": {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          sendResponse({ ok: true, tab: tab ? { id: tab.id, url: tab.url || "", title: tab.title || "" } : null });
          return;
        }
        case "RC_HELPER_CMD": {
          const { cmd, args, timeoutMs, requestId } = msg;
          const longCmds = new Set(["download", "convert_file", "setup_tools", "repair_tools", "update_ytdlp", "update_tools", "choose_folder", "choose_file"]);
          const timeout = typeof timeoutMs === "number" ? timeoutMs : (longCmds.has(cmd) ? 0 : 60000);
          const payloadArgs = { ...(args || {}) };
          if (msg.withCookies && payloadArgs.url) {
            payloadArgs.cookies = await getCookiesForUrl(payloadArgs.url);
          }
          const data = await sendHelperCmd(cmd, payloadArgs, timeout, requestId || null);
          if (cmd === "setup_tools" || cmd === "repair_tools") {
            setHelperState({ status: "connected", toolsReady: true, lastError: null });
          } else if (cmd === "uninstall") {
            setHelperState({ status: "not_found", toolsReady: false, lastError: null });
          } else if (cmd === "set_settings" && typeof payloadArgs.auto_update_ytdlp === "boolean") {
            setHelperState({ autoUpdateYtdlp: payloadArgs.auto_update_ytdlp });
          }
          sendResponse({ ok: true, data });
          return;
        }
        case "RC_REOPEN_NEXT_LOAD": {
          if (sender && sender.tab && typeof sender.tab.id === "number") {
            const cur = await chrome.storage.local.get(REOPEN_TABS_KEY);
            const map = (cur && typeof cur[REOPEN_TABS_KEY] === "object" && cur[REOPEN_TABS_KEY]) || {};
            const now = Date.now();
            for (const k of Object.keys(map)) {
              if (now - Number(map[k] || 0) > 60000) delete map[k];
            }
            map[String(sender.tab.id)] = now;
            await chrome.storage.local.set({ [REOPEN_TABS_KEY]: map });
          }
          sendResponse({ ok: true });
          return;
        }
        case "RC_CONSUME_REOPEN": {
          const tid = sender && sender.tab && typeof sender.tab.id === "number" ? String(sender.tab.id) : null;
          let reopen = false;
          if (tid) {
            const cur = await chrome.storage.local.get(REOPEN_TABS_KEY);
            const map = (cur && typeof cur[REOPEN_TABS_KEY] === "object" && cur[REOPEN_TABS_KEY]) || {};
            const ts = Number(map[tid] || 0);
            if (ts && Date.now() - ts <= 60000) {
              reopen = true;
            }
            if (tid in map) {
              delete map[tid];
              await chrome.storage.local.set({ [REOPEN_TABS_KEY]: map });
            }
          }
          sendResponse({ ok: true, reopen });
          return;
        }
        case "RC_HISTORY_GET": {
          const res = await chrome.storage.local.get(HISTORY_KEY);
          sendResponse({ ok: true, items: Array.isArray(res[HISTORY_KEY]) ? res[HISTORY_KEY] : [] });
          return;
        }
        case "RC_HISTORY_ADD": {
          const items = await appendHistory(msg.entry || {});
          sendResponse({ ok: true, items });
          return;
        }
        case "RC_HISTORY_CLEAR": {
          await chrome.storage.local.set({ [HISTORY_KEY]: [] });
          sendResponse({ ok: true, items: [] });
          return;
        }
        case "RC_HISTORY_REMOVE": {
          const idSet = new Set(Array.isArray(msg.ids) ? msg.ids : []);
          const res = await chrome.storage.local.get(HISTORY_KEY);
          const list = Array.isArray(res[HISTORY_KEY]) ? res[HISTORY_KEY] : [];
          const next = list.filter((it) => !idSet.has(it.id));
          await chrome.storage.local.set({ [HISTORY_KEY]: next });
          sendResponse({ ok: true, items: next });
          return;
        }
        case "RC_HISTORY_RESTORE": {
          const restored = Array.isArray(msg.items) ? msg.items.slice(0, MAX_HISTORY) : [];
          await chrome.storage.local.set({ [HISTORY_KEY]: restored });
          sendResponse({ ok: true, items: restored });
          return;
        }
        case "RC_HISTORY_RENAME": {
          const res = await chrome.storage.local.get(HISTORY_KEY);
          const list = Array.isArray(res[HISTORY_KEY]) ? res[HISTORY_KEY] : [];
          const next = list.map((it) => (it.id === msg.id ? { ...it, title: msg.title || it.title, file: msg.file || it.file } : it));
          await chrome.storage.local.set({ [HISTORY_KEY]: next });
          sendResponse({ ok: true, items: next });
          return;
        }
        case "RC_DOWNLOAD_URL": {
          const dlId = await chrome.downloads.download({
            url: msg.url,
            filename: msg.filename || undefined,
            saveAs: !!msg.saveAs,
          });
          sendResponse({ ok: true, downloadId: dlId });
          return;
        }
        case "RC_NOTIFY": {
          try {
            if (chrome.notifications && chrome.notifications.create) {
              await chrome.notifications.create({
                type: "basic",
                iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
                title: String(msg.title || "RC Saver"),
                message: String(msg.message || ""),
              });
            }
          } catch {}
          sendResponse({ ok: true });
          return;
        }
        case "RC_STORAGE_GET": {
          const out = await chrome.storage.local.get(msg.keys || null);
          sendResponse({ ok: true, data: out });
          return;
        }
        case "RC_STORAGE_SET": {
          await chrome.storage.local.set(msg.values || {});
          sendResponse({ ok: true });
          return;
        }
        default:
          sendResponse({ ok: false, error: { code: "UNKNOWN", message: "Unknown message type" } });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err && err.code ? err : { code: "INTERNAL", message: String(err && err.message ? err.message : err) } });
    }
  })();

  return true; // keep sendResponse channel open for async work
});

// Expose simple keepalive while active downloads run so MV3 worker stays awake.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "rc-keepalive") {
    port.onDisconnect.addListener(() => {});
  }
});
