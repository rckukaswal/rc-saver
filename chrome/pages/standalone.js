"use strict";
window.__RC_SAVER_STANDALONE__ = true;
const s = document.createElement("script");
s.src = chrome.runtime.getURL("content/panel.js");
document.body.appendChild(s);
