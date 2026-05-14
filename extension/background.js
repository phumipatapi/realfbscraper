importScripts("categorizer.js");

const DEFAULT_AUTO = {
  active: false,
  stopRequested: false,
  tabId: null,
  fromMs: null,
  maxScrolls: 40,
  baseDelayMs: 3000,
  iteration: 0,
  consecutiveNoNew: 0,
  status: "",
  progress: "",
  stopReason: "",
  startedAt: null,
  finishedAt: null,
  groupUrl: "",
  groupName: "",
  lastTickAt: 0,
};

let tickTimer = null;

async function getStorage() {
  return chrome.storage.local.get([
    "auto", "posts", "sendToDesktop", "desktopUrl",
  ]);
}

async function getAuto() {
  const r = await chrome.storage.local.get("auto");
  return { ...DEFAULT_AUTO, ...(r.auto || {}) };
}

async function setAuto(patch) {
  const current = await getAuto();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ auto: next });
  return next;
}

async function getPosts() {
  const r = await chrome.storage.local.get("posts");
  return r.posts || [];
}

async function setPosts(posts) {
  await chrome.storage.local.set({ posts });
}

async function ensureContentScript(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  } catch (_) {}
}

function filterByDate(rawPosts, fromMs) {
  if (!fromMs) return rawPosts;
  return rawPosts.filter((p) => p.postedAtMs == null || p.postedAtMs >= fromMs);
}

function reachedCutoffBottom(rawPosts, fromMs) {
  if (!fromMs || !rawPosts || rawPosts.length === 0) return false;
  const dated = rawPosts.filter((p) => p.postedAtMs != null);
  if (dated.length < 3) return false;
  return dated.slice(-3).every((p) => p.postedAtMs < fromMs);
}

