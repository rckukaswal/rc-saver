(() => {
  "use strict";

  if (window.__RC_SAVER_LOADED__) return;
  window.__RC_SAVER_LOADED__ = true;

  const EXTENSION_ID = "rc-saver@rcsaver.local";
  const APP_VERSION = "1.3.1";
  const STANDALONE = Boolean(window.__RC_SAVER_STANDALONE__);
  const IS_SIDEBAR = Boolean(window.__RC_SAVER_SIDEBAR__);
  const canUseFSA = STANDALONE && typeof window.showDirectoryPicker === "function";
  const FSA_DB_NAME = "rc-saver-fsa";
  const FSA_STORE = "handles";

  function openFsaDb() {
    return new Promise((resolve, reject) => {
      if (!canUseFSA || !window.indexedDB) return reject(new Error("unavailable"));
      const req = indexedDB.open(FSA_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FSA_STORE)) db.createObjectStore(FSA_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("db error"));
    });
  }

  async function getSavedDirHandle(folderId) {
    try {
      const db = await openFsaDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(FSA_STORE, "readonly");
        const rq = tx.objectStore(FSA_STORE).get(folderId || "default");
        rq.onsuccess = () => resolve(rq.result || null);
        rq.onerror = () => resolve(null);
        tx.oncomplete = () => db.close();
      });
    } catch { return null; }
  }

  async function saveDirHandle(folderId, handle) {
    try {
      const db = await openFsaDb();
      await new Promise((resolve) => {
        const tx = db.transaction(FSA_STORE, "readwrite");
        tx.objectStore(FSA_STORE).put(handle, folderId || "default");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); resolve(); };
      });
    } catch {}
  }

  async function tryReadHandleFile(folderId, fileName, promptPerm = false) {
    if (!canUseFSA || !fileName) return null;
    try {
      const handle = await getSavedDirHandle(folderId);
      if (!handle) return null;
      const permOpts = { mode: "read" };
      let perm = await handle.queryPermission(permOpts);
      if (perm !== "granted" && promptPerm) perm = await handle.requestPermission(permOpts);
      if (perm !== "granted") return null;
      const fh = await handle.getFileHandle(fileName);
      return await fh.getFile();
    } catch { return null; }
  }

  function isMediaFileObj(f) {
    if (!f) return false;
    return /^video\/|^audio\//i.test(f.type || "")
      || /\.(mp4|webm|mkv|mov|avi|wmv|flv|3gp|mp3|m4a|aac|ogg|opus|wma|wav|flac|aiff)$/i.test(f.name || "");
  }

  // Direct GitHub Releases download links (used by Install, Update helper, and Fresh install).
  const RELEASES_BASE = "https://github.com/rckukaswal/rc-saver/releases/latest/download";
  const INSTALLER_URLS = {
    linux: `${RELEASES_BASE}/rc-saver-install.sh`,
    windows: `${RELEASES_BASE}/rc-saver-setup.exe`,
  };
  const INSTALLER_FILES = {
    linux: "rc-saver-install.sh",
    windows: "rc-saver-setup.exe",
  };
  const INSTALLER_GUIDE = {
    linux: "Run in terminal: sh ~/Downloads/rc-saver-install.sh",
    windows: "Open rc-saver-setup.exe from Downloads (no admin rights required).",
  };

  const IS_WINDOWS = /win/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent);

  const FORMAT_OPTIONS = {
    video: [
      { value: "mp4", label: "MP4" },
      { value: "mkv", label: "MKV" },
      { value: "webm", label: "WebM" },
    ],
    audio: [
      { value: "mp3", label: "MP3" },
      { value: "m4a", label: "M4A" },
      { value: "opus", label: "Opus" },
      { value: "wav", label: "WAV" },
    ],
  };

  const QUALITY_OPTIONS = {
    video: [
      { value: "best", label: "Auto (Max)" },
      { value: "4320p", label: "8K" },
      { value: "2160p", label: "4K" },
      { value: "1440p", label: "2K (1440p)" },
      { value: "1080p", label: "FHD (1080p)" },
      { value: "720p", label: "HD (720p)" },
      { value: "480p", label: "480p" },
      { value: "360p", label: "360p" },
    ],
    audio: [
      { value: "best", label: "Auto (Max)" },
      { value: "320", label: "320 kbps" },
      { value: "256", label: "256 kbps" },
      { value: "192", label: "192 kbps" },
      { value: "128", label: "128 kbps" },
      { value: "96", label: "96 kbps" },
      { value: "64", label: "64 kbps" },
    ],
  };

  const LOGIN_SITES = new Set(["Instagram", "LinkedIn", "X", "Facebook", "YouTube"]);
  const AUDIO_FORMATS = new Set(["mp3", "m4a", "aac", "ogg", "opus", "wma", "wav", "flac", "aiff"]);
  const CONVERT_FORMAT_MATRIX = {
    video: [
      ["mp4", "MP4 (H.264)", ["original", "1080p", "720p", "480p", "360p"]],
      ["webm", "WebM (VP9)", ["original", "1080p", "720p", "480p", "360p"]],
      ["mkv", "MKV (Matroska)", ["original", "1080p", "720p", "480p", "360p"]],
      ["mov", "MOV (QuickTime)", ["original", "1080p", "720p", "480p", "360p"]],
      ["avi", "AVI", ["original", "1080p", "720p", "480p", "360p"]],
      ["wmv", "WMV", ["original", "1080p", "720p", "480p", "360p"]],
      ["flv", "FLV", ["original", "1080p", "720p", "480p", "360p"]],
      ["3gp", "3GP (mobile)", ["original", "720p", "480p", "360p"]],
    ],
    audio: [
      ["mp3", "MP3", ["320", "256", "192", "128"]],
      ["m4a", "M4A (AAC)", ["320", "256", "192", "128"]],
      ["aac", "AAC", ["320", "256", "192", "128"]],
      ["ogg", "OGG (Vorbis)", ["320", "256", "192", "128"]],
      ["opus", "Opus", ["192", "128", "96", "64"]],
      ["wma", "WMA", ["320", "256", "192", "128"]],
      ["wav", "WAV (lossless)", ["lossless"]],
      ["flac", "FLAC (lossless)", ["lossless"]],
      ["aiff", "AIFF (lossless)", ["lossless"]],
    ],
  };
  const QUALITY_LABEL = {
    original: "Original",
    lossless: "Lossless",
    "1080p": "1080p",
    "720p": "720p",
    "480p": "480p",
    "360p": "360p",
    "320": "320 kbps",
    "256": "256 kbps",
    "192": "192 kbps",
    "128": "128 kbps",
    "96": "96 kbps",
    "64": "64 kbps",
  };
  const SITE_ICONS = {
    YouTube: ["i-yt", "c-yt"],
    X: ["i-x", ""],
    Instagram: ["i-ig", "c-ig"],
    LinkedIn: ["i-in", "c-in"],
    Facebook: ["i-fb", "c-fb"],
    TikTok: ["i-tt", ""],
    "WhatsApp Web": ["i-wa", "c-wa"],
    "Direct video link": ["i-link", ""],
    "Other site": ["i-globe", ""],
  };

  const HELP_SECTIONS = [
    {
      title: "1. What RC Saver is & how it works",
      body: [
        "RC Saver is a Firefox panel that saves videos and audio from supported sites directly to your computer using a small local helper program.",
        "Because browser extensions cannot run yt-dlp or ffmpeg on their own, Firefox starts the RC Saver helper on demand over Native Messaging (stdin/stdout JSON). No background web server and no open network port are ever used.",
        "Inside the helper, three checksum-verified tools do the work: yt-dlp downloads media, ffmpeg merges/converts/trims files, and Deno runs the JavaScript runtime that YouTube requires.",
      ],
    },
    {
      title: "2. Quick start (3 steps)",
      list: [
        "Open any video page (or copy a video link) and click the RC Saver toolbar icon, or press Alt+Shift+R.",
        "Pick a Format (MP4, MKV, WebM, MP3, M4A, Opus, WAV), Quality, and Save to folder.",
        "Click Download. Watch live speed, ETA, and stage progress — or press Cancel anytime. When finished, click Show file to highlight it in your folder.",
      ],
    },
    {
      title: "3. Supported sites & formats",
      list: [
        "Major platforms: YouTube (videos, Shorts, playlists), X (Twitter), Instagram, LinkedIn, Facebook, TikTok, WhatsApp Web status, and direct links (.mp4, .webm, .mkv, .mov, .m3u8, .mp3, .m4a).",
        "1000+ additional sites through yt-dlp — click '1000+ sites' on the main screen to search common ones, or just paste any link to try it.",
        "DRM-protected content (for example, Netflix, Prime Video, Disney+) cannot be downloaded.",
      ],
    },
    {
      title: "4. Trimming clips & preview sync",
      list: [
        "Click the scissors button on the player card to toggle Trim mode. Drag the start/end handles, use arrow keys (hold Shift for 1s steps), or type exact MM:SS.cs values and press Enter.",
        "On sites like YouTube where embedded playback is restricted, click 'Sync from page' to copy the current playback timestamp from the video playing in the tab, or use 'Preview clip' to seek the page video.",
        "Fast copy trimming is instant (cuts at nearest keyframe). Enable 'Accurate cut (re-encode)' for frame-precise start/end times.",
      ],
    },
    {
      title: "5. Playlists & batch downloads",
      list: [
        "When a YouTube playlist URL is detected, click the Playlist button in the player bar to switch between List and Thumbnail Grid views.",
        "Select the videos you want (or use Select all) and click Download. Parallel downloads (1x–6x) run with Split convert mode so converting videos free download slots immediately, plus Pause/Resume (.part files kept) and live total speed.",
      ],
    },
    {
      title: "6. Login-only & private posts",
      list: [
        "For private or login-required posts on Instagram, LinkedIn, X, Facebook, or YouTube, check 'Use my browser login' before downloading.",
        "Cookies are only read when you explicitly check that box. They are sent to your local helper for that single download, written to a restricted (0600) temp file, and deleted immediately when the command finishes.",
        "This avoids Chrome's Windows cookie encryption issues that often break yt-dlp's built-in --cookies-from-browser flag.",
      ],
    },
    {
      title: "7. WhatsApp Web status videos",
      list: [
        "Open web.whatsapp.com and play the video status you want to save.",
        "Open RC Saver and click 'Save status'. Because WhatsApp Web uses temporary browser blob: URLs, RC Saver reads the active status media right from the open tab and saves it using Firefox's download manager.",
      ],
    },
    {
      title: "8. Local video files (audio extract & clip trim)",
      list: [
        "Click 'Choose a video file' on the empty screen to pick a file using your OS native file picker.",
        "Choose an audio format (MP3, M4A, Opus, WAV) to extract audio, or a video format (MP4, MKV, WebM) with Trim enabled to cut a clip offline via ffmpeg.",
        "For security, the helper returns an opaque file_id instead of exposing raw filesystem paths to websites.",
      ],
    },
    {
      title: "9. Helper setup, updates & maintenance",
      list: [
        "On first connection, the helper downloads yt-dlp, ffmpeg, and Deno from official releases and verifies each SHA-256 checksum before installing.",
        "Settings > Updates shows helper/tool versions, lets you update yt-dlp (with automatic backup + Roll back), and lets you toggle 'Update yt-dlp automatically'.",
        "Helper updates are manual by design. Settings > Repair and uninstall lets you re-download/re-verify the tools, trigger a Fresh install, or cleanly uninstall the helper (optionally keeping settings and history).",
        "On Windows, SmartScreen may show an 'unknown publisher' warning until the installer is code-signed. Choose 'More info' > 'Run anyway'.",
      ],
    },
    {
      title: "10. Security & privacy guarantees",
      list: [
        "Only the locked RC Saver Firefox ID (" + EXTENSION_ID + ") and Chrome ID are allowed to launch the helper. The helper rejects any mismatched or missing origin with BAD_ORIGIN.",
        "Zero open ports — all communication uses Firefox Native Messaging stdin/stdout frames.",
        "Strict command whitelist, fixed-field validation, no raw yt-dlp flags from the extension, no shell execution, '--ignore-config', '--' before every URL, and opaque folder_id / file_id references.",
        "Support logs automatically strip URLs so your private links are not written to disk.",
      ],
    },
    {
      title: "11. Troubleshooting & fair use",
      list: [
        "Helper not found after installing? Refresh the tab once, or verify the Native Messaging host manifest exists in ~/.mozilla/native-messaging-hosts/ (Linux) or HKCU\\Software\\Mozilla\\NativeMessagingHosts\\ (Windows).",
        "Download failed? Sites change frequently — open Settings > Updates, update yt-dlp, then retry. If a tool looks broken, run Repair tools.",
        "Clipboard blocked? Paste directly with Ctrl+V into the URL box.",
        "Fair use: Download only videos and audio you own or have permission to save, and respect each website's terms of service.",
      ],
    },
  ];

  // Runtime state
  const state = {
    open: STANDALONE,
    helperStatus: "unknown", // unknown | not_found | wait | setup | update_needed | connected
    helperInfo: { helperVersion: "1.0.0", protocolVersion: 1, os: IS_WINDOWS ? "windows" : "linux", arch: "" },
    tools: [
      { name: "yt-dlp", description: "Video downloader", installed: false, version: "", latest_version: "", update_available: false, can_rollback: false, percent: 0, state: "waiting" },
      { name: "ffmpeg", description: "Merges, converts and trims", installed: false, version: "", latest_version: "", update_available: false, can_rollback: false, percent: 0, state: "waiting" },
      { name: "deno", description: "JavaScript runtime for YouTube", installed: false, version: "", latest_version: "", update_available: false, can_rollback: false, percent: 0, state: "waiting" },
    ],
    autoUpdateYtdlp: true,
    folders: [{ id: "downloads", label: IS_WINDOWS ? "Downloads\\" : "Downloads/" }],
    defaultFolderId: "downloads",
    theme: "", // "" system | light | dark
    pos: "right", // left | right | popup
    panelSize: "desktop169", // compact | desktop169 (wide | half | custom disabled for now)
    collapsed: false,
    panelWidth: 400,
    panelHeight: 610, // 0 = auto/default (610px) or custom px or -1 = full height
    panelHeightPct: 100, // 50..100 when panelSize === "custom"
    layoutMode: "auto", // auto | mobile | desktop
    displayMode: "overlay", // overlay | sidebar | window
    splitSafeSites: false,
    view: "main", // main | settings | history
    settingsPage: null, // null | updates | appearance | maintenance | help | about
    url: "",
    src: "tab", // tab | paste | clip | file
    mediaType: "empty", // empty | bad | video | list | wa | file
    platform: "",
    info: null,
    localFile: null, // { file_id, name }
    waBlob: null, // { url, type }
    duration: 0,
    cur: 0,
    trimOpen: false,
    trimStart: 0,
    trimEnd: 0,
    trimAccurate: false,
    isRadioMix: false,
    embedOpen: false,
    previewStreamUrl: "",
    previewStreamFor: "",
    previewStreamMeta: null,
    previewLoading: false,
    previewClipActive: false,
    pagePlaying: false,
    adPlaying: false,
    lastTabUrl: "",
    detectedItems: [],
    syncTimer: null,
    spaTimer: null,
    draggingTrim: false,
    manualUrl: false,
    format: "mp4",
    quality: "best",
    subtitles: false,
    thumbnail: false,
    useCookies: false,
    playlistOpen: false,
    dupExpanded: false,
    playlistView: "list",
    playlistSelected: [],
    activeJobId: null,
    jobs: [],
    parallelCount: 4,
    splitConvert: true,
    queueStatusFilter: "", // "" | pending | downloading | converting | waiting | paused | completed | failed | missing
    queueQuery: "",
    queueFilterOpen: false,
    queueTypeFilter: "", // "" | video | audio
    queueSort: "new", // new | old | az | za | big | small
    desktopNotify: true,
    missingIds: new Set(),
    toastTimer: null,
    activeBlobUrl: "",
    convTarget: null,
    mirrorRaf: 0,
    volume: 1,
    muted: false,
    fileQuery: "",
    fileFilterOpen: false,
    fileTypeFilter: "", // "" | video | audio
    fileStatusFilter: "done", // "done" | "failed" | "cancelled" | "missing" | ""
    fileViewMode: (() => { try { return localStorage.getItem("rc_file_view_mode") || "list"; } catch { return "list"; } })(),
    fileDateFilter: "", // "" | 0 | 1 | 7 | 30
    fileSort: "new", // new | old | az | za | big | small
    selectedIds: new Set(),
    fileFooterMsg: "",
    undoSnapshot: null,
    undoTimer: null,
    downloading: false,
    progressPct: 0,
    statusText: "Ready",
    statusErrRaw: "",
    statusKind: "", // "" | err | ok
    lastSavedFolderId: null,
    lastSavedFile: "",
    showUpdateFix: false,
    loginRetryJobId: "",
    clipboardCandidate: "",
    history: [],
    pollTimer: null,
    keepalivePort: null,
    uninstallConfirmOpen: false,
    keepSettingsOnUninstall: true,
    installNote: "",
    infoTimer: null,
    moreOpen: false,
    moreQuery: "",
    updatingTool: null,
    updateMsg: "",
    updateMsgErr: false,
    repairing: false,
    setupRunning: false,
    setupError: "",
  };

  function svgEl(symbolId, cls = "i") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", cls);
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", `#${symbolId}`);
    svg.appendChild(use);
    return svg;
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else if (k === "style") node.setAttribute("style", v);
      else node.setAttribute(k, v === true ? "" : String(v));
    }
    const flat = Array.isArray(children) ? children.flat(Infinity) : [children];
    for (const ch of flat) {
      if (ch === undefined || ch === null || ch === false) continue;
      node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
    }
    return node;
  }

  const SYMBOLS_SVG = `<svg style="display:none" aria-hidden="true"><defs>
    <symbol id="i-yt" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></symbol>
    <symbol id="i-x" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/></symbol>
    <symbol id="i-ig" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M12 2.2c3.2 0 3.58.01 4.85.07 3.25.15 4.77 1.69 4.92 4.92.06 1.27.07 1.65.07 4.85 0 3.2-.01 3.58-.07 4.85-.15 3.23-1.66 4.77-4.92 4.92-1.27.06-1.64.07-4.85.07-3.2 0-3.58-.01-4.85-.07-3.26-.15-4.77-1.7-4.92-4.92-.06-1.27-.07-1.64-.07-4.85 0-3.2.01-3.58.07-4.85.15-3.23 1.66-4.77 4.92-4.92 1.27-.06 1.65-.07 4.85-.07M12 0C8.74 0 8.33.01 7.05.07 2.7.27.27 2.69.07 7.05.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.2 4.36 2.62 6.78 6.98 6.98C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c4.35-.2 6.78-2.62 6.98-6.98.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95c-.2-4.35-2.62-6.78-6.98-6.98C15.67.01 15.26 0 12 0zm0 5.84A6.16 6.16 0 1 0 18.16 12 6.16 6.16 0 0 0 12 5.84zM12 16a4 4 0 1 1 4-4 4 4 0 0 1-4 4zm6.4-11.85a1.44 1.44 0 1 0 1.44 1.44 1.44 1.44 0 0 0-1.44-1.44z"/></symbol>
    <symbol id="i-in" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zm1.78 13.02H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"/></symbol>
    <symbol id="i-fb" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M9.1 23.69v-7.98H6.63v-3.67H9.1v-1.58c0-4.09 1.85-5.98 5.86-5.98.4 0 .96.04 1.47.1v3.33h-1.39c-.71 0-1.26.1-1.68.31a1.7 1.7 0 0 0-.68.62c-.26.42-.37 1-.37 1.75v1.3h3.92l-.39 2.1-.29 1.56h-3.25v8.25C19.4 23.24 24 18.18 24 12.04 24 5.42 18.63 0 12 0S0 5.42 0 12.04c0 5.63 3.87 10.35 9.1 11.65z"/></symbol>
    <symbol id="i-tt" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M12.53.02h3.91c.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03a7.9 7.9 0 0 1-4.2-.97c-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94a6.9 6.9 0 0 1-5.91 3.21c-1.43.08-2.86-.31-4.08-1.03a6.9 6.9 0 0 1-3.65-5.71c-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72v4.44c-.99-.32-2.15-.23-3.02.37a3.2 3.2 0 0 0-1.36 1.75c-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></symbol>
    <symbol id="i-wa" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.61l.45-.52c.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.07.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35M12.05 21.79a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37A9.86 9.86 0 0 1 2.17 11.9c0-5.45 4.44-9.88 9.89-9.88a9.83 9.83 0 0 1 6.99 2.9 9.83 9.83 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.89 9.88M20.46 3.49A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.31-1.65a11.88 11.88 0 0 0 5.68 1.45c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.17-3.48-8.41z"/></symbol>
    <symbol id="i-link" viewBox="0 0 24 24"><path d="M9 15l6-6M11 6l.5-.5a5 5 0 0 1 7 7l-.5.5M13 18l-.4.5a5 5 0 0 1-7.1 0 5 5 0 0 1 0-7.1l.5-.4"/></symbol>
    <symbol id="i-globe" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M11.5 3a17 17 0 0 0 0 18M12.5 3a17 17 0 0 1 0 18"/></symbol>
    <symbol id="i-clip" viewBox="0 0 24 24"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="2"/></symbol>
    <symbol id="i-cx" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></symbol>
    <symbol id="i-up" viewBox="0 0 24 24"><path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2zM12 11v6M9.5 13.5L12 11l2.5 2.5"/></symbol>
    <symbol id="i-back" viewBox="0 0 24 24"><path d="M5 12h14M5 12l6 6M5 12l6-6"/></symbol>
    <symbol id="i-home" viewBox="0 0 24 24"><path d="M3 11l9-8 9 8M5 10v10h14V10"/></symbol>
    <symbol id="i-hist" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></symbol>
    <symbol id="i-folder" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></symbol>
    <symbol id="i-list" viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11M5 6v.01M5 12v.01M5 18v.01"/></symbol>
    <symbol id="i-grid" viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></symbol>
    <symbol id="i-play" viewBox="0 0 24 24"><path d="M6 3.8v16.4a1 1 0 0 0 1.5.9L21 12.9a1 1 0 0 0 0-1.7L7.5 2.9A1 1 0 0 0 6 3.8z" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-pause" viewBox="0 0 24 24"><rect x="5.5" y="4" width="4.6" height="16" rx="1.5" fill="currentColor" stroke="none"/><rect x="13.9" y="4" width="4.6" height="16" rx="1.5" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-pl" viewBox="0 0 24 24"><path d="M14 17H5M18 13H5M18 9H5M18 5H5M16 15l5 3-5 3z"/></symbol>
    <symbol id="i-cut" viewBox="0 0 24 24"><circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.6 8.6L20 18M8.6 15.4L20 6"/></symbol>
    <symbol id="i-ref" viewBox="0 0 24 24"><path d="M20 11A8 8 0 0 0 5.5 7.5M4 5v4h4M4 13a8 8 0 0 0 14.5 3.5M20 19v-4h-4"/></symbol>
    <symbol id="i-dl" viewBox="0 0 24 24"><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 11l5 5 5-5M12 4v12"/></symbol>
    <symbol id="i-set" viewBox="0 0 24 24"><path d="M10.3 4.3a1.7 1.7 0 0 1 3.4 0 1.7 1.7 0 0 0 2.6 1.1 1.7 1.7 0 0 1 2.4 2.4 1.7 1.7 0 0 0 1.1 2.6 1.7 1.7 0 0 1 0 3.4 1.7 1.7 0 0 0-1.1 2.6 1.7 1.7 0 0 1-2.4 2.4 1.7 1.7 0 0 0-2.6 1.1 1.7 1.7 0 0 1-3.4 0 1.7 1.7 0 0 0-2.6-1.1 1.7 1.7 0 0 1-2.4-2.4 1.7 1.7 0 0 0-1.1-2.6 1.7 1.7 0 0 1 0-3.4 1.7 1.7 0 0 0 1.1-2.6 1.7 1.7 0 0 1 2.4-2.4 1.7 1.7 0 0 0 2.6-1.1z"/><circle cx="12" cy="12" r="3"/></symbol>
    <symbol id="i-pl-l" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></symbol>
    <symbol id="i-pl-r" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></symbol>
    <symbol id="i-pop" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><rect x="8" y="8" width="8" height="8" rx="1"/></symbol>
    <symbol id="i-win" viewBox="0 0 24 24"><path d="M3 5.5l7-1v7H3zM11 4.3l10-1.5v8.7H11zM3 12.5h7v7l-7-1zM11 12.5h10v8.7l-10-1.5z"/></symbol>
    <symbol id="i-term" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/></symbol>
    <symbol id="i-check" viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></symbol>
    <symbol id="i-alert" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v4.5M12 16v.01"/></symbol>
    <symbol id="i-plug" viewBox="0 0 24 24"><path d="M9 3v4M15 3v4M7 7h10v4a5 5 0 0 1-10 0zM12 16v5"/><path d="M3 3l18 18"/></symbol>
    <symbol id="i-load" viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 9 9"/></symbol>
    <symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.5-3.2 8.3-8 9-4.8-.7-8-4.5-8-9V6z"/></symbol>
    <symbol id="i-trash" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></symbol>
    <symbol id="i-broom" viewBox="0 0 24 24"><path d="M19.5 3.5l-5.2 5.2M12.2 7.8l4 4L10 19a3.5 3.5 0 0 1-4.9 0l-.1-.1a3.5 3.5 0 0 1 0-4.9l7.2-6.2z" stroke-width="2" stroke-linejoin="round"/><path d="M7 16l2-2M9.5 18.5l1.5-1.5" stroke-width="2"/><circle cx="4.5" cy="7.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="8" cy="4.5" r="1.1" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-up2" viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></symbol>
    <symbol id="i-help" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.7-2.5 2.2-2.5 4M12 16.5v.01"/></symbol>
    <symbol id="i-info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/></symbol>
    <symbol id="i-palette" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="8.5" cy="10" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="15.5" cy="10" r="1"/><path d="M14 16a2 2 0 0 1 2-2h1.5"/></symbol>
    <symbol id="i-wrench" viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.4 2.4-2.8-.6-.6-2.8z"/></symbol>
    <symbol id="i-vol" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/></symbol>
    <symbol id="i-mute" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/></symbol>
    <symbol id="i-dots" viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-filter" viewBox="0 0 24 24"><path d="M4 5h16l-6 8v6l-4-2v-4z"/></symbol>
    <symbol id="i-sort" viewBox="0 0 24 24"><path d="M3 6h18M6 12h12M10 18h4"/></symbol>
    <symbol id="i-grid" viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></symbol>
    <symbol id="i-list" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" stroke-width="2.2"/></symbol>
    <symbol id="i-info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01" stroke-width="2.2"/></symbol>
    <symbol id="i-github" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M12 2C6.48 2 2 6.58 2 12.26c0 4.53 2.87 8.37 6.84 9.73.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.72-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.36 9.36 0 0 1 12 6.84c.85 0 1.7.12 2.5.34 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.64 1.03 2.76 0 3.94-2.34 4.81-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.81 0 .27.18.59.69.49A10.27 10.27 0 0 0 22 12.26C22 6.58 17.52 2 12 2z"/></symbol>
    <symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></symbol>
    <symbol id="i-edit" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/></symbol>
    <symbol id="i-minus" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></symbol>
    <symbol id="i-film" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 10h4M3 14h4M17 10h4M17 14h4"/></symbol>
    <symbol id="i-music" viewBox="0 0 24 24"><path d="M9 18V6l10-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></symbol>
    <symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
    <symbol id="i-more" viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-lock" viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></symbol>
    <symbol id="i-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></symbol>
    <symbol id="i-moon" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></symbol>
    <symbol id="i-mark-in" viewBox="0 0 24 24"><path d="M9 4H5v16h4M12 12h8M16 8l4 4-4 4"/></symbol>
    <symbol id="i-mark-out" viewBox="0 0 24 24"><path d="M15 4h4v16h-4M12 12H4M8 8l-4 4 4 4"/></symbol>
  </defs></svg>`;

  // Mount Shadow DOM host
  const host = document.createElement("div");
  host.id = "rc-saver-host";
  if (STANDALONE) {
    host.style.display = "block";
    host.style.width = "100%";
  }
  const shadow = host.attachShadow({ mode: "open" });

  const linkCss = document.createElement("link");
  linkCss.rel = "stylesheet";
  linkCss.href = chrome.runtime.getURL("content/panel.css");
  shadow.appendChild(linkCss);

  const symWrap = document.createElement("div");
  symWrap.innerHTML = SYMBOLS_SVG;
  shadow.appendChild(symWrap.firstChild);

  const backdrop = el("div", { id: "backdrop", onclick: () => setOpen(false) });
  const panel = el("div", { id: "panel", class: IS_SIDEBAR ? "standalone sidebar" : (STANDALONE ? "standalone" : state.pos), role: "dialog", "aria-label": "RC Saver" });
  const collapseTab = el("button", {
    id: "rc-collapse-tab",
    hidden: true,
    title: "Expand RC Saver",
    "aria-label": "Expand RC Saver",
    onclick: () => {
      state.collapsed = false;
      render();
    },
  }, [
    el("img", { src: chrome.runtime.getURL("icons/icon-48.png"), alt: "RC Saver" }),
    el("span", { class: "c-lbl", text: "RC Saver" }),
    el("span", { id: "rc-ctab-badge", class: "c-badge", hidden: true, text: "0" }),
  ]);
  const getPanelWidthCss = () => {
    if (state.panelSize === "wide") return "560px";
    if (state.panelSize === "half") return "50vw";
    if (state.panelSize === "custom" && state.panelWidth > 0) {
      const maxW = Math.max(400, Math.round(window.innerWidth * 0.55));
      return `${Math.max(380, Math.min(maxW, state.panelWidth))}px`;
    }
    return "400px";
  };
  const isYouTubeHost = () => /(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(location.hostname || "");
  const applyLayoutClass = () => {
    const is169 = STANDALONE || state.panelSize === "desktop169";
    panel.classList.toggle("rc-169", !STANDALONE && state.panelSize === "desktop169");
    panel.classList.toggle("rc-desktop", is169 && !IS_SIDEBAR);
    panel.classList.toggle("rc-mobile", state.layoutMode === "mobile");
  };
  const applyPanelSize = () => {
    applyLayoutClass();
    if (STANDALONE) return;
    if (state.panelSize === "desktop169") {
      panel.style.width = "";
      panel.style.height = "";
    } else {
      panel.style.width = "400px";
      panel.style.height = "610px";
    }
    panel.classList.remove("split");
    const rootEl = document.documentElement;
    rootEl.style.marginRight = "";
    rootEl.style.marginLeft = "";
    rootEl.style.removeProperty("--rc-split-w");
    const oldSplit = document.getElementById("rc-saver-split-style");
    if (oldSplit) oldSplit.remove();
  };
  const resizeBottom = el("div", {
    class: "rc-resize-b",
    title: "Drag down/up to resize height (double-click to toggle Full height)",
  });
  resizeBottom.addEventListener("dblclick", () => {
    state.panelHeight = state.panelHeight === -1 ? 610 : -1;
    applyPanelSize();
    savePref({ rc_panel_height: state.panelHeight });
    if (state.view === "settings" && state.settingsPage === "appearance") render();
  });
  resizeBottom.addEventListener("pointerdown", (e) => {
    if (STANDALONE) return;
    e.preventDefault();
    e.stopPropagation();
    resizeBottom.setPointerCapture(e.pointerId);
    resizeBottom.classList.add("dragging");
    const onMove = (ev) => {
      const top = panel.getBoundingClientRect().top;
      const maxH = Math.max(420, window.innerHeight - top - 8);
      const h = Math.round(Math.max(420, Math.min(maxH, ev.clientY - top)));
      state.panelHeight = h;
      panel.style.height = `${h}px`;
    };
    const onUp = () => {
      resizeBottom.classList.remove("dragging");
      resizeBottom.removeEventListener("pointermove", onMove);
      resizeBottom.removeEventListener("pointerup", onUp);
      resizeBottom.removeEventListener("pointercancel", onUp);
      savePref({ rc_panel_height: state.panelHeight });
      if (state.view === "settings" && state.settingsPage === "appearance") render();
    };
    resizeBottom.addEventListener("pointermove", onMove);
    resizeBottom.addEventListener("pointerup", onUp);
    resizeBottom.addEventListener("pointercancel", onUp);
  });
  const resizeEdge = el("div", {
    class: "rc-resize-edge",
    title: "Drag to resize (double-click to toggle Half / Compact)",
  });
  resizeEdge.addEventListener("dblclick", () => {
    state.panelSize = state.panelSize === "half" ? "compact" : "half";
    applyPanelSize();
    savePref({ rc_panel_size: state.panelSize });
    if (state.view === "settings" && state.settingsPage === "appearance") render();
  });
  resizeEdge.addEventListener("pointerdown", (e) => {
    if (STANDALONE || state.pos === "popup") return;
    e.preventDefault();
    e.stopPropagation();
    resizeEdge.setPointerCapture(e.pointerId);
    resizeEdge.classList.add("dragging");
    const onMove = (ev) => {
      const maxW = Math.max(400, Math.round(window.innerWidth * 0.55));
      const rawW = state.pos === "left" ? ev.clientX - 14 : window.innerWidth - ev.clientX - 14;
      const w = Math.round(Math.max(380, Math.min(maxW, rawW)));
      state.panelSize = "custom";
      state.panelWidth = w;
      applyPanelSize();
    };
    const onUp = () => {
      resizeEdge.classList.remove("dragging");
      resizeEdge.removeEventListener("pointermove", onMove);
      resizeEdge.removeEventListener("pointerup", onUp);
      resizeEdge.removeEventListener("pointercancel", onUp);
      applyPanelSize();
      savePref({ rc_panel_size: "custom", rc_panel_width: state.panelWidth });
      if (state.view === "settings" && state.settingsPage === "appearance") render();
    };
    resizeEdge.addEventListener("pointermove", onMove);
    resizeEdge.addEventListener("pointerup", onUp);
    resizeEdge.addEventListener("pointercancel", onUp);
  });
  if (!state.open) panel.hidden = true;
  const viewRoot = el("div", { id: "rc-view-root", style: "display:flex;flex-direction:column;flex:1 1 auto;min-height:0;overflow:hidden" });
  const toastEl = el("div", { id: "rc-toast", class: "rc-toast", role: "status", "aria-live": "polite", hidden: true });
  const popMenu = el("div", { id: "rc-menu", class: "rc-pop", hidden: true });
  const popSheet = el("div", { id: "rc-sheet", class: "rc-pop rc-sheet", hidden: true });
  panel.appendChild(viewRoot);
  panel.appendChild(toastEl);
  panel.appendChild(popMenu);
  panel.appendChild(popSheet);
  shadow.appendChild(backdrop);
  shadow.appendChild(panel);

  if (STANDALONE) {
    (document.getElementById("mount") || document.body).appendChild(host);
  } else {
    document.documentElement.appendChild(host);
  }

  // Helpers
  function bgSend(msg) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: { code: "DISCONNECTED", message: chrome.runtime.lastError.message } });
          return;
        }
        resolve(resp || { ok: false, error: { code: "EMPTY", message: "No response" } });
      });
    });
  }

  function helperCmd(cmd, args = {}, extra = {}) {
    return bgSend({ type: "RC_HELPER_CMD", cmd, args, ...extra });
  }

  function applyTheme(t) {
    state.theme = t;
    if (t === "light" || t === "dark") host.setAttribute("data-theme", t);
    else host.removeAttribute("data-theme");
    if (STANDALONE) {
      document.body.classList.toggle("rc-standalone-dark", t === "dark");
      document.body.classList.toggle("rc-standalone-light", t === "light");
    }
  }

  function savePref(values) {
    return bgSend({ type: "RC_STORAGE_SET", values });
  }

  function fmtMMSS(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function fmtPrecise(sec) {
    const t = Math.round(Math.max(0, sec || 0) * 100);
    const cs = t % 100;
    const x = Math.floor(t / 100);
    const sc = x % 60;
    const m = Math.floor(x / 60);
    return `${String(m).padStart(2, "0")}:${String(sc).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
  }

  function parseTime(v) {
    const s = String(v).trim().replace(/,/g, ".");
    if (!/^\d+(:\d+){0,2}(\.\d*)?$/.test(s)) return NaN;
    const parts = s.split(":");
    let total = 0;
    for (const p of parts) total = total * 60 + parseFloat(p);
    return total;
  }

  function extractYouTubeId(raw) {
    try {
      const u = new URL(raw);
      const h = u.hostname.toLowerCase();
      let id = "";
      if (h === "youtu.be" || h.endsWith(".youtu.be")) {
        id = u.pathname.replace(/^\/+/, "").split("/")[0];
      } else if (h.includes("youtube.com")) {
        if (u.searchParams.get("v")) id = u.searchParams.get("v");
        else {
          const m = u.pathname.match(/\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{6,20})/);
          if (m) id = m[1];
        }
      }
      return /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : "";
    } catch {
      return "";
    }
  }

  function classifyUrl(raw) {
    const u = (raw || "").trim();
    if (!u) return { type: "empty", platform: "", isRadioMix: false };
    if (!/^https?:\/\/\S+$/i.test(u)) return { type: "bad", platform: "", isRadioMix: false };
    if (/youtube\.com|youtu\.be/i.test(u)) {
      const listMatch = u.match(/[?&]list=([^&#]+)/i);
      const listId = listMatch ? listMatch[1] : "";
      const isRadioMix = /^(RD|UL|WL|LL)/i.test(listId);
      const isPlaylistPath = /\/playlist\b/i.test(u);
      const hasVid = /[?&]v=|youtu\.be\/|\/shorts\/|\/live\//i.test(u);
      const hasList = Boolean(listId) && (!isRadioMix || isPlaylistPath || !hasVid);
      if (!hasList && !hasVid) return { type: "bad", platform: "", isRadioMix: false };
      return { type: hasList ? "list" : "video", platform: "YouTube", isRadioMix: isRadioMix && hasVid && !isPlaylistPath };
    }
    if (/web\.whatsapp\.com/i.test(u)) return { type: "wa", platform: "WhatsApp Web", isRadioMix: false };
    if (/(^|\/\/|\.)(x|twitter)\.com/i.test(u)) return { type: "video", platform: "X", isRadioMix: false };
    if (/instagram\.com/i.test(u)) return { type: "video", platform: "Instagram", isRadioMix: false };
    if (/linkedin\.com/i.test(u)) return { type: "video", platform: "LinkedIn", isRadioMix: false };
    if (/facebook\.com|fb\.watch/i.test(u)) return { type: "video", platform: "Facebook", isRadioMix: false };
    if (/tiktok\.com/i.test(u)) return { type: "video", platform: "TikTok", isRadioMix: false };
    if (/\.(mp4|webm|mkv|mov|m3u8|mp3|m4a)(\?|$)/i.test(u)) return { type: "video", platform: "Direct video link", isRadioMix: false };
    return { type: "video", platform: "Other site", isRadioMix: false };
  }

  function scanPageVideos() {
    if (STANDALONE) return [];
    const seen = new Set();
    const out = [];
    const add = (item) => {
      if (!item || !item.url || seen.has(item.url)) return;
      seen.add(item.url);
      out.push(item);
    };

    const pageCls = classifyUrl(location.href);
    const isIgHome = /^https?:\/\/(www\.)?instagram\.com\/?(\?.*)?$/i.test(location.href);
    if (isIgHome) {
      const visVid = findPageVideo();
      const art = visVid && visVid.closest ? visVid.closest("article") : null;
      const postA = art ? art.querySelector('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"]') : null;
      if (postA && postA.href) {
        state.manualUrl = false;
        applyUrl(postA.href, "tab");
        return;
      }
    }
    const knownVideoPage = !isIgHome && ((pageCls.type === "video" && pageCls.platform !== "Other site") || pageCls.type === "list" || pageCls.type === "wa");
    if (knownVideoPage) {
      const pv = findPageVideo();
      add({
        url: location.href,
        title: (document.title || pageCls.platform).replace(/\s*-\s*YouTube$/i, "").trim(),
        platform: pageCls.platform,
        duration: pv && isFinite(pv.duration) && pv.duration > 0 ? pv.duration : 0,
        playing: Boolean(pv && !pv.paused && !pv.ended),
        kind: "page",
      });
    }

    const metaOg = document.querySelector('meta[property="og:video:secure_url"], meta[property="og:video"]');
    if (metaOg && metaOg.content && /^https?:\/\//i.test(metaOg.content)) {
      const ogUrl = metaOg.content;
      const ogYtId = extractYouTubeId(ogUrl);
      const pageYtId = extractYouTubeId(location.href);
      const isDupYouTubeEmbed = Boolean(ogYtId && (pageYtId === ogYtId || /\/embed\//i.test(ogUrl) && pageCls.platform === "YouTube"));
      if (!isDupYouTubeEmbed) {
        add({
          url: ogUrl,
          title: (document.title || "Embedded video").trim(),
          platform: classifyUrl(ogUrl).platform,
          duration: 0,
          playing: false,
          kind: "og",
        });
      }
    }

    const vids = Array.from(document.querySelectorAll("video")).filter((v) => v.clientWidth >= 100 && v.clientHeight >= 60);
    vids.sort((a, b) => {
      const ap = !a.paused && !a.ended ? 1 : 0;
      const bp = !b.paused && !b.ended ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight);
    });
    vids.forEach((v, idx) => {
      const srcEl = v.querySelector("source[src]");
      const rawSrc = v.currentSrc || v.src || (srcEl && srcEl.src) || "";
      if (!rawSrc || !/^https?:\/\//i.test(rawSrc)) return;
      const cls = classifyUrl(rawSrc);
      add({
        url: rawSrc,
        title: v.getAttribute("aria-label") || v.title || (document.title ? `${document.title.slice(0, 48)}` : `Video ${idx + 1}`),
        platform: cls.platform || "Direct video link",
        duration: isFinite(v.duration) && v.duration > 0 ? v.duration : 0,
        playing: !v.paused && !v.ended,
        kind: "dom",
      });
    });

    return out.slice(0, 8);
  }

  async function detectSidebarActiveTab(force = false) {
    if (!IS_SIDEBAR) return;
    const r = await bgSend({ type: "RC_GET_ACTIVE_TAB" });
    if (!r || !r.ok || !r.tab || !r.tab.url || !/^https?:\/\//i.test(r.tab.url)) return;
    const tabUrl = r.tab.url;
    const urlChanged = tabUrl !== state.lastTabUrl;
    state.lastTabUrl = tabUrl;
    if (!force && state.manualUrl && !urlChanged) return;
    if (!force && !urlChanged && state.url) return;
    const pageCls = classifyUrl(tabUrl);
    if ((pageCls.type === "video" && pageCls.platform !== "Other site") || pageCls.type === "list" || pageCls.type === "wa") {
      state.manualUrl = false;
      applyUrl(tabUrl, "tab");
    }
  }

  function detectPageMedia(force = false) {
    if (IS_SIDEBAR) { detectSidebarActiveTab(force); return; }
    if (STANDALONE || !/^https?:\/\//i.test(location.href)) return;
    const urlChanged = location.href !== state.lastTabUrl;
    state.lastTabUrl = location.href;
    state.detectedItems = scanPageVideos();

    const isIgHome = /^https?:\/\/(www\.)?instagram\.com\/?(\?.*)?$/i.test(location.href);
    if (!force && state.manualUrl && !urlChanged) return;
    if (!force && !urlChanged && state.url && !isIgHome) return;

    const pageCls = classifyUrl(location.href);
    if (isIgHome) {
      const visVid = findPageVideo();
      const art = visVid && visVid.closest ? visVid.closest("article") : null;
      const postA = art ? art.querySelector('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"]') : null;
      if (postA && postA.href) {
        if (postA.href !== state.url) {
          state.manualUrl = false;
          applyUrl(postA.href, "tab");
        }
        return;
      }
      return;
    }
    const knownVideoPage = !isIgHome && ((pageCls.type === "video" && pageCls.platform !== "Other site") || pageCls.type === "list" || pageCls.type === "wa");
    if (knownVideoPage) {
      state.manualUrl = false;
      applyUrl(location.href, "tab");
      return;
    }
    if (state.detectedItems.length === 1 && force) {
      state.manualUrl = false;
      applyUrl(state.detectedItems[0].url, "tab");
      return;
    }
    if (state.detectedItems.length === 0 && !state.url) {
      checkClipboard();
    }
    render();
  }

  function isPageAdPlaying() {
    if (STANDALONE || state.src !== "tab") return false;
    const ytPlayer = document.querySelector(".html5-video-player");
    if (!ytPlayer) return false;
    return ytPlayer.classList.contains("ad-showing") || ytPlayer.classList.contains("ad-interrupting");
  }

  function syncAdStateDOM() {
    const adNow = isPageAdPlaying();
    const changed = adNow !== state.adPlaying;
    state.adPlaying = adNow;
    const tg = shadow.getElementById("rc-trim-toggle");
    if (tg) {
      tg.disabled = adNow;
      tg.title = adNow ? "Ad is playing — trim is paused until the video resumes" : "Trim clip (turn off = full video)";
    }
    const tools = shadow.getElementById("rc-trim-tools");
    if (tools) {
      tools.querySelectorAll("button").forEach((b) => { b.disabled = adNow; });
    }
    const badge = shadow.getElementById("rc-badge");
    if (badge) {
      if (adNow) {
        badge.textContent = "Ad is playing";
        badge.style.background = "var(--amber, #d97706)";
      } else {
        badge.style.background = "var(--acc)";
        if (state.trimOpen && state.trimEnd > state.trimStart) {
          badge.textContent = `Clip ${fmtPrecise(state.trimEnd - state.trimStart)}`;
        } else if (badge.dataset.defaultText) {
          badge.textContent = badge.dataset.defaultText;
        }
      }
    }
    if (changed && !state.downloading) {
      state.statusText = adNow ? "Ad is playing — trim disabled until video resumes." : "Ready";
      state.statusKind = "";
      renderStatusOnly();
    }
  }

  function stopWatchers() {
    if (state.syncTimer) { clearInterval(state.syncTimer); state.syncTimer = null; }
    if (state.spaTimer) { clearInterval(state.spaTimer); state.spaTimer = null; }
  }

  function startWatchers() {
    stopWatchers();
    if (STANDALONE) return;
    state.spaTimer = setInterval(() => {
      if (!state.open) { stopWatchers(); return; }
      if (location.href !== state.lastTabUrl) {
        state.manualUrl = false;
        detectPageMedia(true);
      }
    }, 1200);
    state.syncTimer = setInterval(() => {
      if (!state.open || state.draggingTrim || state.embedOpen || state.view !== "main") return;
      syncAdStateDOM();
      const pv = findPageVideo();
      if (!pv || !isFinite(pv.duration) || pv.duration <= 0) return;
      if (state.src !== "tab") return;
      state.cur = pv.currentTime || 0;
      state.pagePlaying = !pv.paused && !pv.ended;
      if (state.previewClipActive && state.trimOpen && state.trimEnd > state.trimStart && state.cur >= state.trimEnd) {
        pv.pause();
        state.previewClipActive = false;
        state.pagePlaying = false;
      }
      if (!state.adPlaying && pv.duration > 0) {
        const durChanged = !state.duration || Math.abs(pv.duration - state.duration) > 1.5;
        if (durChanged) {
          state.duration = pv.duration;
          if (!state.trimOpen || state.trimEnd <= state.trimStart || state.trimEnd > state.duration) {
            state.trimEnd = state.duration;
          }
          const badge = shadow.getElementById("rc-badge");
          if (badge) {
            const defTxt = fmtMMSS(state.duration);
            badge.dataset.defaultText = defTxt;
            if (!state.trimOpen) badge.textContent = defTxt;
          }
        }
      }
      updatePlaybackBarDOM();
    }, 250);
  }

  function findPageVideo() {
    if (STANDALONE) return null;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vids = Array.from(document.querySelectorAll("video")).filter((v) => v.readyState >= 1 || v.currentSrc);
    if (vids.length === 0) return null;
    const score = (v) => {
      const r = v.getBoundingClientRect();
      if (r.width < 20 || r.height < 20) return 0;
      const ovW = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
      const ovH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      const visArea = ovW * ovH;
      const playingBoost = (!v.paused && visArea > 0) ? 1.8 : 1;
      return visArea * playingBoost + (r.width * r.height * 0.01);
    };
    vids.sort((a, b) => score(b) - score(a));
    return vids[0] || null;
  }

  function detectWhatsAppStatus() {
    if (STANDALONE || !/web\.whatsapp\.com/i.test(location.href)) return null;
    const v = Array.from(document.querySelectorAll("video")).find((x) => x.src && x.src.startsWith("blob:") && x.clientWidth > 120);
    if (v) return { url: v.src, ext: "mp4", duration: v.duration || 0 };
    return null;
  }

  function kindOfFormat(fmt) {
    return AUDIO_FORMATS.has(String(fmt || "").toLowerCase()) ? "audio" : "video";
  }

  function humanSize(bytes) {
    const b = Number(bytes) || 0;
    if (b <= 0) return "";
    if (b < 1000) return `${Math.round(b)} B`;
    if (b < 1e6) return `${(b / 1e3).toFixed(0)} KB`;
    if (b < 1e9) return `${(b / 1e6).toFixed(1)} MB`;
    return `${(b / 1e9).toFixed(2)} GB`;
  }

  function humanSpeed(bps) {
    const b = Number(bps) || 0;
    if (b <= 0) return "0 Mbps";
    const bits = b * 8;
    if (bits < 1e6) return `${Math.round(bits / 1e3)} Kbps`;
    return `${(bits / 1e6).toFixed(1)} Mbps`;
  }

  function fmtMs(sec) {
    const ms = Math.max(0, Math.floor((sec || 0) * 1000));
    const m = Math.floor(ms / 60000);
    const sc = Math.floor((ms % 60000) / 1000);
    return `${m}:${String(sc).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
  }

  function parseMsTime(v) {
    const m = /^(\d+):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(String(v || "").trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(m[3].padEnd(3, "0")) / 1000 : 0) : NaN;
  }

  function dateDayStart() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function inDateFilter(ts, v) {
    if (!v) return true;
    const t = dateDayStart();
    if (v === "0") return ts >= t;
    if (v === "1") return ts >= t - 864e5 && ts < t;
    return ts >= t - (Number(v) - 1) * 864e5;
  }

  function dateLabel(ts) {
    if (!ts) return "";
    const t = dateDayStart();
    if (ts >= t) return "Today";
    if (ts >= t - 864e5) return "Yesterday";
    return new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }

  function showToast(text, kind = "info", durationMs = 4500) {
    if (!text) return;
    if (state.toastTimer) { clearTimeout(state.toastTimer); state.toastTimer = null; }
    toastEl.innerHTML = "";
    toastEl.className = `rc-toast ${kind === "ok" ? "ok" : (kind === "err" ? "err" : "")}`;
    const ic = kind === "ok" ? "i-check" : (kind === "err" ? "i-alert" : "i-info");
    toastEl.appendChild(svgEl(ic, "i s"));
    toastEl.appendChild(el("span", { class: "t-msg", text, title: text }));
    toastEl.appendChild(el("button", {
      class: "ic",
      "aria-label": "Dismiss notification",
      onclick: () => { toastEl.hidden = true; },
    }, svgEl("i-cx", "i s")));
    toastEl.hidden = false;
    if (durationMs > 0) {
      state.toastTimer = setTimeout(() => { toastEl.hidden = true; }, durationMs);
    }
  }

  function sendDesktopNotification(title, message) {
    if (!state.desktopNotify) return;
    if (!state.open || document.hidden) {
      bgSend({ type: "RC_NOTIFY", title, message });
    }
  }

  function stopMirrorLoop() {
    if (state.mirrorRaf) {
      cancelAnimationFrame(state.mirrorRaf);
      state.mirrorRaf = 0;
    }
  }

  function startMirrorLoop(pageVideo, canvasEl) {
    stopMirrorLoop();
    if (!pageVideo || !canvasEl) return;
    let ctx = null;
    try {
      ctx = canvasEl.getContext("2d");
    } catch {
      canvasEl.style.opacity = "0";
      return;
    }
    if (!ctx) return;

    const tick = () => {
      if (!state.open || state.view !== "main" || state.src !== "tab" || !canvasEl.isConnected || !pageVideo.isConnected) {
        stopMirrorLoop();
        return;
      }
      if (pageVideo.readyState >= 2 && pageVideo.videoWidth > 0 && pageVideo.videoHeight > 0) {
        try {
          if (canvasEl.width !== 480 || canvasEl.height !== 270) {
            canvasEl.width = 480;
            canvasEl.height = 270;
          }
          const cw = canvasEl.width;
          const ch = canvasEl.height;
          const vr = pageVideo.videoWidth / pageVideo.videoHeight;
          const cr = cw / ch;
          let dw = cw;
          let dh = ch;
          let dx = 0;
          let dy = 0;
          if (vr > cr) {
            dh = cw / vr;
            dy = (ch - dh) / 2;
          } else {
            dw = ch * vr;
            dx = (cw - dw) / 2;
          }
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(pageVideo, dx, dy, dw, dh);
          canvasEl.style.opacity = "1";
        } catch (err) {
          // Cross-origin taint or DRM — keep thumbnail instead of a black box.
          canvasEl.style.opacity = "0";
          stopMirrorLoop();
          return;
        }
      }
      state.mirrorRaf = requestAnimationFrame(tick);
    };
    state.mirrorRaf = requestAnimationFrame(tick);
  }

  function cleanupConvMedia() {
    const conv = viewRoot.querySelector("#rc-conv-root");
    if (conv) {
      conv.querySelectorAll("video, audio").forEach((m) => { try { m.pause(); m.removeAttribute("src"); m.load(); } catch {} });
    }
    if (state.activeBlobUrl && popSheet.hidden) {
      try { URL.revokeObjectURL(state.activeBlobUrl); } catch {}
      state.activeBlobUrl = "";
    }
  }

  function closeOverlays() {
    popSheet.querySelectorAll("video, audio").forEach((m) => { try { m.pause(); m.removeAttribute("src"); m.load(); } catch {} });
    if (state.activeBlobUrl && state.view !== "convert") {
      try { URL.revokeObjectURL(state.activeBlobUrl); } catch {}
      state.activeBlobUrl = "";
    }
    popMenu.hidden = true;
    popSheet.hidden = true;
    state.loginPromptOpen = false;
  }

  async function checkMissingFiles() {
    if (state.helperStatus !== "connected") return;
    const candidates = state.history
      .filter((it) => it && it.id && it.status === "done" && it.file && it.folder_id)
      .slice(0, 200)
      .map((it) => ({ id: it.id, folder_id: it.folder_id, file: it.file }));
    if (!candidates.length) {
      state.missingIds = new Set();
      return;
    }
    const r = await helperCmd("check_files", { items: candidates });
    if (r.ok && r.data && Array.isArray(r.data.missing)) {
      state.missingIds = new Set(r.data.missing);
      if (state.view === "history") {
        renderFileListRows();
      } else if (state.view === "queue") {
        renderQueueBody();
      }
    }
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(async () => {
      if (!state.open || (state.helperStatus !== "not_found" && state.helperStatus !== "wait")) {
        stopPolling();
        return;
      }
      const res = await bgSend({ type: "RC_PROBE" });
      if (res.ok && res.state && res.state.status !== "not_found") {
        stopPolling();
        applyHelperState(res.state);
      }
    }, 2000);
  }

  function ensureKeepalive(on) {
    if (on && !state.keepalivePort) {
      try {
        state.keepalivePort = chrome.runtime.connect({ name: "rc-keepalive" });
      } catch {}
    } else if (!on && state.keepalivePort) {
      try {
        state.keepalivePort.disconnect();
      } catch {}
      state.keepalivePort = null;
    }
  }

  async function refreshFolders() {
    const r = await helperCmd("list_folders");
    if (r.ok && r.data && Array.isArray(r.data.folders)) {
      state.folders = r.data.folders;
      if (r.data.default_folder_id) state.defaultFolderId = r.data.default_folder_id;
    }
  }

  async function refreshTools(checkRemote = false) {
    const r = await helperCmd("tools_status", { check_remote: checkRemote });
    if (r.ok && r.data && Array.isArray(r.data.tools)) {
      state.tools = r.data.tools.map((t) => ({
        ...t,
        percent: t.installed || t.system_fallback ? 100 : 0,
        state: t.installed || t.system_fallback ? "done" : "waiting",
      }));
      if (typeof r.data.auto_update_ytdlp === "boolean") state.autoUpdateYtdlp = r.data.auto_update_ytdlp;
      render();
    }
  }

  async function runSetupTools(force = false) {
    if (state.setupRunning) return;
    state.setupRunning = true;
    state.setupError = "";
    state.helperStatus = "setup";
    state.tools = state.tools.map((t) => ({ ...t, percent: force ? 0 : t.percent, state: force ? "waiting" : t.state }));
    render();
    ensureKeepalive(true);
    const r = await helperCmd(force ? "repair_tools" : "setup_tools");
    ensureKeepalive(false);
    state.setupRunning = false;
    if (r.ok) {
      state.helperStatus = "connected";
      await refreshFolders();
      await refreshTools(false);
      if (state.url && (state.mediaType === "video" || state.mediaType === "list")) scheduleFetchInfo();
    } else {
      state.setupError = (r.error && r.error.message) || "Tool setup failed. Check your connection and try again.";
    }
    render();
  }

  function applyHelperState(hs) {
    if (!hs) return;
    state.helperInfo = {
      helperVersion: hs.helperVersion || state.helperInfo.helperVersion,
      protocolVersion: hs.protocolVersion || 1,
      os: hs.os || state.helperInfo.os,
      arch: hs.arch || "",
    };
    if (typeof hs.autoUpdateYtdlp === "boolean") state.autoUpdateYtdlp = hs.autoUpdateYtdlp;

    if (hs.status === "not_found") {
      if (state.helperStatus !== "wait") state.helperStatus = "not_found";
      if (state.open) startPolling();
    } else if (hs.status === "update_needed") {
      state.helperStatus = "update_needed";
      stopPolling();
    } else if (hs.status === "setup") {
      state.helperStatus = "setup";
      stopPolling();
      if (!state.setupRunning) runSetupTools(false);
    } else if (hs.status === "connected") {
      state.helperStatus = "connected";
      stopPolling();
      refreshFolders().then(render);
      refreshTools(true);
      if (state.url && (state.mediaType === "video" || state.mediaType === "list") && !state.info) {
        scheduleFetchInfo();
      }
    }
    render();
  }

  function applyUrl(raw, src = "paste", preserveFocus = false) {
    const prevSel = preserveFocus ? (shadow.getElementById("rc-url")?.selectionStart ?? raw.length) : null;
    state.url = raw;
    state.src = src;
    state.manualUrl = (src === "paste" || src === "clip") && Boolean(raw);
    state.localFile = null;
    state.waBlob = null;
    state.info = null;
    state.infoLoading = (classifyUrl(raw).type === "video" || classifyUrl(raw).type === "list") && state.helperStatus === "connected";
    state.playlistOpen = false;
    state.playlistSelected = [];
    state.trimOpen = false;
    state.embedOpen = false;
    state.previewStreamUrl = "";
    state.previewStreamFor = "";
    state.previewLoading = false;
    state.previewClipActive = false;
    state.pagePlaying = false;
    state.showUpdateFix = false;
    state.statusText = "Ready";
    state.statusKind = "";
    state.progressPct = 0;

    const c = classifyUrl(raw);
    state.mediaType = c.type;
    state.platform = c.platform;
    state.isRadioMix = Boolean(c.isRadioMix);

    if (c.type === "wa") {
      state.waBlob = detectWhatsAppStatus();
      state.duration = state.waBlob && state.waBlob.duration ? state.waBlob.duration : 0;
    } else if (src === "tab") {
      const pv = findPageVideo();
      state.duration = pv && isFinite(pv.duration) && pv.duration > 0 ? pv.duration : 0;
      state.cur = pv && isFinite(pv.currentTime) ? pv.currentTime : 0;
      state.trimStart = 0;
      state.trimEnd = state.duration;
    } else {
      state.duration = 0;
      state.cur = 0;
      state.trimStart = 0;
      state.trimEnd = 0;
    }

    if ((c.type === "video" || c.type === "list") && c.platform === "YouTube" && src === "tab") {
      const nextVid = extractYouTubeId(raw);
      if (nextVid && nextVid !== state.ytVideoId) {
        if (state.ytVideoId) {
          const oldLive = readYouTubeLiveMeta(true);
          state.prevYtTitle = oldLive.title || state.ytLastLiveTitle || "";
          state.prevYtChannel = oldLive.channel || state.ytLastLiveChannel || "";
        } else {
          state.prevYtTitle = "";
          state.prevYtChannel = "";
        }
        state.ytVideoId = nextVid;
        state.ytLastLiveTitle = "";
        state.ytLastLiveChannel = "";
      }
      scheduleYouTubeMetaRefresh(raw);
    }
    if ((c.type === "video" || c.type === "list") && state.helperStatus === "connected") {
      scheduleFetchInfo();
    }
    render();
    if (preserveFocus) {
      const inp = shadow.getElementById("rc-url");
      if (inp) {
        inp.focus();
        try { inp.setSelectionRange(prevSel, prevSel); } catch {}
      }
    }
  }

  function scheduleFetchInfo() {
    if (state.infoTimer) clearTimeout(state.infoTimer);
    if (!state.url || state.helperStatus !== "connected") return;
    if (state.mediaType !== "video" && state.mediaType !== "list") return;
    const targetUrl = state.url;
    state.infoTimer = setTimeout(async () => {
      state.infoLoading = true;
      state.statusText = "Reading video details...";
      state.statusKind = "";
      renderStatusOnly();
      updateQualitySelectDOM();
      const res = await helperCmd("info", { url: targetUrl }, { withCookies: state.useCookies });
      if (state.url !== targetUrl) return;
      state.infoLoading = false;
      let needsPlaylistRender = false;
      if (res.ok && res.data) {
        state.info = res.data;
        if (res.data.duration > 0) {
          state.duration = res.data.duration;
          if (!state.trimOpen) {
            state.trimStart = 0;
            state.trimEnd = state.duration;
          }
        }
        if (res.data.is_playlist && Array.isArray(res.data.entries) && res.data.entries.length > 0) {
          needsPlaylistRender = true;
          state.mediaType = "list";
          state.playlistSelected = res.data.entries.map(() => true);
        }
        state.statusText = "Ready";
      } else {
        state.statusText = (res.error && res.error.message) || "Could not read details — you can still try downloading.";
        state.statusKind = "";
      }
      if (state.view === "main" && !needsPlaylistRender && shadow.getElementById("rc-q")) {
        renderStatusOnly();
        updateQualitySelectDOM();
        updatePlaybackBarDOM();
        const live = readYouTubeLiveMeta();
        const infoTitle = (state.info && state.info.title && !/^youtube$/i.test(state.info.title.trim())) ? state.info.title : "";
        const preferLive = Boolean(live.title && (state.isRadioMix || !infoTitle || /^Mix\s*-\s*/i.test(infoTitle)));
        const bestTitle = preferLive ? live.title : (infoTitle || live.title);
        const ttlB = shadow.querySelector(".box .ttl > b");
        if (ttlB && bestTitle) {
          ttlB.textContent = bestTitle;
          ttlB.title = bestTitle;
        }
        const bestCh = (state.info && state.info.uploader && !state.isRadioMix ? state.info.uploader : "")
          || live.channel
          || (state.info && state.info.uploader)
          || "";
        const chSpan = shadow.querySelector(".box .ttl .rc-ch-row > span");
        if (chSpan) {
          chSpan.textContent = bestCh;
        }
        const avImg = shadow.querySelector(".box .ttl .rc-ch-av");
        const ytOwnerImg = (!STANDALONE && state.platform === "YouTube")
          ? document.querySelector("#owner ytd-video-owner-renderer img#img, ytd-video-owner-renderer #avatar img, ytmusic-player-bar .thumbnail-image-wrapper img, ytmusic-player-bar img.image")
          : null;
        if (avImg && ytOwnerImg && ytOwnerImg.src && /^https?:\/\//i.test(ytOwnerImg.src)) {
          avImg.src = ytOwnerImg.src;
        }
      } else {
        render();
      }
    }, 350);
  }

  async function checkClipboard() {
    if (state.url || state.mediaType !== "empty") return;
    try {
      const text = (await navigator.clipboard.readText()).trim();
      const c = classifyUrl(text);
      if (c.type === "video" || c.type === "list") {
        state.clipboardCandidate = text;
        render();
      }
    } catch {
      // Clipboard blocked on this page; stay quiet.
    }
  }

  async function startDownload(opts = {}) {
    const forceOverwrite = Boolean(opts && opts.forceOverwrite);
    const isQueueAdd = state.downloading && !state.playlistOpen && state.mediaType !== "wa"
      && state.jobs.some((j) => (j.status === "running" || j.status === "queued") && j.url !== state.url);
    if (state.downloading && !isQueueAdd) return;

    // Special path: WhatsApp Web blob status capture inside tab context
    if (state.mediaType === "wa") {
      const blob = detectWhatsAppStatus() || state.waBlob;
      if (!blob || !blob.url) {
        state.statusText = "Open a video status on WhatsApp Web first, then click Save status.";
        state.statusKind = "err";
        render();
        return;
      }
      try {
        state.statusText = "Saving WhatsApp status...";
        render();
        const resp = await fetch(blob.url);
        const data = await resp.blob();
        const dlUrl = URL.createObjectURL(data);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = `whatsapp-status-${Date.now()}.mp4`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 10000);
        state.statusText = "Status saved via browser downloads.";
        state.statusKind = "ok";
        state.progressPct = 100;
        await bgSend({
          type: "RC_HISTORY_ADD",
          entry: { title: "WhatsApp Web status", url: location.href, format: "mp4", quality: "best", file: a.download, status: "done" },
        });
        render();
      } catch {
        state.statusText = "Could not read status video. Make sure the status is actively playing.";
        state.statusKind = "err";
        render();
      }
      return;
    }

    // Playlist batch sequential download
    if (state.playlistOpen && state.info && Array.isArray(state.info.entries)) {
      const chosen = state.info.entries.filter((_, idx) => state.playlistSelected[idx]);
      if (chosen.length === 0) {
        state.statusText = "Select at least one video from the playlist.";
        state.statusKind = "err";
        render();
        return;
      }
      await startParallelPlaylist(chosen);
      return;
    }

    // Single download or local file
    const ytLive = readYouTubeLiveMeta();
    const infoTitle = (state.info && state.info.title && !/^youtube$/i.test(state.info.title.trim())) ? state.info.title : "";
    const preferLive = Boolean(ytLive.title && (state.isRadioMix || !infoTitle || /^Mix\s*-\s*/i.test(infoTitle)));
    const dlTitle = (state.localFile && state.localFile.name) || (preferLive ? ytLive.title : (infoTitle || ytLive.title)) || state.platform || "Video";
    await runSingleDownload({
      url: state.localFile ? undefined : state.url,
      file_id: state.localFile ? state.localFile.file_id : undefined,
      title: dlTitle,
      forceOverwrite,
    });
    if (isQueueAdd) showToast(`Added to queue (${queueCounts().active} active)`, "ok", 2200);
  }

  function formatProgressLine(d, fallbackPct) {
    const isCv = d.phase === "convert" || ["merging", "extracting", "finishing", "converting"].includes(d.stage);
    const pctVal = (typeof d.percent === "number" && isFinite(d.percent)) ? d.percent : (fallbackPct || 0);
    const dlPct = typeof d.dl_percent === "number" && isFinite(d.dl_percent) ? d.dl_percent : (isCv ? 100 : pctVal);
    const cvPct = typeof d.cv_percent === "number" && isFinite(d.cv_percent) ? d.cv_percent : (isCv ? pctVal : 0);
    const pctInt = Math.round(pctVal);
    const cvInt = Math.round(cvPct);
    const speedStr = Number(d.speed_bps) > 0 ? humanSpeed(d.speed_bps) : (d.speed || "");

    const parts = [];
    if (isCv) {
      parts.push(`${cvInt}%`);
      if (d.speed) parts.push(d.speed);
      if (d.eta) parts.push(d.eta.includes("/") ? d.eta.replace("/", " / ") : `ETA ${d.eta}`);
      else if (d.size) parts.push(d.size);
      if (d.stage === "merging") parts.push("Merging");
      else if (d.stage === "extracting") parts.push("Extracting audio");
      else if (d.stage === "finishing") parts.push("Metadata");
    } else if (d.stage === "preparing" || d.stage === "starting") {
      parts.push("Preparing...");
    } else if (d.stage === "queued") {
      parts.push("Pending");
    } else if (d.stage === "paused") {
      parts.push(`${pctInt}%`);
      if (d.downloaded && d.size) parts.push(`${d.downloaded} / ${d.size}`);
      parts.push("Resume ready");
    } else if (d.stage === "done") {
      parts.push("Completed");
    } else {
      if (d.stream_index >= 2) parts.push("Audio");
      else if (d.stream_index === 1) parts.push("Video");
      parts.push(`${pctInt}%`);
      if (speedStr) parts.push(speedStr);
      if (d.downloaded && d.size) parts.push(`${d.downloaded} / ${d.size}`);
      else if (d.size) parts.push(d.size);
      if (d.eta) parts.push(d.eta.includes("/") ? d.eta.replace("/", " / ") : `ETA ${d.eta}`);
    }

    const chipText = isCv ? "Converting" : (d.stage === "paused" ? "Paused" : "Downloading");
    return {
      pctVal,
      dlPct,
      cvPct,
      chipText,
      phase: isCv ? "convert" : "download",
      speedBps: Number(d.speed_bps) || 0,
      text: parts.join(" · "),
    };
  }

  function queueCounts() {
    let running = 0, downloading = 0, converting = 0, queued = 0, paused = 0, done = 0, failed = 0, cancelled = 0;
    let dlPctSum = 0, cvPctSum = 0, speedBps = 0;
    for (const j of state.jobs) {
      if (j.status === "running") {
        running++;
        if (j.phase === "convert") {
          converting++;
          dlPctSum += 50;
          cvPctSum += Math.min(49, (Number(j.cvPercent) || Number(j.percent) || 0) * 0.5);
        } else {
          downloading++;
          dlPctSum += Math.min(49, (Number(j.dlPercent) || Number(j.percent) || 0) * 0.5);
          speedBps += Number(j.speedBps) || 0;
        }
      } else if (j.status === "queued") {
        queued++;
      } else if (j.status === "paused") {
        paused++;
        dlPctSum += Math.min(49, (Number(j.dlPercent) || Number(j.percent) || 0) * 0.5);
      } else if (j.status === "done") {
        done++;
        dlPctSum += 100;
      } else if (j.status === "failed") {
        failed++;
        dlPctSum += 100;
      } else if (j.status === "cancelled") {
        cancelled++;
        dlPctSum += 100;
      }
    }
    const total = state.jobs.length;
    const dlBarPct = total > 0 ? Math.max(0, Math.min(100, dlPctSum / total)) : 0;
    const cvBarPct = total > 0 ? Math.max(0, Math.min(100 - dlBarPct, cvPctSum / total)) : 0;
    const overallPct = Math.round(dlBarPct + cvBarPct);
    const activeJobs = running + paused;
    const liveQueue = running + queued + paused;
    return { total, running, downloading, converting, queued, paused, done, failed, cancelled, active: liveQueue, activeTabCount: activeJobs, overallPct, dlBarPct, cvBarPct, speedBps };
  }

  function cleanupHistoryDupes(items) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const doneUrls = new Set(items.filter((h) => h && h.status === "done" && h.url).map((h) => h.url));
    const seenFailUrls = new Set();
    const staleIds = [];
    for (const h of items) {
      if (!h || !h.id || !h.url) continue;
      if ((h.status === "failed" || h.status === "cancelled") && doneUrls.has(h.url)) {
        staleIds.push(h.id);
        continue;
      }
      if (h.status === "failed") {
        if (seenFailUrls.has(h.url)) staleIds.push(h.id);
        else seenFailUrls.add(h.url);
      }
    }
    return staleIds;
  }

  function refreshHistoryState() {
    return bgSend({ type: "RC_HISTORY_GET" }).then(async (h) => {
      if (h.ok && Array.isArray(h.items)) {
        const stale = cleanupHistoryDupes(h.items);
        if (stale.length > 0) {
          const rm = await bgSend({ type: "RC_HISTORY_REMOVE", ids: stale });
          if (rm && rm.ok && Array.isArray(rm.items)) state.history = rm.items;
          else state.history = h.items;
        } else {
          state.history = h.items;
        }
      }
    });
  }

  function updateQueueHeaderBadge() {
    const badge = shadow.getElementById("rc-qbadge");
    const c = queueCounts();
    if (badge) {
      badge.textContent = String(c.active);
      badge.hidden = c.active === 0;
    }
    state.downloading = c.running + c.queued > 0;
    ensureKeepalive(c.running > 0);
  }

  function updateQueueSummaryDOM() {
    const card = shadow.getElementById("rc-qsum-card");
    const dot = shadow.getElementById("rc-qdot");
    const spd = shadow.getElementById("rc-qspeed");
    const oPct = shadow.getElementById("rc-qopct");
    const dlSeg = shadow.getElementById("rc-qseg-dl");
    const cvSeg = shadow.getElementById("rc-qseg-cv");
    const counts = shadow.getElementById("rc-qcounts");
    const pauseAllBtn = shadow.getElementById("rc-qpauseall");

    const c = queueCounts();
    if (card) card.hidden = c.active === 0;
    const allPaused = c.active > 0 && c.running === 0 && c.queued === 0 && c.paused > 0;
    if (dot) dot.className = `q-dot${allPaused ? " paused" : ""}`;
    if (spd) {
      const onlyCv = c.downloading === 0 && c.converting > 0 && c.paused === 0;
      spd.className = `q-speed${allPaused ? " paused" : ""}`;
      spd.textContent = allPaused ? "Paused" : (onlyCv ? `Converting (${c.converting})...` : `Total: ${humanSpeed(c.speedBps)}`);
    }
    if (oPct) oPct.textContent = `${c.overallPct}%`;
    if (dlSeg) dlSeg.style.width = `${c.dlBarPct.toFixed(1)}%`;
    if (cvSeg) cvSeg.style.width = `${c.cvBarPct.toFixed(1)}%`;
    if (counts) {
      counts.innerHTML = "";
      const entries = [
        [`${c.done} completed`, "completed", false],
        c.downloading > 0 ? [`${c.downloading} downloading`, "downloading", false] : null,
        c.converting > 0 ? [`${c.converting} converting`, "converting", false] : null,
        c.queued > 0 ? [`${c.queued} waiting`, "waiting", false] : null,
        c.paused > 0 ? [`${c.paused} paused`, "paused", false] : null,
        c.failed > 0 ? [`${c.failed} failed`, "failed", true] : null,
      ].filter(Boolean);
      entries.forEach(([txt, filterVal, isErr], idx) => {
        if (idx > 0) counts.appendChild(el("span", { class: "q-cnt-sep", text: "·" }));
        counts.appendChild(el("button", {
          class: `q-cnt-btn${isErr ? " err" : ""}`,
          title: `Filter by ${filterVal}`,
          onclick: () => {
            state.queueStatusFilter = state.queueStatusFilter === filterVal ? "" : filterVal;
            const stSel = shadow.getElementById("rc-qst");
            if (stSel) stSel.value = state.queueStatusFilter;
            renderQueueBody();
          },
        }, txt));
      });
    }
    if (pauseAllBtn) {
      const hasRunningOrQueued = c.downloading > 0 || c.queued > 0;
      const onlyCv = !hasRunningOrQueued && c.paused === 0 && c.converting > 0;
      pauseAllBtn.disabled = onlyCv;
      pauseAllBtn.title = onlyCv ? "Converting — cannot pause" : (hasRunningOrQueued ? "Pause all" : "Resume all");
      pauseAllBtn.setAttribute("aria-label", pauseAllBtn.title);
      const u = pauseAllBtn.querySelector("use");
      if (u) u.setAttribute("href", hasRunningOrQueued || onlyCv ? "#i-pause" : "#i-play");
    }
    updateQueueHeaderBadge();
  }

  function shortErrorText(raw) {
    const s = String(raw || "").replace(/^ERROR:\s*/i, "").replace(/\s+/g, " ").trim();
    if (!s) return "Failed";
    if (/no such file or directory|errno 2/i.test(s)) return "File missing (retry)";
    if (/http error 403|forbidden/i.test(s)) return "Blocked (try login)";
    if (/http error 429|too many requests/i.test(s)) return "Rate limited (wait)";
    if (/timed?\s*out/i.test(s)) return "Timed out (retry)";
    if (/sign in|login|cookies/i.test(s)) return "Login required";
    if (/restricted|workspace administrator|age[- ]?restricted/i.test(s)) return "Restricted (try login)";
    if (/unavailable|private|removed/i.test(s)) return "Video unavailable";
    if (/cancelled|canceled/i.test(s)) return "Cancelled";
    return s.length > 36 ? `${s.slice(0, 35)}…` : s;
  }

  function jobBadgeMeta(job) {
    const isAud = kindOfFormat(job.format || "") === "audio";
    const totalSteps = isAud ? 3 : 4;
    if (job.cancelling || job.statusText === "Cancelling...") return ["prep", "Cancelling...", ""];
    if (job.status === "cancelled") return ["prep", "Cancelled", ""];
    if (job.status === "failed") return ["fail", "Failed", ""];
    if (job.status === "paused") return ["paused", "Paused", ""];
    if (job.status === "queued") return ["prep", "Pending", ""];
    if (job.phase === "convert" || job.stage === "converting" || job.stage === "merging") {
      return ["cv", `Converting ${totalSteps}/${totalSteps}`, ""];
    }
    if (job.stage === "preparing" || (!job.speedBps && (job.percent || 0) <= 0)) {
      return ["prep", `Preparing 1/${totalSteps}`, ""];
    }
    const txt = String(job.statusText || "");
    if (isAud || /\baudio\b/i.test(txt)) {
      const s = isAud ? 2 : 3;
      return ["run", `Downloading audio ${s}/${totalSteps}`, ""];
    }
    return ["run", `Downloading video 2/${totalSteps}`, ""];
  }

  function compactSizePair(raw) {
    const m = String(raw || "").match(/^\s*([\d.]+)\s*([KMGTP]?B)\s*\/\s*([\d.]+)\s*([KMGTP]?B)\s*$/i);
    if (m && m[2].toUpperCase() === m[4].toUpperCase()) {
      return `${m[1]} / ${m[3]} ${m[4].toUpperCase()}`;
    }
    return raw;
  }

  function jobSizeText(job) {
    if (job.downloadedBytes > 0 && job.totalBytes > 0) {
      return compactSizePair(`${humanSize(job.downloadedBytes)} / ${humanSize(job.totalBytes)}`);
    }
    if (job.sizeText) return compactSizePair(job.sizeText);
    if (job.totalBytes > 0) return humanSize(job.totalBytes);
    if (job.downloadedBytes > 0) return humanSize(job.downloadedBytes);
    if (job.sizeBytes > 0) return humanSize(job.sizeBytes);
    return "—";
  }

  function updateQueueJobDOM(job) {
    const barWrap = shadow.getElementById(`jq-barwrap-${job.id}`);
    const bar = shadow.getElementById(`jq-bar-${job.id}`);
    const chip = shadow.getElementById(`jq-chip-${job.id}`);
    const meta = shadow.getElementById(`jq-meta-${job.id}`);
    const pauseBtn = shadow.getElementById(`jq-pbtn-${job.id}`);
    const spdEl = shadow.getElementById(`jq-spd-${job.id}`);
    const szEl = shadow.getElementById(`jq-sz-${job.id}`);
    const modeCls = job.status === "paused" ? "pz" : (job.phase === "convert" ? "cv" : "dl");
    const [bCls, bTxt, stepTxt] = jobBadgeMeta(job);
    const pct = Math.max(0, Math.min(100, job.percent || 0));
    if (barWrap) barWrap.className = `pbar ${modeCls}`;
    if (bar) bar.style.width = `${pct}%`;
    if (chip) {
      chip.className = chip.classList.contains("t-badge") ? `t-badge ${bCls}` : `q-chip ${modeCls}`;
      chip.textContent = bTxt;
    }
    if (spdEl) {
      spdEl.textContent = (job.status === "running" && job.phase !== "convert" && job.speedBps > 0) ? humanSpeed(job.speedBps) : "—";
    }
    if (szEl) {
      szEl.textContent = jobSizeText(job);
    }
    if (pauseBtn) {
      const isCv = job.status === "running" && job.phase === "convert";
      pauseBtn.disabled = isCv;
      pauseBtn.title = isCv ? "Converting — cannot pause" : (job.status === "paused" ? "Resume" : "Pause");
      if (!pauseBtn.classList.contains("t-act-btn")) {
        pauseBtn.className = `q-cbtn${job.status === "paused" ? " resume" : ""}`;
      }
      const u = pauseBtn.querySelector("use");
      if (u) u.setAttribute("href", job.status === "paused" ? "#i-play" : "#i-pause");
    }
    if (meta) {
      if (meta.classList.contains("t-sub")) {
        meta.textContent = job.status === "failed" ? String(job.error || "Failed") : stepTxt;
      } else {
        meta.textContent = job.statusText || "";
        meta.className = `q-meta ${job.status === "failed" || job.status === "cancelled" ? "err" : (job.status === "done" ? "ok" : "")}`;
      }
    }
    updateQueueSummaryDOM();
  }

  function createJobObject({ url, file_id, title, trim, format, quality, folder_id, duration = 0, kind = "download", convertArgs = null, forceOverwrite = false }) {
    return {
      id: `job_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
      kind, // download | convert
      convertArgs,
      url: url || "",
      file_id: file_id || "",
      title: title || "Video",
      format: format || state.format,
      quality: quality || state.quality,
      folder_id: folder_id || state.defaultFolderId,
      folder_label: "",
      duration: Number(duration) || 0,
      subtitles: kind === "download" ? state.subtitles : false,
      thumbnail: kind === "download" ? state.thumbnail : false,
      thumbnailUrl: (kind === "download" && state.info && state.info.thumbnail) ? String(state.info.thumbnail) : "",
      author: (kind === "download") ? String((state.info && state.info.uploader) || (readYouTubeLiveMeta().channel) || "") : "",
      source: (kind === "download" && /music\.youtube\.com/i.test(url || "")) ? "YouTube Music" : (kind === "download" ? String(state.platform || "") : ""),
      trim: trim || null,
      useCookies: kind === "download" && !file_id && state.useCookies,
      forceOverwrite: Boolean(forceOverwrite),
      status: "queued", // queued | running | paused | done | failed | cancelled
      phase: kind === "convert" ? "convert" : "download",
      stage: "queued",
      percent: 0,
      dlPercent: kind === "convert" ? 100 : 0,
      cvPercent: 0,
      speedBps: 0,
      pauseRequested: false,
      statusText: kind === "convert" ? "Preparing conversion..." : "Queued — waiting for slot...",
      file: "",
      sizeBytes: 0,
      error: "",
    };
  }

  function pumpQueue() {
    const limit = Math.max(1, Math.min(6, Number(state.parallelCount) || 4));
    // Start offline convert jobs immediately in their own pipeline if splitConvert is ON.
    if (state.splitConvert) {
      for (const cj of state.jobs) {
        if (cj.kind === "convert" && cj.status === "queued") executeJob(cj);
      }
    }
    let dlSlotsUsed = state.jobs.filter((j) => j.status === "running" && (!state.splitConvert || j.phase !== "convert")).length;
    while (dlSlotsUsed < limit) {
      const next = state.jobs.find((j) => j.status === "queued" && (!state.splitConvert || j.kind !== "convert"));
      if (!next) break;
      dlSlotsUsed += 1;
      executeJob(next);
    }
    updateQueueHeaderBadge();
  }

  async function executeJob(job) {
    job.status = "running";
    job.pauseRequested = false;
    job.speedBps = 0;
    job.stage = job.kind === "convert" ? "converting" : "preparing";
    if (job.stage === "preparing") {
      const prepStart = Date.now();
      const prepIv = setInterval(() => {
        if (job.status !== "running" || job.stage !== "preparing" || job.speedBps > 0 || job.pauseRequested) {
          clearInterval(prepIv);
          return;
        }
        const elapsed = (Date.now() - prepStart) / 1000;
        const pct = Math.min(90, Math.round((elapsed / 30) * 90));
        if (pct > (job.percent || 0)) {
          job.percent = pct;
          updateQueueJobDOM(job);
        }
        if (pct >= 90) clearInterval(prepIv);
      }, 400);
    }
    job.phase = job.kind === "convert" ? "convert" : "download";
    job.statusText = job.kind === "convert" ? "Converting..." : "Preparing...";
    if (state.activeJobId === job.id) {
      state.statusText = job.statusText;
      state.statusKind = "";
      state.progressPct = job.percent || 0;
      renderStatusOnly();
    }
    if (state.view === "queue") render();
    else updateQueueHeaderBadge();

    let res;
    if (job.kind === "convert" && job.convertArgs) {
      res = await helperCmd("convert_file", job.convertArgs, { requestId: job.id });
    } else {
      const args = {
        format: job.format,
        quality: job.quality,
        folder_id: job.folder_id,
        subtitles: job.subtitles,
        thumbnail: job.thumbnail,
        duration: job.duration || 0,
        fragments: 4,
      };
      if (job.file_id) args.file_id = job.file_id;
      else args.url = job.url;
      if (job.trim) args.trim = job.trim;
      if (job.forceOverwrite) args.force_overwrite = true;
      res = await helperCmd("download", args, {
        requestId: job.id,
        withCookies: job.useCookies,
      });
    }

    job.speedBps = 0;
    if (res.ok) {
      job.status = "done";
      job.stage = "done";
      job.percent = 100;
      job.file = (res.data && res.data.file) || "file";
      job.resolution = (res.data && res.data.resolution) || "";
      job.aspectRatio = (res.data && res.data.aspect_ratio) || "";
      if (res.data && res.data.duration_sec > 0) job.duration = res.data.duration_sec;
      job.videoCodec = (res.data && res.data.video_codec) || "";
      job.videoBitrate = (res.data && res.data.video_bitrate) || "";
      job.audioCodec = (res.data && res.data.audio_codec) || "";
      job.audioBitrate = (res.data && res.data.audio_bitrate) || "";
      job.fps = (res.data && res.data.fps) || "";
      if (res.data && res.data.thumbnail_data) job.thumbnailUrl = res.data.thumbnail_data;
      if (/^(Instagram|YouTube|Facebook|X|Reddit|Video|Other site)$/i.test(String(job.title || "").trim()) && job.file) {
        job.title = String(job.file).replace(/\.[^.]+$/, "").replace(/\s*\[[^\]]+\]\s*$/, "").trim() || job.title;
      }
      job.folder_id = (res.data && res.data.folder_id) || job.folder_id;
      job.folder_label = (res.data && res.data.folder_label) || "";
      job.sizeBytes = (res.data && Number(res.data.size_bytes)) || 0;
      job.statusText = `Done · Saved ${job.file}`;
      state.lastSavedFolderId = job.folder_id;
      state.lastSavedFile = job.file;
      const historyEntry = {
        title: job.title,
        url: job.url,
        format: String(job.format || "").toUpperCase(),
        quality: job.quality,
        resolution: job.resolution || "",
        aspect_ratio: job.aspectRatio || "",
        duration: Number(job.duration) || 0,
        video_codec: job.videoCodec || "",
        video_bitrate: job.videoBitrate || "",
        audio_codec: job.audioCodec || "",
        audio_bitrate: job.audioBitrate || "",
        fps: job.fps || "",
        thumbnail: job.thumbnailUrl || "",
        author: job.author || "",
        source: job.source || "",
        file: job.file,
        size_bytes: job.sizeBytes,
        folder_id: job.folder_id,
        folder_label: job.folder_label,
        status: "done",
      };
      if (job.kind === "convert" && job.convertArgs) {
        historyEntry.parent_file = job.convertArgs.file || "";
        historyEntry.parent_folder_id = job.convertArgs.folder_id || "";
        historyEntry.trim_start = job.convertArgs.trim ? job.convertArgs.trim.start : null;
        historyEntry.trim_end = job.convertArgs.trim ? job.convertArgs.trim.end : null;
        historyEntry.convert_mode = job.convertArgs.mode || "";
      }
      if (job.url) {
        const staleIds = state.history
          .filter((h) => h && h.url === job.url && (h.status === "failed" || h.status === "cancelled"))
          .map((h) => h.id);
        if (staleIds.length > 0) {
          await bgSend({ type: "RC_HISTORY_REMOVE", ids: staleIds });
        }
      }
      const hRes = await bgSend({
        type: "RC_HISTORY_ADD",
        entry: historyEntry,
      });
      if (hRes.ok && Array.isArray(hRes.items)) state.history = hRes.items;
      if (state.activeJobId === job.id) {
        state.progressPct = 100;
        state.statusText = `Done. Saved ${job.file}.`;
        state.statusKind = "ok";
      }
    } else {
      const errCode = res.error && res.error.code;
      const errMsg = (res.error && res.error.message) || "Unexpected error";
      if (job.pauseRequested && errCode === "CANCELLED") {
        job.pauseRequested = false;
        job.status = "paused";
        job.stage = "paused";
        job.statusText = `Paused at ${Math.round(job.percent || 0)}% (.part kept)`;
      } else {
        job.pauseRequested = false;
        job.status = errCode === "CANCELLED" ? "cancelled" : "failed";
        job.error = errMsg;
        job.statusText = errCode === "CANCELLED" ? "Cancelled" : `Failed: ${errMsg}`;
        if (job.status === "failed" && job.url) {
          const dupFailIds = state.history
            .filter((h) => h && h.url === job.url && h.status === "failed")
            .map((h) => h.id);
          if (dupFailIds.length > 0) {
            await bgSend({ type: "RC_HISTORY_REMOVE", ids: dupFailIds });
          }
        }
        const hRes = await bgSend({
          type: "RC_HISTORY_ADD",
          entry: {
            title: job.title,
            url: job.url,
            format: String(job.format || "").toUpperCase(),
            quality: job.quality,
            folder_id: job.folder_id,
            status: job.status,
            error: errMsg,
          },
        });
        if (hRes.ok && Array.isArray(hRes.items)) state.history = hRes.items;
        if (state.activeJobId === job.id) {
          state.statusKind = "err";
          if (errCode === "CANCELLED") {
            state.progressPct = 0;
            state.statusText = "Download cancelled.";
            state.statusErrRaw = "";
          } else {
            state.statusText = shortErrorText(errMsg);
            state.statusErrRaw = errMsg;
          }
        }
        const isLoginErr = errCode !== "CANCELLED" && !job.useCookies && !state.useCookies && !job.file_id && job.kind !== "convert"
          && /sign in|login|cookies|restricted|workspace administrator|age[- ]?restricted|http error 403|forbidden/i.test(errMsg);
        if (state.activeJobId === job.id) {
          state.showUpdateFix = errCode !== "CANCELLED" && !isLoginErr && !job.file_id && job.kind !== "convert";
        }
        if (isLoginErr) {
          state.loginRetryJobId = job.id;
        }
      }
    }

    pumpQueue();
    const qAfter = queueCounts();
    if (qAfter.active === 0 && (qAfter.done > 0 || qAfter.failed > 0)) {
      const msg = qAfter.failed > 0
        ? `${qAfter.done} completed · ${qAfter.failed} failed`
        : `All ${qAfter.done} ${qAfter.done === 1 ? "download" : "downloads"} completed`;
      showToast(msg, qAfter.failed > 0 ? "err" : "ok", 5000);
      sendDesktopNotification("RC Saver", msg);
    }
    if (state.view === "queue" || state.view === "history" || state.activeJobId === job.id) {
      if (state.view === "queue") renderQueueBody();
      else if (state.view === "history") renderFileListRows();
      else render();
    }
    updateQueueHeaderBadge();
    if (state.view === "queue") updateQueueSummaryDOM();
  }

  function resetBatchIfIdle() {
    if (queueCounts().active === 0 && state.jobs.length > 0) {
      state.jobs = [];
    }
  }

  async function startParallelPlaylist(entries) {
    resetBatchIfIdle();
    for (const entry of entries) {
      const itemUrl = entry.url && /^https?:\/\//i.test(entry.url)
        ? entry.url
        : (entry.id ? `https://www.youtube.com/watch?v=${entry.id}` : state.url);
      state.jobs.push(createJobObject({ url: itemUrl, title: entry.title, duration: entry.duration || 0, trim: null }));
    }
    state.activeJobId = null;
    state.view = "queue";
    state.queueStatusFilter = "";
    pumpQueue();
    render();
  }

  async function runSingleDownload({ url, file_id, title, format, quality, folder_id, forceOverwrite = false }) {
    resetBatchIfIdle();
    const trim = (state.trimOpen && state.trimEnd > state.trimStart)
      ? { start: Number(state.trimStart.toFixed(2)), end: Number(state.trimEnd.toFixed(2)), accurate: Boolean(state.trimAccurate) }
      : null;
    const job = createJobObject({ url, file_id, title, trim, format, quality, folder_id, duration: state.duration || 0, forceOverwrite });
    state.jobs.unshift(job);
    state.activeJobId = job.id;
    state.showUpdateFix = false;
    state.loginRetryJobId = "";
    state.statusErrRaw = "";
    state.statusText = "Preparing...";
    state.statusKind = "";
    state.progressPct = 0;
    pumpQueue();
    render();
  }

  async function pauseJob(jobId) {
    const job = state.jobs.find((j) => j.id === jobId);
    if (!job) return;
    if (job.status === "queued") {
      job.status = "paused";
      job.stage = "paused";
      job.speedBps = 0;
      job.statusText = "Paused";
      render();
      return;
    }
    if (job.status === "running" && job.phase !== "convert") {
      job.pauseRequested = true;
      job.speedBps = 0;
      job.statusText = "Pausing...";
      updateQueueJobDOM(job);
      await helperCmd("cancel", { job_id: jobId });
    }
  }

  function resumeJob(jobId) {
    const job = state.jobs.find((j) => j.id === jobId);
    if (!job || job.status !== "paused") return;
    job.status = "queued";
    job.stage = "queued";
    job.pauseRequested = false;
    job.speedBps = 0;
    job.statusText = job.percent > 0 ? `Resuming from ${Math.round(job.percent)}%...` : "Queued — waiting for slot...";
    pumpQueue();
    render();
  }

  async function pauseOrResumeAll() {
    const c = queueCounts();
    if (c.downloading > 0 || c.queued > 0) {
      const runningIds = state.jobs.filter((j) => j.status === "running" && j.phase !== "convert").map((j) => j.id);
      for (const j of state.jobs) {
        if (j.status === "queued") {
          j.status = "paused";
          j.stage = "paused";
          j.speedBps = 0;
          j.statusText = "Paused";
        } else if (j.status === "running" && j.phase !== "convert") {
          j.pauseRequested = true;
          j.speedBps = 0;
          j.statusText = "Pausing...";
        }
      }
      render();
      for (const id of runningIds) await helperCmd("cancel", { job_id: id });
    } else if (c.paused > 0) {
      for (const j of state.jobs) {
        if (j.status === "paused") {
          j.status = "queued";
          j.stage = "queued";
          j.pauseRequested = false;
          j.statusText = j.percent > 0 ? `Resuming from ${Math.round(j.percent)}%...` : "Queued — waiting for slot...";
        }
      }
      pumpQueue();
      render();
    }
  }

  function moveJobTop(jobId) {
    const idx = state.jobs.findIndex((j) => j.id === jobId && j.status === "queued");
    if (idx <= 0) return;
    const [item] = state.jobs.splice(idx, 1);
    state.jobs.unshift(item);
    render();
  }

  function retryJob(jobId, forceCookies = false) {
    const j = state.jobs.find((x) => x.id === jobId);
    if (!j) return;
    if (forceCookies) {
      j.useCookies = true;
      state.useCookies = true;
      savePref({ rc_use_cookies: true });
    } else if (j.kind === "download" && !j.file_id && state.useCookies) {
      j.useCookies = true;
    }
    j.status = "queued";
    j.stage = "queued";
    j.phase = j.kind === "convert" ? "convert" : "download";
    j.percent = 0;
    j.speedBps = 0;
    j.error = "";
    j.sizeText = "";
    j.downloadedBytes = 0;
    j.totalBytes = 0;
    j.cancelling = false;
    j.pauseRequested = false;
    j.statusText = "Pending";
    pumpQueue();
    render();
  }

  function retryAllFailed() {
    for (const j of state.jobs) {
      if (j.status === "failed" || j.status === "cancelled") {
        if (j.kind === "download" && !j.file_id && state.useCookies) j.useCookies = true;
        j.status = "queued";
        j.stage = "queued";
        j.phase = j.kind === "convert" ? "convert" : "download";
        j.percent = 0;
        j.speedBps = 0;
        j.error = "";
        j.sizeText = "";
        j.downloadedBytes = 0;
        j.totalBytes = 0;
        j.cancelling = false;
        j.pauseRequested = false;
        j.statusText = "Pending";
      }
    }
    state.queueStatusFilter = "";
    pumpQueue();
    render();
  }

  async function cancelJob(jobId) {
    const job = state.jobs.find((j) => j.id === jobId);
    if (!job) return;
    job.pauseRequested = false;
    job.speedBps = 0;
    if (job.status === "queued" || job.status === "paused") {
      state.jobs = state.jobs.filter((x) => x.id !== jobId);
      showToast("Download cancelled", "", 2000);
      if (state.view === "queue") {
        renderQueueBody();
        updateQueueSummaryDOM();
      } else {
        render();
      }
      updateQueueHeaderBadge();
      return;
    }
    if (job.status === "running") {
      job.cancelling = true;
      job.statusText = "Cancelling...";
      updateQueueJobDOM(job);
      await helperCmd("cancel", { job_id: jobId });
      state.jobs = state.jobs.filter((x) => x.id !== jobId);
      showToast("Download cancelled", "", 2000);
      if (state.view === "queue") {
        renderQueueBody();
        updateQueueSummaryDOM();
      } else {
        render();
      }
      updateQueueHeaderBadge();
    }
  }

  async function cancelAllJobs() {
    const runningIds = state.jobs.filter((j) => j.status === "running").map((j) => j.id);
    for (const j of state.jobs) {
      j.pauseRequested = false;
      j.speedBps = 0;
      if (j.status === "queued" || j.status === "paused") {
        j.status = "cancelled";
        j.statusText = "Cancelled";
      }
    }
    render();
    for (const id of runningIds) {
      await helperCmd("cancel", { job_id: id });
    }
  }

  async function cancelDownload() {
    if (state.activeJobId) await cancelJob(state.activeJobId);
  }

  function renderStatusOnly() {
    const st = shadow.getElementById("st");
    const bar = shadow.getElementById("bar");
    const pw = shadow.getElementById("progWrap");
    if (st) {
      st.textContent = state.statusText;
      st.className = state.statusKind;
    }
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, state.progressPct))}%`;
    if (pw) pw.setAttribute("aria-valuenow", String(Math.round(state.progressPct)));
  }

  function pillMeta() {
    switch (state.helperStatus) {
      case "connected": return ["ok", "Connected"];
      case "not_found": return ["bad", "Not found"];
      case "wait": return ["warn", "Waiting"];
      case "setup": return ["warn", "Setting up"];
      case "update_needed": return ["warn", "Update"];
      default: return ["warn", "Checking"];
    }
  }

  function renderHeader() {
    const [pCls, pText] = pillMeta();
    const setDis = state.helperStatus === "not_found" || state.helperStatus === "wait" || state.helperStatus === "setup";
    const qc = queueCounts();
    const logo = el("img", { src: chrome.runtime.getURL("icons/icon-48.png"), alt: "RC Saver", class: "logo" });
    const goHome = () => {
      closeOverlays();
      cleanupConvMedia();
      state.selectedIds.clear();
      state.view = "main";
      render();
    };
    const goQueue = async () => {
      closeOverlays();
      cleanupConvMedia();
      state.selectedIds.clear();
      state.view = state.view === "queue" ? "main" : "queue";
      if (state.view === "queue") {
        await refreshHistoryState();
        checkMissingFiles();
      }
      render();
    };
    const goHistory = async () => {
      closeOverlays();
      cleanupConvMedia();
      state.selectedIds.clear();
      state.view = state.view === "history" ? "main" : "history";
      if (state.view === "history") {
        await refreshHistoryState();
        checkMissingFiles();
      }
      render();
    };
    const goConv = () => {
      closeOverlays();
      if (state.view === "convert") {
        cleanupConvMedia();
        state.view = "main";
      } else {
        state.selectedIds.clear();
        state.view = "convert";
      }
      render();
    };
    return el("div", { class: "hd" }, [
      el("div", { class: "brand-wrap" }, [
        el("div", { class: "brand" }, [logo, "RC Saver"]),
        el("span", { class: `pill ${pCls}`, text: pText, title: pCls === "ok" ? "Helper connected" : pText, role: "status", "aria-live": "polite" }),
      ]),
      el("div", { class: "hd-tabs", role: "tablist", "aria-label": "Views" }, [
        el("button", { class: `hd-tab ${state.view === "main" ? "on" : ""}`, onclick: goHome }, "Home"),
        el("button", { class: `hd-tab ${state.view === "queue" ? "on" : ""}`, onclick: () => { if (state.view !== "queue") goQueue(); } }, qc.active > 0 ? `Downloading (${qc.active})` : "Downloading"),
        el("button", { class: `hd-tab ${state.view === "history" ? "on" : ""}`, onclick: () => { if (state.view !== "history") goHistory(); } }, "History"),
        el("button", { class: `hd-tab ${state.view === "convert" ? "on" : ""}`, disabled: setDis, onclick: () => { if (state.view !== "convert") goConv(); } }, "Converter"),
      ]),
      el("div", { class: "hd-acts" }, [
        el("button", {
          class: `ic hd-nav-ic ${state.view === "main" ? "on" : ""}`,
          "aria-label": "Home",
          title: "Home",
          onclick: goHome,
        }, svgEl("i-home")),
        el("span", { class: "ic-badge-wrap hd-nav-ic" }, [
          el("button", {
            class: `ic ${state.view === "queue" ? "on" : ""}`,
            "aria-label": "Downloading",
            title: "Downloading",
            onclick: goQueue,
          }, svgEl("i-dl")),
          el("span", { id: "rc-qbadge", class: "qbadge", text: String(qc.active), hidden: qc.active === 0 }),
        ]),
        el("button", {
          class: `ic hd-nav-ic ${state.view === "history" ? "on" : ""}`,
          "aria-label": "History",
          title: "History",
          onclick: goHistory,
        }, svgEl("i-hist")),
        el("button", {
          class: `ic hd-nav-ic ${state.view === "convert" ? "on" : ""}`,
          "aria-label": "Converter",
          title: "Trim & Convert",
          "aria-disabled": setDis ? "true" : undefined,
          disabled: setDis,
          onclick: goConv,
        }, svgEl("i-cut")),
        el("button", {
          class: "ic",
          "aria-label": state.theme === "dark" ? "Switch to light theme" : "Switch to dark theme",
          title: state.theme === "dark" ? "Light theme" : "Dark theme",
          onclick: () => {
            const next = state.theme === "dark" ? "light" : "dark";
            applyTheme(next);
            savePref({ rc_theme: next });
            render();
          },
        }, svgEl(state.theme === "dark" ? "i-sun" : "i-moon")),
        el("button", {
          class: `ic ${state.view === "settings" ? "on" : ""}`,
          "aria-label": "Settings",
          title: "Settings",
          "aria-disabled": setDis ? "true" : undefined,
          disabled: setDis,
          onclick: () => {
            closeOverlays();
            cleanupConvMedia();
            state.selectedIds.clear();
            state.view = state.view === "settings" ? "main" : "settings";
            state.settingsPage = null;
            if (state.view === "settings") refreshTools(false);
            render();
          },
        }, svgEl("i-set")),
        !STANDALONE ? el("button", {
          class: "ic",
          "aria-label": "Collapse to right edge",
          title: "Collapse to side strip",
          onclick: () => {
            state.collapsed = true;
            render();
          },
        }, svgEl("i-minus")) : null,
        !STANDALONE ? el("button", {
          class: "ic",
          "aria-label": "Close RC Saver",
          title: "Close (Alt+Shift+R)",
          onclick: () => setOpen(false),
        }, svgEl("i-cx")) : null,
      ]),
    ]);
  }

  function triggerInstallerDownload(osKey) {
    const key = osKey === "windows" ? "windows" : "linux";
    state.installNote = INSTALLER_GUIDE[key];
    state.lastDownloadOs = key;
    state.helperStatus = "wait";
    bgSend({
      type: "RC_DOWNLOAD_URL",
      url: INSTALLER_URLS[key],
      filename: INSTALLER_FILES[key],
    });
    startPolling();
    render();
  }

  function renderNotFound() {
    const primaryOs = IS_WINDOWS ? "windows" : "linux";
    const altOs = IS_WINDOWS ? "linux" : "windows";
    const primaryBtn = el("button", {
      class: "pri",
      onclick: () => triggerInstallerDownload(primaryOs),
    }, [svgEl(IS_WINDOWS ? "i-win" : "i-term"), IS_WINDOWS ? "Install helper (Windows)" : "Install helper (Linux .sh)"]);

    const altBtn = el("button", {
      class: "link",
      onclick: () => triggerInstallerDownload(altOs),
    }, IS_WINDOWS ? "Download the Linux installer (.sh)" : "Download the Windows installer (.exe)");

    return el("div", { class: "hv" }, [
      el("div", { class: "big bad" }, svgEl("i-plug", "i lg")),
      el("h3", { text: "Helper not found" }),
      el("p", { text: "RC Saver needs a small local helper app to download videos. It connects automatically once installed." }),
      primaryBtn,
      el("p", { style: "margin:8px 0 0" }, altBtn),
      el("ol", { class: "steps" }, [
        el("li", {}, IS_WINDOWS ? "Download rc-saver-setup.exe (starts automatically)." : "Download rc-saver-install.sh (starts automatically)."),
        el("li", {}, IS_WINDOWS ? "Open it once. No admin rights required." : "Run in terminal: sh ~/Downloads/rc-saver-install.sh"),
        el("li", {}, "This panel connects automatically within 2 seconds."),
      ]),
      IS_WINDOWS ? el("div", { class: "callout" }, [
        svgEl("i-shield", "i s"),
        el("span", {}, [
          "Windows may show an \"unknown publisher\" warning until the installer is code-signed. Choose ",
          el("b", { text: "More info" }),
          ", then ",
          el("b", { text: "Run anyway" }),
          ".",
        ]),
      ]) : el("div", { class: "callout" }, [
        svgEl("i-shield", "i s"),
        el("span", { text: "Locked to extension ID " + EXTENSION_ID + ". SHA-256 verified download, no open network port." }),
      ]),
    ]);
  }

  function renderWaiting() {
    return el("div", { class: "hv" }, [
      el("div", { class: "big warn" }, svgEl("i-load", "i lg spin")),
      el("h3", { text: "Waiting for install" }),
      el("p", { text: "Open the downloaded file to finish setup. This panel checks automatically every 2 seconds." }),
      state.installNote ? el("p", {}, el("span", { class: "code-pill", text: state.installNote })) : null,
      el("div", { class: "row", style: "justify-content:center;margin-top:8px" }, [
        el("button", {
          onclick: async () => {
            const res = await bgSend({ type: "RC_PROBE" });
            if (res.ok) applyHelperState(res.state);
          },
        }, [svgEl("i-ref", "i s"), "Check again"]),
        el("button", {
          onclick: () => triggerInstallerDownload(state.lastDownloadOs || (IS_WINDOWS ? "windows" : "linux")),
        }, [svgEl("i-dl", "i s"), "Download again"]),
      ]),
      el("p", { style: "margin:8px 0 0" }, el("button", {
        class: "link",
        onclick: () => { state.helperStatus = "not_found"; render(); },
      }, "Back")),
      el("div", { class: "callout" }, [
        svgEl("i-alert", "i s"),
        el("span", { text: "Still not connecting after install? Refresh this page once." }),
      ]),
    ]);
  }

  function renderSetup() {
    const doneCount = state.tools.filter((t) => t.state === "done").length;
    const TOOL_META = {
      "yt-dlp": {
        url: "https://github.com/yt-dlp/yt-dlp",
        info: "Downloads videos & audio directly from YouTube, Instagram, and 1000+ sites.",
      },
      ffmpeg: {
        url: "https://github.com/FFmpeg/FFmpeg",
        info: "Merges separate video + audio, converts formats (MP4/MP3), and trims clips.",
      },
      deno: {
        url: "https://github.com/denoland/deno",
        info: "Required by yt-dlp to safely read YouTube player scripts — no browser data shared.",
      },
    };
    const rows = state.tools.map((t) => {
      let right;
      if (t.state === "done") {
        right = el("span", { class: "good" }, [svgEl("i-check", "i s"), "Done"]);
      } else if (t.state === "verifying") {
        right = el("span", { class: "warn-tx", text: "Verifying..." });
      } else if (t.state === "failed") {
        right = el("span", { class: "warn-tx", style: "color:var(--dng)", text: "Failed" });
      } else if (t.state === "downloading" || t.percent > 0) {
        right = el("div", {}, [
          el("span", { text: `Downloading ${t.percent}%` }),
          el("div", { class: "bar" }, el("div", { style: `width:${t.percent}%` })),
        ]);
      } else {
        right = el("span", { style: "color:var(--tx2)", text: "Waiting" });
      }
      const meta = TOOL_META[t.name] || {};
      return el("div", { class: "tool-row" }, [
        el("div", { style: "min-width:0;flex:1" }, [
          el("div", { class: "tool-hd" }, [
            el("b", { text: t.name }),
            meta.url ? el("a", {
              class: "tool-gh",
              href: meta.url,
              target: "_blank",
              rel: "noopener noreferrer",
              title: `View ${t.name} on GitHub`,
            }, [svgEl("i-github", "i s"), "GitHub"]) : null,
          ]),
          el("small", { text: meta.info || t.description }),
        ]),
        right,
      ]);
    });

    return el("div", { class: "hv", style: "text-align:left" }, [
      el("div", { style: "text-align:center" }, [
        el("div", { class: "big warn" }, svgEl("i-load", "i lg spin")),
        el("h3", { text: "Setting up tools" }),
        el("p", { text: `Step ${Math.min(3, doneCount + 1)} of 3. One-time local setup — downloads unlock when setup finishes.` }),
      ]),
      el("div", { class: "card" }, rows),
      state.setupError ? el("div", { id: "errbox" }, [
        el("span", { text: state.setupError }),
        el("button", { class: "sm pri", onclick: () => runSetupTools(false) }, "Retry"),
      ]) : null,
      el("div", { class: "callout setup-trust" }, [
        svgEl("i-shield", "i s"),
        el("div", { class: "setup-trust-tx" }, [
          el("span", { text: "Each tool is SHA-256 verified against the official publisher checksum file before use. All downloads & edits stay on your device — zero open ports, zero tracking, zero ads." }),
          el("div", { class: "setup-links" }, [
            el("a", {
              class: "tool-gh",
              href: "https://github.com/rckukaswal/rc-saver",
              target: "_blank",
              rel: "noopener noreferrer",
            }, [svgEl("i-github", "i s"), "RC Saver on GitHub"]),
            el("a", {
              class: "tool-gh",
              href: "https://github.com/rckukaswal/rc-saver#privacy",
              target: "_blank",
              rel: "noopener noreferrer",
            }, "Privacy & Security"),
          ]),
        ]),
      ]),
    ]);
  }

  function renderUpdateNeeded() {
    return el("div", { class: "hv" }, [
      el("div", { class: "big warn" }, svgEl("i-up2", "i lg")),
      el("h3", { text: "Helper update needed" }),
      el("p", { text: `This version of RC Saver requires protocol v1. Your helper reported v${state.helperInfo.protocolVersion}.` }),
      el("button", {
        class: "pri",
        onclick: () => triggerInstallerDownload(IS_WINDOWS ? "windows" : "linux"),
      }, [svgEl("i-dl", "i s"), "Download new helper"]),
      el("div", { class: "callout" }, [
        svgEl("i-alert", "i s"),
        el("span", { text: "Run the new installer once. Your settings and downloaded tools are kept." }),
      ]),
    ]);
  }

  function renderSupportedSites() {
    const moreSites = [
      ["Video", ["Vimeo", "Dailymotion", "Rumble", "Bilibili"]],
      ["Social", ["Reddit", "Pinterest", "Snapchat", "Threads"]],
      ["Live & gaming", ["Twitch", "Kick"]],
      ["Audio", ["SoundCloud", "Bandcamp", "Mixcloud"]],
    ];
    const q = state.moreQuery.trim().toLowerCase();
    let anyMatch = false;
    const sections = moreSites.map(([group, names]) => {
      const hits = names.filter((n) => !q || n.toLowerCase().includes(q));
      if (hits.length === 0) return null;
      anyMatch = true;
      return el("section", {}, [el("b", { text: group }), ...hits.map((n) => el("span", { text: n }))]);
    }).filter(Boolean);

    return el("div", {}, [
      el("p", { class: "lead", text: "Open a video page, copy a link, or paste one above. RC Saver detects it automatically." }),
      el("p", { class: "sh", text: "Supported" }),
      el("div", { class: "sup" }, [
        el("div", {}, [svgEl("i-yt", "i c-yt"), "YouTube"]),
        el("div", {}, [svgEl("i-x", "i"), "X"]),
        el("div", {}, [svgEl("i-ig", "i c-ig"), "Instagram"]),
        el("div", {}, [svgEl("i-in", "i c-in"), "LinkedIn"]),
        el("div", {}, [svgEl("i-fb", "i c-fb"), "Facebook"]),
        el("div", {}, [svgEl("i-tt", "i"), "TikTok"]),
        el("div", {}, [svgEl("i-wa", "i c-wa"), "WhatsApp Web status"]),
        el("div", {}, [svgEl("i-link", "i"), "Direct video link"]),
        el("button", {
          type: "button",
          id: "moreB",
          "aria-expanded": state.moreOpen ? "true" : "false",
          onclick: () => { state.moreOpen = !state.moreOpen; render(); },
        }, [svgEl("i-globe", "i"), "1000+ sites ›"]),
      ]),
      state.moreOpen ? el("div", { id: "more" }, [
        el("input", {
          type: "search",
          placeholder: "Search sites",
          "aria-label": "Search sites",
          value: state.moreQuery,
          oninput: (e) => {
            state.moreQuery = e.target.value;
            render();
            const inp = shadow.querySelector("#more input[type=search]");
            if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
          },
        }),
        ...sections,
        !anyMatch ? el("p", { text: "Not in this short list? Paste the link above and try it." }) : null,
        el("a", { href: "https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md", target: "_blank", rel: "noopener noreferrer", text: "See the full yt-dlp site list →" }),
      ]) : null,
      el("div", { class: "or", text: "or" }),
      el("button", {
        class: "drop",
        onclick: async () => {
          const r = await helperCmd("choose_file");
          if (r.ok && r.data && r.data.file_id) {
            state.localFile = r.data;
            state.mediaType = "file";
            state.url = "";
            state.src = "file";
            state.platform = "Local file";
            state.format = "mp3";
            state.quality = "best";
            state.duration = 0;
            state.trimOpen = false;
            state.statusText = "Ready to extract audio or trim.";
            state.statusKind = "";
            render();
          } else if (r.error && r.error.code !== "CANCELLED") {
            state.statusText = r.error.message || "Could not open file picker.";
            state.statusKind = "err";
            render();
          }
        },
      }, [
        svgEl("i-up", "i"),
        el("span", {}, [
          "Choose a video file",
          el("small", { text: "Extract audio or trim a file on your computer" }),
        ]),
      ]),
    ]);
  }

  function renderPlaylistCard() {
    const entries = (state.info && state.info.entries) || [];
    const selectedCount = state.playlistSelected.filter(Boolean).length;
    const allSelected = entries.length > 0 && selectedCount === entries.length;

    const listEl = el("div", { id: "pitems", class: state.playlistView === "grid" ? "g" : "" },
      entries.map((item, i) => {
        const checked = Boolean(state.playlistSelected[i]);
        const onToggle = (e) => {
          state.playlistSelected[i] = e.target.checked;
          render();
        };
        if (state.playlistView === "grid") {
          return el("label", { class: `gi ${checked ? "s" : ""}` }, [
            el("div", { class: "thwrap" }, [
              el("input", { type: "checkbox", checked, onchange: onToggle }),
              item.thumbnail ? el("img", { src: item.thumbnail, alt: "" }) : null,
              item.duration ? el("em", { text: fmtMMSS(item.duration) }) : null,
            ]),
            el("span", { class: "gname", text: item.title }),
          ]);
        }
        return el("label", { class: "li" }, [
          el("input", { type: "checkbox", checked, onchange: onToggle }),
          item.thumbnail ? el("img", { class: "th", src: item.thumbnail, alt: "" }) : el("span", { class: "th" }),
          el("span", { class: "tname", text: item.title }),
          el("span", { style: "color:var(--tx2);font-size:11.5px", text: item.duration ? fmtMMSS(item.duration) : "" }),
        ]);
      })
    );

    const selLabel = selectedCount === 0
      ? "Select all"
      : `${selectedCount} selected`;

    return el("div", { class: "box pl-flat" }, [
      el("div", { class: "ph" }, [
        el("label", { class: "row", style: "cursor:pointer;gap:7px;white-space:nowrap", title: "Select all" }, [
          el("input", {
            type: "checkbox",
            checked: allSelected,
            "aria-label": "Select all",
            onchange: (e) => {
              state.playlistSelected = entries.map(() => e.target.checked);
              render();
            },
          }),
          el("span", { style: "color:var(--tx);font-weight:600", text: selLabel }),
        ]),
        el("div", { class: "row", style: "gap:6px" }, [
          el("select", {
            class: "pl-par-sel",
            title: "Parallel downloads",
            "aria-label": "Parallel downloads",
            onchange: (e) => {
              state.parallelCount = Math.max(1, Math.min(6, Number(e.target.value) || 4));
              savePref({ rc_parallel: state.parallelCount });
              pumpQueue();
            },
          }, [1, 2, 3, 4, 5, 6].map((n) => el("option", { value: String(n), selected: state.parallelCount === n, text: `${n}x` }))),
          el("button", { class: `ic ${state.playlistView === "list" ? "on" : ""}`, "aria-label": "List view", onclick: () => { state.playlistView = "list"; render(); } }, svgEl("i-list", "i s")),
          el("button", { class: `ic ${state.playlistView === "grid" ? "on" : ""}`, "aria-label": "Thumbnail view", onclick: () => { state.playlistView = "grid"; render(); } }, svgEl("i-grid", "i s")),
        ]),
      ]),
      listEl,
    ]);
  }

  function clampTrimLabels() {
    const sw = shadow.getElementById("sw");
    const hst = shadow.getElementById("hst");
    const het = shadow.getElementById("het");
    if (!sw || !hst || !het || !state.trimOpen) return;
    const D = state.duration > 0 ? state.duration : 60;
    const S = Math.max(0, Math.min(state.trimStart, D));
    const E = Math.max(S, Math.min(state.trimEnd || D, D));
    const w = sw.offsetWidth;
    const W = sw.parentNode ? sw.parentNode.offsetWidth : w;
    if (!w) return;
    const LW = 72;
    const P = LW / 2 + 4;
    const xs = sw.offsetLeft + (S / D) * w;
    const xe = sw.offsetLeft + (E / D) * w;
    let cs = xs;
    let ce = xe;
    if (ce - cs < LW + 4) {
      const mid = (xs + xe) / 2;
      cs = mid - (LW + 4) / 2;
      ce = mid + (LW + 4) / 2;
    }
    cs = Math.max(P, Math.min(cs, W - P));
    ce = Math.max(P, Math.min(ce, W - P));
    if (ce - cs < LW + 4) {
      if (cs <= P) ce = cs + LW + 4;
      else cs = ce - (LW + 4);
    }
    hst.style.transform = `translateX(calc(-50% + ${cs - xs}px))`;
    het.style.transform = `translateX(calc(-50% + ${ce - xe}px))`;
  }

  function activePreviewVideo() {
    const inside = shadow.getElementById("rc-preview-vid");
    if (inside) return inside;
    if (!STANDALONE && state.src === "tab") return findPageVideo();
    return null;
  }

  function updatePlaybackBarDOM() {
    const D = state.duration > 0 ? state.duration : 60;
    const pl = shadow.getElementById("rc-pl");
    const ph = shadow.getElementById("ph");
    const now = shadow.getElementById("rc-now");
    const big = shadow.getElementById("big");
    const bigUse = shadow.querySelector("#big use");
    const ppUse = shadow.querySelector("#rc-pp use");
    const p = `${Math.max(0, Math.min(100, (state.cur / D) * 100))}%`;
    if (pl) pl.style.width = p;
    if (ph) ph.style.left = p;
    if (now && state.duration > 0) now.textContent = `${fmtMMSS(state.cur)} / ${fmtMMSS(state.duration)}`;
    const iconRef = state.pagePlaying ? "#i-pause" : "#i-play";
    if (bigUse) bigUse.setAttribute("href", iconRef);
    if (ppUse) ppUse.setAttribute("href", iconRef);
    if (big) {
      big.classList.toggle("playing", Boolean(state.pagePlaying));
      big.style.opacity = "";
      big.style.pointerEvents = "auto";
    }
    const muBtn = shadow.getElementById("rc-mu");
    const muUse = shadow.querySelector("#rc-mu use");
    const volInp = shadow.getElementById("rc-vol");
    const isMuted = state.muted || state.volume === 0;
    if (muUse) muUse.setAttribute("href", isMuted ? "#i-mute" : "#i-vol");
    if (muBtn) {
      muBtn.title = isMuted ? "Unmute" : "Mute";
      muBtn.setAttribute("aria-label", isMuted ? "Unmute" : "Mute");
    }
    if (volInp && shadow.activeElement !== volInp) {
      volInp.value = String(isMuted ? 0 : Math.round(state.volume * 100));
    }
  }

  function updateTrimDOM() {
    const D = state.duration > 0 ? state.duration : 60;
    const S = Math.max(0, Math.min(state.trimStart, D));
    const E = Math.max(S, Math.min(state.trimEnd || D, D));
    const pc = (v) => `${(v / D) * 100}%`;
    const sel = shadow.getElementById("rc-sel");
    const hs = shadow.getElementById("hs");
    const he = shadow.getElementById("he");
    const hst = shadow.getElementById("hst");
    const het = shadow.getElementById("het");
    const badge = shadow.getElementById("rc-badge");
    const dl = shadow.getElementById("dl");
    if (sel) { sel.style.left = pc(S); sel.style.width = `${((E - S) / D) * 100}%`; }
    if (hs) { hs.style.left = pc(S); hs.setAttribute("aria-valuenow", String(S)); hs.setAttribute("aria-valuetext", fmtPrecise(S)); }
    if (he) { he.style.left = pc(E); he.setAttribute("aria-valuenow", String(E)); he.setAttribute("aria-valuetext", fmtPrecise(E)); }
    if (hst && shadow.activeElement !== hst) hst.value = fmtPrecise(S);
    if (het && shadow.activeElement !== het) het.value = fmtPrecise(E);
    if (badge && state.trimOpen) badge.textContent = `Clip ${fmtPrecise(E - S)}`;
    if (dl && state.trimOpen && !state.playlistOpen && state.mediaType !== "wa") {
      dl.innerHTML = "";
      dl.appendChild(svgEl("i-dl", "i s"));
      dl.appendChild(document.createTextNode(`Download clip (${fmtPrecise(E - S)})`));
    }
    clampTrimLabels();
  }

  function toggleTrimModeDOM() {
    state.trimOpen = !state.trimOpen;
    state.previewClipActive = false;
    if (state.trimOpen) {
      state.playlistOpen = false;
      if (state.trimEnd <= state.trimStart) {
        state.trimStart = 0;
        state.trimEnd = state.duration > 0 ? state.duration : 60;
      }
    }
    const tg = shadow.getElementById("rc-trim-toggle");
    if (tg) {
      tg.classList.toggle("on", state.trimOpen);
      tg.setAttribute("aria-expanded", String(state.trimOpen));
    }
    const tools = shadow.getElementById("rc-trim-tools");
    if (tools) {
      tools.classList.toggle("open", state.trimOpen);
      tools.setAttribute("aria-hidden", String(!state.trimOpen));
      tools.querySelectorAll("button").forEach((b) => { b.tabIndex = state.trimOpen ? 0 : -1; });
    }
    const plBtn = shadow.getElementById("rc-pl-btn");
    if (plBtn) plBtn.hidden = state.trimOpen;
    const sel = shadow.getElementById("rc-sel");
    const hs = shadow.getElementById("hs");
    const he = shadow.getElementById("he");
    if (sel) sel.hidden = !state.trimOpen;
    if (hs) hs.hidden = !state.trimOpen;
    if (he) he.hidden = !state.trimOpen;
    if (state.trimOpen) {
      updateTrimDOM();
    } else {
      const badge = shadow.getElementById("rc-badge");
      if (badge && badge.dataset.defaultText) badge.textContent = badge.dataset.defaultText;
      const dl = shadow.getElementById("dl");
      if (dl && dl.dataset.defaultLabel && !state.playlistOpen && state.mediaType !== "wa") {
        dl.innerHTML = "";
        dl.appendChild(svgEl("i-dl", "i s"));
        dl.appendChild(document.createTextNode(dl.dataset.defaultLabel));
      }
    }
  }

  function renderTrimControls() {
    const D = state.duration > 0 ? state.duration : 60;
    const S = Math.max(0, Math.min(state.trimStart, D));
    const E = Math.max(S, Math.min(state.trimEnd || D, D));
    const pc = (v) => `${(v / D) * 100}%`;

    const sw = el("div", { id: "sw" });
    sw.appendChild(el("div", { class: "track", style: "left:0;right:0;background:rgba(255,255,255,.32)" }));
    sw.appendChild(el("div", { id: "rc-pl", class: "track", style: `left:0;width:${pc(state.cur)};background:#fff` }));

    sw.appendChild(el("div", { id: "rc-sel", class: "track", hidden: !state.trimOpen, style: `left:${pc(S)};width:${((E - S) / D) * 100}%;background:var(--acc)` }));
    sw.appendChild(el("div", { id: "ph", style: `left:${pc(state.cur)}` }));

    sw.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || ev.target.closest('[role="slider"]')) return;
      ev.preventDefault();
      state.draggingTrim = true;
      sw.setPointerCapture(ev.pointerId);
      const seekAt = (clientX) => {
        const r = sw.getBoundingClientRect();
        if (!r.width) return;
        const sec = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * D;
        state.cur = sec;
        const pv = activePreviewVideo();
        if (pv) pv.currentTime = sec;
        updatePlaybackBarDOM();
      };
      seekAt(ev.clientX);
      const onMove = (me) => seekAt(me.clientX);
      const onUp = () => {
        state.draggingTrim = false;
        sw.removeEventListener("pointermove", onMove);
        sw.removeEventListener("pointerup", onUp);
        sw.removeEventListener("pointercancel", onUp);
      };
      sw.addEventListener("pointermove", onMove);
      sw.addEventListener("pointerup", onUp);
      sw.addEventListener("pointercancel", onUp);
    });

    {
      const makeHandle = (which, val, label) => {
        const inputId = which === "s" ? "hst" : "het";
        const handleId = which === "s" ? "hs" : "he";
        const input = el("input", {
          id: inputId,
          type: "text",
          class: "tt",
          value: fmtPrecise(val),
          "aria-label": `${label} time (type and press Enter)`,
          title: `Type ${label.toLowerCase()} time`,
          onpointerdown: (e) => e.stopPropagation(),
          onkeydown: (e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
              const parsed = parseTime(e.target.value);
              if (!isNaN(parsed)) {
                if (which === "s") state.trimStart = Math.max(0, Math.min(parsed, state.trimEnd - 0.1));
                else state.trimEnd = Math.min(D, Math.max(parsed, state.trimStart + 0.1));
              }
              updateTrimDOM();
              e.target.blur();
            } else if (e.key === "Escape") {
              e.target.value = fmtPrecise(which === "s" ? state.trimStart : state.trimEnd);
              e.target.blur();
            }
          },
          onblur: (e) => {
            const parsed = parseTime(e.target.value);
            if (!isNaN(parsed)) {
              if (which === "s") state.trimStart = Math.max(0, Math.min(parsed, state.trimEnd - 0.1));
              else state.trimEnd = Math.min(D, Math.max(parsed, state.trimStart + 0.1));
              updateTrimDOM();
            } else {
              e.target.value = fmtPrecise(which === "s" ? state.trimStart : state.trimEnd);
            }
          },
        });
        const h = el("div", {
          id: handleId,
          role: "slider",
          tabindex: "0",
          hidden: !state.trimOpen,
          "aria-label": label,
          "aria-valuemin": "0",
          "aria-valuemax": String(D),
          "aria-valuenow": String(val),
          "aria-valuetext": fmtPrecise(val),
          style: `left:${pc(val)}`,
          onkeydown: (e) => {
            const step = e.shiftKey ? 1 : 0.1;
            if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
              e.preventDefault();
              if (which === "s") state.trimStart = Math.max(0, state.trimStart - step);
              else state.trimEnd = Math.max(state.trimStart + 0.1, state.trimEnd - step);
              updateTrimDOM();
            } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
              e.preventDefault();
              if (which === "s") state.trimStart = Math.min(state.trimEnd - 0.1, state.trimStart + step);
              else state.trimEnd = Math.min(D, state.trimEnd + step);
              updateTrimDOM();
            }
          },
        }, [el("b"), input]);

        h.addEventListener("pointerdown", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          state.draggingTrim = true;
          h.setPointerCapture(ev.pointerId);
          const onMove = (me) => {
            const r = sw.getBoundingClientRect();
            const sec = Math.max(0, Math.min(1, (me.clientX - r.left) / r.width)) * D;
            if (which === "s") {
              state.trimStart = Math.max(0, Math.min(Math.round(sec * 100) / 100, state.trimEnd - 0.1));
            } else {
              state.trimEnd = Math.min(D, Math.max(Math.round(sec * 100) / 100, state.trimStart + 0.1));
            }
            updateTrimDOM();
          };
          const onUp = () => {
            state.draggingTrim = false;
            h.removeEventListener("pointermove", onMove);
            h.removeEventListener("pointerup", onUp);
          };
          h.addEventListener("pointermove", onMove);
          h.addEventListener("pointerup", onUp);
        });
        return h;
      };

      sw.appendChild(makeHandle("s", S, "Trim start"));
      sw.appendChild(makeHandle("e", E, "Trim end"));
    }

    return sw;
  }

  let ytMetaTimers = [];
  function scheduleYouTubeMetaRefresh(targetUrl) {
    ytMetaTimers.forEach((t) => clearTimeout(t));
    ytMetaTimers = [];
    if (STANDALONE || state.platform !== "YouTube" || state.src !== "tab") return;
    const syncOnce = () => {
      if (state.url !== targetUrl || !state.open || state.view !== "main") return;
      const live = readYouTubeLiveMeta();
      const chSpan = shadow.querySelector(".box .ttl .rc-ch-row > span");
      const chNeedsFill = Boolean(chSpan && (!chSpan.textContent || chSpan.textContent === "Loading..."));
      const chChanged = Boolean(live.channel && (live.channel !== state.ytLastLiveChannel || chNeedsFill));
      const tChanged = Boolean(live.title && live.title !== state.ytLastLiveTitle);
      if (!chChanged && !tChanged) return;
      if (live.title) state.ytLastLiveTitle = live.title;
      if (live.channel) state.ytLastLiveChannel = live.channel;
      const ttlB = shadow.querySelector(".box .ttl > b");
      const infoTitle = (state.info && state.info.title && !/^youtube$/i.test(state.info.title.trim())) ? state.info.title : "";
      const preferLive = Boolean(live.title && (state.isRadioMix || !infoTitle || /^Mix\s*-\s*/i.test(infoTitle)));
      const bestTitle = preferLive ? live.title : (infoTitle || live.title);
      if (ttlB && bestTitle) {
        ttlB.textContent = bestTitle;
        ttlB.title = bestTitle;
      }
      const deskTitle = shadow.getElementById("rc-desk-title");
      if (deskTitle && bestTitle && shadow.activeElement !== deskTitle) {
        deskTitle.value = bestTitle;
      }
      if (chSpan && live.channel) {
        chSpan.textContent = live.channel;
      }
      const avImg = shadow.querySelector(".box .ttl .rc-ch-av");
      const ytOwnerImg = document.querySelector("#owner ytd-video-owner-renderer img#img, ytd-video-owner-renderer #avatar img");
      if (avImg && ytOwnerImg && ytOwnerImg.src && /^https?:\/\//i.test(ytOwnerImg.src)) {
        avImg.src = ytOwnerImg.src;
      }
    };
    [80, 250, 700, 1400, 2500, 4000].forEach((ms) => {
      ytMetaTimers.push(setTimeout(syncOnce, ms));
    });
  }

  function readYouTubeLiveMeta(rawBypass = false) {
    if (STANDALONE || state.platform !== "YouTube" || state.src !== "tab") return { title: "", channel: "" };
    const isYtMusic = /music\.youtube\.com$/i.test(location.hostname);
    if (isYtMusic) {
      if (isPageAdPlaying()) return { title: "", channel: "" };
      const bEl = document.querySelector("ytmusic-player-bar .byline.ytmusic-player-bar, ytmusic-player-bar span.subtitle");
      const rawByline = (bEl && bEl.textContent ? bEl.textContent : "").trim();
      if (/^sponsored\b/i.test(rawByline)) return { title: "", channel: "" };
      const tEl = document.querySelector("ytmusic-player-bar .title.ytmusic-player-bar, ytmusic-player-bar yt-formatted-string.title");
      const rawDom = (tEl && tEl.textContent ? tEl.textContent : "").trim();
      const rawTab = (document.title || "").replace(/^\(\d+\)\s*/, "").replace(/\s*-\s*YouTube Music$/i, "").trim();
      const title = /^youtube(\s+music)?$/i.test(rawDom) ? (/^youtube(\s+music)?$/i.test(rawTab) ? "" : rawTab) : (rawDom || (/^youtube(\s+music)?$/i.test(rawTab) ? "" : rawTab));
      const channel = rawByline ? rawByline.split("•")[0].trim() : "";
      return { title, channel };
    }
    const flexy = document.querySelector("ytd-watch-flexy");
    const flexyVid = flexy ? (flexy.getAttribute("video-id") || "") : "";
    const curVid = state.ytVideoId || extractYouTubeId(state.url);
    if (!rawBypass && flexyVid && curVid && flexyVid !== curVid) {
      return { title: "", channel: "" };
    }
    const pickText = (sel) => {
      const nodes = document.querySelectorAll(sel);
      for (const n of nodes) {
        const t = (n && n.textContent ? n.textContent : "").replace(/\s+/g, " ").trim();
        if (t) return t;
      }
      return "";
    };
    const rawDom = pickText("ytd-watch-metadata #title h1 yt-formatted-string, h1.ytd-watch-metadata yt-formatted-string, #title h1");
    const domTitle = /^youtube$/i.test(rawDom) ? "" : rawDom;
    const rawTab = (document.title || "").replace(/^\(\d+\)\s*/, "").replace(/\s*-\s*YouTube$/i, "").trim();
    const tabTitle = /^youtube$/i.test(rawTab) ? "" : rawTab;
    let title = domTitle || tabTitle;
    let channel = pickText("#owner ytd-video-owner-renderer #channel-name a, #owner ytd-video-owner-renderer #attributed-channel-name a, #owner ytd-video-owner-renderer #attributed-channel-name, #owner ytd-channel-name #text a, ytd-video-owner-renderer #channel-name yt-formatted-string, #upload-info #channel-name a, #upload-info ytd-channel-name #text");
    if (!rawBypass && state.prevYtTitle && title === state.prevYtTitle) {
      title = "";
    }
    return { title, channel };
  }

  function renderSingleCard() {
    const kind = kindOfFormat(state.format);
    const hasList = state.mediaType === "list" && state.info && Array.isArray(state.info.entries) && state.info.entries.length > 0;
    const isDirectVideo = state.mediaType === "video" && state.platform === "Direct video link" && /\.(mp4|webm|mov)(\?|$)/i.test(state.url);
    const ytId = state.platform === "YouTube" ? extractYouTubeId(state.url) : "";
    const ytLive = readYouTubeLiveMeta();
    const infoTitle = (state.info && state.info.title && !/^youtube$/i.test(state.info.title.trim())) ? state.info.title : "";
    const preferLiveTitle = Boolean(ytLive.title && (state.isRadioMix || !infoTitle || /^Mix\s*-\s*/i.test(infoTitle)));
    const title = state.localFile
      ? state.localFile.name
      : (preferLiveTitle ? ytLive.title : (infoTitle || ytLive.title))
        || (state.mediaType === "wa" ? "Status video" : (state.statusText === "Reading video details..." ? "Loading video..." : ""));
    const subtitle = state.localFile
      ? "Local file"
      : (state.info && state.info.uploader && !state.isRadioMix ? state.info.uploader : "")
        || ytLive.channel
        || (state.info && state.info.uploader)
        || (state.platform === "YouTube" ? "" : state.platform);
    const badgeText = state.trimOpen && state.trimEnd > state.trimStart
      ? `Clip ${fmtPrecise(state.trimEnd - state.trimStart)}`
      : `Full ${kind}`;

    const pageVideo = (!STANDALONE && state.src === "tab") ? findPageVideo() : null;
    const isPastedYouTube = state.platform === "YouTube" && !pageVideo && !isDirectVideo && state.mediaType !== "file" && state.mediaType !== "wa";
    const hasNativeStream = !isPastedYouTube && Boolean(state.previewStreamUrl && state.previewStreamFor === state.url);
    const canPreviewNative = Boolean(pageVideo || hasNativeStream || (!isPastedYouTube && (state.mediaType === "video" || state.mediaType === "list")));

    const attachPreviewListeners = (v) => {
      v.addEventListener("timeupdate", () => {
        if (state.draggingTrim) return;
        state.cur = v.currentTime || 0;
        if (!state.duration && isFinite(v.duration) && v.duration > 0) {
          state.duration = v.duration;
          if (!state.trimOpen) state.trimEnd = state.duration;
        }
        if (state.previewClipActive && state.trimOpen && state.trimEnd > state.trimStart && state.cur >= state.trimEnd) {
          v.pause();
          state.previewClipActive = false;
        }
        updatePlaybackBarDOM();
      });
      v.addEventListener("playing", () => {
        state.pagePlaying = true;
        updatePlaybackBarDOM();
        // Pasted link: pause the page video ONLY after panel preview actually starts playing.
        if (!STANDALONE && state.src !== "tab") {
          const tabVid = findPageVideo();
          if (tabVid && !tabVid.paused) {
            try { tabVid.pause(); } catch {}
          }
        }
      });
      v.addEventListener("play", () => { state.pagePlaying = true; updatePlaybackBarDOM(); });
      v.addEventListener("pause", () => { state.pagePlaying = false; updatePlaybackBarDOM(); });
      v.addEventListener("ended", () => { state.pagePlaying = false; state.previewClipActive = false; updatePlaybackBarDOM(); });
      v.addEventListener("volumechange", () => {
        state.muted = Boolean(v.muted);
        if (isFinite(v.volume)) state.volume = v.volume;
        updatePlaybackBarDOM();
      });
      v.addEventListener("error", () => {
        const mediaErr = v.error;
        const code = mediaErr ? mediaErr.code : 0;
        const msg = (mediaErr && mediaErr.message) ? mediaErr.message : "";
        const codeLabel = {
          1: "aborted",
          2: "network error",
          3: "decode error",
          4: "format not supported",
        }[code] || "unknown error";
        const meta = state.previewStreamMeta || {};
        console.warn("[RC Saver] preview_stream error", { code, label: codeLabel, message: msg, format_id: meta.format_id || "", ext: meta.ext || "", protocol: meta.protocol || "" });
        state.previewStreamUrl = "";
        state.previewStreamFor = "";
        state.previewStreamMeta = null;
        state.pagePlaying = false;
        const fmtNote = meta.ext ? ` [${meta.format_id || "?"} ${meta.ext}]` : "";
        const isYTBlock = state.platform === "YouTube" && code === 4;
        state.statusText = isYTBlock
          ? `YouTube blocked direct preview (403 / error 4${fmtNote}) — Download and Trim still work.`
          : `Preview stream could not play (error ${code}: ${codeLabel}${fmtNote}) — Download and Trim still work.`;
        state.statusKind = "";
        render();
      });
    };

    const startNativeStream = async (previewOnlyClip = false) => {
      if (state.previewLoading) return;
      state.previewLoading = true;
      state.statusText = "Loading preview stream...";
      state.statusKind = "";
      renderStatusOnly();
      const reqUrl = state.url;
      const res = await helperCmd("preview_stream", { url: reqUrl }, { withCookies: state.useCookies });
      state.previewLoading = false;
      if (state.url !== reqUrl) return;
      if (res.ok && res.data && res.data.stream_url) {
        state.previewStreamUrl = res.data.stream_url;
        state.previewStreamFor = reqUrl;
        state.previewStreamMeta = {
          format_id: res.data.format_id || "",
          ext: res.data.ext || "",
          protocol: res.data.protocol || "",
        };
        state.previewClipActive = previewOnlyClip;
        state.statusText = "Ready";
        render();
        requestAnimationFrame(() => {
          const pv = shadow.getElementById("rc-preview-vid");
          if (pv) {
            if (previewOnlyClip && state.trimOpen && state.trimEnd > state.trimStart) {
              pv.currentTime = state.trimStart;
            } else if (state.cur > 0) {
              pv.currentTime = state.cur;
            }
            pv.play().catch(() => {});
          }
        });
      } else {
        state.statusText = (res.error && res.error.message) || "In-panel preview unavailable — Download still works.";
        state.statusKind = "";
        renderStatusOnly();
      }
    };

    const playOrPreview = (previewOnlyClip = false) => {
      if (isPastedYouTube) {
        if (state.url && /^https?:\/\//i.test(state.url)) {
          bgSend({ type: "RC_REOPEN_NEXT_LOAD" }).finally(() => { location.href = state.url; });
        }
        return;
      }
      const pv = activePreviewVideo();
      if (pv) {
        if (previewOnlyClip && state.trimOpen && state.trimEnd > state.trimStart) {
          pv.currentTime = state.trimStart;
          state.previewClipActive = true;
          pv.play().catch(() => {});
          state.pagePlaying = true;
        } else {
          state.previewClipActive = false;
          if (pv.paused) {
            pv.play().catch(() => {});
            state.pagePlaying = true;
          } else {
            pv.pause();
            state.pagePlaying = false;
          }
        }
        updatePlaybackBarDOM();
        return;
      }
      if (state.mediaType === "video" || state.mediaType === "list") {
        startNativeStream(previewOnlyClip);
      }
    };

    const vidChildren = [];
    let mirrorCanvas = null;
    if (isDirectVideo || hasNativeStream) {
      const src = isDirectVideo ? state.url : state.previewStreamUrl;
      const vidEl = el("video", {
        id: "rc-preview-vid",
        class: "preview",
        src,
        poster: (state.info && state.info.thumbnail) || undefined,
        referrerpolicy: "no-referrer",
        playsinline: true,
        preload: "metadata",
        onclick: () => playOrPreview(false),
      });
      vidEl.volume = state.volume;
      vidEl.muted = state.muted;
      attachPreviewListeners(vidEl);
      vidChildren.push(vidEl);
    } else {
      if (state.info && state.info.thumbnail) {
        vidChildren.push(el("img", { class: "thumb", src: state.info.thumbnail, alt: "" }));
      }
      if (pageVideo) {
        mirrorCanvas = el("canvas", { id: "rc-mirror", class: "mirror", "aria-hidden": "true" });
        vidChildren.push(mirrorCanvas);
        requestAnimationFrame(() => {
          startMirrorLoop(pageVideo, mirrorCanvas);
          syncAdStateDOM();
        });
      }
    }

    const defaultBadgeText = state.mediaType === "wa"
      ? "Status"
      : state.duration > 0
        ? fmtMMSS(state.duration)
        : (state.mediaType === "file" ? "Local" : state.quality);
    vidChildren.push(el("span", { class: "tag", style: "left:10px;top:10px", text: state.mediaType === "file" ? "Local file" : state.platform }));
    vidChildren.push(el("span", { id: "rc-badge", class: "tag", "data-default-text": defaultBadgeText, style: "right:10px;top:10px;background:var(--acc)", text: badgeText }));
    if (isPastedYouTube) {
      vidChildren.push(el("button", {
        class: "open-yt-btn",
        title: "Open this video on YouTube in this tab",
        "aria-label": "Open on YouTube",
        onclick: () => {
          if (state.url && /^https?:\/\//i.test(state.url)) {
            bgSend({ type: "RC_REOPEN_NEXT_LOAD" }).finally(() => { location.href = state.url; });
          }
        },
      }, [svgEl("i-globe", "i s"), "Open on YouTube"]));
    } else {
      vidChildren.push(el("button", {
        id: "big",
        "aria-label": state.pagePlaying ? "Pause video" : "Play video",
        title: pageVideo ? "Play / pause live tab video" : "Play preview inside RC Saver",
        style: hasNativeStream && state.pagePlaying ? "opacity:0;pointer-events:none" : undefined,
        onclick: () => playOrPreview(false),
      }, svgEl(state.pagePlaying ? "i-pause" : "i-play", "i")));
    }

    const ctl = el("div", { class: "ctl" }, [
      state.duration > 0 ? renderTrimControls() : null,
      el("div", { class: "row", style: "margin-top:2px;gap:4px" }, [
        el("button", {
          id: "rc-pp",
          class: "ic",
          "aria-label": "Play or pause",
          onclick: () => playOrPreview(false),
        }, svgEl(state.pagePlaying ? "i-pause" : "i-play", "i s")),
        el("span", { id: "rc-now", text: state.duration > 0 ? `${fmtMMSS(state.cur)} / ${fmtMMSS(state.duration)}` : (state.mediaType === "wa" ? (state.waBlob ? "Status detected" : "Play status on page") : "Ready") }),
        el("span", { class: "vol-wrap" }, [
          el("button", {
            id: "rc-mu",
            class: "ic",
            "aria-label": state.muted || state.volume === 0 ? "Unmute" : "Mute",
            title: state.muted || state.volume === 0 ? "Unmute" : "Mute",
            onclick: () => {
              const pv = activePreviewVideo();
              if (state.muted || state.volume === 0) {
                state.muted = false;
                if (state.volume === 0) state.volume = 0.6;
              } else {
                state.muted = true;
              }
              if (pv) { pv.muted = state.muted; pv.volume = state.volume; }
              updatePlaybackBarDOM();
            },
          }, svgEl(state.muted || state.volume === 0 ? "i-mute" : "i-vol", "i s")),
          el("input", {
            id: "rc-vol",
            type: "range",
            class: "pvol",
            min: "0",
            max: "100",
            value: String(state.muted ? 0 : Math.round(state.volume * 100)),
            "aria-label": "Volume",
            oninput: (e) => {
              const val = Math.max(0, Math.min(1, Number(e.target.value) / 100));
              state.volume = val;
              state.muted = val === 0;
              const pv = activePreviewVideo();
              if (pv) { pv.volume = state.volume; pv.muted = state.muted; }
              updatePlaybackBarDOM();
            },
          }),
        ]),
        el("span", { style: "flex:1" }),
        el("div", { class: "trim-capsule" }, [
          el("div", {
            id: "rc-trim-tools",
            class: `trim-tools${state.trimOpen ? " open" : ""}`,
            "aria-hidden": String(!state.trimOpen),
          }, [
            el("button", {
              class: "ic",
              tabindex: state.trimOpen ? "0" : "-1",
              title: "Set start",
              "aria-label": "Set start",
              onclick: () => {
                const pv = activePreviewVideo();
                const cur = pv ? pv.currentTime : state.cur;
                if (pv && !state.duration && isFinite(pv.duration)) state.duration = pv.duration;
                const maxEnd = state.trimEnd || (pv && isFinite(pv.duration) ? pv.duration : state.duration || 60);
                state.trimStart = Math.max(0, Math.min(cur, maxEnd - 0.1));
                updateTrimDOM();
              },
            }, svgEl("i-mark-in", "i s")),
            el("button", {
              class: "ic",
              tabindex: state.trimOpen ? "0" : "-1",
              title: "Preview clip",
              "aria-label": "Preview clip",
              onclick: () => playOrPreview(true),
            }, svgEl("i-play", "i s")),
            el("button", {
              class: "ic",
              tabindex: state.trimOpen ? "0" : "-1",
              title: "Set end",
              "aria-label": "Set end",
              onclick: () => {
                const pv = activePreviewVideo();
                const cur = pv ? pv.currentTime : state.cur;
                if (pv && !state.duration && isFinite(pv.duration)) state.duration = pv.duration;
                state.trimEnd = Math.max(state.trimStart + 0.1, cur);
                updateTrimDOM();
              },
            }, svgEl("i-mark-out", "i s")),
          ]),
          el("button", {
            id: "rc-trim-toggle",
            class: `ic ${state.trimOpen ? "on" : ""}`,
            "aria-label": "Trim clip",
            title: "Trim clip (turn off = full video)",
            "aria-expanded": state.trimOpen ? "true" : "false",
            onclick: toggleTrimModeDOM,
          }, svgEl("i-cut", "i s")),
        ]),
      ]),
    ]);
    vidChildren.push(ctl);

    const isYtMusicAd = /music\.youtube\.com$/i.test(location.hostname) && isPageAdPlaying();
    const ytOwnerImg = (state.platform === "YouTube" && !STANDALONE && !isYtMusicAd)
      ? document.querySelector("#owner ytd-video-owner-renderer img#img, ytd-video-owner-renderer #avatar img, ytmusic-player-bar .thumbnail-image-wrapper img, ytmusic-player-bar img.image")
      : null;
    const ytAvatarSrc = (ytOwnerImg && ytOwnerImg.src && /^https?:\/\//i.test(ytOwnerImg.src)) ? ytOwnerImg.src : "";
    const chRow = state.platform === "YouTube"
      ? el("span", { class: "rc-ch-row" }, [
          ytAvatarSrc
            ? el("img", { src: ytAvatarSrc, alt: subtitle, class: "rc-ch-av", referrerpolicy: "no-referrer" })
            : svgEl("i-yt", "i s c-yt"),
          el("span", { text: subtitle || (state.statusText === "Reading video details..." ? "Loading..." : "") }),
        ])
      : el("span", { text: subtitle });
    return el("div", { class: "box" }, [
      el("div", { class: "vid" }, vidChildren),
      el("div", { class: "ttl" }, [
        el("b", { text: title, title }),
        chRow,
      ]),
    ]);
  }

  function fmtCompactSize(bytes) {
    const b = Number(bytes) || 0;
    if (b <= 0) return "";
    if (b < 1e6) return `${Math.round(b / 1e3)} KB`;
    if (b < 1e9) return `${Math.round(b / 1e6)} MB`;
    return `${(b / 1e9).toFixed(1)} GB`;
  }

  function buildQualityList(kind) {
    const isListMode = Boolean(state.playlistOpen);
    if (isListMode) return QUALITY_OPTIONS[kind];
    if (state.infoLoading && !state.info) {
      return [{ value: "best", label: "Loading qualities..." }];
    }
    if (kind === "video" && state.info && Array.isArray(state.info.qualities) && state.info.qualities.length > 0) {
      return state.info.qualities.map((o, idx) => {
        const isBest = idx === 0;
        const szStr = fmtCompactSize(o.size_bytes);
        const mTag = o.mode === "convert" ? "↻" : "";
        return { value: isBest ? "best" : o.key, label: [o.label, szStr, mTag].filter(Boolean).join(" · ") };
      });
    }
    if (kind === "audio" && state.info) {
      const maxAbr = Number(state.info.max_audio_kbps) || 0;
      const maxSz = fmtCompactSize(state.info.max_audio_size);
      if (maxAbr > 0) {
        const autoLbl = ["Auto (Max)", `${maxAbr} kbps`, maxSz].filter(Boolean).join(" · ");
        const lower = [320, 256, 192, 128, 96, 64]
          .filter((k) => k <= maxAbr)
          .map((k) => ({ value: String(k), label: `${k} kbps` }));
        return [{ value: "best", label: autoLbl }, ...lower];
      }
      return QUALITY_OPTIONS.audio;
    }
    return QUALITY_OPTIONS[kind];
  }

  function updateQualitySelectDOM() {
    const sel = shadow.getElementById("rc-q");
    if (!sel) return;
    const kind = kindOfFormat(state.format);
    const list = buildQualityList(kind);
    if (!list.some((o) => o.value === state.quality)) state.quality = "best";
    sel.innerHTML = "";
    list.forEach((o) => {
      sel.appendChild(el("option", { value: o.value, selected: state.quality === o.value, text: o.label }));
    });
    sel.value = state.quality;
  }

  function sameMediaUrl(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    const ya = extractYouTubeId(a);
    const yb = extractYouTubeId(b);
    if (ya && yb) return ya === yb;
    return String(a).replace(/#.*$/, "").replace(/\/+$/, "") === String(b).replace(/#.*$/, "").replace(/\/+$/, "");
  }

  let dupExpandTimer = null;
  function swapDupRowInPlace(dup) {
    const row = shadow.querySelector(".dl-row");
    if (!row) return;
    row.textContent = "";
    row.appendChild(buildDupActionNode(dup));
  }
  function collapseDupActions(inPlaceDup = null) {
    if (dupExpandTimer) { clearTimeout(dupExpandTimer); dupExpandTimer = null; }
    if (state.dupExpanded) {
      state.dupExpanded = false;
      if (inPlaceDup) swapDupRowInPlace(inPlaceDup);
    }
  }
  function expandDupActions(dup) {
    if (dupExpandTimer) clearTimeout(dupExpandTimer);
    state.dupExpanded = true;
    swapDupRowInPlace(dup);
    dupExpandTimer = setTimeout(() => {
      dupExpandTimer = null;
      if (state.dupExpanded) {
        state.dupExpanded = false;
        const curDup = findAlreadyDownloaded();
        if (curDup) swapDupRowInPlace(curDup);
      }
    }, 6000);
  }
  function buildDupActionNode(dup) {
    if (state.dupExpanded) {
      return el("div", { class: "dup-split-row" }, [
        el("button", {
          class: "dup-btn play",
          title: "Play saved file",
          onclick: async () => {
            collapseDupActions(dup);
            if (dup.folder_id && dup.file) {
              const r = await helperCmd("open_file", { folder_id: dup.folder_id, file: dup.file });
              if (!r.ok) showToast("File not found in folder", "err");
            }
          },
        }, [svgEl("i-play", "i s"), "Play"]),
        el("button", {
          class: "dup-btn",
          title: "Replace saved file by downloading again",
          onclick: () => {
            collapseDupActions(null);
            startDownload({ forceOverwrite: true });
          },
        }, [svgEl("i-ref", "i s"), "Download again"]),
      ]);
    }
    return el("button", {
      id: "dl",
      class: "already-dl",
      title: "Already saved — click to play or download again",
      onclick: () => expandDupActions(dup),
    }, [svgEl("i-chk", "i s"), "Already downloaded"]);
  }

  function refreshHomeActionArea() {
    collapseDupActions(null);
    const dlRow = shadow.querySelector(".dl-row");
    const foot = shadow.querySelector(".home-dl-foot");
    if (!dlRow || !foot) { render(); return; }
    const dup = findAlreadyDownloaded();
    const otherDup = !dup ? findOtherQualityDownloaded() : null;
    const isCurActive = Boolean(state.url && state.jobs.some((j) => (j.status === "running" || j.status === "queued") && sameMediaUrl(j.url, state.url)));
    const isOtherActive = Boolean(state.downloading && !state.playlistOpen && state.mediaType !== "wa" && state.jobs.some((j) => (j.status === "running" || j.status === "queued") && !sameMediaUrl(j.url, state.url)));
    dlRow.textContent = "";
    if (dup && !isCurActive && !state.playlistOpen) {
      dlRow.appendChild(buildDupActionNode(dup));
    } else {
      const kind = kindOfFormat(state.format);
      const selCount = state.playlistSelected.filter(Boolean).length;
      const dlLabel = state.playlistOpen
        ? `Download ${selCount} ${selCount === 1 ? "video" : "videos"}`
        : state.mediaType === "wa"
          ? "Save status"
          : state.trimOpen && state.trimEnd > state.trimStart
            ? `Download clip (${fmtPrecise(state.trimEnd - state.trimStart)})`
            : state.mediaType === "file" && kind === "audio"
              ? "Extract audio"
              : "Download";
      dlRow.appendChild(el("button", {
        id: "dl",
        class: "pri",
        disabled: isCurActive && !state.playlistOpen,
        "data-default-label": state.mediaType === "file" && kind === "audio" ? "Extract audio" : "Download",
        onclick: startDownload,
      }, [svgEl("i-dl", "i s"), isCurActive && !state.playlistOpen ? "Downloading…" : (isOtherActive ? "Add to queue" : dlLabel)]));
    }
    const qcHome = queueCounts();
    const hasLiveQ = qcHome.active > 0;
    if (!hasLiveQ) {
      const dupLbl = dup
        ? (dup.file || [dup.resolution || dup.quality || "", String(dup.format || "").toUpperCase(), dup.folder_label || getDefaultFolderLabel()].filter(Boolean).join(" · "))
        : "";
      const otherLbl = otherDup
        ? [otherDup.resolution || otherDup.quality || "", String(otherDup.format || "").toUpperCase()].filter(Boolean).join(" · ")
        : "";
      const statusMsg = dup && !state.playlistOpen
        ? (dup.file ? dup.file : `✓ Saved in ${dupLbl}`)
        : (otherDup && !state.playlistOpen && state.statusKind !== "err"
            ? `Already saved in ${otherLbl}`
            : state.statusText);
      const stEl = foot.querySelector("#st");
      if (stEl) {
        stEl.className = dup && !state.playlistOpen ? "ok" : state.statusKind;
        stEl.textContent = statusMsg;
        stEl.title = state.statusKind === "err" && state.statusErrRaw ? state.statusErrRaw : "";
      }
      const stRow = foot.querySelector(".st-row");
      if (stRow) {
        const oldBtn = stRow.querySelector("button");
        if (oldBtn) oldBtn.remove();
        const target = dup && !state.playlistOpen
          ? { folder_id: dup.folder_id, file: dup.file || "" }
          : (otherDup && !state.playlistOpen
              ? { folder_id: otherDup.folder_id, file: otherDup.file || "" }
              : (!dup && state.statusKind === "ok" && state.lastSavedFolderId
                  ? { folder_id: state.lastSavedFolderId, file: state.lastSavedFile || "" }
                  : null));
        if (target && target.folder_id) {
          stRow.appendChild(el("button", {
            class: "ic home-q-btn",
            title: "Show saved file in folder",
            "aria-label": "Show saved file in folder",
            onclick: () => helperCmd("show_file", target),
          }, svgEl("i-folder", "i s")));
        }
      }
      const progRow = foot.querySelector(".home-prog-row");
      if (progRow && (dup || otherDup)) progRow.remove();
    }
  }

  function findAlreadyDownloaded() {
    if (state.playlistOpen || state.localFile || state.mediaType === "wa" || !state.url) return null;
    const fmt = String(state.format || "").toUpperCase();
    const normQ = (v) => String(v || "best").toLowerCase().trim().replace(/^auto\b.*$/i, "best").replace(/^fhd\s*\(?(\d+p)\)?/i, "$1").replace(/^hd\s*\(?(\d+p)\)?/i, "$1").replace(/^2k\s*\(?(\d+p)\)?/i, "$1").replace(/^4k\s*\(?(\d+p)\)?/i, "$1");
    const q = normQ(state.quality);
    return state.history.find((h) => {
      if (!h || h.status !== "done" || state.missingIds.has(h.id)) return false;
      if (!sameMediaUrl(h.url, state.url)) return false;
      if (String(h.format || "").toUpperCase() !== fmt) return false;
      const hq = normQ(h.quality);
      const hRes = h.resolution ? normQ(h.resolution) : "";
      if (hq === q) return true;
      if (hRes && hRes === q) return true;
      return false;
    }) || null;
  }

  function findOtherQualityDownloaded() {
    if (state.playlistOpen || state.localFile || state.mediaType === "wa" || !state.url) return null;
    return state.history.find((h) => {
      if (!h || h.status !== "done" || state.missingIds.has(h.id)) return false;
      return sameMediaUrl(h.url, state.url);
    }) || null;
  }

  function renderMain() {
    const showEmpty = state.mediaType === "empty" || state.mediaType === "bad";
    const kind = kindOfFormat(state.format);
    const showCookies = LOGIN_SITES.has(state.platform) && state.mediaType !== "file" && state.mediaType !== "wa";
    const selCount = state.playlistSelected.filter(Boolean).length;

    const dlLabel = state.playlistOpen
      ? `Download ${selCount} ${selCount === 1 ? "video" : "videos"}`
      : state.mediaType === "wa"
        ? "Save status"
        : state.trimOpen && state.trimEnd > state.trimStart
          ? `Download clip (${fmtPrecise(state.trimEnd - state.trimStart)})`
          : state.mediaType === "file" && kind === "audio"
            ? "Extract audio"
            : "Download";

    const hasListEntries = state.mediaType === "list" && state.info && Array.isArray(state.info.entries) && state.info.entries.length > 0;
    const urlRow = el("div", { class: "row" }, [
      el("label", { for: "rc-url", class: "sr", text: "Video or playlist link" }),
      el("input", {
        id: "rc-url",
        type: "text",
        style: "flex:1;min-width:0",
        placeholder: "Paste a video or playlist link",
        value: state.url,
        oninput: (e) => applyUrl(e.target.value, "paste", true),
      }),
      hasListEntries ? el("button", {
        id: "rc-pl-url-btn",
        class: `pl-url-btn${state.playlistOpen ? " on" : ""}`,
        title: state.playlistOpen ? "Back to player" : `Open playlist (${state.info.entries.length} videos)`,
        "aria-label": `Playlist (${state.info.entries.length} videos)`,
        onclick: () => { state.playlistOpen = !state.playlistOpen; render(); },
      }, [svgEl("i-pl", "i s"), String(state.info.entries.length)]) : null,
      el("button", {
        class: "ic",
        style: "height:36px;width:36px;background:var(--neu)",
        title: "Paste link",
        "aria-label": "Paste link",
        onclick: async () => {
          try {
            const t = await navigator.clipboard.readText();
            applyUrl(t, "paste");
          } catch {
            state.statusText = "Clipboard access is blocked here. Press Ctrl+V in the box instead.";
            state.statusKind = "err";
            renderStatusOnly();
          }
        },
      }, svgEl("i-clip", "i s")),
      el("button", {
        class: "url-clr-btn",
        title: "Clear link",
        "aria-label": "Clear link",
        onclick: () => applyUrl("", "paste"),
      }, "Clear"),
    ]);

    let srcNote = null;
    if (state.mediaType === "bad") {
      srcNote = el("p", { class: "note", style: "color:var(--dng)" }, [svgEl("i-alert", "i s"), "That does not look like a valid link."]);
    } else if (state.mediaType === "file") {
      srcNote = el("p", { class: "note" }, [svgEl("i-up", "i s"), "Local file · Extract audio or trim clip"]);
    } else if (state.mediaType === "wa") {
      srcNote = el("p", { class: "note" }, [svgEl("i-wa", "i s c-wa"), "WhatsApp Web · Status open in the current tab"]);
    }

    const detectedChooser = (showEmpty && state.detectedItems.length > 0) ? el("div", { class: "detected-box" }, [
      el("p", { class: "sh", style: "margin-bottom:4px", text: `Detected on this page (${state.detectedItems.length})` }),
      ...state.detectedItems.map((it) => {
        const [icId, icCls] = SITE_ICONS[it.platform] || ["i-globe", ""];
        return el("div", { class: "detected-item" }, [
          svgEl(icId, `i s ${icCls}`),
          el("div", { class: "detected-meta" }, [
            el("b", { text: it.title || it.url, title: it.url }),
            el("small", {}, [
              it.playing ? el("span", { class: "live-tag", text: "Playing" }) : null,
              el("span", { text: it.platform }),
              it.duration > 0 ? el("span", { text: fmtMMSS(it.duration) }) : null,
            ]),
          ]),
          el("button", {
            class: "sm pri",
            onclick: () => {
              state.manualUrl = false;
              applyUrl(it.url, "tab");
            },
          }, "Use"),
        ]);
      }),
    ]) : null;

    const cbBanner = state.clipboardCandidate && !state.url ? el("div", { id: "cb" }, [
      el("span", {}, [
        svgEl("i-clip", "i s"),
        " Link: ",
        el("b", { id: "cbu", text: state.clipboardCandidate.replace(/^https?:\/\/(www\.)?/, "") }),
      ]),
      el("span", { class: "row" }, [
        el("button", {
          class: "sm",
          onclick: () => {
            const u = state.clipboardCandidate;
            state.clipboardCandidate = "";
            applyUrl(u, "clip");
          },
        }, "Use link"),
        el("button", {
          class: "sm ic",
          "aria-label": "Dismiss clipboard link",
          onclick: () => { state.clipboardCandidate = ""; render(); },
        }, svgEl("i-cx", "i s")),
      ]),
    ]) : null;

    // Format / Quality / Save-to selects
    const typeSelect = el("select", {
      id: "rc-type",
      onchange: (e) => {
        const nextKind = e.target.value;
        const list = FORMAT_OPTIONS[nextKind] || FORMAT_OPTIONS.video;
        state.format = list[0].value;
        const allowedQ = QUALITY_OPTIONS[nextKind] || QUALITY_OPTIONS.video;
        if (!allowedQ.some((q) => q.value === state.quality)) state.quality = "best";
        render();
      },
    }, [
      el("option", { value: "video", selected: kind === "video", text: "Video" }),
      el("option", { value: "audio", selected: kind === "audio", text: "Audio" }),
    ]);

    const fmtSelect = el("select", {
      id: "rc-f",
      onchange: (e) => {
        state.format = e.target.value;
        const allowedQ = QUALITY_OPTIONS[kindOfFormat(state.format)];
        if (!allowedQ.some((q) => q.value === state.quality)) state.quality = "best";
        refreshHomeActionArea();
      },
    }, (FORMAT_OPTIONS[kind] || FORMAT_OPTIONS.video).map((o) => el("option", { value: o.value, selected: state.format === o.value, text: o.label })));

    const dynamicQ = buildQualityList(kind);
    if (!dynamicQ.some((o) => o.value === state.quality)) state.quality = "best";
    const qSelect = el("select", {
      id: "rc-q",
      onchange: (e) => {
        state.quality = e.target.value;
        refreshHomeActionArea();
      },
    }, dynamicQ.map((o) => el("option", { value: o.value, selected: state.quality === o.value, text: o.label })));

    const dSelect = el("select", {
      id: "rc-d",
      onchange: async (e) => {
        const val = e.target.value;
        if (val === "__choose__") {
          const r = await helperCmd("choose_folder");
          if (r.ok && r.data && r.data.folder_id) {
            state.folders = r.data.folders || state.folders;
            state.defaultFolderId = r.data.folder_id;
          }
          render();
          return;
        }
        state.defaultFolderId = val;
        await helperCmd("set_settings", { default_folder_id: val });
      },
    }, [
      ...state.folders.map((f) => el("option", { value: f.id, selected: f.id === state.defaultFolderId, text: f.label })),
      el("option", { value: "__choose__", text: "Choose folder..." }),
    ]);

    return el("div", { class: "bd" }, [
      cbBanner,
      showEmpty ? urlRow : null,
      showEmpty ? srcNote : null,
      showEmpty ? detectedChooser : null,
      showEmpty ? renderSupportedSites() : el("div", { class: `rc-home-grid${state.playlistOpen ? " is-pl" : ""}` }, [
        el("div", { class: "rc-home-left" }, [
          urlRow,
          srcNote,
          detectedChooser,
          state.playlistOpen ? renderPlaylistCard() : renderSingleCard(),
        ]),
        el("div", { class: "rc-home-side" }, [
          el("p", { class: "rc-home-ttl-lbl", text: "Download settings" }),
          state.mediaType !== "wa" ? el("div", { class: "grid3" }, [
            el("div", {}, [el("label", { class: "t", for: "rc-type", text: "Type" }), typeSelect]),
            el("div", {}, [el("label", { class: "t", for: "rc-f", text: "Format" }), fmtSelect]),
            el("div", { class: "span2" }, [el("label", { class: "t", for: "rc-q", text: "Quality" }), qSelect]),
            el("div", { class: "span2" }, [el("label", { class: "t", for: "rc-d", text: "Save to" }), dSelect]),
          ]) : null,
          state.mediaType !== "wa" && state.mediaType !== "file" ? el("div", { class: "opts" }, [
            el("label", {}, [el("input", { type: "checkbox", checked: state.subtitles, onchange: (e) => { state.subtitles = e.target.checked; } }), "Subtitles"]),
            el("label", {}, [el("input", { type: "checkbox", checked: state.thumbnail, onchange: (e) => { state.thumbnail = e.target.checked; } }), "Thumbnail"]),
            showCookies ? el("label", {}, [
              el("input", {
                type: "checkbox",
                checked: state.useCookies,
                onchange: (e) => {
                  state.useCookies = e.target.checked;
                  savePref({ rc_use_cookies: state.useCookies });
                  if (state.url && state.helperStatus === "connected") scheduleFetchInfo();
                },
              }),
              "Use my browser login (for login-only posts)",
            ]) : null,
          ]) : null,
          el("div", { class: "dl-row" }, [
            (() => {
              const dup = findAlreadyDownloaded();
              const isCurActive = Boolean(state.url && state.jobs.some((j) => (j.status === "running" || j.status === "queued") && sameMediaUrl(j.url, state.url)));
              const isOtherActive = Boolean(state.downloading && !state.playlistOpen && state.mediaType !== "wa" && state.jobs.some((j) => (j.status === "running" || j.status === "queued") && !sameMediaUrl(j.url, state.url)));
              if (dup && !isCurActive && !state.playlistOpen) {
                return buildDupActionNode(dup);
              }
              return el("button", {
                id: "dl",
                class: "pri",
                disabled: isCurActive && !state.playlistOpen,
                "data-default-label": state.mediaType === "file" && kind === "audio" ? "Extract audio" : "Download",
                onclick: startDownload,
              }, [svgEl("i-dl", "i s"), isCurActive && !state.playlistOpen ? "Downloading…" : (isOtherActive ? "Add to queue" : dlLabel)]);
            })(),
          ]),
          (() => {
            const qcHome = queueCounts();
            const hasLiveQ = qcHome.active > 0;
            const liveJobs = state.jobs.filter((j) => j.status === "running" || j.status === "queued" || j.status === "paused");
            const onlyOne = liveJobs.length === 1;
            const hasRun = state.jobs.some((j) => j.status === "running" || j.status === "queued");
            const pctHome = hasLiveQ
              ? (onlyOne ? Math.round(liveJobs[0].percent || 0) : qcHome.overallPct)
              : Math.max(0, Math.min(100, Math.round(state.progressPct || 0)));
            const dup = findAlreadyDownloaded();
            const otherDup = !dup ? findOtherQualityDownloaded() : null;
            const showBar = hasLiveQ || (!dup && !otherDup && pctHome > 0 && state.statusKind !== "err");
            const liveLine = hasLiveQ
              ? (onlyOne
                  ? (() => {
                      const j = liveJobs[0];
                      const [, bTxt] = jobBadgeMeta(j);
                      const spd = j.speedBps > 0 ? humanSpeed(j.speedBps) : "";
                      const sz = jobSizeText(j);
                      return [bTxt, `${Math.round(j.percent || 0)}%`, spd, sz !== "—" ? sz : ""].filter(Boolean).join(" · ");
                    })()
                  : [
                      qcHome.running > 0 ? `${qcHome.running} active` : "",
                      qcHome.queued > 0 ? `${qcHome.queued} pending` : "",
                      qcHome.paused > 0 ? `${qcHome.paused} paused` : "",
                      qcHome.done > 0 ? `${qcHome.done} done` : "",
                      qcHome.speedBps > 0 ? humanSpeed(qcHome.speedBps) : "",
                    ].filter(Boolean).join(" · "))
              : "";
            const dupLbl = dup
              ? (dup.file || [dup.resolution || dup.quality || "", String(dup.format || "").toUpperCase(), dup.folder_label || getDefaultFolderLabel()].filter(Boolean).join(" · "))
              : "";
            const otherLbl = otherDup
              ? [otherDup.resolution || otherDup.quality || "", String(otherDup.format || "").toUpperCase()].filter(Boolean).join(" · ")
              : "";
            const statusMsg = hasLiveQ
              ? liveLine
              : (dup && !state.playlistOpen
                  ? (dup.file ? dup.file : `✓ Saved in ${dupLbl}`)
                  : (otherDup && !state.playlistOpen && state.statusKind !== "err"
                      ? `Already saved in ${otherLbl}`
                      : state.statusText));
            return el("div", { class: "home-dl-foot" }, [
              showBar ? el("div", { class: "home-prog-row" }, [
                el("div", { id: "progWrap", class: "prog", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pctHome), "aria-label": "Download progress" },
                  el("div", { id: "bar", style: `width:${pctHome}%` })
                ),
                hasLiveQ ? el("button", {
                  class: "ic home-q-btn",
                  title: hasRun ? "Pause" : "Resume",
                  "aria-label": hasRun ? "Pause" : "Resume",
                  onclick: pauseOrResumeAll,
                }, svgEl(hasRun ? "i-pause" : "i-play", "i s")) : null,
                hasLiveQ ? el("button", {
                  class: "ic home-q-btn dng",
                  title: "Cancel",
                  "aria-label": "Cancel",
                  onclick: () => {
                    if (onlyOne) {
                      cancelJob(liveJobs[0].id);
                    } else {
                      openSheet(`Cancel ${qcHome.active} downloads?`, [
                        el("p", { style: "margin:0;color:var(--tx2);font-size:13px", text: "All running and pending downloads will be stopped and cleared." }),
                      ], [
                        el("button", {
                          class: "danger",
                          onclick: async () => {
                            closeOverlays();
                            await cancelAllJobs();
                            state.jobs = [];
                            state.progressPct = 0;
                            state.statusText = "Ready";
                            state.statusKind = "";
                            showToast("Downloads cancelled", "", 2000);
                            render();
                          },
                        }, "Cancel all"),
                      ]);
                    }
                  },
                }, svgEl("i-cx", "i s")) : null,
              ]) : null,
              el("div", { class: "st-row" }, [
                el("p", {
                  id: "st",
                  class: `${hasLiveQ ? "home-st-link" : (dup && !state.playlistOpen ? "ok" : state.statusKind)}`,
                  "aria-live": "polite",
                  title: hasLiveQ ? "Click to open Downloading tab" : (state.statusKind === "err" && state.statusErrRaw ? state.statusErrRaw : ""),
                  onclick: hasLiveQ ? () => { state.view = "queue"; render(); } : undefined,
                  text: statusMsg,
                }),
                !hasLiveQ && dup && !state.playlistOpen ? el("button", {
                  class: "ic home-q-btn",
                  title: "Show saved file in folder",
                  "aria-label": "Show saved file in folder",
                  onclick: () => helperCmd("show_file", { folder_id: dup.folder_id, file: dup.file || "" }),
                }, svgEl("i-folder", "i s")) : (!hasLiveQ && otherDup && !state.playlistOpen ? el("button", {
                  class: "ic home-q-btn",
                  title: "Show saved file in folder",
                  "aria-label": "Show saved file in folder",
                  onclick: () => helperCmd("show_file", { folder_id: otherDup.folder_id, file: otherDup.file || "" }),
                }, svgEl("i-folder", "i s")) : (!hasLiveQ && !dup && state.statusKind === "ok" && state.lastSavedFolderId ? el("button", {
                  class: "ic home-q-btn",
                  title: "Show saved file in folder",
                  "aria-label": "Show saved file in folder",
                  onclick: () => helperCmd("show_file", { folder_id: state.lastSavedFolderId, file: state.lastSavedFile || "" }),
                }, svgEl("i-folder", "i s")) : null)),
              ]),
            ]);
          })(),
          state.loginRetryJobId && queueCounts().active === 0 ? el("div", { class: "rc-login-card" }, [
            el("p", { class: "rc-login-msg", text: "This video needs your browser login to download." }),
            el("div", { class: "rc-login-acts" }, [
              el("button", {
                class: "sm",
                onclick: () => {
                  state.loginRetryJobId = "";
                  state.statusText = "Ready";
                  state.statusKind = "";
                  state.statusErrRaw = "";
                  render();
                },
              }, "Dismiss"),
              el("button", {
                class: "sm pri",
                onclick: () => {
                  const jid = state.loginRetryJobId;
                  state.loginRetryJobId = "";
                  state.showUpdateFix = false;
                  state.statusErrRaw = "";
                  retryJob(jid, true);
                },
              }, "Retry with login"),
            ]),
          ]) : null,
          state.showUpdateFix && !state.loginRetryJobId && queueCounts().active === 0 ? el("div", { id: "errbox" }, [
            el("span", { text: "yt-dlp may be out of date. Updating often fixes this." }),
            el("button", {
              class: "sm pri",
              onclick: () => { state.view = "settings"; state.settingsPage = "updates"; refreshTools(true); render(); },
            }, "Try updating yt-dlp"),
          ]) : null,
        ]),
      ]),
    ]);
  }

  function getDefaultFolderLabel() {
    const f = state.folders.find((x) => x.id === state.defaultFolderId) || state.folders[0];
    return (f && f.label) || (IS_WINDOWS ? "Downloads\\" : "Downloads/");
  }

  function sayFileFooter(msg, durationMs = 0) {
    state.fileFooterMsg = msg;
    updateFileFooterDOM();
    if (durationMs > 0) {
      setTimeout(() => {
        if (state.fileFooterMsg === msg && !state.undoSnapshot) {
          state.fileFooterMsg = "";
          updateFileFooterDOM();
        }
      }, durationMs);
    }
  }

  function updateFileFooterDOM(footEl) {
    const foot = footEl || shadow.getElementById("rc-fl-foot");
    if (!foot) return;
    foot.innerHTML = "";
    const hasMsg = Boolean(state.fileFooterMsg || state.undoSnapshot);
    foot.hidden = !hasMsg;
    if (!hasMsg) return;
    const txt = state.fileFooterMsg || "";
    foot.appendChild(el("span", { class: "grow", text: txt, title: txt }));
    if (state.undoSnapshot) {
      foot.appendChild(el("button", {
        class: "sm",
        onclick: undoHistoryDrop,
      }, "Undo"));
    }
  }

  function getFilteredFileItems(onlyDone) {
    const q = state.fileQuery.trim().toLowerCase();
    const t = state.fileTypeFilter;
    const sf = state.fileStatusFilter;
    const d = state.fileDateFilter;
    const items = state.history.filter((it) => {
      if (onlyDone && it.status !== "done") return false;
      if (!onlyDone && sf) {
        if (sf === "missing") {
          if (!state.missingIds.has(it.id)) return false;
        } else if (sf === "done") {
          if (it.status !== "done" || state.missingIds.has(it.id)) return false;
        } else if (it.status !== sf) {
          return false;
        }
      }
      if (t) {
        const k = kindOfFormat(it.format || "");
        if (k !== t) return false;
      }
      if (!inDateFilter(it.timestamp || 0, d)) return false;
      if (q) {
        const hay = `${it.title || ""} ${it.file || ""} ${it.format || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const sorters = {
      new: (a, b) => (b.timestamp || 0) - (a.timestamp || 0),
      old: (a, b) => (a.timestamp || 0) - (b.timestamp || 0),
      az: (a, b) => String(a.title || a.file || "").localeCompare(String(b.title || b.file || "")),
      za: (a, b) => String(b.title || b.file || "").localeCompare(String(a.title || a.file || "")),
      big: (a, b) => (Number(b.size_bytes) || 0) - (Number(a.size_bytes) || 0),
      small: (a, b) => (Number(a.size_bytes) || 0) - (Number(b.size_bytes) || 0),
    };
    return items.slice().sort(sorters[state.fileSort] || sorters.new);
  }

  function openSheet(titleNode, bodyNodes, actionButtons) {
    closeOverlays();
    popSheet.innerHTML = "";
    const actRow = el("div", { class: "rc-sheet-acts" }, [
      el("button", { onclick: closeOverlays }, "Close"),
      ...actionButtons.filter(Boolean),
    ]);
    popSheet.appendChild(typeof titleNode === "string" ? el("b", { class: "rc-sheet-ttl", text: titleNode }) : titleNode);
    for (const n of bodyNodes) {
      if (n) popSheet.appendChild(n);
    }
    popSheet.appendChild(actRow);
    popSheet.hidden = false;
  }

  function copyLinksSheet(list) {
    const urls = list.map((it) => it.url).filter(Boolean);
    if (!urls.length) {
      sayFileFooter("No source links available for selection", 3000);
      return;
    }
    const text = urls.join("\n");
    const ta = el("textarea", { readonly: true, "aria-label": "Links" });
    ta.value = text;
    openSheet(`${urls.length} ${urls.length === 1 ? "link" : "links"}, one per line`, [ta], []);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => sayFileFooter(`${urls.length} ${urls.length === 1 ? "link" : "links"} copied`, 3000),
        () => sayFileFooter("Copy the links from the box", 3000)
      );
    }
  }

  async function dropHistoryItems(ids) {
    if (!ids.length) return;
    const prev = state.history.slice();
    const idSet = new Set(ids);
    state.history = state.history.filter((it) => !idSet.has(it.id));
    ids.forEach((id) => state.selectedIds.delete(id));
    state.undoSnapshot = prev;
    if (state.undoTimer) clearTimeout(state.undoTimer);
    state.undoTimer = setTimeout(() => {
      state.undoSnapshot = null;
      state.fileFooterMsg = "";
      updateFileFooterDOM();
    }, 6000);
    closeOverlays();
    await bgSend({ type: "RC_HISTORY_REMOVE", ids });
    sayFileFooter(`${ids.length} removed from list`);
    if (state.view === "queue") renderQueueBody();
    else renderFileListRows();
    updateQueueSummaryDOM();
  }

  async function undoHistoryDrop() {
    if (!state.undoSnapshot) return;
    if (state.undoTimer) clearTimeout(state.undoTimer);
    const restored = state.undoSnapshot;
    state.undoSnapshot = null;
    state.history = restored;
    await bgSend({ type: "RC_HISTORY_RESTORE", items: restored });
    sayFileFooter("Restored", 2500);
    if (state.view === "queue") renderQueueBody();
    else renderFileListRows();
    updateQueueSummaryDOM();
  }

  function openDeleteConfirmSheet(list) {
    const valid = list.filter((it) => it && it.id);
    if (!valid.length) return;
    const title = `Delete ${valid.length} ${valid.length === 1 ? "file" : "files"} permanently from disk?`;
    const msg = el("div", { style: "font-size:12px;color:var(--tx2)", text: "This removes the saved file(s) from your folder and cannot be undone." });
    openSheet(title, [msg], [
      el("button", {
        class: "pri dng",
        onclick: async () => {
          let deleted = 0;
          let failMsg = "";
          const removedIds = [];
          for (const it of valid) {
            if (it.file && it.folder_id) {
              const r = await helperCmd("delete_file", { folder_id: it.folder_id, file: it.file });
              if (r.ok) { deleted++; removedIds.push(it.id); }
              else failMsg = (r.error && r.error.message) || "Delete failed";
            } else {
              removedIds.push(it.id);
            }
          }
          if (removedIds.length) {
            state.history = state.history.filter((x) => !removedIds.includes(x.id));
            await bgSend({ type: "RC_HISTORY_REMOVE", ids: removedIds });
          }
          state.selectedIds.clear();
          state.undoSnapshot = null;
          closeOverlays();
          sayFileFooter(failMsg ? `Deleted ${deleted}. ${failMsg}` : `${deleted || removedIds.length} deleted`, 4000);
          renderFileListRows();
          updateQueueSummaryDOM();
        },
      }, "Delete"),
    ]);
  }

  function openRenameSheet(item) {
    const initial = item.file || item.title || "";
    const inp = el("input", { type: "text", value: initial, "aria-label": "New filename" });
    const err = el("div", { class: "rc-err", hidden: true });
    const doSave = async () => {
      const nextName = inp.value.trim();
      if (!nextName) { err.textContent = "Filename cannot be empty."; err.hidden = false; return; }
      if (item.file && item.folder_id) {
        const r = await helperCmd("rename_file", { folder_id: item.folder_id, old_name: item.file, new_name: nextName });
        if (!r.ok) {
          err.textContent = (r.error && r.error.message) || "Could not rename file.";
          err.hidden = false;
          return;
        }
        const savedName = (r.data && r.data.file) || nextName;
        item.file = savedName;
        item.title = savedName;
        await bgSend({ type: "RC_HISTORY_RENAME", id: item.id, title: savedName, file: savedName });
      } else {
        item.title = nextName;
        await bgSend({ type: "RC_HISTORY_RENAME", id: item.id, title: nextName, file: item.file });
      }
      closeOverlays();
      sayFileFooter("File renamed", 2800);
      renderFileListRows();
    };
    inp.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") doSave();
      else if (e.key === "Escape") closeOverlays();
    });
    openSheet("Rename file", [inp, err], [el("button", { class: "pri", onclick: doSave }, "Save")]);
    requestAnimationFrame(() => { inp.focus(); inp.select(); });
  }

  function openDownloadAgainSheet(item) {
    if (!item.url) {
      sayFileFooter("No source link stored for this item", 3000);
      return;
    }
    const fm = el("select", { "aria-label": "Format" });
    const ql = el("select", { "aria-label": "Quality" });
    const allFmts = [
      ...FORMAT_OPTIONS.video.map((x) => ({ ...x, kind: "video" })),
      ...FORMAT_OPTIONS.audio.map((x) => ({ ...x, kind: "audio" })),
    ];
    allFmts.forEach((o) => fm.appendChild(el("option", { value: o.value, text: `${o.label} (${o.kind})` })));
    const curFmt = String(item.format || "mp4").toLowerCase();
    fm.value = allFmts.some((x) => x.value === curFmt) ? curFmt : "mp4";
    const fillQ = () => {
      ql.innerHTML = "";
      QUALITY_OPTIONS[kindOfFormat(fm.value)].forEach((q) => ql.appendChild(el("option", { value: q.value, text: q.label })));
    };
    fm.onchange = fillQ;
    fillQ();
    openSheet("Download again", [
      el("div", { class: "rc-col" }, [el("small", { text: "Format" }), fm]),
      el("div", { class: "rc-col" }, [el("small", { text: "Quality" }), ql]),
    ], [
      el("button", {
        class: "pri",
        onclick: () => {
          const job = createJobObject({
            url: item.url,
            title: item.title || item.file || "Video",
            format: fm.value,
            quality: ql.value,
            folder_id: item.folder_id || state.defaultFolderId,
          });
          resetBatchIfIdle();
          state.jobs.unshift(job);
          state.view = "queue";
          state.queueStatusFilter = "";
          closeOverlays();
          pumpQueue();
          render();
        },
      }, "Download"),
    ]);
  }

  function openInConverter(item, opts = {}) {
    closeOverlays();
    state.selectedIds.clear();
    state.convTarget = { item, opts };
    state.view = "convert";
    render();
  }

  function openBatchConvertSheet(items) {
    const valid = (items || []).filter((it) => it && it.file && it.folder_id && !state.missingIds.has(it.id));
    if (!valid.length) {
      showToast("No local files selected for conversion", "info");
      return;
    }
    if (valid.length === 1) {
      openConvertOnlySheet(valid[0]);
      return;
    }
    let mode = "a";
    const ty = el("select", { "aria-label": "Output type" });
    const fo = el("select", { "aria-label": "Output format" });
    const qu = el("select", { "aria-label": "Output quality" });
    const modeLabels = { va: "Video", a: "Audio", v: "Video (no audio)" };
    ["a", "va", "v"].forEach((k) => ty.appendChild(el("option", { value: k, text: modeLabels[k] })));
    ty.value = mode;
    const fmtKind = () => (mode === "a" ? "audio" : "video");
    const fillQ = () => {
      qu.innerHTML = "";
      const row = CONVERT_FORMAT_MATRIX[fmtKind()].find((x) => x[0] === fo.value) || CONVERT_FORMAT_MATRIX[fmtKind()][0];
      row[2].forEach((qv) => qu.appendChild(el("option", { value: qv, text: QUALITY_LABEL[qv] || qv })));
    };
    const fillF = () => {
      fo.innerHTML = "";
      CONVERT_FORMAT_MATRIX[fmtKind()].forEach(([val, lbl]) => fo.appendChild(el("option", { value: val, text: lbl })));
      fillQ();
    };
    ty.onchange = () => { mode = ty.value; fillF(); };
    fo.onchange = fillQ;
    fillF();

    openSheet(el("b", { class: "rc-sheet-ttl" }, [svgEl("i-ref", "i s"), `Convert ${valid.length} files`]), [
      el("div", { class: "rc-note-orig", text: `Converts ${valid.length} selected files in parallel. Originals stay untouched.` }),
      el("div", { class: "rc-three" }, [
        el("div", { class: "rc-col" }, [el("small", { text: "Type" }), ty]),
        el("div", { class: "rc-col" }, [el("small", { text: "Format" }), fo]),
        el("div", { class: "rc-col" }, [el("small", { text: "Quality" }), qu]),
      ]),
    ], [
      el("button", {
        class: "pri",
        onclick: () => {
          resetBatchIfIdle();
          valid.forEach((item) => {
            const baseTitle = String(item.title || item.file).replace(/\s*\((?:MP4|WEBM|MKV|MOV|AVI|WMV|FLV|3GP|MP3|M4A|AAC|OGG|OPUS|WMA|WAV|FLAC|AIFF)\)$/i, "");
            state.jobs.unshift(createJobObject({
              kind: "convert",
              url: item.url || "",
              title: `${baseTitle} (${fo.value.toUpperCase()})`,
              format: fo.value,
              quality: qu.value,
              folder_id: item.folder_id,
              convertArgs: {
                folder_id: item.folder_id,
                file: item.file,
                mode,
                format: fo.value,
                quality: qu.value,
                trim: null,
              },
            }));
          });
          state.selectedIds.clear();
          state.view = "queue";
          state.queueStatusFilter = "";
          closeOverlays();
          pumpQueue();
          render();
        },
      }, `Convert (${valid.length})`),
    ]);
  }

  function openConvertOnlySheet(item) {
    if (!item.file || !item.folder_id) {
      sayFileFooter("Saved file is unavailable for conversion", 3000);
      return;
    }
    const isVideoSource = kindOfFormat(item.format || item.file.split(".").pop()) === "video";
    const allowedModes = isVideoSource ? ["va", "a", "v"] : ["a"];
    let mode = isVideoSource ? "va" : "a";

    const ty = el("select", { "aria-label": "Output type" });
    const fo = el("select", { "aria-label": "Output format" });
    const qu = el("select", { "aria-label": "Output quality" });

    const modeLabels = { va: "Video", a: "Audio", v: "Video (no audio)" };
    allowedModes.forEach((k) => ty.appendChild(el("option", { value: k, text: modeLabels[k] })));
    ty.value = mode;
    const fmtKind = () => (mode === "a" ? "audio" : "video");
    const fillQ = () => {
      qu.innerHTML = "";
      const row = CONVERT_FORMAT_MATRIX[fmtKind()].find((x) => x[0] === fo.value) || CONVERT_FORMAT_MATRIX[fmtKind()][0];
      row[2].forEach((qv) => qu.appendChild(el("option", { value: qv, text: QUALITY_LABEL[qv] || qv })));
    };
    const fillF = () => {
      fo.innerHTML = "";
      CONVERT_FORMAT_MATRIX[fmtKind()].forEach(([val, lbl]) => fo.appendChild(el("option", { value: val, text: lbl })));
      fillQ();
    };
    ty.onchange = () => { mode = ty.value; fillF(); };
    fo.onchange = fillQ;
    fillF();

    const baseTitle = String(item.title || item.file).replace(/\s*\((?:MP4|WEBM|MKV|MOV|AVI|WMV|FLV|3GP|MP3|M4A|AAC|OGG|OPUS|WMA|WAV|FLAC|AIFF)\)$/i, "");
    const titleNode = el("b", { class: "rc-sheet-ttl" }, [svgEl("i-ref", "i s"), "Convert"]);
    openSheet(titleNode, [
      el("div", { class: "rc-note-orig", text: item.file || item.title, title: item.file || item.title }),
      el("div", { class: "rc-three" }, [
        el("div", { class: "rc-col" }, [el("small", { text: "Type" }), ty]),
        el("div", { class: "rc-col" }, [el("small", { text: "Format" }), fo]),
        el("div", { class: "rc-col" }, [el("small", { text: "Quality" }), qu]),
      ]),
      el("div", { style: "font-size:11px;color:var(--tx2)", text: "Converts the full file to a new copy. The original file stays." }),
    ], [
      el("button", {
        class: "pri",
        onclick: () => {
          const job = createJobObject({
            kind: "convert",
            url: item.url || "",
            title: `${baseTitle} (${fo.value.toUpperCase()})`,
            format: fo.value,
            quality: qu.value,
            folder_id: item.folder_id,
            convertArgs: {
              folder_id: item.folder_id,
              file: item.file,
              mode,
              format: fo.value,
              quality: qu.value,
              trim: null,
            },
          });
          resetBatchIfIdle();
          state.jobs.unshift(job);
          state.view = "queue";
          state.queueStatusFilter = "";
          closeOverlays();
          pumpQueue();
          render();
        },
      }, "Convert"),
    ]);
  }

  function renderConverter() {
    const target = state.convTarget;
    const item = target ? target.item : null;
    const opts = target ? (target.opts || {}) : {};

    let activeSource = item
      ? {
          kind: item.file_id ? "local_id" : "folder",
          folder_id: item.folder_id || "",
          file_id: item.file_id || "",
          file: item.file || "",
          title: item.title || item.file || "Untitled",
          url: item.url || "",
          format: item.format || (item.file ? item.file.split(".").pop() : "mp4"),
        }
      : null;

    const extOf = (name) => {
      const m = String(name || "").match(/\.([a-z0-9]+)$/i);
      return m ? m[1] : "mp4";
    };
    const isVideoSourceFn = () => !activeSource || kindOfFormat(activeSource.format || extOf(activeSource.file)) === "video";
    const hasInitialTrim = Boolean(opts.trimOn && typeof opts.trimStart === "number" && typeof opts.trimEnd === "number" && opts.trimEnd > opts.trimStart);
    let trimOn = hasInitialTrim;
    let endEdited = hasInitialTrim;
    let mode = "va";

    const ty = el("select", { "aria-label": "Output type" });
    const fo = el("select", { "aria-label": "Output format" });
    const qu = el("select", { "aria-label": "Output quality" });
    const err = el("div", { class: "rc-conv-err", hidden: true });
    const srcText = el("span", {
      text: activeSource
        ? (opts.modifyClip ? `Editing from original: ${activeSource.file}` : activeSource.file || activeSource.title)
        : "No file selected",
      title: activeSource ? activeSource.file || activeSource.title : "",
    });

    const modeLabels = { va: "Video", a: "Audio", v: "Video (no audio)" };
    const fmtKind = () => (mode === "a" ? "audio" : "video");
    const fillQ = (preferredQ) => {
      qu.innerHTML = "";
      const row = CONVERT_FORMAT_MATRIX[fmtKind()].find((x) => x[0] === fo.value) || CONVERT_FORMAT_MATRIX[fmtKind()][0];
      row[2].forEach((qv) => qu.appendChild(el("option", { value: qv, text: QUALITY_LABEL[qv] || qv })));
      if (preferredQ && row[2].includes(preferredQ)) qu.value = preferredQ;
    };
    const fillF = (preferredF, preferredQ) => {
      fo.innerHTML = "";
      const rows = CONVERT_FORMAT_MATRIX[fmtKind()];
      rows.forEach(([val, lbl]) => fo.appendChild(el("option", { value: val, text: lbl })));
      if (preferredF && rows.some(([val]) => val === preferredF)) fo.value = preferredF;
      fillQ(preferredQ);
    };
    const rebuildModes = (prefMode, prefFmt, prefQ) => {
      const allowed = isVideoSourceFn() ? ["va", "a", "v"] : ["a"];
      mode = (prefMode && allowed.includes(prefMode)) ? prefMode : allowed[0];
      ty.innerHTML = "";
      allowed.forEach((k) => ty.appendChild(el("option", { value: k, text: modeLabels[k] })));
      ty.value = mode;
      fillF(prefFmt || "", prefQ || "");
    };
    ty.onchange = () => { mode = ty.value; fillF(); };
    fo.onchange = () => fillQ();
    rebuildModes(opts.mode || "", opts.format || "", opts.quality || "");

    const vid = el("video", { playsinline: true, preload: "metadata", referrerpolicy: "no-referrer" });
    vid.volume = state.volume;
    vid.muted = state.muted;
    vid.hidden = true;
    let streamTimer = null;
    let localChosen = false;
    const clearStreamTimer = () => {
      if (streamTimer) { clearTimeout(streamTimer); streamTimer = null; }
    };
    const swapBtn = el("button", {
      class: "rc-pl-swap",
      hidden: true,
      title: "Load a different local file",
      onclick: () => localPicker.click(),
    }, [svgEl("i-folder", "i s"), "Change file"]);
    const showFallback = (msg) => {
      clearStreamTimer();
      vid.hidden = true;
      swapBtn.hidden = true;
      ph.hidden = false;
      phStatus.textContent = msg;
    };
    const bindFileByNameIfKnown = (fileName) => {
      if (!fileName) return;
      const match = state.history.find((h) => h && h.status === "done" && h.file === fileName && !state.missingIds.has(h.id));
      if (match) {
        activeSource = {
          kind: "folder",
          folder_id: match.folder_id,
          file_id: "",
          file: match.file,
          title: match.title || match.file,
          url: match.url || "",
          format: match.format || extOf(match.file),
        };
        srcText.textContent = match.file;
        srcText.title = match.file;
        rebuildModes();
      } else if (!activeSource || activeSource.file !== fileName) {
        srcText.textContent = `Preview: ${fileName} (click Choose file to save)`;
        srcText.title = fileName;
      }
    };
    const MAX_PEAK_DECODE_BYTES = 350 * 1024 * 1024;
    const sessionMedia = new Map();
    const mediaKey = (name) => String(name || "").split(/[\\/]/).pop().trim().toLowerCase();
    const cacheMediaFile = (f) => {
      if (!f || !f.name) return null;
      const k = mediaKey(f.name);
      if (!k) return null;
      const prev = sessionMedia.get(k);
      if (prev && prev.file && prev.file.size === f.size && prev.file.lastModified === f.lastModified && prev.url) {
        return prev;
      }
      if (prev && prev.url && prev.url.startsWith("blob:") && prev.url !== state.activeBlobUrl) {
        try { URL.revokeObjectURL(prev.url); } catch {}
      }
      const entry = { name: f.name, size: f.size || 0, file: f, url: URL.createObjectURL(f), dur: 0, peaks: null };
      sessionMedia.set(k, entry);
      return entry;
    };
    const findCachedMedia = (name) => sessionMedia.get(mediaKey(name)) || null;
    const loadLocalFileObj = (f, label = "Loading local file...") => {
      if (!f) return;
      localChosen = true;
      clearStreamTimer();
      const entry = cacheMediaFile(f);
      state.activeBlobUrl = entry ? entry.url : URL.createObjectURL(f);
      phStatus.textContent = label;
      vid.src = state.activeBlobUrl;
      vid.load();
      bindFileByNameIfKnown(f.name);
    };
    const localPicker = el("input", {
      type: "file",
      accept: "video/*,audio/*",
      hidden: true,
      onchange: (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) loadLocalFileObj(f);
      },
    });
    const pickDiskSource = async () => {
      const r = await helperCmd("choose_file");
      if (!r.ok || !r.data || !r.data.file_id) return;
      const pickedName = r.data.name || r.data.file || "file";
      activeSource = {
        kind: "local_id",
        folder_id: state.defaultFolderId || "downloads",
        file_id: r.data.file_id,
        file: pickedName,
        title: pickedName,
        url: "",
        format: extOf(pickedName),
      };
      state.convTarget = { item: { file_id: r.data.file_id, file: pickedName, title: pickedName, folder_id: activeSource.folder_id }, opts: {} };
      srcText.textContent = activeSource.file;
      srcText.title = activeSource.file;
      err.hidden = true;
      rebuildModes();
      showToast("Source file selected for conversion", "ok");
    };

    const phStatus = el("span", {
      text: activeSource && activeSource.url
        ? "Loading preview stream..."
        : "Drop video/audio here or choose a file below.",
    });
    const phBtns = [
      el("button", {
        title: "Load local video/audio file for preview",
        onclick: () => localPicker.click(),
      }, [svgEl("i-up", "i s"), canUseFSA ? "Load file" : "Load local file"]),
    ];
    if (canUseFSA) {
      phBtns.push(el("button", {
        title: "Grant one-time read access to your download folder for instant offline preview",
        onclick: async () => {
          try {
            const fid = (activeSource && activeSource.folder_id) || state.defaultFolderId || "downloads";
            const handle = await window.showDirectoryPicker({ mode: "read" });
            await saveDirHandle(fid, handle);
            if (activeSource && activeSource.file) {
              const matched = await tryReadHandleFile(fid, activeSource.file, false);
              if (matched) {
                loadLocalFileObj(matched, "Opening from linked folder...");
                showToast("Folder linked — playing file directly", "ok");
              } else {
                showToast("Folder linked, but this file wasn't inside it", "info");
              }
            } else {
              showToast("Folder linked for future previews", "ok");
            }
          } catch (e) {
            if (e && e.name !== "AbortError") showToast("Could not link folder", "err");
          }
        },
      }, [svgEl("i-folder", "i s"), "Link folder"]));
    }
    if (activeSource && activeSource.kind === "folder") {
      phBtns.push(el("button", {
        title: "Open saved file in OS media player",
        onclick: () => helperCmd("open_file", { folder_id: activeSource.folder_id, file: activeSource.file }),
      }, [svgEl("i-play", "i s"), canUseFSA ? "OS player" : "Open in player"]));
    }

    const ph = el("div", { class: "ph" }, [
      phStatus,
      localPicker,
      el("div", { class: "ph-btns" }, phBtns),
    ]);

    if (activeSource) {
      (async () => {
        if (canUseFSA && activeSource.kind === "folder") {
          const directFile = await tryReadHandleFile(activeSource.folder_id, activeSource.file, false);
          if (state.view !== "convert" || localChosen) return;
          if (directFile) {
            loadLocalFileObj(directFile, "Opening from linked folder...");
            return;
          }
        }
        if (activeSource.url) {
          streamTimer = setTimeout(() => {
            if (state.view === "convert" && !localChosen && vid.hidden) {
              showFallback("Preview took too long — drop or load local file below.");
            }
          }, 8000);
          const r = await helperCmd("preview_stream", { url: activeSource.url });
          if (state.view !== "convert" || localChosen) return;
          if (r.ok && r.data && r.data.stream_url && !vid.src) {
            vid.src = r.data.stream_url;
            vid.load();
          } else if (!vid.src) {
            showFallback("Stream unavailable — drop or load local file below.");
          }
        }
      })();
    }

    const fromInp = el("input", { type: "text", value: hasInitialTrim ? fmtMs(opts.trimStart) : "0:00.000", "aria-label": "Start time" });
    const toInp = el("input", {
      type: "text",
      value: hasInitialTrim ? fmtMs(opts.trimEnd) : "1:00.000",
      "aria-label": "End time",
      oninput: () => { endEdited = true; },
    });
    const setTimeSmart = async (which, btn) => {
      // Smart rule: if a video is loaded inside RC Saver, ALWAYS read RC Saver's own player time.
      // Only fall back to OS MPRIS player (Linux) when no video is loaded inside RC Saver.
      if (vid.src && !vid.hidden) {
        const ts = fmtMs(vid.currentTime);
        if (which === "start") fromInp.value = ts;
        else { toInp.value = ts; endEdited = true; }
        err.hidden = true;
        return;
      }
      if (state.helperInfo.os === "linux") {
        btn.disabled = true;
        const r = await helperCmd("player_time", { file: (activeSource && activeSource.file) || "" });
        btn.disabled = false;
        if (r.ok && r.data && r.data.found && typeof r.data.position === "number") {
          const ts = fmtMs(r.data.position);
          if (which === "start") fromInp.value = ts;
          else { toInp.value = ts; endEdited = true; }
          err.hidden = true;
          showToast(`Synced ${ts} from ${r.data.player || "player"}`, "ok");
        } else {
          const msg = (r.data && r.data.message) || (r.error && r.error.message) || "No active media player found";
          showToast(msg, "info");
        }
        return;
      }
      showToast("Load a video in RC Saver first", "info");
    };

    const seek = el("input", { type: "range", class: "rc-pseek", min: "0", max: "1000", value: "0", "aria-label": "Seek" });
    const pp = el("button", {
      class: "pb",
      "aria-label": "Play / Pause",
      onclick: () => {
        if (vid.src && !vid.hidden) vid.paused ? vid.play() : vid.pause();
        else if (activeSource && activeSource.kind === "folder") helperCmd("open_file", { folder_id: activeSource.folder_id, file: activeSource.file });
        else localPicker.click();
      },
    }, svgEl("i-play", "i s"));
    const tm = el("span", { class: "rc-ptime", text: "0:00 / 0:00" });
    const mu = el("button", {
      class: "pb",
      "aria-label": "Mute",
      onclick: () => {
        if (vid.muted || vid.volume === 0) { vid.muted = false; if (vid.volume === 0) vid.volume = 0.6; }
        else vid.muted = true;
        syncPv();
      },
    }, svgEl("i-vol", "i s"));
    const vol = el("input", {
      type: "range",
      class: "pvol",
      min: "0",
      max: "100",
      value: String(state.muted ? 0 : Math.round(state.volume * 100)),
      "aria-label": "Volume",
      oninput: () => { vid.muted = false; vid.volume = Number(vol.value) / 100; syncPv(); },
    });
    const trBox = el("div", { class: "rc-trbox", hidden: !trimOn });
    const convTrimTools = el("div", {
      class: `trim-tools${trimOn ? " open" : ""}`,
      "aria-hidden": String(!trimOn),
    }, [
      el("button", {
        class: "pb",
        tabindex: trimOn ? "0" : "-1",
        title: "Set start",
        "aria-label": "Set start",
        onclick: (e) => setTimeSmart("start", e.currentTarget),
      }, svgEl("i-mark-in", "i s")),
      el("button", {
        class: "pb",
        tabindex: trimOn ? "0" : "-1",
        title: "Preview clip",
        "aria-label": "Preview clip",
        onclick: () => {
          const s = parseMsTime(fromInp.value);
          const e = parseMsTime(toInp.value);
          if (!(e > s)) { err.textContent = "End must be after start."; err.hidden = false; return; }
          err.hidden = true;
          if (vid.src && !vid.hidden) { vid.currentTime = s; vid.play().catch(() => {}); }
          else if (activeSource && activeSource.kind === "folder") helperCmd("open_file", { folder_id: activeSource.folder_id, file: activeSource.file });
          else showToast("Load a video first to preview", "info");
        },
      }, svgEl("i-play", "i s")),
      el("button", {
        class: "pb",
        tabindex: trimOn ? "0" : "-1",
        title: "Set end",
        "aria-label": "Set end",
        onclick: (e) => setTimeSmart("end", e.currentTarget),
      }, svgEl("i-mark-out", "i s")),
    ]);
    const tg = el("button", {
      class: `pb${trimOn ? " on" : ""}`,
      title: "Trim: choose start and end",
      "aria-label": "Trim: choose start and end",
      "aria-pressed": String(trimOn),
      onclick: () => {
        trimOn = !trimOn;
        tg.classList.toggle("on", trimOn);
        tg.setAttribute("aria-pressed", String(trimOn));
        convTrimTools.classList.toggle("open", trimOn);
        convTrimTools.setAttribute("aria-hidden", String(!trimOn));
        convTrimTools.querySelectorAll("button").forEach((b) => { b.tabIndex = trimOn ? 0 : -1; });
        trBox.hidden = !trimOn;
        clipsBar.hidden = !trimOn;
        syncConvTimeline();
        if (!trimOn) { try { vid.pause(); } catch {} err.hidden = true; }
      },
    }, svgEl("i-cut", "i s"));

    const convBadge = el("span", { class: "rc-conv-badge", text: fmtKind() === "audio" ? "Full audio" : "Full video" });
    const syncConvTimeline = () => {
      const d = isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
      const effD = d || Math.max(parseMsTime(toInp.value) || 0, 60);
      const s = Math.max(0, Math.min(parseMsTime(fromInp.value) || 0, effD));
      const e = Math.max(s, Math.min(parseMsTime(toInp.value) || effD, effD));
      const pc = (v) => `${(v / effD) * 100}%`;
      cPl.style.width = pc(Math.min(vid.currentTime || 0, effD));
      cPh.style.left = pc(Math.min(vid.currentTime || 0, effD));
      cSel.hidden = !trimOn;
      cHs.hidden = !trimOn;
      cHe.hidden = !trimOn;
      if (trimOn) {
        cSel.style.left = pc(s);
        cSel.style.width = `${((e - s) / effD) * 100}%`;
        cHs.style.left = pc(s);
        cHe.style.left = pc(e);
        if (shadow.activeElement !== cHst) cHst.value = fmtPrecise(s);
        if (shadow.activeElement !== cHet) cHet.value = fmtPrecise(e);
        const w = cSw.offsetWidth;
        if (w > 0) {
          const LW = 68;
          const xs = (s / effD) * w;
          const xe = (e / effD) * w;
          let cs = Math.max(LW / 2 - 4, Math.min(xs, w - LW / 2 + 4));
          let ce = Math.max(LW / 2 - 4, Math.min(xe, w - LW / 2 + 4));
          if (ce - cs < LW + 6) {
            const mid = Math.max(LW / 2 + 2, Math.min((cs + ce) / 2, w - LW / 2 - 2));
            cs = Math.max(LW / 2 - 4, mid - LW / 2 - 3);
            ce = Math.min(w - LW / 2 + 4, cs + LW + 6);
          }
          cHst.style.transform = `translateX(calc(-50% + ${cs - xs}px))`;
          cHet.style.transform = `translateX(calc(-50% + ${ce - xe}px))`;
        }
        convBadge.textContent = `Clip ${fmtPrecise(e - s)}`;
      } else {
        convBadge.textContent = fmtKind() === "audio" ? "Full audio" : "Full video";
      }
    };

    const syncPv = () => {
      const d = isFinite(vid.duration) ? vid.duration : 0;
      const c = (t) => fmtMs(t).slice(0, -4);
      const pu = pp.querySelector("use");
      if (pu) pu.setAttribute("href", vid.paused ? "#i-play" : "#i-pause");
      const mUse = mu.querySelector("use");
      if (mUse) mUse.setAttribute("href", vid.muted || vid.volume === 0 ? "#i-mute" : "#i-vol");
      vol.value = String(vid.muted ? 0 : Math.round(vid.volume * 100));
      tm.textContent = `${c(vid.currentTime)} / ${c(d)}`;
      syncConvTimeline();
    };
    vid.onplay = vid.onpause = vid.onvolumechange = syncPv;
    vid.addEventListener("loadedmetadata", () => {
      clearStreamTimer();
      if (isFinite(vid.duration) && vid.duration > 0) {
        vid.hidden = false;
        ph.hidden = true;
        swapBtn.hidden = false;
        if (!endEdited) toInp.value = fmtMs(vid.duration);
        if (localChosen) vid.play().catch(() => {});
      }
      syncPv();
    });
    vid.addEventListener("error", () => {
      if (state.view !== "convert") return;
      showFallback(localChosen
        ? "This browser cannot decode that format — use OS player."
        : "Stream failed — drop or load local file below.");
    });
    vid.ontimeupdate = () => {
      if (trimOn && !vid.paused) {
        const end = parseMsTime(toInp.value);
        if (isFinite(end) && vid.currentTime >= end) vid.pause();
      }
      syncPv();
    };

    const startBtn = el("button", {
      class: "ib",
      title: "Set start time (uses this player if loaded, or OS player on Linux)",
      "aria-label": "Set start time",
      onclick: () => setTimeSmart("start", startBtn),
    }, svgEl("i-mark-in", "i s"));
    const endBtn = el("button", {
      class: "ib",
      title: "Set end time (uses this player if loaded, or OS player on Linux)",
      "aria-label": "Set end time",
      onclick: () => setTimeSmart("end", endBtn),
    }, svgEl("i-mark-out", "i s"));

    trBox.appendChild(el("div", { class: "rc-two" }, [
      el("div", { class: "rc-col" }, [
        el("small", { text: "Start (m:ss.mmm)" }),
        el("div", { class: "rc-tin" }, [fromInp, startBtn]),
      ]),
      el("div", { class: "rc-col" }, [
        el("small", { text: "End (m:ss.mmm)" }),
        el("div", { class: "rc-tin" }, [toInp, endBtn]),
      ]),
    ]));
    // Single interactive red timeline (matches Home screen)
    const cTrackBg = el("div", { class: "track", style: "left:0;right:0;background:rgba(255,255,255,.32)" });
    const cPl = el("div", { class: "track", style: "left:0;width:0%;background:#fff" });
    const cSel = el("div", { class: "track", hidden: !trimOn, style: "left:0;width:100%;background:var(--acc)" });
    const cPh = el("div", { class: "c-ph", style: "left:0%" });
    const cHst = el("input", {
      type: "text",
      class: "tt",
      value: fmtPrecise(hasInitialTrim ? opts.trimStart : 0),
      "aria-label": "Trim start time",
      onpointerdown: (e) => e.stopPropagation(),
      onkeydown: (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          const p = parseTime(e.target.value);
          if (!isNaN(p)) { fromInp.value = fmtMs(Math.max(0, p)); syncConvTimeline(); }
          e.target.blur();
        }
      },
      onblur: (e) => {
        const p = parseTime(e.target.value);
        if (!isNaN(p)) { fromInp.value = fmtMs(Math.max(0, p)); syncConvTimeline(); }
      },
    });
    const cHet = el("input", {
      type: "text",
      class: "tt",
      value: fmtPrecise(hasInitialTrim ? opts.trimEnd : 60),
      "aria-label": "Trim end time",
      onpointerdown: (e) => e.stopPropagation(),
      onkeydown: (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          const p = parseTime(e.target.value);
          if (!isNaN(p)) { toInp.value = fmtMs(Math.max(0.1, p)); endEdited = true; syncConvTimeline(); }
          e.target.blur();
        }
      },
      onblur: (e) => {
        const p = parseTime(e.target.value);
        if (!isNaN(p)) { toInp.value = fmtMs(Math.max(0.1, p)); endEdited = true; syncConvTimeline(); }
      },
    });
    const bindConvHandle = (handle, which) => {
      handle.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        handle.setPointerCapture(ev.pointerId);
        const onMove = (me) => {
          const r = cSw.getBoundingClientRect();
          if (!r.width) return;
          const effD = (isFinite(vid.duration) && vid.duration > 0) ? vid.duration : Math.max(parseMsTime(toInp.value) || 0, 60);
          const sec = Math.max(0, Math.min(1, (me.clientX - r.left) / r.width)) * effD;
          const curS = parseMsTime(fromInp.value) || 0;
          const curE = parseMsTime(toInp.value) || effD;
          if (which === "s") {
            fromInp.value = fmtMs(Math.max(0, Math.min(sec, curE - 0.1)));
          } else {
            toInp.value = fmtMs(Math.min(effD, Math.max(sec, curS + 0.1)));
            endEdited = true;
          }
          syncConvTimeline();
        };
        const onUp = () => {
          handle.removeEventListener("pointermove", onMove);
          handle.removeEventListener("pointerup", onUp);
        };
        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onUp);
      });
    };
    const cHs = el("div", { class: "c-h", role: "slider", tabindex: "0", hidden: !trimOn, "aria-label": "Trim start", style: "left:0%" }, [cHst]);
    const cHe = el("div", { class: "c-h", role: "slider", tabindex: "0", hidden: !trimOn, "aria-label": "Trim end", style: "left:100%" }, [cHet]);
    bindConvHandle(cHs, "s");
    bindConvHandle(cHe, "e");
    const cMarks = el("div", { class: "rc-conv-marks" });
    const cSw = el("div", { id: "rc-conv-sw" }, [cTrackBg, cMarks, cPl, cSel, cPh, cHs, cHe]);
    cSw.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || ev.target.closest(".c-h")) return;
      ev.preventDefault();
      cSw.setPointerCapture(ev.pointerId);
      const seekAt = (clientX) => {
        const r = cSw.getBoundingClientRect();
        if (!r.width || !(isFinite(vid.duration) && vid.duration > 0)) return;
        vid.currentTime = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * vid.duration;
        syncPv();
      };
      seekAt(ev.clientX);
      const onMove = (me) => seekAt(me.clientX);
      const onUp = () => {
        cSw.removeEventListener("pointermove", onMove);
        cSw.removeEventListener("pointerup", onUp);
      };
      cSw.addEventListener("pointermove", onMove);
      cSw.addEventListener("pointerup", onUp);
    });
    fromInp.addEventListener("input", () => syncConvTimeline());
    toInp.addEventListener("input", () => syncConvTimeline());

    const player = el("div", { class: "rc-pl" }, [
      vid,
      ph,
      swapBtn,
      convBadge,
      el("div", { class: "rc-pbot" }, [
        cSw,
        el("div", { class: "rc-pctl" }, [
          pp, tm, mu, vol,
          el("div", { class: "trim-capsule", style: "margin-left:auto" }, [convTrimTools, tg]),
        ]),
      ]),
    ]);
    player.addEventListener("dragover", (e) => {
      e.preventDefault();
      player.classList.add("dragover");
    });
    player.addEventListener("dragleave", (e) => {
      if (!player.contains(e.relatedTarget)) player.classList.remove("dragover");
    });
    player.addEventListener("drop", (e) => {
      e.preventDefault();
      player.classList.remove("dragover");
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter(isMediaFileObj);
      if (!files.length) {
        showToast("Drop a video or audio file", "info");
        return;
      }
      files.forEach((f) => cacheMediaFile(f));
      const mainFile = files.find((f) => /^video\//i.test(f.type) || /\.(mp4|mkv|webm|mov|avi|m4v)$/i.test(f.name)) || files[0];
      loadLocalFileObj(mainFile);
      if (files.length > 1) {
        showToast(`Loaded ${mainFile.name} + ${files.length - 1} more ready for preview`, "ok");
      }
    });

    const convClips = [];
    let mergeClips = false;
    let convEditMode = "cut"; // "cut" | "edit"
    let convEdTab = "video"; // "video" | "audio"
    let selectedPartIdx = -1;
    let convUid = 0;

    const makeDefaultPart = (s, e) => ({
      id: ++convUid,
      start: Number(s.toFixed(3)),
      end: Number(e.toFixed(3)),
      accurate: true,
      remove: false,
      speed: 1,
      original_volume: 100,
      original_last: 100,
      audio_tracks: [],
      inserts: [],
    });

    const isImgName = (name) => /\.(png|jpe?g|webp|bmp|gif)$/i.test(String(name || ""));
    const partColor = (p) => {
      if (p.remove) return "#d97706";
      if (p.inserts && p.inserts.length) return "#2563eb";
      if (p.audio_tracks && p.audio_tracks.length) return "#16a34a";
      if (typeof p.original_volume === "number" && p.original_volume < 100) return "#b7791f";
      if (p.speed && Math.abs(p.speed - 1) > 0.01) return "#7c3aed";
      return "";
    };
    const isPartEdited = (p) => Boolean(p && (p.remove || (p.speed && Math.abs(p.speed - 1) > 0.01) || (typeof p.original_volume === "number" && p.original_volume !== 100) || (p.audio_tracks && p.audio_tracks.length) || (p.inserts && p.inserts.length)));

    const renderMarks = () => {
      cMarks.innerHTML = "";
      if (convEditMode !== "edit") return;
      const effD = (isFinite(vid.duration) && vid.duration > 0) ? vid.duration : Math.max(parseMsTime(toInp.value) || 0, 60);
      convClips.forEach((p, idx) => {
        const bg = partColor(p);
        if (!bg) return;
        const left = Math.max(0, Math.min(100, (p.start / effD) * 100));
        const width = Math.max(1.5, Math.min(100 - left, ((p.end - p.start) / effD) * 100));
        cMarks.appendChild(el("span", {
          class: "rc-conv-mark",
          style: `left:${left}%;width:${width}%;background:${bg}`,
          text: String(idx + 1),
        }));
      });
    };

    const openAudioTrimPopup = (part, tr) => {
      const partLen = Math.max(0.5, part.end - part.start);
      if (!tr._fileUrl && tr.name) {
        const cached = findCachedMedia(tr.name);
        if (cached) {
          tr._fileUrl = cached.url;
          if (!tr.dur && cached.dur > 0) tr.dur = cached.dur;
          if (!tr._peaks && cached.peaks) tr._peaks = cached.peaks;
        }
      }
      let effDur = tr.dur > 0 ? tr.dur : Math.max(partLen, 180);
      const draft = {
        volume: typeof tr.volume === "number" ? tr.volume : 100,
        from: Math.max(0, Math.min(effDur - 0.5, tr.from || 0)),
        to: tr.to > 0 ? Math.max(0.5, Math.min(effDur, tr.to)) : 0,
        offset: tr.offset || 0,
        fade_in: tr.fade_in != null ? tr.fade_in : 1,
        fade_out: tr.fade_out != null ? tr.fade_out : 2,
        speed: tr.speed || 1,
        loop: tr.loop !== false,
        lock: Boolean(tr.lock),
      };
      let head = draft.from;
      const fmtDec = (s) => {
        const v = Math.max(0, s);
        const m = Math.floor(v / 60);
        const sec = (v % 60).toFixed(1).padStart(4, "0");
        return `${m}:${sec}`;
      };
      const volInp = el("input", { type: "range", min: "0", max: "150", step: "1", value: String(draft.volume) });
      const volOut = el("output", { text: `${Math.round(draft.volume)}%` });
      const fiInp = el("input", { type: "range", min: "0", max: String(Math.min(5, partLen)), step: "0.1", value: String(draft.fade_in) });
      const fiOut = el("output", { text: `${Number(draft.fade_in).toFixed(1)} s` });
      const foInp = el("input", { type: "range", min: "0", max: String(Math.min(5, partLen)), step: "0.1", value: String(draft.fade_out) });
      const foOut = el("output", { text: `${Number(draft.fade_out).toFixed(1)} s` });
      const offMax = Math.max(5, Math.round(partLen));
      const offInp = el("input", { type: "range", min: String(-offMax), max: String(offMax), step: "0.1", value: String(draft.offset) });
      const offOut = el("output", { text: `${Number(draft.offset) > 0 ? "+" : ""}${Number(draft.offset).toFixed(1)} s` });
      const loopCb = el("input", { type: "checkbox", checked: draft.loop, onchange: (e) => { draft.loop = e.target.checked; } });
      const lockCb = el("input", {
        type: "checkbox",
        checked: draft.lock,
        onchange: (e) => {
          draft.lock = e.target.checked;
          if (draft.lock) {
            const needSrc = Math.max(0.5, partLen - Math.max(0, draft.offset)) * draft.speed;
            draft.to = Math.min(effDur, draft.from + needSrc);
            if (draft.to - draft.from < 0.5) draft.from = Math.max(0, effDur - needSrc);
          }
          syncEd();
        },
      });
      const needB = el("b", { text: `${partLen.toFixed(1)} s` });
      const edNow = el("div", { class: "rc-ed-now", text: fmtDec(head) });
      const clipB = el("b", { text: `${(effDur / draft.speed).toFixed(1)} s` });

      const wfWrap = el("div", { class: "rc-wf-wrap" });
      const tgL = el("span", { class: "rc-wf-tg", text: fmtMMSS(draft.from) });
      const tgR = el("span", { class: "rc-wf-tg", text: fmtMMSS(draft.to > 0 ? draft.to : effDur) });
      const wfSel = el("div", { class: "rc-wf-sel" });
      const wfCanvas = el("canvas", { class: "rc-wf-canvas" });
      const barCount = 300;
      const makeFallbackPeaks = () => {
        const arr = new Float32Array(barCount);
        for (let i = 0; i < barCount; i++) {
          arr[i] = Math.min(1, Math.abs(Math.sin(i * 0.032) * Math.cos(i * 0.011) + 0.16 * Math.sin(i * 0.11)));
        }
        return arr;
      };
      let peaks = (tr._peaks && tr._peaks.length === barCount) ? tr._peaks : makeFallbackPeaks();
      const drawWfCanvas = (pL, pR) => {
        const w = wfCanvas.clientWidth || 320;
        const h = wfCanvas.clientHeight || 62;
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const pw = Math.round(w * dpr);
        const ph = Math.round(h * dpr);
        if (wfCanvas.width !== pw || wfCanvas.height !== ph) {
          wfCanvas.width = pw;
          wfCanvas.height = ph;
        }
        const ctx = wfCanvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const slot = w / barCount;
        const bw = slot * 0.5; // 500 bars + 500 equal spaces
        const mid = h * 0.5;
        for (let i = 0; i < barCount; i++) {
          const bp = ((i + 0.5) / barCount) * 100;
          const active = bp >= pL && bp <= pR;
          const bh = Math.max(2, (0.06 + 0.88 * peaks[i]) * (h - 2));
          ctx.fillStyle = active ? "rgba(224,90,87,0.92)" : "rgba(224,90,87,0.22)";
          ctx.fillRect(i * slot, mid - bh * 0.5, bw, bh);
        }
      };
      const applyRealPeaks = (nextPeaks) => {
        if (!nextPeaks || nextPeaks.length !== barCount) return;
        tr._peaks = nextPeaks;
        peaks = nextPeaks;
        syncWf();
      };
      const decodePeaksFromFile = async (file) => {
        if (!file || file.size > MAX_PEAK_DECODE_BYTES) return;
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          const ctx = new AC();
          const buf = await ctx.decodeAudioData(await file.arrayBuffer());
          if (buf.duration > 0) {
            tr.dur = buf.duration;
            effDur = buf.duration;
            if (draft.to > effDur) draft.to = effDur;
            if (draft.from >= effDur) draft.from = Math.max(0, effDur - 1);
            if (head > effDur) head = draft.from;
            syncEd();
          }
          const ch0 = buf.getChannelData(0);
          const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
          const step = Math.max(1, Math.floor(ch0.length / barCount));
          const raw = new Float32Array(barCount);
          let max = 0.001;
          for (let i = 0; i < barCount; i++) {
            let sumSq = 0;
            let pk = 0;
            const start = i * step;
            const end = Math.min(ch0.length, start + step);
            const stride = Math.max(1, Math.floor((end - start) / 512));
            let cnt = 0;
            for (let j = start; j < end; j += stride) {
              const s = ch1 ? (ch0[j] + ch1[j]) * 0.5 : ch0[j];
              const v = Math.abs(s);
              sumSq += s * s;
              if (v > pk) pk = v;
              cnt++;
            }
            const rms = cnt > 0 ? Math.sqrt(sumSq / cnt) : 0;
            const energy = rms * 0.72 + pk * 0.28;
            if (energy > max) max = energy;
            raw[i] = energy;
          }
          const norm = new Float32Array(barCount);
          for (let i = 0; i < barCount; i++) norm[i] = Math.pow(Math.max(0, raw[i] / max), 0.9);
          applyRealPeaks(norm);
          ctx.close().catch(() => {});
        } catch {}
      };
      const attachAudioFile = (file) => {
        if (!file) return;
        const entry = cacheMediaFile(file);
        if (!entry) return;
        tr._fileUrl = entry.url;
        if (entry.dur > 0 && !tr.dur) {
          tr.dur = entry.dur;
          effDur = entry.dur;
          syncEd();
        }
        if (entry.peaks && entry.peaks.length === barCount) {
          applyRealPeaks(entry.peaks);
        } else {
          decodePeaksFromFile(file).then(() => {
            entry.dur = tr.dur || entry.dur;
            entry.peaks = tr._peaks || entry.peaks;
          });
        }
      };
      let pvAudio = null;
      let pvRaf = 0;
      const pvBtn = el("button", { class: "rc-pv-btn", style: "margin-right:auto;display:inline-flex;align-items:center;gap:5px;min-width:110px;justify-content:center" }, [svgEl("i-play", "i s"), "Preview"]);
      const setPvUi = (playing) => {
        pvBtn.innerHTML = "";
        pvBtn.appendChild(svgEl(playing ? "i-pause" : "i-play", "i s"));
        pvBtn.appendChild(document.createTextNode(playing ? "Stop" : "Preview"));
      };
      const stopPreview = () => {
        if (pvRaf) { cancelAnimationFrame(pvRaf); pvRaf = 0; }
        if (pvAudio) {
          try { pvAudio.pause(); } catch {}
          pvAudio = null;
        }
        setPvUi(false);
      };
      const fileInp = el("input", {
        type: "file",
        accept: "audio/*,video/*",
        hidden: true,
        onchange: (e) => {
          const f = e.target.files && e.target.files[0];
          if (f) {
            attachAudioFile(f);
            startPreview();
          }
          fileInp.value = "";
        },
      });
      const startPreview = () => {
        if (!tr._fileUrl) {
          fileInp.click();
          return;
        }
        stopPreview();
        const curTo = draft.to > draft.from ? draft.to : effDur;
        const a = new Audio(tr._fileUrl);
        a.preload = "auto";
        a.playbackRate = Math.max(0.5, Math.min(2, draft.speed || 1));
        a.currentTime = Math.max(0, draft.from);
        pvAudio = a;
        setPvUi(true);
        const tick = () => {
          if (!pvAudio || pvAudio !== a) return;
          const t = a.currentTime || 0;
          if (t >= curTo - 0.04 || a.ended) {
            stopPreview();
            head = draft.from;
            syncWf();
            return;
          }
          head = t;
          let gain = Math.max(0, Math.min(1, (draft.volume || 100) / 100));
          const elap = (t - draft.from) / a.playbackRate;
          const rem = (curTo - t) / a.playbackRate;
          if (draft.fade_in > 0 && elap < draft.fade_in) gain *= Math.max(0, elap / draft.fade_in);
          if (draft.fade_out > 0 && rem < draft.fade_out) gain *= Math.max(0, rem / draft.fade_out);
          a.volume = Math.max(0, Math.min(1, gain));
          syncWf();
          pvRaf = requestAnimationFrame(tick);
        };
        a.onloadedmetadata = () => {
          if (a.duration > 0 && isFinite(a.duration)) {
            tr.dur = a.duration;
            effDur = a.duration;
            syncEd();
          }
          a.currentTime = Math.max(0, Math.min(a.duration || effDur, draft.from));
        };
        a.play().then(() => { pvRaf = requestAnimationFrame(tick); }).catch(() => { stopPreview(); });
      };
      pvBtn.onclick = () => {
        if (pvAudio) stopPreview();
        else startPreview();
      };
      wfWrap.addEventListener("dragover", (e) => { e.preventDefault(); });
      wfWrap.addEventListener("drop", (e) => {
        e.preventDefault();
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) attachAudioFile(f);
      });
      const hL = el("div", { class: "rc-wf-h l", title: "Drag start" });
      const hR = el("div", { class: "rc-wf-h r", title: "Drag end" });
      const hHead = el("div", { class: "rc-wf-head", title: "Playhead" });
      hHead.innerHTML = `<svg viewBox="0 0 14 78" preserveAspectRatio="none" aria-hidden="true"><line x1="7" y1="0" x2="7" y2="66" stroke="#2563eb" stroke-width="1.8" vector-effect="non-scaling-stroke"/><path d="M7 63 C7 63 2.5 68.5 2.5 72 a4.5 4.5 0 0 0 9 0 C11.5 68.5 7 63 7 63Z" fill="#2563eb"/></svg>`;
      [tgL, tgR, wfSel, wfCanvas, hL, hR, hHead].forEach((n) => wfWrap.appendChild(n));

      const spBtns = [0.5, 1, 1.5, 2].map((sp) => el("button", {
        class: `rc-sp-btn${Math.abs(draft.speed - sp) < 0.01 ? " on" : ""}`,
        onclick: () => {
          draft.speed = sp;
          spBtns.forEach((b, bi) => b.classList.toggle("on", [0.5, 1, 1.5, 2][bi] === sp));
          if (draft.lock) {
            const needSrc = Math.max(0.5, partLen - Math.max(0, draft.offset)) * draft.speed;
            draft.to = Math.min(effDur, draft.from + needSrc);
          }
          syncEd();
        },
      }, `${sp}×`));
      const fillTrack = (inp, color = "var(--acc)") => {
        const min = Number(inp.min || 0);
        const max = Number(inp.max || 100);
        const val = Number(inp.value || 0);
        const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
        inp.style.background = `linear-gradient(90deg, ${color} ${pct}%, var(--bd2) ${pct}%)`;
      };
      const syncWf = () => {
        const curTo = draft.to > draft.from ? draft.to : effDur;
        const pL = (draft.from / effDur) * 100;
        const pR = (curTo / effDur) * 100;
        const pH = (Math.max(0, Math.min(effDur, head)) / effDur) * 100;
        wfSel.style.left = `${pL}%`;
        wfSel.style.right = `${100 - pR}%`;
        hL.style.left = `${pL}%`;
        hR.style.left = `${pR}%`;
        hHead.style.left = `${pH}%`;
        tgL.style.left = `${Math.max(6, Math.min(94, pL))}%`;
        tgR.style.left = `${Math.max(6, Math.min(94, pR))}%`;
        tgL.textContent = fmtMMSS(draft.from);
        tgR.textContent = draft.to > 0 ? fmtMMSS(draft.to) : fmtMMSS(effDur);
        drawWfCanvas(pL, pR);
        edNow.textContent = fmtDec(head);
      };
      const syncEd = () => {
        volOut.textContent = `${Math.round(draft.volume)}%`;
        fiOut.textContent = `${Number(draft.fade_in).toFixed(1)} s`;
        foOut.textContent = `${Number(draft.fade_out).toFixed(1)} s`;
        const ov = Number(draft.offset);
        offOut.textContent = ov === 0 ? "0 s" : `${ov > 0 ? "+" : ""}${ov.toFixed(1)} s`;
        needB.textContent = `${Math.max(0.5, partLen - Math.max(0, ov)).toFixed(1)} s`;
        const effTo = draft.to > draft.from ? draft.to : effDur;
        clipB.textContent = `${((effTo - draft.from) / draft.speed).toFixed(1)} s`;
        fillTrack(volInp); fillTrack(fiInp); fillTrack(foInp);
        offInp.style.background = "var(--bd2)";
        syncWf();
      };
      const bindDrag = (handle, kind) => {
        handle.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          handle.setPointerCapture(e.pointerId);
          const onMove = (ev) => {
            const r = wfWrap.getBoundingClientRect();
            const frac = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
            const t = frac * effDur;
            const curTo = draft.to > draft.from ? draft.to : effDur;
            const needSrc = Math.max(0.5, partLen - Math.max(0, draft.offset)) * draft.speed;
            if (kind === "head") {
              head = t;
            } else if (kind === "l") {
              if (draft.lock) {
                const maxL = Math.max(0, effDur - needSrc);
                draft.from = Math.max(0, Math.min(maxL, t));
                draft.to = Math.min(effDur, draft.from + needSrc);
              } else {
                draft.from = Math.max(0, Math.min(curTo - 0.5, t));
              }
              head = draft.from;
            } else if (kind === "r") {
              if (draft.lock) {
                draft.to = Math.min(effDur, Math.max(needSrc, t));
                draft.from = Math.max(0, draft.to - needSrc);
              } else {
                draft.to = Math.min(effDur, Math.max(draft.from + 0.5, t));
              }
              head = draft.to;
            }
            syncEd();
          };
          const onUp = () => {
            handle.removeEventListener("pointermove", onMove);
            handle.removeEventListener("pointerup", onUp);
            handle.removeEventListener("pointercancel", onUp);
          };
          handle.addEventListener("pointermove", onMove);
          handle.addEventListener("pointerup", onUp);
          handle.addEventListener("pointercancel", onUp);
        });
      };
      bindDrag(hL, "l");
      bindDrag(hR, "r");
      bindDrag(hHead, "head");
      wfWrap.addEventListener("pointerdown", (e) => {
        if (e.target === hL || e.target === hR || e.target === hHead) return;
        const r = wfWrap.getBoundingClientRect();
        head = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))) * effDur;
        syncWf();
      });

      volInp.oninput = () => { draft.volume = Number(volInp.value); syncEd(); };
      fiInp.oninput = () => { draft.fade_in = Number(fiInp.value); syncEd(); };
      foInp.oninput = () => { draft.fade_out = Number(foInp.value); syncEd(); };
      offInp.oninput = () => { draft.offset = Number(offInp.value); syncEd(); };
      syncEd();

      popSheet.innerHTML = "";
      [
        el("div", { class: "rc-sheet-hd" }, [
          el("b", { class: "rc-sheet-ttl", title: tr.name || "Audio track" }, [
            svgEl("i-music", "i s"),
            el("span", { text: tr.name || "Audio track" }),
          ]),
          el("button", { class: "rc-sheet-x", "aria-label": "Close", title: "Close", onclick: () => { stopPreview(); closeOverlays(); } }, svgEl("i-cx", "i s")),
        ]),
        el("div", { class: "rc-ed-meta" }, [
          el("label", { title: "Lock song slice length to part duration" }, [lockCb, svgEl("i-lock", "i s"), "Need ", needB]),
          edNow,
          el("span", {}, ["Clip ", clipB]),
        ]),
        wfWrap,
        el("div", { class: "rc-sl-row" }, [el("span", { text: "Volume" }), volInp, volOut]),
        el("div", { class: "rc-sl-row" }, [el("span", { text: "Fade in" }), fiInp, fiOut]),
        el("div", { class: "rc-sl-row" }, [el("span", { text: "Fade out" }), foInp, foOut]),
        el("div", { class: "rc-sl-row" }, [
          el("span", { text: "Enter at" }),
          el("div", { class: "rc-sl-wrap" }, [offInp, el("i", { class: "rc-tk" })]),
          offOut,
        ]),
        el("div", { class: "rc-sl-row" }, [el("span", { text: "Speed" }), el("div", { class: "rc-seg-sm" }, spBtns), el("output", { text: "" })]),
        el("label", { style: "display:inline-flex;align-items:center;gap:6px;font-size:11.5px;cursor:pointer" }, [loopCb, "Repeat if song is shorter"]),
        fileInp,
        el("div", { class: "rc-sheet-acts" }, [
          pvBtn,
          el("button", {
            onclick: () => {
              stopPreview();
              Object.assign(draft, { volume: 100, from: 0, to: 0, offset: 0, fade_in: 1, fade_out: 2, speed: 1, loop: true, lock: false });
              head = 0;
              volInp.value = "100"; fiInp.value = "1"; foInp.value = "2"; offInp.value = "0";
              loopCb.checked = true; lockCb.checked = false;
              spBtns.forEach((b, bi) => b.classList.toggle("on", [0.5, 1, 1.5, 2][bi] === 1));
              syncEd();
            },
          }, "Reset"),
          el("button", {
            class: "pri",
            onclick: () => {
              stopPreview();
              Object.assign(tr, draft);
              closeOverlays();
              renderEditorCard();
              renderMarks();
            },
          }, "Done"),
        ]),
      ].forEach((n) => popSheet.appendChild(n));
      popSheet.hidden = false;
      requestAnimationFrame(() => syncWf());
      if (typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(() => {
          if (popSheet.hidden) { ro.disconnect(); return; }
          syncWf();
        });
        ro.observe(wfWrap);
      }
      if (!tr._peaks) {
        const cEntry = tr.name ? findCachedMedia(tr.name) : null;
        if (cEntry && cEntry.file) {
          decodePeaksFromFile(cEntry.file).then(() => {
            cEntry.dur = tr.dur || cEntry.dur;
            cEntry.peaks = tr._peaks || cEntry.peaks;
          });
        }
      }
    };

    const openVideoInsertPopup = (part, ins) => {
      const draft = {
        place: ins.place || "after",
        volume: typeof ins.volume === "number" ? ins.volume : 100,
        speed: ins.speed || 1,
        from: ins.from || 0,
        to: ins.to || 0,
        duration: ins.duration || 3,
        overlay_pos: ins.overlay_pos || "tr",
        overlay_size: ins.overlay_size || 28,
        overlay_opacity: typeof ins.overlay_opacity === "number" ? ins.overlay_opacity : 1,
      };
      const placeVals = [["before", "Before"], ["replace", "Replace"], ["after", "After"], ["overlay", "Overlay"]];
      const ovBox = el("div", { hidden: draft.place !== "overlay", style: "display:grid;gap:6px;background:var(--surf2);border:1px solid var(--bd);border-radius:8px;padding:7px" });
      const placeBtns = placeVals.map(([val, lbl]) => el("button", {
        class: `rc-seg-btn${draft.place === val ? " on" : ""}`,
        onclick: () => {
          draft.place = val;
          placeBtns.forEach((b, bi) => b.classList.toggle("on", placeVals[bi][0] === val));
          ovBox.hidden = val !== "overlay";
        },
      }, lbl));
      const ovPosVals = [["tl", "Top-L"], ["tr", "Top-R"], ["bl", "Bot-L"], ["br", "Bot-R"], ["center", "Center"]];
      const ovPosBtns = ovPosVals.map(([val, lbl]) => el("button", {
        class: `rc-sp-btn${draft.overlay_pos === val ? " on" : ""}`,
        onclick: () => {
          draft.overlay_pos = val;
          ovPosBtns.forEach((b, bi) => b.classList.toggle("on", ovPosVals[bi][0] === val));
        },
      }, lbl));
      const fillVTrack = (inp) => {
        const min = Number(inp.min || 0);
        const max = Number(inp.max || 100);
        const val = Number(inp.value || 0);
        const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
        inp.style.background = `linear-gradient(90deg, var(--acc) ${pct}%, var(--bd2) ${pct}%)`;
      };
      const ovSzInp = el("input", { type: "range", min: "15", max: "60", step: "1", value: String(draft.overlay_size) });
      const ovSzOut = el("output", { text: `${Math.round(draft.overlay_size)}%` });
      ovSzInp.oninput = () => { draft.overlay_size = Number(ovSzInp.value); ovSzOut.textContent = `${Math.round(draft.overlay_size)}%`; fillVTrack(ovSzInp); };
      const ovOpInp = el("input", { type: "range", min: "20", max: "100", step: "5", value: String(Math.round(draft.overlay_opacity * 100)) });
      const ovOpOut = el("output", { text: `${Math.round(draft.overlay_opacity * 100)}%` });
      ovOpInp.oninput = () => { draft.overlay_opacity = Number(ovOpInp.value) / 100; ovOpOut.textContent = `${Math.round(draft.overlay_opacity * 100)}%`; fillVTrack(ovOpInp); };
      ovBox.appendChild(el("div", { class: "rc-ovpos-seg" }, ovPosBtns));
      ovBox.appendChild(el("div", { class: "rc-sl-row" }, [el("span", { text: "Size" }), ovSzInp, ovSzOut]));
      ovBox.appendChild(el("div", { class: "rc-sl-row" }, [el("span", { text: "Opacity" }), ovOpInp, ovOpOut]));

      const volInp = el("input", { type: "range", min: "0", max: "150", step: "1", value: String(draft.volume) });
      const volOut = el("output", { text: `${Math.round(draft.volume)}%` });
      volInp.oninput = () => { draft.volume = Number(volInp.value); volOut.textContent = `${Math.round(draft.volume)}%`; fillVTrack(volInp); };
      const durInp = el("input", { type: "range", min: "1", max: "30", step: "0.5", value: String(draft.duration) });
      const durOut = el("output", { text: `${Number(draft.duration).toFixed(1)} s` });
      durInp.oninput = () => { draft.duration = Number(durInp.value); durOut.textContent = `${Number(draft.duration).toFixed(1)} s`; fillVTrack(durInp); };
      fillVTrack(ovSzInp); fillVTrack(ovOpInp); fillVTrack(volInp); fillVTrack(durInp);
      const fromT = el("input", { type: "text", value: fmtMs(draft.from), "aria-label": "Clip start", style: "width:76px;font-size:11px;padding:2px 5px" });
      const toT = el("input", { type: "text", value: draft.to > 0 ? fmtMs(draft.to) : "", placeholder: "Full", "aria-label": "Clip end", style: "width:76px;font-size:11px;padding:2px 5px" });
      fromT.onchange = () => { const p = parseMsTime(fromT.value); if (!isNaN(p)) draft.from = Math.max(0, p); };
      toT.onchange = () => { const p = parseMsTime(toT.value); draft.to = (!isNaN(p) && p > draft.from) ? p : 0; };
      const spBtns = [0.5, 1, 1.5, 2].map((sp) => el("button", {
        class: `rc-sp-btn${Math.abs(draft.speed - sp) < 0.01 ? " on" : ""}`,
        onclick: () => {
          draft.speed = sp;
          spBtns.forEach((b, bi) => b.classList.toggle("on", [0.5, 1, 1.5, 2][bi] === sp));
        },
      }, `${sp}×`));

      const bodyItems = [
        el("div", { class: "rc-sheet-hd" }, [
          el("b", { class: "rc-sheet-ttl", title: ins.name || "Clip" }, [
            svgEl("i-film", "i s"),
            el("span", { text: ins.name || "Clip" }),
          ]),
          el("button", { class: "rc-sheet-x", "aria-label": "Close", title: "Close", onclick: () => { stopPreview(); closeOverlays(); } }, svgEl("i-cx", "i s")),
        ]),
        el("div", { style: "display:grid;gap:4px" }, [
          el("span", { style: "font-size:11px;color:var(--tx2);font-weight:600", text: "Place at" }),
          el("div", { class: "rc-place-seg" }, placeBtns),
        ]),
        ovBox,
      ];
      if (ins.is_image) {
        bodyItems.push(el("div", { class: "rc-sl-row" }, [el("span", { text: "Duration" }), durInp, durOut]));
      } else {
        bodyItems.push(el("div", { class: "row", style: "justify-content:space-between;font-size:11px;color:var(--tx2)" }, [
          el("span", {}, ["Start ", fromT]),
          el("span", {}, ["End ", toT]),
        ]));
        bodyItems.push(el("div", { class: "rc-sl-row" }, [el("span", { text: "Volume" }), volInp, volOut]));
        bodyItems.push(el("div", { class: "rc-sl-row" }, [el("span", { text: "Speed" }), el("div", { class: "rc-seg-sm" }, spBtns), el("output", { text: "" })]));
      }
      bodyItems.push(el("div", { class: "rc-sheet-acts" }, [
        el("button", {
          onclick: () => {
            Object.assign(draft, { place: "after", volume: 100, speed: 1, from: 0, to: 0, duration: 3, overlay_pos: "tr", overlay_size: 28, overlay_opacity: 1 });
            volInp.value = "100"; volOut.textContent = "100%"; durInp.value = "3"; durOut.textContent = "3.0 s";
            ovSzInp.value = "28"; ovSzOut.textContent = "28%"; ovOpInp.value = "100"; ovOpOut.textContent = "100%";
            fillVTrack(ovSzInp); fillVTrack(ovOpInp); fillVTrack(volInp); fillVTrack(durInp);
            fromT.value = "0:00.000"; toT.value = ""; ovBox.hidden = true;
            placeBtns.forEach((b, bi) => b.classList.toggle("on", placeVals[bi][0] === "after"));
            ovPosBtns.forEach((b, bi) => b.classList.toggle("on", ovPosVals[bi][0] === "tr"));
            spBtns.forEach((b, bi) => b.classList.toggle("on", [0.5, 1, 1.5, 2][bi] === 1));
          },
        }, "Reset"),
        el("button", {
          class: "pri",
          onclick: () => {
            Object.assign(ins, draft);
            closeOverlays();
            renderEditorCard();
            renderMarks();
          },
        }, "Done"),
      ]));
      popSheet.innerHTML = "";
      bodyItems.forEach((n) => popSheet.appendChild(n));
      popSheet.hidden = false;
    };

    const editorCard = el("div", { class: "rc-edcard" });
    const renderEditorCard = () => {
      editorCard.innerHTML = "";
      const modeSel = el("select", {
        class: "rc-ed-mode",
        "aria-label": "Converter mode",
        onchange: (e) => {
          convEditMode = e.target.value;
          if (convEditMode === "edit" && !trimOn) {
            trimOn = true;
            tg.classList.add("on");
            tg.setAttribute("aria-pressed", "true");
            convTrimTools.classList.add("open");
            convTrimTools.setAttribute("aria-hidden", "false");
            convTrimTools.querySelectorAll("button").forEach((b) => { b.tabIndex = 0; });
            syncConvTimeline();
          }
          if (convEditMode === "edit" && convClips.length === 0) {
            const effD = (isFinite(vid.duration) && vid.duration > 0) ? vid.duration : Math.max(parseMsTime(toInp.value) || 0, 60);
            const rawS = parseMsTime(fromInp.value);
            const rawE = parseMsTime(toInp.value);
            const s = isNaN(rawS) ? 0 : Math.max(0, Math.min(rawS, effD - 0.5));
            const e = isNaN(rawE) ? effD : Math.max(s + 0.5, Math.min(rawE, effD));
            convClips.push(makeDefaultPart(s, e));
            selectedPartIdx = 0;
          }
          renderClipsBar();
          renderEditorCard();
          renderMarks();
        },
      }, [
        el("option", { value: "cut", selected: convEditMode === "cut", text: "Cut Clips" }),
        el("option", { value: "edit", selected: convEditMode === "edit", text: "Edit Full Video" }),
      ]);

      const bar = el("div", { class: "rc-ed-bar" }, [modeSel]);
      if (convEditMode === "edit") {
        bar.appendChild(el("button", {
          class: `rc-ed-tab${convEdTab === "video" ? " on" : ""}`,
          onclick: () => { convEdTab = "video"; renderEditorCard(); },
        }, [svgEl("i-film", "i s"), "Video"]));
        bar.appendChild(el("button", {
          class: `rc-ed-tab${convEdTab === "audio" ? " on" : ""}`,
          onclick: () => { convEdTab = "audio"; renderEditorCard(); },
        }, [svgEl("i-vol", "i s"), "Audio"]));
        const curP = (selectedPartIdx >= 0 && convClips[selectedPartIdx]) ? convClips[selectedPartIdx] : null;
        if (curP) {
          bar.appendChild(el("span", { class: "rc-ed-ptag", text: `Part ${selectedPartIdx + 1}` }));
        }
      }
      editorCard.appendChild(bar);

      if (convEditMode !== "edit") return;
      const part = (selectedPartIdx >= 0 && convClips[selectedPartIdx]) ? convClips[selectedPartIdx] : null;
      if (!part) {
        editorCard.appendChild(el("div", { style: "font-size:11px;color:var(--tx2);padding:2px 2px", text: "Click + Add part to mark a section to edit." }));
        return;
      }

      if (convEdTab === "video") {
        const spMini = el("div", { class: "rc-sp-mini", title: "Playback speed for this part" },
          [0.5, 1, 1.5, 2].map((sp) => el("button", {
            class: Math.abs((part.speed || 1) - sp) < 0.01 ? "on" : "",
            onclick: () => { part.speed = sp; renderEditorCard(); renderMarks(); },
          }, `${sp}×`))
        );
        editorCard.appendChild(el("div", { class: "rc-v-acts" }, [
          el("button", {
            class: `rc-v-rm${part.remove ? " on" : ""}`,
            onclick: () => { part.remove = !part.remove; renderEditorCard(); renderMarks(); renderClipsBar(); },
          }, [svgEl("i-trash", "i s"), part.remove ? "Removed" : "Remove part"]),
          spMini,
        ]));
        if (part.inserts && part.inserts.length) {
          const list = el("div", { class: "rc-ed-list" });
          part.inserts.forEach((ins, idx) => {
            const pLbl = { before: "Before", replace: "Replace", after: "After", overlay: "Overlay" }[ins.place] || "After";
            const dLbl = ins.is_image ? ` · ${Number(ins.duration || 3).toFixed(0)}s` : "";
            list.appendChild(el("div", { class: "rc-vr" }, [
              el("span", { class: "ic-b", style: "color:var(--blue)" }, svgEl("i-film", "i s")),
              el("span", { class: "nm", text: ins.name || "Inserted clip", title: ins.name }),
              el("span", { class: "rc-ins-pill", text: `${pLbl}${dLbl}` }),
              el("button", {
                class: "ic-b",
                title: "Trim & place",
                onclick: () => openVideoInsertPopup(part, ins),
              }, svgEl("i-more", "i s")),
            ]));
          });
          editorCard.appendChild(list);
        }
        editorCard.appendChild(el("button", {
          class: "rc-btn-dashed",
          onclick: async () => {
            const r = await helperCmd("choose_file");
            if (!r.ok || !r.data || !r.data.file_id) return;
            const nm = r.data.name || r.data.file || "clip";
            const ins = {
              file_id: r.data.file_id,
              name: nm,
              is_image: isImgName(nm),
              place: "after",
              from: 0,
              to: 0,
              duration: 3,
              volume: 100,
              speed: 1,
            };
            part.inserts = part.inserts || [];
            part.inserts.push(ins);
            renderEditorCard();
            renderMarks();
            renderClipsBar();
          },
        }, [svgEl("i-plus", "i s"), "Insert clip / image"]));
      } else {
        const ov = typeof part.original_volume === "number" ? part.original_volume : 100;
        const ovOut = el("output", { text: `${ov}%` });
        const ovInp = el("input", {
          type: "range", min: "0", max: "100", value: String(ov), "aria-label": "Original volume",
          oninput: (e) => {
            part.original_volume = Number(e.target.value);
            ovOut.textContent = `${part.original_volume}%`;
            renderMarks();
          },
        });
        editorCard.appendChild(el("div", { class: "rc-ar" }, [
          el("span", { class: "ic-b" }, svgEl(ov === 0 ? "i-mute" : "i-vol", "i s")),
          el("span", { class: "nm", text: "Original" }),
          ovInp,
          ovOut,
          el("button", {
            class: `ic-b${ov === 0 ? " muted" : ""}`,
            title: ov === 0 ? "Unmute original" : "Mute original",
            onclick: () => {
              if (ov === 0) part.original_volume = part.original_last || 100;
              else { part.original_last = ov; part.original_volume = 0; }
              renderEditorCard();
              renderMarks();
            },
          }, svgEl(ov === 0 ? "i-vol" : "i-mute", "i s")),
        ]));
        if (part.audio_tracks && part.audio_tracks.length) {
          const list = el("div", { class: "rc-ed-list" });
          part.audio_tracks.forEach((tr, ti) => {
            const tv = typeof tr.volume === "number" ? tr.volume : 100;
            const tOut = el("output", { text: `${tv}%` });
            const tInp = el("input", {
              type: "range", class: "mu", min: "0", max: "150", value: String(tv), "aria-label": `${tr.name} volume`,
              oninput: (e) => { tr.volume = Number(e.target.value); tOut.textContent = `${tr.volume}%`; },
            });
            list.appendChild(el("div", { class: "rc-ar" }, [
              el("button", {
                class: `ic-b${tv === 0 ? " muted" : ""}`,
                title: tv === 0 ? "Unmute track" : "Mute track",
                onclick: () => {
                  if (tv === 0) tr.volume = tr.last || 100;
                  else { tr.last = tv; tr.volume = 0; }
                  renderEditorCard();
                },
              }, svgEl(tv === 0 ? "i-mute" : "i-music", "i s")),
              el("span", { class: "nm", text: tr.name || "Music", title: tr.name }),
              tInp,
              tOut,
              el("button", {
                class: "ic-b",
                title: "Trim & fade / Rename / Delete",
                onclick: (ev) => {
                  ev.stopPropagation();
                  popMenu.innerHTML = "";
                  popMenu.appendChild(el("button", { onclick: () => { closeOverlays(); openAudioTrimPopup(part, tr); } }, [svgEl("i-cut", "i s"), "Trim & fade"]));
                  popMenu.appendChild(el("button", {
                    onclick: () => {
                      closeOverlays();
                      const inp = el("input", { type: "text", value: tr.name || "" });
                      openSheet(el("b", { class: "rc-sheet-ttl" }, [svgEl("i-edit", "i s"), "Rename track"]), [inp], [
                        el("button", { class: "pri", onclick: () => { if (inp.value.trim()) tr.name = inp.value.trim(); closeOverlays(); renderEditorCard(); } }, "Save"),
                      ]);
                    },
                  }, [svgEl("i-edit", "i s"), "Rename"]));
                  popMenu.appendChild(el("hr"));
                  popMenu.appendChild(el("button", {
                    class: "danger",
                    onclick: () => {
                      closeOverlays();
                      const [removed] = part.audio_tracks.splice(ti, 1);
                      if (removed && removed._fileUrl && removed._fileUrl.startsWith("blob:")) {
                        const stillUsed = convClips.some((p) => (p.audio_tracks || []).some((t) => t._fileUrl === removed._fileUrl))
                          || removed._fileUrl === state.activeBlobUrl
                          || Array.from(sessionMedia.values()).some((m) => m.url === removed._fileUrl);
                        if (!stillUsed) { try { URL.revokeObjectURL(removed._fileUrl); } catch {} }
                      }
                      renderEditorCard();
                      renderMarks();
                      renderClipsBar();
                    },
                  }, [svgEl("i-trash", "i s"), "Delete"]));
                  popMenu.hidden = false;
                  const pRect = panel.getBoundingClientRect();
                  const bRect = ev.currentTarget.getBoundingClientRect();
                  popMenu.style.right = "14px";
                  popMenu.style.top = `${Math.max(54, Math.min(bRect.bottom - pRect.top, pRect.height - popMenu.offsetHeight - 10))}px`;
                },
              }, svgEl("i-more", "i s")),
            ]));
          });
          editorCard.appendChild(list);
        }
        const musicInp = el("input", {
          type: "file",
          accept: "audio/*,video/*",
          multiple: true,
          hidden: true,
          onchange: (e) => {
            const files = Array.from((e.target.files) || []).filter(isMediaFileObj);
            if (!files.length) return;
            part.audio_tracks = part.audio_tracks || [];
            files.forEach((f) => {
              const entry = cacheMediaFile(f);
              const tr = {
                file_id: "",
                name: f.name,
                _fileUrl: entry ? entry.url : "",
                dur: entry && entry.dur > 0 ? entry.dur : 0,
                _peaks: entry && entry.peaks ? entry.peaks : null,
                volume: 100,
                from: 0,
                to: 0,
                offset: 0,
                fade_in: 1,
                fade_out: 2,
                speed: 1,
                loop: true,
              };
              part.audio_tracks.push(tr);
            });
            musicInp.value = "";
            renderEditorCard();
            renderMarks();
            renderClipsBar();
          },
        });
        editorCard.appendChild(musicInp);
        editorCard.appendChild(el("button", {
          class: "rc-btn-dashed",
          onclick: () => musicInp.click(),
        }, [svgEl("i-plus", "i s"), part.audio_tracks && part.audio_tracks.length ? "Add more music" : "Choose music"]));
      }
    };

    const mergeLabel = el("label", { hidden: true, style: "display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--tx2);margin-right:auto;cursor:pointer" }, [
      el("input", {
        type: "checkbox",
        checked: false,
        onchange: (e) => {
          mergeClips = e.target.checked;
          saveBtn.textContent = convClips.length > 1 ? (mergeClips ? `Merge (${convClips.length})` : `Save (${convClips.length} clips)`) : "Save";
        },
      }),
      "Merge into 1 file",
    ]);
    const clipsBar = el("div", { class: "rc-clips-bar", hidden: !trimOn });
    const renderClipsBar = () => {
      clipsBar.hidden = !trimOn && convEditMode !== "edit";
      clipsBar.innerHTML = "";
      clipsBar.appendChild(el("button", {
        class: "add-clip",
        title: convEditMode === "edit" ? "Mark current range as a part to edit" : "Save current timeline range as a clip",
        onclick: () => {
          const effD = (isFinite(vid.duration) && vid.duration > 0) ? vid.duration : Math.max(parseMsTime(toInp.value) || 0, 60);
          const rawS = parseMsTime(fromInp.value);
          const rawE = parseMsTime(toInp.value);
          const s = isNaN(rawS) ? 0 : Math.max(0, Math.min(rawS, effD));
          const e = isNaN(rawE) ? effD : Math.max(s, Math.min(rawE, effD));
          if (!(e > s)) { err.textContent = "End must be after start."; err.hidden = false; return; }
          if (convEditMode === "edit" && convClips.some((c) => s < c.end - 0.05 && e > c.start + 0.05)) {
            err.textContent = "Parts cannot overlap in Edit Full Video mode.";
            err.hidden = false;
            return;
          }
          err.hidden = true;
          convClips.push(makeDefaultPart(s, e));
          selectedPartIdx = convClips.length - 1;
          renderClipsBar();
          renderEditorCard();
          renderMarks();
        },
      }, convEditMode === "edit" ? "+ Add part" : "+ Add clip"));
      convClips.forEach((c, idx) => {
        const cls = ["rc-clip-pill"];
        if (convEditMode === "edit" && idx === selectedPartIdx) cls.push("on");
        if (convEditMode === "edit" && c.remove) cls.push("rm");
        else if (convEditMode === "edit" && c.inserts && c.inserts.length) cls.push("ins");
        clipsBar.appendChild(el("span", { class: cls.join(" ") }, [
          el("button", {
            title: "Select this part / clip",
            onclick: () => {
              selectedPartIdx = idx;
              fromInp.value = fmtMs(c.start);
              toInp.value = fmtMs(c.end);
              endEdited = true;
              syncConvTimeline();
              renderClipsBar();
              renderEditorCard();
            },
          }, `${convEditMode === "edit" ? `${idx + 1} · ` : ""}${fmtMMSS(c.start)}–${fmtMMSS(c.end)}`),
          el("button", {
            class: "rm",
            title: "Remove",
            "aria-label": "Remove",
            onclick: () => {
              convClips.splice(idx, 1);
              if (selectedPartIdx >= convClips.length) selectedPartIdx = convClips.length - 1;
              renderClipsBar();
              renderEditorCard();
              renderMarks();
            },
          }, "×"),
        ]));
      });
      if (convEditMode === "edit") {
        mergeLabel.hidden = true;
        saveBtn.textContent = "Save edited video";
      } else {
        mergeLabel.hidden = convClips.length < 2;
        saveBtn.textContent = convClips.length > 1 ? (mergeClips ? `Merge (${convClips.length})` : `Save (${convClips.length} clips)`) : "Save";
      }
    };

    const saveBtn = el("button", {
      class: "pri",
      onclick: async () => {
        if (!activeSource) {
          err.textContent = "Choose a file first (or drop a saved download onto the player).";
          err.hidden = false;
          return;
        }
        const baseTitle = String(activeSource.title || activeSource.file).replace(/\s*\((?:MP4|WEBM|MKV|MOV|AVI|WMV|FLV|3GP|MP3|M4A|AAC|OGG|OPUS|WMA|WAV|FLAC|AIFF)\)$/i, "");
        if (convEditMode === "edit") {
          const activeParts = convClips.filter(isPartEdited);
          if (!activeParts.length) {
            err.textContent = "Mark a part and make at least one change (Audio, Remove part, Speed, or Insert).";
            err.hidden = false;
            return;
          }
          for (const p of activeParts) {
            for (const t of (p.audio_tracks || [])) {
              if (!t.file_id) {
                showToast(`Select "${t.name || "music"}" to export`, "info");
                const lr = await helperCmd("choose_file");
                if (!lr.ok || !lr.data || !lr.data.file_id) return;
                t.file_id = lr.data.file_id;
              }
            }
          }
          const editParts = activeParts.map((p) => ({
            start: p.start,
            end: p.end,
            remove: Boolean(p.remove),
            speed: p.speed || 1,
            original_volume: typeof p.original_volume === "number" ? p.original_volume : 100,
            audio_tracks: (p.audio_tracks || []).map((t) => ({
              file_id: t.file_id,
              name: t.name || "",
              volume: typeof t.volume === "number" ? t.volume : 100,
              from: t.from || 0,
              to: t.to || 0,
              offset: t.offset || 0,
              fade_in: t.fade_in || 0,
              fade_out: t.fade_out || 0,
              speed: t.speed || 1,
              loop: t.loop !== false,
            })),
            inserts: (p.inserts || []).map((ins) => ({
              file_id: ins.file_id,
              name: ins.name || "",
              is_image: Boolean(ins.is_image),
              place: ins.place || "after",
              from: ins.from || 0,
              to: ins.to || 0,
              duration: ins.duration || 3,
              volume: typeof ins.volume === "number" ? ins.volume : 100,
              speed: ins.speed || 1,
              overlay_pos: ins.overlay_pos || "tr",
              overlay_size: ins.overlay_size || 28,
              overlay_opacity: typeof ins.overlay_opacity === "number" ? ins.overlay_opacity : 1,
            })),
          }));
          const convertArgs = {
            folder_id: activeSource.folder_id || state.defaultFolderId || "downloads",
            mode,
            format: fo.value,
            quality: qu.value,
            edit_parts: editParts,
          };
          if (activeSource.kind === "folder") convertArgs.file = activeSource.file;
          else convertArgs.file_id = activeSource.file_id;
          resetBatchIfIdle();
          state.jobs.unshift(createJobObject({
            kind: "convert",
            url: activeSource.url || "",
            title: `${baseTitle} (Edited ${fo.value.toUpperCase()})`,
            format: fo.value,
            quality: qu.value,
            folder_id: convertArgs.folder_id,
            convertArgs,
          }));
          cleanupConvMedia();
          state.convTarget = null;
          state.view = "queue";
          state.queueStatusFilter = "";
          pumpQueue();
          render();
          return;
        }
        const trimList = [];
        if (trimOn) {
          if (convClips.length > 0) {
            convClips.forEach((c) => trimList.push({ start: c.start, end: c.end, accurate: true }));
          } else {
            const effD = (isFinite(vid.duration) && vid.duration > 0) ? vid.duration : Math.max(parseMsTime(toInp.value) || 0, 60);
            const rawS = parseMsTime(fromInp.value);
            const rawE = parseMsTime(toInp.value);
            const s = isNaN(rawS) ? 0 : Math.max(0, Math.min(rawS, effD));
            const e = isNaN(rawE) ? effD : Math.max(s, Math.min(rawE, effD));
            if (!(e > s)) {
              err.textContent = "Enter valid times (m:ss.mmm). End must be after start.";
              err.hidden = false;
              return;
            }
            trimList.push({ start: Number(s.toFixed(3)), end: Number(e.toFixed(3)), accurate: true });
          }
        } else {
          trimList.push(null);
        }
        resetBatchIfIdle();
        if (mergeClips && trimList.length >= 2 && trimList.every(Boolean)) {
          const convertArgs = {
            folder_id: activeSource.folder_id || state.defaultFolderId || "downloads",
            mode,
            format: fo.value,
            quality: qu.value,
            clips: trimList,
            merge: true,
          };
          if (activeSource.kind === "folder") convertArgs.file = activeSource.file;
          else convertArgs.file_id = activeSource.file_id;
          const job = createJobObject({
            kind: "convert",
            url: activeSource.url || "",
            title: `${baseTitle} (Merged ${trimList.length} clips)`,
            format: fo.value,
            quality: qu.value,
            folder_id: convertArgs.folder_id,
            convertArgs,
          });
          state.jobs.unshift(job);
        } else {
          trimList.forEach((trim, i) => {
            const clipSuffix = trimList.length > 1 ? ` #${i + 1}` : "";
            const safeQ = activeSource.kind === "local_id" && qu.value === "original" ? "best" : qu.value;
            const job = activeSource.kind === "folder"
              ? createJobObject({
                  kind: "convert",
                  url: activeSource.url || "",
                  title: `${baseTitle}${clipSuffix} (${fo.value.toUpperCase()})`,
                  format: fo.value,
                  quality: qu.value,
                  folder_id: activeSource.folder_id,
                  convertArgs: {
                    folder_id: activeSource.folder_id,
                    file: activeSource.file,
                    mode,
                    format: fo.value,
                    quality: qu.value,
                    trim,
                  },
                })
              : createJobObject({
                  kind: "download",
                  file_id: activeSource.file_id,
                  title: `${baseTitle}${clipSuffix} (${fo.value.toUpperCase()})`,
                  format: fo.value,
                  quality: safeQ,
                  folder_id: activeSource.folder_id || state.defaultFolderId || "downloads",
                  trim,
                });
            state.jobs.unshift(job);
          });
        }
        cleanupConvMedia();
        state.convTarget = null;
        state.view = "queue";
        state.queueStatusFilter = "";
        pumpQueue();
        render();
      },
    }, "Save");
    renderClipsBar();
    renderEditorCard();

    return el("div", { id: "rc-conv-root", class: "rc-conv" }, [
      el("div", { class: "rc-conv-hd" }, [
        el("div", { class: "rc-conv-ttl" }, [svgEl("i-cut", "i s"), opts.modifyClip ? "Modify Clip" : "Trim & Convert"]),
        el("button", {
          class: "sm",
          title: "Pick any video/audio file from disk",
          onclick: pickDiskSource,
        }, [svgEl("i-folder", "i s"), "Choose file"]),
      ]),
      el("div", { class: "rc-conv-src" }, [srcText]),
      player,
      clipsBar,
      editorCard,
      el("div", { class: "rc-three" }, [
        el("div", { class: "rc-col" }, [el("small", { text: "Type" }), ty]),
        el("div", { class: "rc-col" }, [el("small", { text: "Format" }), fo]),
        el("div", { class: "rc-col" }, [el("small", { text: "Quality" }), qu]),
      ]),
      err,
      el("div", { class: "rc-conv-acts" }, [
        mergeLabel,
        activeSource ? el("button", {
          class: "sec",
          onclick: () => {
            cleanupConvMedia();
            state.convTarget = null;
            render();
          },
        }, "Clear") : null,
        saveBtn,
      ]),
    ]);
  }

  function showMenuForItem(item, ev) {
    ev.stopPropagation();
    closeOverlays();
    popMenu.innerHTML = "";
    const isMissing = state.missingIds.has(item.id);
    [
      !isMissing ? ["i-play", "Play", async () => {
        if (item.file && item.folder_id) {
          const r = await helperCmd("open_file", { folder_id: item.folder_id, file: item.file });
          if (!r.ok && r.error && r.error.code === "FILE_DENIED") {
            state.missingIds.add(item.id);
            showToast("File is missing from folder", "err");
            renderFileListRows();
          }
        } else showToast("File not saved locally", "info");
      }] : null,
      !isMissing ? ["i-edit", "Rename", () => openRenameSheet(item)] : ["i-edit", "Edit title", () => openRenameSheet(item)],
      ["i-folder", isMissing ? "Open folder" : "Show in folder", () => helperCmd(isMissing ? "open_folder" : "show_file", { folder_id: item.folder_id || state.defaultFolderId, file: item.file || "" })],
      item.url ? ["i-link", "Copy link", () => copyLinksSheet([item])] : null,
      !isMissing && item.parent_file ? ["i-cut", "Modify clip…", async () => {
        const pfId = item.parent_folder_id || item.folder_id;
        const chk = await helperCmd("check_files", {
          items: [{ id: "parent", folder_id: pfId, file: item.parent_file }],
        });
        const parentMissing = chk.ok && chk.data && Array.isArray(chk.data.missing) && chk.data.missing.includes("parent");
        const hasTrim = typeof item.trim_start === "number" && typeof item.trim_end === "number" && item.trim_end > item.trim_start;
        if (parentMissing) {
          showToast("Original file is missing — opening this clip instead", "info");
          openInConverter(item, {
            format: item.format ? String(item.format).toLowerCase() : "",
            quality: item.quality || "",
            mode: item.convert_mode || "",
          });
        } else {
          openInConverter({
            ...item,
            file: item.parent_file,
            folder_id: pfId,
          }, {
            modifyClip: true,
            trimOn: hasTrim,
            trimStart: hasTrim ? item.trim_start : null,
            trimEnd: hasTrim ? item.trim_end : null,
            mode: item.convert_mode || "",
            format: item.format ? String(item.format).toLowerCase() : "",
            quality: item.quality || "",
          });
        }
      }] : null,
      !isMissing ? ["i-ref", "Convert…", () => openConvertOnlySheet(item)] : null,
      ["i-dl", "Download again…", () => openDownloadAgainSheet(item)],
      ["i-globe", "Open source page", () => {
        if (item.url && /^https?:\/\//i.test(item.url)) window.open(item.url, "_blank", "noopener,noreferrer");
        else showToast("No source URL available", "info");
      }],
      ["i-info", "Details / Info", () => openDetailsSheet(item)],
      !isMissing ? ["i-trash", "Delete file", () => openDeleteConfirmSheet([item]), "danger"] : ["i-minus", "Remove missing entry", () => dropHistoryItems([item.id]), "danger"],
    ].forEach((entry, idx) => {
      if (!entry) return;
      const [ic, label, fn, cls] = entry;
      if (cls === "danger" && idx > 0) popMenu.appendChild(el("hr"));
      popMenu.appendChild(el("button", {
        class: cls || "",
        onclick: (e) => { e.stopPropagation(); closeOverlays(); fn(); },
      }, [svgEl(ic, "i s"), label]));
    });
    popMenu.hidden = false;
    const pRect = panel.getBoundingClientRect();
    const bRect = ev.currentTarget.getBoundingClientRect();
    const menuW = popMenu.offsetWidth || 190;
    const maxRight = Math.max(10, pRect.width - menuW - 10);
    popMenu.style.right = `${Math.max(10, Math.min(pRect.right - bRect.right, maxRight))}px`;
    popMenu.style.top = `${Math.max(54, Math.min(bRect.bottom - pRect.top + 4, pRect.height - popMenu.offsetHeight - 10))}px`;
  }

  function openDetailsSheet(item) {
    const fmtTag = String(item.format || "").toUpperCase();
    const isAud = kindOfFormat(fmtTag) === "audio";
    const rawRes = item.resolution || (item.quality && item.quality !== "best" && item.quality !== "original"
      ? (/^\d+$/.test(item.quality) ? `${item.quality} kbps` : item.quality) : "");
    const resLbl = rawRes === "1440p" ? "2K (1440p)"
      : rawRes === "1080p" ? "FHD (1080p)"
        : rawRes === "720p" ? "HD (720p)" : rawRes;
    const srcName = item.source || (() => {
      const u = String(item.url || "");
      if (/music\.youtube\.com/i.test(u)) return "YouTube Music";
      if (/youtube\.com|youtu\.be/i.test(u)) return "YouTube";
      if (/instagram\.com/i.test(u)) return "Instagram";
      if (/facebook\.com|fb\.watch/i.test(u)) return "Facebook";
      if (/twitter\.com|x\.com/i.test(u)) return "X";
      if (/reddit\.com/i.test(u)) return "Reddit";
      return "";
    })();
    const typeLbl = (/instagram\.com\/reels?\//i.test(item.url || "") || item.aspect_ratio === "9:16") ? "Reel"
      : /youtube\.com\/shorts\//i.test(item.url || "") ? "Short"
        : (isAud ? "Audio" : "Video");
    const vidStr = [item.video_codec, item.video_bitrate, item.fps].filter(Boolean).join(" · ");
    const audStr = [item.audio_codec, item.audio_bitrate].filter(Boolean).join(" · ");
    const cleanQuality = (resLbl && resLbl !== "best" && resLbl !== "original") ? resLbl : "";
    const mediaLine = isAud
      ? [typeLbl, fmtTag, item.audio_bitrate || cleanQuality].filter(Boolean).join(" · ")
      : [typeLbl, fmtTag, cleanQuality, item.aspect_ratio].filter(Boolean).join(" · ");
    const srcLine = [srcName, item.author].filter(Boolean).join(" · ");
    const singerVal = (item.singer && item.singer !== item.author) ? item.singer : "";
    const sizeLenLine = [humanSize(item.size_bytes), item.duration > 0 ? fmtMMSS(item.duration) : ""].filter(Boolean).join(" · ");
    const rows = [
      ["Title", item.title || item.file || "Untitled"],
      ["Source", srcLine],
      ["Singer", singerVal],
      ["Media", mediaLine],
      ["Size & Length", sizeLenLine],
      ["Video stream", isAud ? "" : vidStr],
      ["Audio stream", isAud ? "" : audStr],
      ["Folder", item.folder_label || item.folder_id],
      ["Downloaded", item.timestamp ? new Date(item.timestamp).toLocaleString() : ""],
    ].filter(([, v]) => Boolean(v));
    const tbl = el("div", { class: "rc-info-tbl" }, rows.map(([k, v]) => el("div", { class: "rc-info-row" }, [
      el("span", { class: "rc-info-k", text: k }),
      el("span", { class: "rc-info-v", text: v, title: v }),
    ])));
    openSheet("Media Details", [tbl], [
      item.url ? el("button", {
        class: "pri",
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(item.url);
            showToast("URL copied!", "ok", 2000);
          } catch {
            showToast("Could not copy URL", "err", 2200);
          }
        },
      }, "Copy URL") : null,
    ]);
  }

  function renderFileListRows(refs) {
    const listWrap = (refs && refs.listWrap) || shadow.getElementById("rc-fl-list");
    const selBar = (refs && refs.selBar) || shadow.getElementById("rc-fl-selbar");
    const fBtn = (refs && refs.fBtn) || shadow.getElementById("rc-fl-fbtn");
    const rBtn = (refs && refs.rBtn) || shadow.getElementById("rc-fl-reset");
    const footEl = (refs && refs.foot) || shadow.getElementById("rc-fl-foot");
    if (!listWrap) return;

    const onlyDone = state.view === "queue";
    const vis = getFilteredFileItems(onlyDone);
    const visIds = new Set(vis.map((x) => x.id));
    for (const id of [...state.selectedIds]) {
      if (!visIds.has(id)) state.selectedIds.delete(id);
    }
    const n = state.selectedIds.size;
    const picked = vis.filter((x) => state.selectedIds.has(x.id));
    const hasDonePicked = picked.some((x) => x.status === "done" && !state.missingIds.has(x.id));
    const allSel = vis.length > 0 && vis.every((x) => state.selectedIds.has(x.id));
    const filterActive = Boolean(state.fileTypeFilter || state.fileDateFilter || state.fileSort !== "new");
    if (fBtn) fBtn.classList.toggle("on", filterActive);
    if (rBtn) rBtn.hidden = !filterActive;

    if (selBar) {
      selBar.hidden = n === 0;
      if (n > 0) {
        selBar.innerHTML = "";
        selBar.appendChild(el("button", { class: "ic", "aria-label": "Exit selection", onclick: () => { state.selectedIds.clear(); renderFileListRows(); } }, svgEl("i-cx", "i s")));
        selBar.appendChild(el("b", { class: "grow", text: `${n} selected` }));
        selBar.appendChild(el("button", { class: "sm", onclick: () => { if (allSel) state.selectedIds.clear(); else vis.forEach((x) => state.selectedIds.add(x.id)); renderFileListRows(); } }, allSel ? "Deselect all" : `Select all (${vis.length})`));
        if (hasDonePicked) {
          selBar.appendChild(el("button", { class: "ic", title: "Convert selected", "aria-label": "Convert selected", onclick: () => openBatchConvertSheet(picked) }, svgEl("i-ref", "i s")));
        }
        selBar.appendChild(el("button", { class: "ic", title: "Clear from list", "aria-label": "Clear from list", onclick: () => dropHistoryItems([...state.selectedIds]) }, svgEl("i-broom", "i s")));
        if (hasDonePicked) {
          selBar.appendChild(el("button", { class: "ic", title: "Delete files", "aria-label": "Delete files", onclick: () => openDeleteConfirmSheet(picked.filter((x) => x.status === "done" && !state.missingIds.has(x.id))) }, svgEl("i-trash", "i s")));
        }
        selBar.appendChild(el("button", { class: "ic", title: "Copy links", "aria-label": "Copy links", onclick: () => copyLinksSheet(picked) }, svgEl("i-link", "i s")));
      }
    }

    const cleanBar = (refs && refs.cleanBar) || shadow.getElementById("rc-fl-clean");
    const visMissing = vis.filter((x) => state.missingIds.has(x.id));
    if (cleanBar) {
      cleanBar.hidden = visMissing.length === 0;
      if (visMissing.length > 0) {
        cleanBar.innerHTML = "";
        cleanBar.appendChild(el("span", { text: `${visMissing.length} missing from folder` }));
        cleanBar.appendChild(el("button", {
          onclick: () => dropHistoryItems(visMissing.map((x) => x.id)),
        }, "Clean missing"));
      }
    }

    const prevScroll = listWrap.scrollTop;
    listWrap.innerHTML = "";
    const isGrid = state.view === "history" && state.fileViewMode === "grid";
    listWrap.className = `scroll-list${n > 0 ? " selecting" : ""}${isGrid ? " grid-view" : ""}`;
    const playItem = async (it) => {
      if (it.file && it.folder_id) {
        const r = await helperCmd("open_file", { folder_id: it.folder_id, file: it.file });
        if (!r.ok && r.error && r.error.code === "FILE_DENIED") {
          state.missingIds.add(it.id);
          showToast("File is missing from folder", "err");
          renderFileListRows();
        }
      } else showToast("File not saved locally", "info");
    };
    if (!vis.length) {
      listWrap.appendChild(el("div", { class: "fl-item" }, el("span", { class: "fl-meta", text: state.history.length ? "No files match your filter." : "No downloads yet. Saved files will appear here." })));
    } else {
      vis.forEach((it) => {
        const isSel = state.selectedIds.has(it.id);
        const isMissing = state.missingIds.has(it.id);
        const isDoneOk = it.status === "done" && !isMissing && Boolean(it.folder_id);
        const fmtTag = String(it.format || "").toUpperCase();
        const isAud = kindOfFormat(fmtTag) === "audio";
        const sz = humanSize(it.size_bytes);
        const rawResTag = it.resolution || (it.quality && it.quality !== "best" && it.quality !== "original"
          ? (/^\d+$/.test(it.quality) ? `${it.quality} kbps` : it.quality)
          : "");
        const resTag = rawResTag === "1440p" ? "2K"
          : rawResTag === "1080p" ? "FHD"
            : rawResTag === "720p" ? "HD"
              : rawResTag;
        const kindTag = (/instagram\.com\/reels?\//i.test(it.url || "") || it.aspect_ratio === "9:16") ? "Reel"
          : /youtube\.com\/shorts\//i.test(it.url || "") ? "Short"
            : "";
        const ytId = it.url ? extractYouTubeId(it.url) : "";
        const thumbSrc = (it.thumbnail && (/^https?:\/\//i.test(it.thumbnail) || /^data:image\/jpeg;base64,/i.test(it.thumbnail)))
          ? it.thumbnail
          : (ytId ? `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg` : "");
        const srcName = it.source || (() => {
          const u = String(it.url || "");
          if (/music\.youtube\.com/i.test(u)) return "YouTube Music";
          if (/youtube\.com|youtu\.be/i.test(u)) return "YouTube";
          if (/instagram\.com/i.test(u)) return "Instagram";
          if (/facebook\.com|fb\.watch/i.test(u)) return "Facebook";
          if (/twitter\.com|x\.com/i.test(u)) return "X";
          if (/reddit\.com/i.test(u)) return "Reddit";
          return "";
        })();
        const infoTooltip = [
          it.title || it.file || "Untitled",
          srcName ? `Source: ${srcName}` : "",
          it.author ? `Author: ${it.author}` : "",
          kindTag ? `Type: ${kindTag}` : (isAud ? "Type: Audio" : "Type: Video"),
          resTag ? `Quality: ${resTag}` : "",
          it.duration > 0 ? `Length: ${fmtMMSS(it.duration)}` : "",
          it.aspect_ratio ? `Aspect ratio: ${it.aspect_ratio}` : "",
          [fmtTag, sz].filter(Boolean).join(" · "),
          it.timestamp ? new Date(it.timestamp).toLocaleString() : "",
        ].filter(Boolean).join("\n");
        const [srcIcId, srcIcCls] = srcName === "YouTube Music"
          ? ["i-yt", "c-yt"]
          : (SITE_ICONS[srcName] || ["", ""]);
        const metaParts = [];
        if (it.author) metaParts.push(it.author);
        if (srcName && !it.author) metaParts.push(srcName);
        if (resTag) metaParts.push(resTag);
        if (sz) metaParts.push(sz);
        if (it.file && /\[clip /i.test(it.file)) metaParts.push("Trimmed");
        else if (it.file && /_converted\./i.test(it.file)) metaParts.push("Converted");
        if (it.status && it.status !== "done") metaParts.push(it.status);
        const dl = dateLabel(it.timestamp);
        if (dl) metaParts.push(dl);

        const cb = el("input", {
          type: "checkbox",
          class: isGrid ? "fl-card-cb" : "",
          checked: isSel,
          "aria-label": it.title || it.file || "Select file",
          onchange: (e) => {
            if (e.target.checked) state.selectedIds.add(it.id);
            else state.selectedIds.delete(it.id);
            closeOverlays();
            renderFileListRows();
          },
        });
        const actBtns = isDoneOk ? [
          el("button", {
            class: "ic",
            title: "Play",
            "aria-label": "Play",
            onclick: (e) => { e.stopPropagation(); playItem(it); },
          }, svgEl("i-play", "i s")),
          el("button", {
            class: "ic",
            title: "Show in folder",
            "aria-label": "Show in folder",
            onclick: (e) => {
              e.stopPropagation();
              helperCmd("show_file", { folder_id: it.folder_id, file: it.file || "" });
            },
          }, svgEl("i-folder", "i s")),
          el("button", {
            class: "ic dng",
            title: "Delete file",
            "aria-label": "Delete file",
            onclick: (e) => { e.stopPropagation(); openDeleteConfirmSheet([it]); },
          }, svgEl("i-trash", "i s")),
          el("button", {
            class: "ic",
            title: "More options",
            "aria-label": "More options",
            onclick: (e) => showMenuForItem(it, e),
          }, svgEl("i-dots", "i s")),
        ] : [
          el("button", {
            class: "ic",
            title: "Clear from list",
            "aria-label": "Clear from list",
            onclick: (e) => { e.stopPropagation(); dropHistoryItems([it.id]); },
          }, svgEl("i-broom", "i s")),
          el("button", {
            class: "ic",
            title: "More options",
            "aria-label": "More options",
            onclick: (e) => showMenuForItem(it, e),
          }, svgEl("i-dots", "i s")),
        ];

        if (isGrid) {
          const topBadgeTxt = isAud ? fmtTag : [fmtTag, resTag].filter(Boolean).join(" · ");
          const thumbImg = thumbSrc ? el("img", {
            src: thumbSrc,
            alt: "",
            class: "fl-card-thumb",
            loading: "lazy",
            referrerpolicy: "no-referrer",
            onerror: (e) => { e.currentTarget.remove(); },
          }) : null;
          const card = el("div", { class: `fl-card${isSel ? " sel" : ""}${isMissing ? " missing" : ""}`, title: infoTooltip }, [
            el("div", { class: `fl-card-top ${isAud ? "aud" : "vid"}` }, [
              svgEl(isAud ? "i-music" : "i-film", "i l"),
              thumbImg,
              cb,
              kindTag ? el("span", { class: "fl-kind-tag fl-card-kind", text: kindTag }) : null,
              topBadgeTxt ? el("span", { class: "fl-card-tag", text: topBadgeTxt }) : null,
              it.duration > 0 ? el("span", { class: "fl-card-dur", text: fmtMMSS(it.duration) }) : null,
            ]),
            el("div", { class: "fl-card-body" }, [
              el("div", { class: "fl-name", text: it.title || it.file || "Untitled", title: it.file || it.title }),
              el("div", { class: "fl-card-slot" }, [
                el("div", { class: `fl-meta${it.status === "failed" ? " err" : ""}`, text: metaParts.join(" · ") }),
                el("div", { class: "fl-card-acts" }, actBtns),
              ]),
            ]),
          ]);
          card.addEventListener("click", (e) => {
            if (e.target.closest("button, input")) return;
            if (state.selectedIds.size > 0) {
              if (state.selectedIds.has(it.id)) state.selectedIds.delete(it.id);
              else state.selectedIds.add(it.id);
              closeOverlays();
              renderFileListRows();
            }
          });
          listWrap.appendChild(card);
          return;
        }

        const listThumb = thumbSrc ? el("img", {
          src: thumbSrc,
          alt: "",
          class: "fl-thumb",
          loading: "lazy",
          referrerpolicy: "no-referrer",
          onerror: (e) => { e.currentTarget.remove(); },
        }) : null;
        const metaRow = el("div", { class: `fl-meta${it.status === "failed" ? " err" : ""}` }, [
          srcIcId ? svgEl(srcIcId, `i fl-src-ic ${srcIcCls}`) : null,
          el("span", { text: metaParts.join(" · ") }),
        ]);
        const row = el("div", { class: `fl-item${isSel ? " sel" : ""}${isMissing ? " missing" : ""}` }, [
          el("div", { class: `fl-lead${listThumb ? " has-thumb" : ""}` }, [
            el("span", { class: `fl-ico ${isAud ? "aud-ic" : "vid-ic"}` }, svgEl(isAud ? "i-music" : "i-film", "i s")),
            listThumb,
            (listThumb && it.duration > 0) ? el("span", { class: "fl-dur-badge", text: fmtMMSS(it.duration) }) : null,
            cb,
          ]),
          el("div", { class: "fl-info" }, [
            el("div", { class: "fl-title-row" }, [
              el("div", { class: "fl-name", text: it.title || it.file || "Untitled", title: infoTooltip }),
              kindTag ? el("span", { class: "fl-kind-tag", text: kindTag }) : null,
              fmtTag ? el("span", { class: `fl-fmt ${isAud ? "aud" : "vid"}`, text: fmtTag }) : null,
              isMissing ? el("span", { class: "fl-miss", text: "Missing" }) : null,
            ]),
            metaRow,
          ]),
          el("div", { class: "fl-acts" }, actBtns),
        ]);
        row.addEventListener("mousemove", (e) => {
          const r = row.getBoundingClientRect();
          const inLeft = (e.clientX - r.left) < r.width * 0.30;
          row.classList.toggle("hz-l", inLeft);
          row.classList.toggle("hz-r", !inLeft);
        });
        row.addEventListener("mouseleave", () => {
          row.classList.remove("hz-l", "hz-r", "tap");
        });
        row.addEventListener("click", (e) => {
          if (e.target.closest("button, input")) return;
          if (state.selectedIds.size > 0) {
            if (state.selectedIds.has(it.id)) state.selectedIds.delete(it.id);
            else state.selectedIds.add(it.id);
            closeOverlays();
            renderFileListRows();
            return;
          }
          listWrap.querySelectorAll(".tap").forEach((x) => { if (x !== row) x.classList.remove("tap"); });
          row.classList.toggle("tap");
        });
        listWrap.appendChild(row);
      });
    }
    listWrap.scrollTop = prevScroll;
    updateFileFooterDOM(footEl);
  }

  function renderFileListSection(showTitle) {
    const searchInp = el("input", {
      id: "rc-fq",
      type: "search",
      placeholder: "Search files",
      "aria-label": "Search files",
      value: state.fileQuery,
      oninput: (e) => {
        state.fileQuery = e.target.value;
        state.selectedIds.clear();
        closeOverlays();
        renderFileListRows();
        const lst = shadow.getElementById("rc-fl-list");
        if (lst) lst.scrollTop = 0;
      },
    });
    const filterActive = Boolean(state.fileTypeFilter || state.fileDateFilter || state.fileSort !== "new");
    const typeSel = el("select", {
      "aria-label": "Filter by type",
      onchange: (e) => { state.fileTypeFilter = e.target.value; state.selectedIds.clear(); renderFileListRows(); },
    }, [["", "All types"], ["video", "Video"], ["audio", "Audio"]].map(([v, l]) => el("option", { value: v, selected: state.fileTypeFilter === v, text: l })));
    const statusSel = el("select", {
      "aria-label": "Filter by status",
      onchange: (e) => { state.fileStatusFilter = e.target.value; state.selectedIds.clear(); renderFileListRows(); },
    }, [
      ["done", "Completed"],
      ["failed", "Failed"],
      ["cancelled", "Cancelled"],
      ["missing", "Missing"],
      ["", "All status"],
    ].map(([v, l]) => el("option", { value: v, selected: state.fileStatusFilter === v, text: l })));
    const dateSel = el("select", {
      "aria-label": "Filter by date",
      onchange: (e) => { state.fileDateFilter = e.target.value; state.selectedIds.clear(); renderFileListRows(); },
    }, [["", "Any date"], ["0", "Today"], ["1", "Yesterday"], ["7", "Last 7 days"], ["30", "Last 30 days"]].map(([v, l]) => el("option", { value: v, selected: state.fileDateFilter === v, text: l })));
    const sortSel = el("select", {
      "aria-label": "Sort by",
      onchange: (e) => { state.fileSort = e.target.value; state.selectedIds.clear(); renderFileListRows(); },
    }, [["new", "Newest first"], ["old", "Oldest first"], ["az", "Name A–Z"], ["za", "Name Z–A"], ["big", "Largest first"], ["small", "Smallest first"]].map(([v, l]) => el("option", { value: v, selected: state.fileSort === v, text: l })));
    const resetBtn = el("button", {
      id: "rc-fl-reset",
      class: "sm",
      hidden: !filterActive,
      onclick: () => {
        state.fileTypeFilter = "";
        state.fileDateFilter = "";
        state.fileSort = "new";
        typeSel.value = "";
        dateSel.value = "";
        sortSel.value = "new";
        renderFileListRows();
      },
    }, "Reset");

    const selBar = el("div", { id: "rc-fl-selbar", class: "fl-bar", hidden: true });
    const sortOpts = [["new", "Newest first"], ["old", "Oldest first"], ["az", "Name A–Z"], ["za", "Name Z–A"], ["big", "Largest first"], ["small", "Smallest first"]];
    const viewBtn = el("button", {
      id: "rc-fl-vbtn",
      class: "fl-fbtn",
      title: state.fileViewMode === "grid" ? "Switch to list view" : "Switch to grid view",
      "aria-label": state.fileViewMode === "grid" ? "Switch to list view" : "Switch to grid view",
      onclick: () => {
        state.fileViewMode = state.fileViewMode === "grid" ? "list" : "grid";
        try { localStorage.setItem("rc_file_view_mode", state.fileViewMode); } catch {}
        viewBtn.innerHTML = "";
        viewBtn.appendChild(svgEl(state.fileViewMode === "grid" ? "i-list" : "i-grid", "i s"));
        const lbl = state.fileViewMode === "grid" ? "Switch to list view" : "Switch to grid view";
        viewBtn.title = lbl;
        viewBtn.setAttribute("aria-label", lbl);
        renderFileListRows();
      },
    }, svgEl(state.fileViewMode === "grid" ? "i-list" : "i-grid", "i s"));
    const sortBtn = el("button", {
      id: "rc-fl-fbtn",
      class: `fl-fbtn${state.fileSort !== "new" ? " on" : ""}`,
      title: "Sort by",
      "aria-label": "Sort by",
      onclick: (ev) => {
        ev.stopPropagation();
        popMenu.innerHTML = "";
        sortOpts.forEach(([v, l]) => {
          popMenu.appendChild(el("button", {
            onclick: () => {
              state.fileSort = v;
              state.selectedIds.clear();
              closeOverlays();
              sortBtn.classList.toggle("on", v !== "new");
              renderFileListRows();
            },
          }, [state.fileSort === v ? svgEl("i-check", "i s") : el("span", { style: "display:inline-block;width:14px" }), l]));
        });
        popMenu.hidden = false;
        const pRect = panel.getBoundingClientRect();
        const bRect = ev.currentTarget.getBoundingClientRect();
        popMenu.style.right = `${Math.max(10, pRect.right - bRect.right)}px`;
        popMenu.style.top = `${Math.max(54, Math.min(bRect.bottom - pRect.top + 4, pRect.height - popMenu.offsetHeight - 10))}px`;
      },
    }, svgEl("i-sort", "i s"));
    const fBtn = sortBtn;
    const cleanBar = el("div", { id: "rc-fl-clean", class: "fl-clean-bar", hidden: true });
    const listWrap = el("div", {
      id: "rc-fl-list",
      class: "scroll-list",
      onscroll: () => { popMenu.hidden = true; },
    });
    const foot = el("div", { id: "rc-fl-foot", class: "fl-foot" });

    const wrap = el("div", { style: "display:flex;flex-direction:column;flex:1 1 auto;min-height:0;overflow:hidden" }, [
      showTitle ? el("div", { class: "fl-bar" }, [
        el("b", { class: "grow", text: `History (${state.history.length})` }),
        state.history.length > 0 ? el("button", {
          class: "sm danger",
          onclick: async () => {
            await dropHistoryItems(state.history.map((x) => x.id));
          },
        }, "Clear list") : null,
      ]) : null,
      el("div", { class: "fl-bar", style: "border-bottom:1px solid var(--bd)" }, [
        typeSel,
        state.view === "history" ? statusSel : null,
        el("div", { class: "fl-search-wrap" }, [svgEl("i-search", "i s"), searchInp]),
        el("div", { class: "fl-rt-tools" }, [
          state.view === "history" ? viewBtn : null,
          sortBtn,
        ]),
      ]),
      selBar,
      cleanBar,
      listWrap,
      foot,
    ]);
    renderFileListRows({ listWrap, selBar, fBtn, rBtn: resetBtn, cleanBar, foot });
    return wrap;
  }

  function renderHistory() {
    return el("div", { class: "view-shell" }, renderFileListSection(false));
  }

  function buildFileRowNode(it, listWrap) {
    const isSel = state.selectedIds.has(it.id);
    const isMissing = state.missingIds.has(it.id);
    const fmtTag = String(it.format || "").toUpperCase();
    const isAud = kindOfFormat(fmtTag) === "audio";
    const sz = humanSize(it.size_bytes);
    const metaParts = [];
    if (sz) metaParts.push(sz);
    if (it.quality && it.quality !== "best" && it.quality !== "original") {
      metaParts.push(/^\d+$/.test(it.quality) ? `${it.quality} kbps` : it.quality);
    }
    if (it.file && /\[clip /i.test(it.file)) metaParts.push("Trimmed");
    else if (it.file && /_converted\./i.test(it.file)) metaParts.push("Converted");
    if (it.status && it.status !== "done") metaParts.push(it.status);
    const dl = dateLabel(it.timestamp);
    if (dl) metaParts.push(dl);

    const cb = el("input", {
      type: "checkbox",
      checked: isSel,
      "aria-label": it.title || it.file || "Select file",
      onchange: (e) => {
        if (e.target.checked) state.selectedIds.add(it.id);
        else state.selectedIds.delete(it.id);
        closeOverlays();
        if (state.view === "queue") renderQueueBody();
        else renderFileListRows();
      },
    });
    const row = el("div", { class: `fl-item${isSel ? " sel" : ""}${isMissing ? " missing" : ""}` }, [
      el("div", { class: "fl-lead" }, [
        cb,
        el("span", { class: `fl-ico ${isAud ? "aud-ic" : "vid-ic"}` }, svgEl(isAud ? "i-music" : "i-film", "i s")),
      ]),
      el("div", { class: "fl-info" }, [
        el("div", { class: "fl-title-row" }, [
          el("div", { class: "fl-name", text: it.title || it.file || "Untitled", title: it.file || it.title }),
          fmtTag ? el("span", { class: `fl-fmt ${isAud ? "aud" : "vid"}`, text: fmtTag }) : null,
          isMissing ? el("span", { class: "fl-miss", text: "Missing" }) : null,
        ]),
        el("div", { class: `fl-meta${it.status === "failed" ? " err" : ""}`, text: metaParts.join(" · ") }),
      ]),
      el("div", { class: "fl-acts" }, [
        it.folder_id && it.status === "done" && !isMissing ? el("button", {
          class: "ic",
          title: "Show in folder",
          "aria-label": "Show in folder",
          onclick: (e) => {
            e.stopPropagation();
            helperCmd("show_file", { folder_id: it.folder_id, file: it.file || "" });
          },
        }, svgEl("i-folder", "i s")) : null,
        it.url ? el("button", {
          class: "ic",
          title: "Copy link",
          "aria-label": "Copy link",
          onclick: (e) => {
            e.stopPropagation();
            copyLinksSheet([it]);
          },
        }, svgEl("i-link", "i s")) : null,
        el("button", {
          class: "ic",
          title: "More options",
          "aria-label": "More options",
          onclick: (e) => showMenuForItem(it, e),
        }, svgEl("i-dots", "i s")),
      ]),
    ]);
    row.addEventListener("click", (e) => {
      if (e.target.closest("button, input")) return;
      if (state.selectedIds.size > 0) {
        if (state.selectedIds.has(it.id)) state.selectedIds.delete(it.id);
        else state.selectedIds.add(it.id);
        closeOverlays();
        if (state.view === "queue") renderQueueBody();
        else renderFileListRows();
        return;
      }
      listWrap.querySelectorAll(".tap").forEach((x) => { if (x !== row) x.classList.remove("tap"); });
      row.classList.toggle("tap");
    });
    return row;
  }

  function renderQueueBody(refs) {
    const listWrap = (refs && refs.listWrap) || shadow.getElementById("rc-q-list");
    const cleanBar = (refs && refs.cleanBar) || shadow.getElementById("rc-q-clean");
    const failBar = (refs && refs.failBar) || shadow.getElementById("rc-q-failbar");
    const selBar = (refs && refs.selBar) || shadow.getElementById("rc-q-selbar");
    const fBtn = (refs && refs.fBtn) || shadow.getElementById("rc-q-fbtn");
    const rBtn = (refs && refs.rBtn) || shadow.getElementById("rc-q-reset");
    const footEl = (refs && refs.foot) || shadow.getElementById("rc-fl-foot");
    if (!listWrap) return;

    const st = state.queueStatusFilter;
    const q = state.queueQuery.trim().toLowerCase();
    const tp = state.queueTypeFilter;
    const filterActive = Boolean(st || tp || state.queueSort !== "new");
    if (fBtn) fBtn.classList.toggle("on", filterActive);
    if (rBtn) rBtn.hidden = !filterActive;

    const matchTextAndType = (title, fmt) => {
      if (tp && kindOfFormat(fmt || "") !== tp) return false;
      if (q && !`${title || ""} ${fmt || ""}`.toLowerCase().includes(q)) return false;
      return true;
    };

    const activeJobs = state.jobs.filter((j) => (j.status === "running" || j.status === "paused") && matchTextAndType(j.title, j.format) && (
      !st || st === "pending" || (st === "downloading" && j.status === "running" && j.phase !== "convert") ||
      (st === "converting" && j.status === "running" && j.phase === "convert") ||
      (st === "paused" && j.status === "paused")
    ));
    const waitJobs = state.jobs.filter((j) => j.status === "queued" && matchTextAndType(j.title, j.format) && (!st || st === "pending" || st === "waiting"));
    const failJobs = state.jobs.filter((j) => j.status === "failed" && matchTextAndType(j.title, j.format) && (!st || st === "failed"));

    let doneItems = [];
    if (!st || st === "completed" || st === "missing") {
      doneItems = state.history.filter((it) => {
        if (it.status !== "done") return false;
        if (st === "missing" && !state.missingIds.has(it.id)) return false;
        return matchTextAndType(it.title || it.file, it.format);
      });
      const sorters = {
        new: (a, b) => (b.timestamp || 0) - (a.timestamp || 0),
        old: (a, b) => (a.timestamp || 0) - (b.timestamp || 0),
        az: (a, b) => String(a.title || a.file || "").localeCompare(String(b.title || b.file || "")),
        za: (a, b) => String(b.title || b.file || "").localeCompare(String(a.title || a.file || "")),
        big: (a, b) => (Number(b.size_bytes) || 0) - (Number(a.size_bytes) || 0),
        small: (a, b) => (Number(a.size_bytes) || 0) - (Number(b.size_bytes) || 0),
      };
      doneItems = doneItems.slice().sort(sorters[state.queueSort] || sorters.new);
    }

    const visMissing = doneItems.filter((x) => state.missingIds.has(x.id));
    if (cleanBar) {
      cleanBar.hidden = true;
    }
    if (failBar) {
      failBar.hidden = failJobs.length === 0;
      if (failJobs.length > 0) {
        failBar.innerHTML = "";
        failBar.appendChild(el("span", { text: `${failJobs.length} failed` }));
        failBar.appendChild(el("div", { class: "row", style: "gap:5px" }, [
          el("button", { class: "sm pri", onclick: retryAllFailed }, [svgEl("i-ref", "i s"), "Retry all"]),
          el("button", { class: "sm", onclick: () => { state.jobs = state.jobs.filter((j) => j.status !== "failed" && j.status !== "cancelled"); renderQueueBody(); updateQueueSummaryDOM(); } }, "Clear"),
        ]));
      }
    }

    const n = state.selectedIds.size;
    if (selBar) {
      selBar.hidden = n === 0;
      if (n > 0) {
        const picked = state.history.filter((x) => state.selectedIds.has(x.id));
        const allSel = doneItems.length > 0 && doneItems.every((x) => state.selectedIds.has(x.id));
        selBar.innerHTML = "";
        selBar.appendChild(el("button", { class: "ic", "aria-label": "Exit selection", onclick: () => { state.selectedIds.clear(); renderQueueBody(); } }, svgEl("i-cx", "i s")));
        selBar.appendChild(el("b", { class: "grow", text: `${n} selected` }));
        selBar.appendChild(el("button", { class: "sm", onclick: () => { if (allSel) state.selectedIds.clear(); else doneItems.forEach((x) => state.selectedIds.add(x.id)); renderQueueBody(); } }, allSel ? "Deselect all" : `Select all (${doneItems.length})`));
        selBar.appendChild(el("button", { class: "ic", title: "Convert selected", "aria-label": "Convert selected", onclick: () => openBatchConvertSheet(picked) }, svgEl("i-ref", "i s")));
        selBar.appendChild(el("button", { class: "ic", title: "Copy links", "aria-label": "Copy links", onclick: () => copyLinksSheet(picked) }, svgEl("i-link", "i s")));
        selBar.appendChild(el("button", { class: "ic", title: "Clear from list", "aria-label": "Clear from list", onclick: () => dropHistoryItems([...state.selectedIds]) }, svgEl("i-broom", "i s")));
      }
    }

    const renderActiveCard = (j) => {
      const isPz = j.status === "paused";
      const isCv = j.status === "running" && j.phase === "convert";
      const modeCls = isPz ? "pz" : (isCv ? "cv" : "dl");
      const chipText = isPz ? "Paused" : (isCv ? "Converting" : "Downloading");
      return el("div", { class: "q-item" }, [
        el("div", { class: "q-item-hd" }, [
          el("b", { text: j.title, title: j.title }),
          el("span", { id: `jq-chip-${j.id}`, class: `q-chip ${modeCls}`, text: chipText }),
        ]),
        el("div", { class: "q-bar-row" }, [
          el("div", { id: `jq-barwrap-${j.id}`, class: `pbar ${modeCls}` }, el("div", { id: `jq-bar-${j.id}`, style: `width:${Math.max(0, Math.min(100, j.percent || 0))}%` })),
          el("button", {
            id: `jq-pbtn-${j.id}`,
            class: `q-cbtn${isPz ? " resume" : ""}`,
            disabled: isCv,
            title: isCv ? "Converting — cannot pause" : (isPz ? "Resume" : "Pause"),
            "aria-label": isCv ? "Converting" : (isPz ? "Resume" : "Pause"),
            onclick: () => (isPz ? resumeJob(j.id) : pauseJob(j.id)),
          }, svgEl(isPz ? "i-play" : "i-pause", "i s")),
          el("button", {
            class: "q-cbtn cancel",
            title: "Cancel",
            "aria-label": "Cancel",
            onclick: () => cancelJob(j.id),
          }, svgEl("i-cx", "i s")),
        ]),
        el("div", { id: `jq-meta-${j.id}`, class: "q-meta", text: j.statusText }),
      ]);
    };

    const prevScroll = listWrap.scrollTop;
    listWrap.innerHTML = "";
    listWrap.className = `scroll-list${n > 0 ? " selecting" : ""}`;
    const showDoneInQueue = state.queueStatusFilter === "completed" || state.queueStatusFilter === "missing";
    const visDone = showDoneInQueue ? doneItems : [];
    const totalShown = activeJobs.length + waitJobs.length + failJobs.length + visDone.length;
    if (panel.classList.contains("rc-desktop")) {
      const tbody = el("tbody");
      const tblJobs = [...activeJobs, ...waitJobs, ...failJobs];
      const showCb = visDone.length > 0;
      tblJobs.forEach((j) => {
        const isPz = j.status === "paused";
        const isWait = j.status === "queued";
        const isFail = j.status === "failed";
        const isCv = j.status === "running" && j.phase === "convert";
        const [badgeCls, badgeTxt, stepTxt] = jobBadgeMeta(j);
        const pct = Math.max(0, Math.min(100, Math.round(j.percent || 0)));
        const spdTxt = (j.status === "running" && !isCv && j.speedBps > 0) ? humanSpeed(j.speedBps) : "—";
        const szTxt = jobSizeText(j);
        const rawErr = isFail ? String(j.error || "Failed") : "";
        const subTxt = isFail ? shortErrorText(rawErr) : stepTxt;
        const rowCells = [
          el("td", {}, el("div", { class: "t-name", text: j.title || "Video", title: j.title || "" })),
          el("td", { class: "t-nw" }, el("span", { id: `jq-chip-${j.id}`, class: `t-badge ${badgeCls}`, text: badgeTxt })),
          el("td", {}, [
            el("div", { class: "t-bar" }, el("i", { id: `jq-bar-${j.id}`, style: `width:${pct}%` })),
            el("div", { id: `jq-meta-${j.id}`, class: "t-sub", text: subTxt, title: rawErr || subTxt }),
          ]),
          el("td", { id: `jq-spd-${j.id}`, class: "t-nw", text: spdTxt }),
          el("td", { id: `jq-sz-${j.id}`, class: "t-nw", text: szTxt }),
          el("td", { class: "t-act" }, isFail ? [
            el("button", { class: "t-act-btn", title: "Retry", "aria-label": "Retry", onclick: () => retryJob(j.id) }, svgEl("i-ref", "i s")),
            el("button", { class: "t-act-btn", title: "Remove", "aria-label": "Remove", onclick: () => { state.jobs = state.jobs.filter((x) => x.id !== j.id); renderQueueBody(); updateQueueSummaryDOM(); } }, svgEl("i-cx", "i s")),
          ] : isWait ? [
            el("button", { class: "t-act-btn", title: "Move to top", "aria-label": "Move to top", onclick: () => moveJobTop(j.id) }, svgEl("i-up2", "i s")),
            el("button", { class: "t-act-btn", title: "Cancel", "aria-label": "Cancel", onclick: () => cancelJob(j.id) }, svgEl("i-cx", "i s")),
          ] : [
            el("button", {
              id: `jq-pbtn-${j.id}`,
              class: "t-act-btn",
              title: isPz ? "Resume" : "Pause",
              "aria-label": isPz ? "Resume" : "Pause",
              disabled: isCv,
              onclick: () => (isPz ? resumeJob(j.id) : pauseJob(j.id)),
            }, svgEl(isPz ? "i-play" : "i-pause", "i s")),
            el("button", { class: "t-act-btn", title: "Cancel", "aria-label": "Cancel", onclick: () => cancelJob(j.id) }, svgEl("i-cx", "i s")),
          ]),
        ];
        if (showCb) rowCells.unshift(el("td", {}, el("input", { type: "checkbox", disabled: true })));
        tbody.appendChild(el("tr", {}, rowCells));
      });
      visDone.forEach((it) => {
        const isSel = state.selectedIds.has(it.id);
        const szTxt = it.size_bytes > 0 ? humanSize(it.size_bytes) : "—";
        const infoTxt = [it.quality || String(it.format || "").toUpperCase(), it.date || ""].filter(Boolean).join(" · ");
        tbody.appendChild(el("tr", {}, [
          el("td", {}, el("input", {
            type: "checkbox",
            checked: isSel,
            onchange: (e) => {
              if (e.target.checked) state.selectedIds.add(it.id); else state.selectedIds.delete(it.id);
              renderQueueBody();
            },
          })),
          el("td", {}, el("div", { class: "t-name", text: it.title || it.file || "File", title: it.title || it.file || "" })),
          el("td", {}, el("span", { class: "t-badge", text: "Complete" })),
          el("td", {}, el("div", { class: "t-sub", text: infoTxt || "Saved" })),
          el("td", { text: "—" }),
          el("td", { text: szTxt }),
          el("td", { class: "t-act" }, [
            el("button", { class: "t-act-btn", title: "Open folder", "aria-label": "Open folder", onclick: () => helperCmd("show_file", { folder_id: it.folder_id || state.defaultFolderId, file: it.file || "" }) }, svgEl("i-folder", "i s")),
            it.url ? el("button", { class: "t-act-btn", title: "Copy link", "aria-label": "Copy link", onclick: () => navigator.clipboard.writeText(it.url).then(() => showToast("Link copied", "ok")).catch(() => {}) }, svgEl("i-link", "i s")) : null,
            el("button", { class: "t-act-btn", title: "Clear from list", "aria-label": "Clear from list", onclick: () => dropHistoryItems([it.id]) }, svgEl("i-broom", "i s")),
          ]),
        ]));
      });
      if (!tblJobs.length && !visDone.length) {
        tbody.appendChild(el("tr", {}, el("td", { class: "t-empty", colSpan: showCb ? "7" : "6", text: filterActive || q ? "No downloads match your filter." : "No active downloads. Completed files are in History." })));
      }
      const headCells = [
        el("th", { class: "col-name", text: "Name" }),
        el("th", { class: "col-stat", text: "Status" }),
        el("th", { class: "col-prog", text: "Progress" }),
        el("th", { class: "col-spd", text: "Speed" }),
        el("th", { class: "col-sz", text: "Size" }),
        el("th", { class: "col-act", style: "text-align:right", text: "Actions" }),
      ];
      if (showCb) {
        headCells.unshift(el("th", { class: "col-cb" }, el("input", {
          type: "checkbox",
          "aria-label": "Select all",
          checked: visDone.length > 0 && visDone.every((x) => state.selectedIds.has(x.id)),
          onchange: (e) => {
            visDone.forEach((x) => { if (e.target.checked) state.selectedIds.add(x.id); else state.selectedIds.delete(x.id); });
            renderQueueBody();
          },
        })));
      }
      listWrap.appendChild(el("div", { class: "rc-dl-twrap" }, [
        el("table", { class: "rc-dl-tbl" }, [
          el("thead", {}, el("tr", {}, headCells)),
          tbody,
        ]),
      ]));
    } else if (totalShown === 0) {
      listWrap.appendChild(el("div", { class: "fl-item" }, el("span", { class: "fl-meta", text: filterActive || q ? "No downloads match your filter." : "No downloads yet. Queue videos or a playlist to download in parallel." })));
    } else {
      if (activeJobs.length) {
        listWrap.appendChild(el("div", { class: "q-list-pad", style: "padding-bottom:2px" }, activeJobs.map(renderActiveCard)));
      }
      waitJobs.forEach((j) => {
        listWrap.appendChild(el("div", { class: "q-row" }, [
          el("div", { class: "q-row-info" }, [
            el("div", { class: "fl-title-row" }, [
              el("b", { text: j.title, title: j.title }),
              el("span", { class: "q-chip pz", text: "Pending" }),
            ]),
            el("small", { text: `${String(j.format || "").toUpperCase()} · ${j.quality || "best"}` }),
          ]),
          el("div", { class: "q-row-acts" }, [
            el("button", { class: "ic", title: "Move to top", "aria-label": "Move to top", onclick: () => moveJobTop(j.id) }, svgEl("i-up2", "i s")),
            el("button", { class: "ic", style: "color:var(--dng)", title: "Cancel", "aria-label": "Cancel", onclick: () => cancelJob(j.id) }, svgEl("i-cx", "i s")),
          ]),
        ]));
      });
      failJobs.forEach((j) => {
        const rawErr = String(j.error || j.statusText || "Failed");
        const needsLogin = /not a bot|sign in to confirm/i.test(rawErr);
        const displayErr = needsLogin
          ? "YouTube asked for sign-in. Retry with your browser login (and lower Parallel to 1x–2x)."
          : rawErr;
        listWrap.appendChild(el("div", { class: "q-row" }, [
          el("div", { class: "q-row-info" }, [
            el("div", { class: "fl-title-row" }, [
              el("b", { text: j.title, title: j.title }),
              el("span", { class: "q-chip fail", text: "Failed" }),
            ]),
            el("small", { class: "err", text: displayErr, title: rawErr }),
            needsLogin ? el("div", { style: "margin-top:5px" }, [
              el("button", { class: "sm pri", onclick: () => retryJob(j.id, true) }, "Retry with login"),
            ]) : null,
          ]),
          el("div", { class: "q-row-acts" }, [
            el("button", { class: "ic", title: "Retry", "aria-label": "Retry", onclick: () => retryJob(j.id) }, svgEl("i-ref", "i s")),
            el("button", { class: "ic", title: "Remove", "aria-label": "Remove", onclick: () => { state.jobs = state.jobs.filter((x) => x.id !== j.id); renderQueueBody(); updateQueueSummaryDOM(); } }, svgEl("i-cx", "i s")),
          ]),
        ]));
      });
      doneItems.forEach((it) => listWrap.appendChild(buildFileRowNode(it, listWrap)));
    }
    listWrap.scrollTop = prevScroll;
    updateFileFooterDOM(footEl);
  }

  function renderQueue() {
    const c = queueCounts();
    const allPaused = c.active > 0 && c.running === 0 && c.queued === 0 && c.paused > 0;
    const hasRunningOrQueued = c.downloading > 0 || c.queued > 0;
    const onlyCv = !hasRunningOrQueued && c.paused === 0 && c.converting > 0;

    const sumCard = el("div", { id: "rc-qsum-card", class: "q-sum", hidden: c.active === 0 }, [
      el("div", { class: "q-sum-top" }, [
        el("span", { id: "rc-qdot", class: `q-dot${allPaused ? " paused" : ""}` }),
        el("span", { id: "rc-qspeed", class: `q-speed${allPaused ? " paused" : ""}`, text: allPaused ? "Paused" : (onlyCv ? `Converting (${c.converting})...` : `Total: ${humanSpeed(c.speedBps)}`) }),
        el("span", { id: "rc-qopct", class: "q-pct", text: `${c.overallPct}%` }),
        el("button", {
          id: "rc-qpauseall",
          class: "q-sum-ic",
          disabled: onlyCv,
          title: onlyCv ? "Converting — cannot pause" : (hasRunningOrQueued ? "Pause all" : "Resume all"),
          "aria-label": onlyCv ? "Converting — cannot pause" : (hasRunningOrQueued ? "Pause all" : "Resume all"),
          onclick: pauseOrResumeAll,
        }, svgEl(hasRunningOrQueued || onlyCv ? "i-pause" : "i-play", "i s")),
        el("button", {
          class: "q-sum-ic cancel",
          title: "Cancel all",
          "aria-label": "Cancel all",
          onclick: cancelAllJobs,
        }, svgEl("i-cx", "i s")),
      ]),
      el("div", { class: "q-dbar" }, [
        el("div", { id: "rc-qseg-dl", class: "seg-dl", style: `width:${c.dlBarPct.toFixed(1)}%` }),
        el("div", { id: "rc-qseg-cv", class: "seg-cv", style: `width:${c.cvBarPct.toFixed(1)}%` }),
      ]),
      el("div", { id: "rc-qcounts", class: "q-counts" }),
      el("div", { class: "q-controls" }, [
        el("span", { class: "q-par" }, [
          "Parallel:",
          el("select", {
            "aria-label": "Parallel downloads",
            onchange: (e) => {
              state.parallelCount = Math.max(1, Math.min(6, Number(e.target.value) || 4));
              savePref({ rc_parallel: state.parallelCount });
              pumpQueue();
            },
          }, [1, 2, 3, 4, 5, 6].map((n) => el("option", { value: String(n), selected: state.parallelCount === n, text: `${n}x` }))),
        ]),
        el("button", {
          class: `split-chip${state.splitConvert ? " on" : ""}`,
          "aria-pressed": String(state.splitConvert),
          title: "Frees download slots while converting so internet speed stays steady",
          onclick: () => {
            state.splitConvert = !state.splitConvert;
            savePref({ rc_split_convert: state.splitConvert });
            pumpQueue();
            render();
          },
        }, `Split convert: ${state.splitConvert ? "ON" : "OFF"}`),
      ]),
    ]);

    const searchInp = el("input", {
      id: "rc-qq",
      type: "search",
      placeholder: "Search downloads",
      "aria-label": "Search downloads",
      value: state.queueQuery,
      oninput: (e) => {
        state.queueQuery = e.target.value;
        state.selectedIds.clear();
        closeOverlays();
        renderQueueBody();
      },
    });
    const statusSel = el("select", {
      id: "rc-qst",
      "aria-label": "Filter by status",
      onchange: (e) => {
        state.queueStatusFilter = e.target.value;
        state.selectedIds.clear();
        if (state.queueStatusFilter === "missing") checkMissingFiles();
        renderQueueBody();
      },
    }, [
      ["", "All status"],
      ["pending", "Pending"],
      ["downloading", "Downloading"],
      ["converting", "Converting"],
      ["waiting", "Waiting"],
      ["paused", "Paused"],
      ["completed", "Completed"],
      ["failed", "Failed"],
      ["missing", "Missing"],
    ].map(([v, l]) => el("option", { value: v, selected: state.queueStatusFilter === v, text: l })));
    const typeSel = el("select", {
      "aria-label": "Filter by type",
      onchange: (e) => { state.queueTypeFilter = e.target.value; state.selectedIds.clear(); renderQueueBody(); },
    }, [["", "All types"], ["video", "Video"], ["audio", "Audio"]].map(([v, l]) => el("option", { value: v, selected: state.queueTypeFilter === v, text: l })));
    const sortSel = el("select", {
      "aria-label": "Sort by",
      onchange: (e) => { state.queueSort = e.target.value; state.selectedIds.clear(); renderQueueBody(); },
    }, [["new", "Newest first"], ["old", "Oldest first"], ["az", "Name A–Z"], ["za", "Name Z–A"], ["big", "Largest first"], ["small", "Smallest first"]].map(([v, l]) => el("option", { value: v, selected: state.queueSort === v, text: l })));
    const filterActive = Boolean(state.queueStatusFilter || state.queueTypeFilter || state.queueSort !== "new");
    const resetBtn = el("button", {
      id: "rc-q-reset",
      class: "sm",
      hidden: !filterActive,
      onclick: () => {
        state.queueStatusFilter = "";
        state.queueTypeFilter = "";
        state.queueSort = "new";
        statusSel.value = "";
        typeSel.value = "";
        sortSel.value = "new";
        renderQueueBody();
      },
    }, "Reset");
    const frow = el("div", { class: "fl-frow", hidden: !state.queueFilterOpen }, [typeSel, sortSel, resetBtn]);
    const fBtn = el("button", {
      id: "rc-q-fbtn",
      class: `fl-fbtn${filterActive ? " on" : ""}`,
      title: "Filters and sort",
      "aria-label": "Filters and sort",
      onclick: () => {
        state.queueFilterOpen = !state.queueFilterOpen;
        frow.hidden = !state.queueFilterOpen;
      },
    }, svgEl("i-filter", "i s"));
    const selBar = el("div", { id: "rc-q-selbar", class: "fl-bar", hidden: true });
    const cleanBar = el("div", { id: "rc-q-clean", class: "fl-clean-bar", hidden: true });
    const failBar = el("div", { id: "rc-q-failbar", class: "q-fail-bar", hidden: true });
    const listWrap = el("div", { id: "rc-q-list", class: "scroll-list", onscroll: () => { popMenu.hidden = true; } });
    const foot = el("div", { id: "rc-fl-foot", class: "fl-foot" });

    const STATUS_FILTER_THRESHOLD = 1; // Set to 10 after testing
    const qItemCount = state.jobs.filter((j) => j.status === "running" || j.status === "queued" || j.status === "paused" || j.status === "failed").length;
    const showStatusSel = qItemCount >= STATUS_FILTER_THRESHOLD || Boolean(state.queueStatusFilter);
    const qSortOpts = [["new", "Newest first"], ["old", "Oldest first"], ["az", "Name A–Z"], ["za", "Name Z–A"], ["big", "Largest first"], ["small", "Smallest first"]];
    const qSortBtn = el("button", {
      id: "rc-q-fbtn",
      class: `fl-fbtn${state.queueSort !== "new" ? " on" : ""}`,
      title: "Sort by",
      "aria-label": "Sort by",
      onclick: (ev) => {
        ev.stopPropagation();
        popMenu.innerHTML = "";
        qSortOpts.forEach(([v, l]) => {
          popMenu.appendChild(el("button", {
            onclick: () => {
              state.queueSort = v;
              state.selectedIds.clear();
              closeOverlays();
              qSortBtn.classList.toggle("on", v !== "new");
              renderQueueBody();
            },
          }, [state.queueSort === v ? svgEl("i-check", "i s") : el("span", { style: "display:inline-block;width:14px" }), l]));
        });
        popMenu.hidden = false;
        const pRect = panel.getBoundingClientRect();
        const bRect = ev.currentTarget.getBoundingClientRect();
        popMenu.style.right = `${Math.max(10, pRect.right - bRect.right)}px`;
        popMenu.style.top = `${Math.max(54, Math.min(bRect.bottom - pRect.top + 4, pRect.height - popMenu.offsetHeight - 10))}px`;
      },
    }, svgEl("i-sort", "i s"));
    const shell = el("div", { class: "view-shell" }, [
      el("div", { class: "q-top-wrap", hidden: c.active === 0 }, [sumCard]),
      selBar,
      el("div", { class: "fl-bar", style: "border-bottom:1px solid var(--bd)" }, [
        typeSel,
        showStatusSel ? statusSel : null,
        el("div", { class: "fl-search-wrap" }, [svgEl("i-search", "i s"), searchInp]),
        qSortBtn,
        el("div", { class: "dl-tb-r" }, [
          c.active > 0 ? el("button", {
            disabled: onlyCv,
            onclick: pauseOrResumeAll,
          }, hasRunningOrQueued || onlyCv ? "Pause all" : "Resume all") : null,
          c.active > 0 ? el("button", {
            class: "danger",
            onclick: () => {
              openSheet(`Cancel ${c.active} downloads?`, [
                el("p", { style: "margin:0;color:var(--tx2);font-size:13px", text: "All running, paused, and pending downloads will be stopped and cleared from this tab." }),
              ], [
                el("button", {
                  class: "danger",
                  onclick: async () => {
                    closeOverlays();
                    await cancelAllJobs();
                    state.jobs = [];
                    state.progressPct = 0;
                    showToast("All downloads cancelled", "", 2000);
                    render();
                  },
                }, "Cancel all"),
              ]);
            },
          }, "Cancel all") : null,
        ]),
      ]),
      failBar,
      cleanBar,
      listWrap,
      foot,
    ]);
    renderQueueBody({ listWrap, cleanBar, failBar, selBar, fBtn: qSortBtn, rBtn: resetBtn, foot });
    updateQueueSummaryDOM();
    return shell;
  }

  function renderSettingsPage() {
    const p = state.settingsPage;
    if (p === "updates") {
      return el("div", {}, [
        el("p", { class: "sh", text: "Helper and tools" }),
        el("div", { class: "card" }, [
          el("div", { class: "srow" }, [
            el("span", {}, [`Helper v${state.helperInfo.helperVersion}`, el("small", { text: `Protocol v${state.helperInfo.protocolVersion} · ${state.helperInfo.os || ""}` })]),
            el("span", { class: "good" }, [svgEl("i-check", "i s"), "Up to date"]),
          ]),
          ...state.tools.map((t) => {
            const busy = state.updatingTool === t.name;
            let right;
            if (busy) {
              right = el("span", { class: "warn-tx", text: "Updating..." });
            } else if (t.update_available && t.name === "yt-dlp") {
              right = el("button", {
                class: "pri sm",
                onclick: async () => {
                  state.updatingTool = t.name;
                  state.updateMsg = "";
                  state.updateMsgErr = false;
                  render();
                  const r = await helperCmd("update_ytdlp");
                  state.updatingTool = null;
                  if (r.ok) {
                    const nv = (r.data && r.data.version) || "latest";
                    const pv = r.data && r.data.previous_version;
                    state.updateMsg = pv ? `yt-dlp updated to ${nv}. Previous ${pv} is kept for rollback.` : `yt-dlp updated to ${nv}.`;
                    await refreshTools(false);
                  } else {
                    state.updateMsgErr = true;
                    state.updateMsg = (r.error && r.error.message) || "Update failed.";
                  }
                  render();
                },
              }, "Update");
            } else if (t.installed) {
              right = el("span", { class: "good" }, [svgEl("i-check", "i s"), "Up to date"]);
            } else {
              right = el("button", {
                class: "sm",
                onclick: async () => {
                  state.updatingTool = t.name;
                  render();
                  await helperCmd("update_tools", { tool: t.name });
                  state.updatingTool = null;
                  await refreshTools(false);
                  render();
                },
              }, "Install");
            }
            return el("div", { class: "srow" }, [
              el("span", {}, [
                `${t.name} ${t.version ? (t.version.startsWith("v") ? t.version : `v${t.version}`) : "(not installed)"}`,
                t.update_available && t.latest_version ? el("small", { text: `Update available: ${t.latest_version}` }) : null,
                t.system_fallback ? el("small", { text: "Using system binary (Repair downloads verified copy)" }) : null,
                t.can_rollback && t.previous_version ? el("small", {}, [
                  `Previous ${t.previous_version} kept. `,
                  el("button", {
                    class: "link",
                    onclick: async () => {
                      const r = await helperCmd("rollback_tool", { tool: t.name });
                      if (r.ok) await refreshTools(false);
                      render();
                    },
                  }, `Roll back to ${t.previous_version}`),
                ]) : null,
              ]),
              right,
            ]);
          }),
          el("label", { class: "sw-row" }, [
            el("input", {
              type: "checkbox",
              checked: state.autoUpdateYtdlp,
              onchange: async (e) => {
                state.autoUpdateYtdlp = e.target.checked;
                await helperCmd("set_settings", { auto_update_ytdlp: e.target.checked });
              },
            }),
            "Update yt-dlp automatically",
          ]),
        ]),
        el("button", { class: "sm", onclick: () => refreshTools(true) }, [svgEl("i-ref", "i s"), "Check for updates"]),
        state.updateMsg ? el("p", { class: "help", style: state.updateMsgErr ? "color:var(--dng)" : "color:var(--oktx)", text: state.updateMsg }) : null,
      ]);
    }

    if (p === "appearance") {
      return el("div", {}, [
        el("div", { class: "rc-set-grp" }, [
          el("p", { class: "rc-set-lbl", text: "Look" }),
          el("div", { class: "rc-set-card" }, [
            el("div", { class: "rc-set-row" }, [
              el("span", { text: "Theme" }),
              el("select", {
                "aria-label": "Theme",
                onchange: (e) => { applyTheme(e.target.value); savePref({ rc_theme: e.target.value }); render(); },
              }, [
                el("option", { value: "", selected: !state.theme, text: "System" }),
                el("option", { value: "light", selected: state.theme === "light", text: "Light" }),
                el("option", { value: "dark", selected: state.theme === "dark", text: "Dark" }),
              ]),
            ]),
            el("div", { class: "rc-set-row" }, [
              el("span", { text: "Layout" }),
              el("select", {
                "aria-label": "Layout",
                onchange: (e) => {
                  state.layoutMode = e.target.value;
                  applyLayoutClass();
                  savePref({ rc_layout_mode: state.layoutMode });
                  render();
                },
              }, [
                el("option", { value: "auto", selected: state.layoutMode === "auto", text: "Auto" }),
                el("option", { value: "mobile", selected: state.layoutMode === "mobile", text: "Mobile (1-column)" }),
                el("option", { value: "desktop", selected: state.layoutMode === "desktop", text: "Desktop (2-column)" }),
              ]),
            ]),
          ]),
        ]),
        el("div", { class: "rc-set-grp" }, [
          el("p", { class: "rc-set-lbl", text: "Panel" }),
          el("div", { class: "rc-set-card" }, [
            el("div", { class: "rc-set-row" }, [
              el("span", { text: "Open mode" }),
              el("select", {
                "aria-label": "Open mode",
                onchange: (e) => {
                  state.displayMode = e.target.value;
                  savePref({ rc_display_mode: state.displayMode });
                  render();
                },
              }, [
                el("option", { value: "overlay", selected: state.displayMode === "overlay", text: "Floating overlay" }),
                el("option", { value: "sidebar", selected: state.displayMode === "sidebar", text: "Browser sidebar" }),
                el("option", { value: "window", selected: state.displayMode === "window", text: "Pop-out window" }),
              ]),
            ]),
            (!STANDALONE && state.displayMode === "overlay") ? el("div", { class: "rc-set-row" }, [
              el("span", { text: "Position" }),
              el("select", {
                "aria-label": "Position",
                onchange: (e) => {
                  state.pos = e.target.value;
                  panel.className = state.pos;
                  backdrop.classList.toggle("show", state.open && state.pos === "popup");
                  applyPanelSize();
                  savePref({ rc_pos: state.pos });
                  render();
                },
              }, [
                el("option", { value: "left", selected: state.pos === "left", text: "Left" }),
                el("option", { value: "right", selected: state.pos === "right", text: "Right" }),
                el("option", { value: "popup", selected: state.pos === "popup", text: "Popup" }),
              ]),
            ]) : null,
            (!STANDALONE && state.displayMode === "overlay") ? el("div", { class: "rc-set-row" }, [
              el("span", { text: "Panel size" }),
              el("select", {
                "aria-label": "Panel size",
                onchange: (e) => {
                  state.panelSize = e.target.value;
                  applyPanelSize();
                  savePref({ rc_panel_size: state.panelSize });
                  render();
                },
              }, [
                el("option", { value: "compact", selected: state.panelSize !== "desktop169", text: "Default (400×610)" }),
                el("option", { value: "desktop169", selected: state.panelSize === "desktop169", text: "16:9 Desktop" }),
                // Extra sizes temporarily disabled — kept for later:
                // el("option", { value: "wide", text: "Wide" }),
                // el("option", { value: "half", text: "Half" }),
                // el("option", { value: "custom", text: "Custom" }),
              ]),
            ]) : null,
            // Custom Width/Height & Split compatible sites temporarily disabled — kept for later.
          ]),
        ]),
        el("div", { class: "rc-set-grp" }, [
          el("p", { class: "rc-set-lbl", text: "Downloads" }),
          el("div", { class: "rc-set-card" }, [
            el("div", { class: "rc-set-row" }, [
              el("span", { text: "Parallel downloads" }),
              el("select", {
                "aria-label": "Parallel downloads",
                onchange: (e) => {
                  state.parallelCount = Math.max(1, Math.min(6, Number(e.target.value) || 4));
                  savePref({ rc_parallel: state.parallelCount });
                  pumpQueue();
                },
              }, [1, 2, 3, 4, 5, 6].map((n) => el("option", { value: String(n), selected: state.parallelCount === n, text: `${n}x` }))),
            ]),
            el("label", { class: "rc-set-row", style: "cursor:pointer" }, [
              el("span", { text: "Split convert" }),
              el("input", {
                type: "checkbox",
                checked: state.splitConvert,
                onchange: (e) => {
                  state.splitConvert = e.target.checked;
                  savePref({ rc_split_convert: state.splitConvert });
                  pumpQueue();
                },
              }),
            ]),
            el("label", { class: "rc-set-row", style: "cursor:pointer" }, [
              el("span", { text: "Download notification" }),
              el("input", {
                type: "checkbox",
                checked: state.desktopNotify,
                onchange: (e) => {
                  state.desktopNotify = e.target.checked;
                  savePref({ rc_notify: state.desktopNotify });
                },
              }),
            ]),
            el("label", { class: "rc-set-row", style: "cursor:pointer" }, [
              el("span", { text: "Accurate cut" }),
              el("input", {
                type: "checkbox",
                checked: state.trimAccurate,
                onchange: (e) => {
                  state.trimAccurate = e.target.checked;
                  savePref({ rc_trim_accurate: state.trimAccurate });
                },
              }),
            ]),
          ]),
        ]),
      ]);
    }

    if (p === "maintenance") {
      return el("div", {}, [
        el("p", { class: "sh", text: "Maintenance" }),
        el("div", { class: "maint" }, [
          el("button", {
            onclick: () => { state.view = "main"; runSetupTools(true); },
          }, [svgEl("i-ref", "i s"), "Repair tools"]),
          el("button", {
            onclick: () => {
              state.view = "main";
              triggerInstallerDownload(IS_WINDOWS ? "windows" : "linux");
            },
          }, [svgEl("i-dl", "i s"), "Fresh install"]),
          el("button", {
            class: "danger",
            onclick: () => { state.uninstallConfirmOpen = true; render(); },
          }, [svgEl("i-trash", "i s"), "Uninstall helper"]),
        ]),
        el("p", { class: "help", text: "Repair re-downloads and SHA-256 verifies yt-dlp, ffmpeg and Deno. Fresh install lets you re-run the installer once." }),
        state.uninstallConfirmOpen ? el("div", { id: "unc" }, [
          el("b", { text: "Remove the helper, its tools and its browser registrations?" }),
          el("label", {}, [
            el("input", {
              type: "checkbox",
              checked: state.keepSettingsOnUninstall,
              onchange: (e) => { state.keepSettingsOnUninstall = e.target.checked; },
            }),
            "Keep my settings and history",
          ]),
          el("div", { class: "row" }, [
            el("button", {
              class: "sm danger",
              onclick: async () => {
                const keep = state.keepSettingsOnUninstall;
                await helperCmd("uninstall", { keep_settings: keep });
                if (!keep) await bgSend({ type: "RC_HISTORY_CLEAR" });
                state.uninstallConfirmOpen = false;
                state.view = "main";
                state.helperStatus = "not_found";
                render();
              },
            }, keepLabel()),
            el("button", { class: "sm", onclick: () => { state.uninstallConfirmOpen = false; render(); } }, "Cancel"),
          ]),
        ]) : null,
      ]);
    }

    if (p === "help") {
      return el("div", { class: "help-card" }, HELP_SECTIONS.map((sec, idx) =>
        el("details", { open: idx === 0 }, [
          el("summary", { text: sec.title }),
          ...(sec.body || []).map((t) => el("p", { text: t })),
          sec.list ? el("ul", {}, sec.list.map((li) => el("li", { text: li }))) : null,
        ])
      ));
    }

    if (p === "about") {
      const extLink = (href, text) => el("a", {
        href,
        target: "_blank",
        rel: "noopener noreferrer",
        style: "color:var(--acc);text-decoration:none;font-weight:500",
        text,
      });
      return el("div", {}, [
        el("div", { class: "card" }, [
          el("div", { class: "srow" }, [el("b", { text: "RC Saver" }), el("span", { text: `v${APP_VERSION} · MIT License` })]),
          el("div", { class: "srow" }, [el("span", { text: "Helper" }), el("span", { text: `v${state.helperInfo.helperVersion} (protocol v${state.helperInfo.protocolVersion})` })]),
          el("div", { class: "srow" }, [el("span", { text: "Platform" }), el("span", { text: `${state.helperInfo.os || "unknown"} ${state.helperInfo.arch || ""}`.trim() })]),
          el("div", { class: "srow", style: "flex-direction:column;align-items:flex-start;gap:4px" }, [
            el("span", { text: "Locked Extension ID" }),
            el("span", { class: "code-pill", text: EXTENSION_ID }),
          ]),
        ]),
        el("p", { class: "sh", text: "Credits & Open Source" }),
        el("div", { class: "card" }, [
          el("div", { class: "srow" }, [extLink("https://github.com/yt-dlp/yt-dlp", "yt-dlp"), el("span", { style: "color:var(--tx2);font-size:12px", text: "Unlicense" })]),
          el("div", { class: "srow" }, [extLink("https://ffmpeg.org", "FFmpeg"), el("span", { style: "color:var(--tx2);font-size:12px", text: "LGPL / GPL" })]),
          el("div", { class: "srow" }, [extLink("https://github.com/BtbN/FFmpeg-Builds", "BtbN/FFmpeg-Builds"), el("span", { style: "color:var(--tx2);font-size:12px", text: "Static builds" })]),
          el("div", { class: "srow" }, [extLink("https://deno.com", "Deno"), el("span", { style: "color:var(--tx2);font-size:12px", text: "MIT License" })]),
          el("div", { class: "srow" }, [extLink("https://github.com/rckukaswal/rc-saver", "RC Saver on GitHub"), el("span", { style: "color:var(--tx2);font-size:12px", text: "Source & releases" })]),
        ]),
        el("p", { class: "help", text: "Thanks to the open-source teams above. Tools are fetched directly from official releases with SHA-256 verification over Firefox Native Messaging with zero open ports." }),
        el("p", { class: "help", text: "Not affiliated with yt-dlp, FFmpeg, Deno, or any supported site. Download only media you own or have permission to save." }),
      ]);
    }

    // Settings home menu
    const items = [
      ["updates", "Updates", "i-up2"],
      ["appearance", "Appearance", "i-palette"],
      ["maintenance", "Repair and uninstall", "i-wrench"],
      ["help", "Help & full guide", "i-help"],
      ["about", "About", "i-info"],
    ];
    return el("div", { class: "nav" }, items.map(([id, label, ic]) =>
      el("button", {
        type: "button",
        onclick: () => {
          state.settingsPage = id;
          if (id === "updates") refreshTools(true);
          render();
        },
      }, [svgEl(ic, "i"), el("span", { text: label }), el("span", { class: "chev", text: "›" })])
    ));
  }

  function keepLabel() {
    return state.keepSettingsOnUninstall ? "Remove (keep settings)" : "Remove everything";
  }

  function renderSettings() {
    const titles = { updates: "Updates", appearance: "Appearance", maintenance: "Repair and uninstall", help: "Help", about: "About" };
    return el("div", { class: "bd" }, [
      el("div", { class: "subhead" }, [
        el("button", {
          class: "sm",
          onclick: () => {
            if (state.settingsPage) state.settingsPage = null;
            else state.view = "main";
            render();
          },
        }, [svgEl("i-back", "i s"), "Back"]),
        el("span", { class: "title", text: state.settingsPage ? titles[state.settingsPage] : "Settings" }),
        el("button", {
          class: "sm",
          "aria-label": "Home",
          title: "Home",
          onclick: () => { state.settingsPage = null; state.view = "main"; render(); },
        }, svgEl("i-home", "i s")),
      ]),
      renderSettingsPage(),
    ]);
  }

  function render() {
    stopMirrorLoop();
    viewRoot.innerHTML = "";
    panel.className = IS_SIDEBAR ? "standalone sidebar" : (STANDALONE ? "standalone" : state.pos);
    applyPanelSize();
    panel.appendChild(resizeEdge);
    panel.appendChild(resizeBottom);
    panel.hidden = !state.open || state.collapsed;
    collapseTab.hidden = STANDALONE || !state.open || !state.collapsed;
    if (!collapseTab.isConnected) shadow.appendChild(collapseTab);
    const cb = collapseTab.querySelector("#rc-ctab-badge");
    if (cb) {
      const act = queueCounts().active;
      cb.textContent = String(act);
      cb.hidden = act === 0;
    }
    backdrop.classList.toggle("show", !STANDALONE && state.open && !state.collapsed && state.pos === "popup");

    viewRoot.appendChild(renderHeader());

    if (state.view === "queue") {
      viewRoot.appendChild(renderQueue());
    } else if (state.view === "convert") {
      viewRoot.appendChild(renderConverter());
    } else if (state.view === "history") {
      viewRoot.appendChild(renderHistory());
    } else if (state.view === "settings") {
      viewRoot.appendChild(renderSettings());
    } else {
      switch (state.helperStatus) {
        case "not_found": viewRoot.appendChild(renderNotFound()); break;
        case "wait": viewRoot.appendChild(renderWaiting()); break;
        case "setup": viewRoot.appendChild(renderSetup()); break;
        case "update_needed": viewRoot.appendChild(renderUpdateNeeded()); break;
        default: viewRoot.appendChild(renderMain()); break;
      }
    }

    if (state.view === "settings") {
      viewRoot.appendChild(el("div", { class: "ver", text: `RC Saver version ${APP_VERSION}` }));
    }
    if (state.trimOpen && state.view === "main" && state.helperStatus === "connected") {
      requestAnimationFrame(clampTrimLabels);
    }
  }

  async function setOpen(on) {
    state.open = on;
    if (!STANDALONE) {
      try { sessionStorage.setItem("rc_saver_open", on ? "1" : "0"); } catch {}
    }
    if (!on) stopMirrorLoop();
    if (on) {
      render();
      if (!STANDALONE) {
        detectPageMedia(false);
        startWatchers();
      }
      const res = await bgSend({ type: "RC_PROBE" });
      if (res.ok) applyHelperState(res.state);
    } else {
      closeOverlays();
      state.embedOpen = false;
      stopPolling();
      stopWatchers();
      render();
    }
  }

  if (!STANDALONE) {
    window.addEventListener("popstate", () => { if (state.open) detectPageMedia(true); });
    document.addEventListener("yt-navigate-finish", () => { if (state.open) detectPageMedia(true); });
    let igScrollTimer = null;
    window.addEventListener("scroll", () => {
      if (!state.open || state.view !== "main" || state.manualUrl) return;
      if (!/^https?:\/\/(www\.)?instagram\.com\/?(\?.*)?$/i.test(location.href)) return;
      if (igScrollTimer) clearTimeout(igScrollTimer);
      igScrollTimer = setTimeout(() => { detectPageMedia(false); }, 350);
    }, { passive: true });
  }

  // Receive background events
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "RC_TOGGLE_PANEL") {
      setOpen(!state.open);
    } else if (msg.type === "RC_OPEN_PANEL") {
      setOpen(true);
    } else if (msg.type === "RC_HELPER_STATE") {
      applyHelperState(msg.state);
    } else if (msg.type === "RC_HELPER_EVENT") {
      if (msg.event === "progress" && msg.data) {
        const d = msg.data;
        const jobId = msg.id || d.id;
        const job = state.jobs.find((j) => j.id === jobId);
        if (job) {
          if (job.pauseRequested || job.status === "paused" || job.status === "cancelled") {
            return;
          }
          const prevPhase = job.phase;
          const info = formatProgressLine(d, job.percent);
          job.percent = info.pctVal;
          job.dlPercent = info.dlPct;
          job.cvPercent = info.cvPct;
          job.phase = info.phase;
          job.speedBps = info.speedBps;
          job.stage = d.stage || job.stage;
          job.statusText = info.text;
          if (Number(d.downloaded_bytes) > 0) job.downloadedBytes = Number(d.downloaded_bytes);
          if (Number(d.total_bytes) > 0) job.totalBytes = Number(d.total_bytes);
          if (d.eta) job.eta = String(d.eta);
          if (!job.downloadedBytes && info.text) {
            const szM = info.text.match(/([\d.]+\s*[KMGTP]?B\s*\/\s*[\d.]+\s*[KMGTP]?B)/i);
            if (szM) job.sizeText = szM[1];
          }
          if (!job.eta && info.text) {
            const etaM = info.text.match(/ETA\s*([\d:]+)/i);
            if (etaM) job.eta = etaM[1];
          }
          updateQueueJobDOM(job);
          // Split convert: as soon as a job enters convert phase, free a download slot!
          if (state.splitConvert && prevPhase !== "convert" && job.phase === "convert") {
            pumpQueue();
          }
        }
        if (state.activeJobId && jobId === state.activeJobId) {
          const info = formatProgressLine(d, state.progressPct);
          state.progressPct = info.pctVal;
          state.statusText = info.text;
          state.statusKind = "";
          renderStatusOnly();
        }
      } else if (msg.event === "tool_progress" && msg.data) {
        const idx = state.tools.findIndex((t) => t.name === msg.data.tool);
        if (idx >= 0) {
          state.tools[idx].state = msg.data.state;
          state.tools[idx].percent = msg.data.percent;
          if (state.helperStatus === "setup") render();
        }
      } else if (msg.event === "tool_updated" && msg.data) {
        refreshTools(false);
      }
    }
  });

  // Close floating menu/sheet on outside click or Escape
  panel.addEventListener("click", (e) => {
    if (!e.target.closest(".rc-pop")) popMenu.hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (!state.open) return;
    if (e.key === "Escape") {
      if (!popMenu.hidden || !popSheet.hidden) {
        closeOverlays();
      } else if (state.selectedIds.size > 0) {
        state.selectedIds.clear();
        renderFileListRows();
      }
    }
  });

  // Load saved preferences & boot
  (async () => {
    const prefs = await bgSend({ type: "RC_STORAGE_GET", keys: ["rc_theme", "rc_layout_mode", "rc_pos", "rc_panel_size", "rc_panel_width", "rc_panel_height", "rc_panel_height_pct", "rc_display_mode", "rc_split_safe", "rc_parallel", "rc_split_convert", "rc_notify", "rc_use_cookies", "rc_trim_accurate"] });
    if (prefs.ok && prefs.data) {
      applyTheme(prefs.data.rc_theme || "");
      if (prefs.data.rc_layout_mode === "auto" || prefs.data.rc_layout_mode === "mobile" || prefs.data.rc_layout_mode === "desktop") {
        state.layoutMode = prefs.data.rc_layout_mode;
      }
      if (prefs.data.rc_pos) state.pos = prefs.data.rc_pos;
      if (prefs.data.rc_panel_size) state.panelSize = prefs.data.rc_panel_size;
      if (typeof prefs.data.rc_panel_width === "number" && prefs.data.rc_panel_width >= 380) state.panelWidth = prefs.data.rc_panel_width;
      if (typeof prefs.data.rc_panel_height === "number") state.panelHeight = prefs.data.rc_panel_height;
      if (typeof prefs.data.rc_panel_height_pct === "number") state.panelHeightPct = prefs.data.rc_panel_height_pct;
      if (typeof prefs.data.rc_split_safe === "boolean") state.splitSafeSites = prefs.data.rc_split_safe;
      if (prefs.data.rc_display_mode === "overlay" || prefs.data.rc_display_mode === "sidebar" || prefs.data.rc_display_mode === "window") {
        state.displayMode = prefs.data.rc_display_mode;
      }
      applyPanelSize();
      if (prefs.data.rc_parallel) state.parallelCount = Math.max(1, Math.min(6, Number(prefs.data.rc_parallel) || 4));
      if (typeof prefs.data.rc_split_convert === "boolean") state.splitConvert = prefs.data.rc_split_convert;
      if (typeof prefs.data.rc_notify === "boolean") state.desktopNotify = prefs.data.rc_notify;
      if (typeof prefs.data.rc_use_cookies === "boolean") state.useCookies = prefs.data.rc_use_cookies;
      if (typeof prefs.data.rc_trim_accurate === "boolean") state.trimAccurate = prefs.data.rc_trim_accurate;
    }
    await refreshHistoryState();
    let reopenTab = false;
    if (!STANDALONE) {
      try { reopenTab = sessionStorage.getItem("rc_saver_open") === "1"; } catch {}
      if (!reopenTab) {
        const rr = await bgSend({ type: "RC_CONSUME_REOPEN" });
        if (rr && rr.ok && rr.reopen) reopenTab = true;
      }
    }
    if (IS_SIDEBAR) {
      detectSidebarActiveTab(true);
      if (typeof chrome !== "undefined" && chrome.tabs) {
        if (chrome.tabs.onActivated) {
          chrome.tabs.onActivated.addListener(() => detectSidebarActiveTab(false));
        }
        if (chrome.tabs.onUpdated) {
          chrome.tabs.onUpdated.addListener((_id, info, tab) => {
            if (tab && tab.active && (info.url || info.status === "complete")) {
              detectSidebarActiveTab(false);
            }
          });
        }
      }
    }
    if (STANDALONE || reopenTab) {
      await setOpen(true);
    } else {
      render();
    }
  })();
})();
