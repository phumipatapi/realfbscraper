async function ensureContentScript(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  } catch (e) {
    // already injected or not allowed; ignore
  }
}

async function relayToActiveTab(payload) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return { ok: false, error: "ไม่พบ active tab" };
  if (!/facebook\.com/.test(tab.url || "")) {
    return { ok: false, error: "เปิด tab ที่เป็น facebook.com ก่อน" };
  }
  await ensureContentScript(tab.id);
  try {
    const res = await chrome.tabs.sendMessage(tab.id, payload);
    return res || { ok: false, error: "ไม่มี response จาก content script" };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "REQUEST_EXTRACT") {
    relayToActiveTab({ type: "EXTRACT_POSTS" }).then(sendResponse);
    return true;
  }
  if (msg.type === "REQUEST_SCROLL") {
    relayToActiveTab({ type: "SCROLL_BOTTOM" }).then(sendResponse);
    return true;
  }
});