async function mergePosts(rawPosts, groupUrl, groupName) {
  const existing = await getPosts();
  const seen = new Set(existing.map((p) => normalizeText(p.rawText).slice(0, 200)));
  const incoming = rawPosts.filter((p) => {
    const k = normalizeText(p.text).slice(0, 200);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (!incoming.length) return { newRows: [], total: existing.length };

  const startIndex = existing.length;
  const newRows = categorizeMany(incoming.map((p) => p.text)).map((row, i) => ({
    ...row,
    id: `post-${startIndex + i + 1}`,
    author: incoming[i].author || "",
    authorUrl: incoming[i].authorUrl || "",
    url: incoming[i].url || "",
    groupUrl: groupUrl || "",
    groupName: groupName || "",
    timestampText: incoming[i].timestampText || "",
    postedAt: incoming[i].postedAt || null,
    postedAtMs: incoming[i].postedAtMs || null,
    images: incoming[i].images || [],
    imageCount: incoming[i].imageCount || (incoming[i].images || []).length,
    scrapedAt: incoming[i].scrapedAt || new Date().toISOString(),
  }));

  const merged = existing.concat(newRows);
  merged.sort((a, b) => (b.postedAtMs || 0) - (a.postedAtMs || 0));
  await setPosts(merged);

  const prefs = await chrome.storage.local.get(["sendToDesktop", "desktopUrl"]);
  console.log(`[desktop] mergePosts: newRows=${newRows.length}, prefs=`, prefs);
  const url = prefs.desktopUrl || "http://127.0.0.1:8787/api/posts";
  if (prefs.sendToDesktop !== false && newRows.length) {
    console.log(`[desktop] sending ${newRows.length} posts → ${url}`);
    await sendToDesktop(newRows, url);
  } else {
    console.log(`[desktop] skip send (sendToDesktop=${prefs.sendToDesktop}, newRows=${newRows.length})`);
  }
  return { newRows, total: merged.length };
}

async function sendToDesktop(posts, url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ posts }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    console.log(`[desktop] ← inserted ${data.inserted || 0}, skipped ${data.skipped || 0}, total ${data.total}`);
    await chrome.storage.local.set({
      desktopStatus: `→ Desktop: +${data.inserted || 0} ใหม่ (skip ${data.skipped || 0}) รวม ${data.total || "?"}`,
    });
  } catch (e) {
    console.warn(`[desktop] send failed:`, e.message || e);
    await chrome.storage.local.set({
      desktopStatus: `Desktop offline: ${e.message || e} (เปิด FB Real Estate app ก่อน)`,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function relayToTab(tabId, payload) {
  if (!tabId) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) return { ok: false, error: "ไม่พบ active tab" };
    if (!/facebook\.com/.test(tab.url || "")) {
      return { ok: false, error: "เปิด tab ที่เป็น facebook.com ก่อน" };
    }
    tabId = tab.id;
  }
  await ensureContentScript(tabId);
  try {
    const res = await chrome.tabs.sendMessage(tabId, payload);
    return res || { ok: false, error: "ไม่มี response จาก content script" };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

async function extractOnce(tabId, fromMs) {
  const ext = await relayToTab(tabId, { type: "EXTRACT_POSTS" });
  if (!ext || !ext.ok) return ext || { ok: false, error: "extract ล้มเหลว" };
  const filtered = filterByDate(ext.posts || [], fromMs || null);
  const { newRows, total } = await mergePosts(filtered, ext.groupUrl || "", ext.groupName || "");
  return { ok: true, newCount: newRows.length, total };
}

async function startAuto({ tabId, fromMs, maxScrolls, baseDelayMs }) {
  console.log("[auto] startAuto called", { tabId, fromMs, maxScrolls, baseDelayMs });
  const auto = await getAuto();
  if (auto.active) return { ok: false, error: "Auto-collect กำลังทำงานอยู่" };
  if (!tabId) return { ok: false, error: "ไม่พบ tab" };
  await setAuto({
    ...DEFAULT_AUTO,
    active: true,
    tabId,
    fromMs: fromMs || null,
    maxScrolls: Math.max(1, parseInt(maxScrolls, 10) || 40),
    baseDelayMs: Math.max(1000, parseInt(baseDelayMs, 10) || 3000),
    status: "Auto-collect เริ่มแล้ว (ทำงานเบื้องหลัง)",
    startedAt: Date.now(),
    lastTickAt: Date.now(),
  });
  scheduleTick(0);
  return { ok: true };
}

async function stopAuto() {
  const auto = await getAuto();
  if (!auto.active) return { ok: true };
  await setAuto({ stopRequested: true, status: "กำลังหยุด auto-collect..." });
  return { ok: true };
}

async function finishAuto(reason) {
  const posts = await getPosts();
  await setAuto({
    active: false,
    stopRequested: false,
    finishedAt: Date.now(),
    stopReason: reason,
    status: `Auto-collect จบ: ${reason}`,
    progress: `เก็บได้ทั้งหมด ${posts.length} โพสต์`,
  });
  if (tickTimer) { clearTimeout(tickTimer); tickTimer = null; }
}

function scheduleTick(delayMs) {
  if (tickTimer) clearTimeout(tickTimer);
  tickTimer = setTimeout(() => {
    tickTimer = null;
    tick().catch((e) => {
      console.error("auto tick error", e);
      finishAuto(`ข้อผิดพลาด: ${e.message || e}`).catch(() => {});
    });
  }, delayMs);
}

async function tick() {
  const auto = await getAuto();
  if (!auto.active) return;
  if (auto.stopRequested) return finishAuto("ผู้ใช้กด Stop");
  if (!auto.fromMs && auto.iteration >= auto.maxScrolls) return finishAuto("ครบจำนวนรอบ");

  const tab = await chrome.tabs.get(auto.tabId).catch(() => null);
  if (!tab || !/facebook\.com/.test(tab.url || "")) {
    return finishAuto("Tab ปิดหรือไม่ใช่ Facebook แล้ว");
  }

  await ensureContentScript(auto.tabId);
  const beforeCount = (await getPosts()).length;

  const ext = await chrome.tabs.sendMessage(auto.tabId, { type: "EXTRACT_POSTS" }).catch(() => null);
  let groupUrl = auto.groupUrl;
  let groupName = auto.groupName;
  if (ext && ext.ok) {
    const filtered = filterByDate(ext.posts || [], auto.fromMs);
    await mergePosts(filtered, ext.groupUrl || "", ext.groupName || "");
    groupUrl = ext.groupUrl || groupUrl;
    groupName = ext.groupName || groupName;
    if (auto.iteration > 0 && reachedCutoffBottom(ext.posts || [], auto.fromMs)) {
      return finishAuto("เลย scroll ผ่านวันที่ตั้งไว้แล้ว — หยุด");
    }
  }

  const afterCount = (await getPosts()).length;
  let consecutiveNoNew = auto.consecutiveNoNew;
  if (afterCount === beforeCount) {
    consecutiveNoNew++;
    if (consecutiveNoNew >= 3) return finishAuto("ไม่มีโพสต์ใหม่ติดต่อกัน 3 รอบ");
  } else {
    consecutiveNoNew = 0;
  }

  const sc = await chrome.tabs.sendMessage(auto.tabId, { type: "SCROLL_BOTTOM" }).catch(() => null);
  const moved = sc && sc.ok ? Math.max(0, (sc.afterY || 0) - (sc.beforeY || 0)) : 0;
  const grew = sc && sc.ok ? Math.max(0, (sc.afterDocH || 0) - (sc.beforeDocH || 0)) : 0;

  const iteration = auto.iteration + 1;
  await setAuto({
    iteration,
    consecutiveNoNew,
    groupUrl,
    groupName,
    progress: `รอบ ${iteration}/${auto.maxScrolls} • โพสต์ ${afterCount} • scrollY +${moved}px • height +${grew}px`,
    lastTickAt: Date.now(),
  });

  const jitter = Math.round(Math.random() * auto.baseDelayMs * 0.5);
  scheduleTick(auto.baseDelayMs + jitter);
}

async function clearPosts() {
  await setPosts([]);
  return { ok: true };
}

async function applyAiResults(results) {
  if (!results || !Object.keys(results).length) return { ok: true, applied: 0 };
  const posts = await getPosts();
  let applied = 0;
  for (const post of posts) {
    const ai = results[post.id];
    if (!ai || typeof ai !== "object") continue;
    const merge = (k, v) => { if (v != null && v !== "") post[k] = v; };
    merge("listingType", ai.listingType);
    merge("propertyType", ai.propertyType);
    merge("projectName", ai.projectName);
    merge("priceText", ai.priceText);
    if (typeof ai.priceNumber === "number") post.priceNumber = ai.priceNumber;
    if (ai.priceUnit) post.priceUnit = ai.priceUnit;
    if (typeof ai.bedrooms === "number") post.bedrooms = String(ai.bedrooms);
    if (typeof ai.bathrooms === "number") post.bathrooms = String(ai.bathrooms);
    merge("sizeText", ai.sizeText);
    if (typeof ai.sizeSqm === "number") post.sizeSqm = ai.sizeSqm;
    merge("locationText", ai.locationText);
    merge("contactText", ai.contactText);

    const cats = new Set(post.categories || []);
    if (post.listingType !== "unknown") cats.add(post.listingType);
    if (post.propertyType !== "unknown") cats.add(post.propertyType);
    if (post.priceText) cats.add("has-price");
    if (post.locationText) cats.add("has-location");
    if (post.contactText) cats.add("has-contact");
    if (ai.isBroker) cats.add("broker");
    if (ai.isOwnerDirect) cats.add("owner-direct");
    cats.delete("incomplete");
    cats.add("ai-enhanced");
    post.categories = [...cats];
    post.confidence = Math.max(post.confidence, 85);
    post.aiEnhanced = true;
    applied++;
  }
  await setPosts(posts);
  return { ok: true, applied };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;
  (async () => {
    try {
      switch (msg.type) {
        case "AUTO_START": sendResponse(await startAuto(msg.payload || {})); break;
        case "AUTO_STOP": sendResponse(await stopAuto()); break;
        case "AUTO_GET_STATE": {
          const auto = await getAuto();
          const posts = await getPosts();
          sendResponse({ ok: true, auto, posts });
          break;
        }
        case "EXTRACT_ONCE": sendResponse(await extractOnce(msg.tabId, msg.fromMs)); break;
        case "REQUEST_EXTRACT": sendResponse(await relayToTab(null, { type: "EXTRACT_POSTS" })); break;
        case "REQUEST_SCROLL": sendResponse(await relayToTab(null, { type: "SCROLL_BOTTOM" })); break;
        case "CLEAR_POSTS": sendResponse(await clearPosts()); break;
        case "APPLY_AI_RESULTS": sendResponse(await applyAiResults(msg.results || {})); break;
        default: sendResponse({ ok: false, error: `unknown message type: ${msg.type}` });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message ? e.message : e) });
    }
  })();
  return true;
});

chrome.alarms.create("watchdog", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "watchdog") return;
  const auto = await getAuto();
  if (auto.active && !auto.stopRequested && !tickTimer) {
    const stale = Date.now() - (auto.lastTickAt || 0) > 30_000;
    if (stale) scheduleTick(0);
  }
});

(async () => {
  const auto = await getAuto();
  if (auto.active && !auto.stopRequested) scheduleTick(0);
})();
