(function () {
  const { LABELS, categorizeMany, normalizeText } = window.Categorizer;

  const state = {
    posts: [],
    filtered: [],
    groupUrl: "",
    groupName: "",
    autoActive: false,
    autoStop: false,
    openaiKey: "",
    openaiModel: "gpt-4o-mini",
    aiAuto: false,
    aiBusy: false,
    sendToDesktop: true,
    desktopUrl: "http://127.0.0.1:8787/api/posts",
  };

  const el = {
    extract: document.querySelector("#extractButton"),
    clear: document.querySelector("#clearButton"),
    autoStart: document.querySelector("#autoStartButton"),
    autoStop: document.querySelector("#autoStopButton"),
    fromDate: document.querySelector("#fromDate"),
    maxScrolls: document.querySelector("#maxScrolls"),
    delaySec: document.querySelector("#delaySec"),
    autoProgress: document.querySelector("#autoProgress"),
    status: document.querySelector("#statusMessage"),
    groupUrl: document.querySelector("#groupUrl"),
    postCount: document.querySelector("#postCount"),
    results: document.querySelector("#results"),
    template: document.querySelector("#postCardTemplate"),
    search: document.querySelector("#searchFilter"),
    listing: document.querySelector("#listingFilter"),
    property: document.querySelector("#propertyFilter"),
    category: document.querySelector("#categoryFilter"),
    exportJson: document.querySelector("#exportJsonButton"),
    exportCsv: document.querySelector("#exportCsvButton"),
    openaiKey: document.querySelector("#openaiKey"),
    openaiModel: document.querySelector("#openaiModel"),
    aiAutoToggle: document.querySelector("#aiAutoToggle"),
    aiEnhance: document.querySelector("#aiEnhanceButton"),
    aiStatus: document.querySelector("#aiStatus"),
    sendToDesktop: document.querySelector("#sendToDesktopToggle"),
    desktopUrl: document.querySelector("#desktopUrl"),
    desktopStatus: document.querySelector("#desktopStatus"),
  };

  const listingOptions = ["sale", "rent", "wanted", "unknown"];
  const propertyOptions = ["condo", "house", "townhouse", "land", "commercial", "unknown"];

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function setStatus(text) { el.status.textContent = text || ""; }
  function setProgress(text) { el.autoProgress.textContent = text || ""; }

  function populateStaticFilters() {
    listingOptions.forEach((v) => el.listing.append(new Option(`Listing: ${LABELS.listingType[v]}`, v)));
    propertyOptions.forEach((v) => el.property.append(new Option(`Property: ${LABELS.propertyType[v]}`, v)));
  }

  function updateCategoryFilter() {
    const current = el.category.value;
    const cats = [...new Set(state.posts.flatMap((p) => p.categories))].sort();
    el.category.textContent = "";
    el.category.append(new Option("Category: All", "all"));
    cats.forEach((c) => el.category.append(new Option(`Category: ${c}`, c)));
    el.category.value = cats.includes(current) ? current : "all";
  }

  async function showCurrentTab() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab && tab.url) {
        const isGroup = /facebook\.com\/groups\//i.test(tab.url);
        el.groupUrl.textContent = isGroup ? `Group: ${tab.url}` : "เปิดหน้า Facebook group ที่ต้องการก่อนแล้วค่อยกด Extract";
        state.groupUrl = isGroup ? tab.url : "";
      }
    } catch (_) {}
  }

  function getFromDateMs() {
    if (!el.fromDate.value) return null;
    const d = new Date(el.fromDate.value + "T00:00:00");
    return Number.isFinite(d.getTime()) ? d.getTime() : null;
  }

  async function requestExtract() {
    return chrome.runtime.sendMessage({ type: "REQUEST_EXTRACT" });
  }
  async function requestScroll() {
    return chrome.runtime.sendMessage({ type: "REQUEST_SCROLL" });
  }

  async function handleExtract() {
    setStatus("กำลังดึงโพสต์ที่อยู่ในหน้า...");
    el.extract.disabled = true;
    try {
      const res = await requestExtract();
      if (!res || !res.ok) {
        setStatus(res && res.error ? res.error : "Extract ล้มเหลว");
        return;
      }
      const fromMs = getFromDateMs();
      const before = state.posts.length;
      const filtered = filterByDate(res.posts || [], fromMs);
      mergePosts(filtered, res.groupUrl || "", res.groupName || "");
      setStatus(`เพิ่มอีก ${state.posts.length - before} โพสต์ (รวม ${state.posts.length})`);
    } catch (e) {
      setStatus(`เกิดข้อผิดพลาด: ${e.message || e}`);
    } finally {
      el.extract.disabled = false;
    }
  }

  function filterByDate(rawPosts, fromMs) {
    if (!fromMs) return rawPosts;
    return rawPosts.filter((p) => p.postedAtMs == null || p.postedAtMs >= fromMs);
  }

  function reachedCutoffBottom(rawPosts, fromMs) {
    if (!fromMs || !rawPosts || rawPosts.length === 0) return false;
    const dated = rawPosts.filter((p) => p.postedAtMs != null);
    if (dated.length < 3) return false;
    const tail = dated.slice(-3);
    return tail.every((p) => p.postedAtMs < fromMs);
  }

  function mergePosts(rawPosts, groupUrl, groupName) {
    if (groupUrl) state.groupUrl = groupUrl;
    if (groupName) state.groupName = groupName;
    const existing = new Set(state.posts.map((p) => normalizeText(p.rawText).slice(0, 200)));
    const incoming = rawPosts.filter((p) => {
      const k = normalizeText(p.text).slice(0, 200);
      if (existing.has(k)) return false;
      existing.add(k);
      return true;
    });
    if (!incoming.length) { applyFilters(); return []; }

    const startIndex = state.posts.length;
    const newRows = categorizeMany(incoming.map((p) => p.text)).map((row, i) => ({
      ...row,
      id: `post-${startIndex + i + 1}`,
      author: incoming[i].author || "",
      authorUrl: incoming[i].authorUrl || "",
      url: incoming[i].url || "",
      groupUrl: groupUrl || state.groupUrl || "",
      groupName: groupName || state.groupName || "",
      timestampText: incoming[i].timestampText || "",
      postedAt: incoming[i].postedAt || null,
      postedAtMs: incoming[i].postedAtMs || null,
      images: incoming[i].images || [],
      imageCount: incoming[i].imageCount || (incoming[i].images || []).length,
      scrapedAt: incoming[i].scrapedAt || new Date().toISOString(),
    }));

    state.posts = state.posts.concat(newRows);
    state.posts.sort((a, b) => (b.postedAtMs || 0) - (a.postedAtMs || 0));
    updateCategoryFilter();
    applyFilters();
    sendToDesktopApp(newRows);
    return newRows;
  }

  async function startAutoCollect() {
    if (state.autoActive) return;
    state.autoActive = true;
    state.autoStop = false;
    el.autoStart.disabled = true;
    el.autoStop.disabled = false;

    const fromMs = getFromDateMs();
    const maxScrolls = Math.max(1, parseInt(el.maxScrolls.value, 10) || 40);
    const baseDelayMs = Math.max(1000, Math.round(parseFloat(el.delaySec.value) * 1000) || 3000);

    let consecutiveNoNew = 0;
    let stopReason = "ครบจำนวนรอบ";

    setStatus("Auto-collect เริ่มแล้ว...");

    for (let i = 0; i < maxScrolls; i++) {
      if (state.autoStop) { stopReason = "ผู้ใช้กด Stop"; break; }

      const before = state.posts.length;
      const res = await requestExtract();
      if (res && res.ok) {
        const filtered = filterByDate(res.posts || [], fromMs);
        mergePosts(filtered, res.groupUrl || "", res.groupName || "");

        if (i > 0 && reachedCutoffBottom(res.posts || [], fromMs)) {
          stopReason = "เลย scroll ผ่านวันที่ตั้งไว้แล้ว — หยุด";
          break;
        }
      }

      if (state.posts.length === before) {
        consecutiveNoNew++;
        if (consecutiveNoNew >= 3) { stopReason = "ไม่มีโพสต์ใหม่ติดต่อกัน 3 รอบ"; break; }
      } else {
        consecutiveNoNew = 0;
      }

      const sc = await requestScroll();
      const moved = sc && sc.ok ? Math.max(0, (sc.afterY || 0) - (sc.beforeY || 0)) : 0;
      const grew = sc && sc.ok ? Math.max(0, (sc.afterDocH || 0) - (sc.beforeDocH || 0)) : 0;
      setProgress(
        `รอบ ${i + 1}/${maxScrolls} • โพสต์ ${state.posts.length} • scrollY +${moved}px • height +${grew}px`
      );

      const jitter = Math.round(Math.random() * baseDelayMs * 0.5);
      await sleep(baseDelayMs + jitter);
    }

    state.autoActive = false;
    el.autoStart.disabled = false;
    el.autoStop.disabled = true;
    setStatus(`Auto-collect จบ: ${stopReason}`);
    setProgress(`เก็บได้ทั้งหมด ${state.posts.length} โพสต์`);
  }

  function stopAutoCollect() {
    if (!state.autoActive) return;
    state.autoStop = true;
    setStatus("กำลังหยุด auto-collect...");
  }

  function handleClear() {
    state.posts = [];
    el.search.value = "";
    el.listing.value = "all";
    el.property.value = "all";
    el.category.value = "all";
    updateCategoryFilter();
    applyFilters();
    setStatus("เคลียร์รายการแล้ว");
    setProgress("");
  }

  function applyFilters() {
    const s = normalizeText(el.search.value);
    const l = el.listing.value;
    const p = el.property.value;
    const c = el.category.value;
    state.filtered = state.posts.filter((post) => {
      const haystack = normalizeText(
        [post.rawText, post.locationText, post.contactText, post.priceText, post.author, (post.categories || []).join(" ")].join(" ")
      );
      return (
        (!s || haystack.includes(s)) &&
        (l === "all" || post.listingType === l) &&
        (p === "all" || post.propertyType === p) &&
        (c === "all" || (post.categories || []).includes(c))
      );
    });
    render();
  }

  function render() {
    el.postCount.textContent = state.posts.length;
    el.results.textContent = "";
    const hasAny = state.filtered.length > 0;
    el.exportJson.disabled = !hasAny;
    el.exportCsv.disabled = !hasAny;

    if (!hasAny) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = state.posts.length
        ? "ไม่มีโพสต์ตรงตัวกรอง"
        : "ยังไม่มีโพสต์ — เปิดหน้า group แล้วกด Extract หรือ Start auto-collect";
      el.results.append(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    state.filtered.forEach((post) => frag.append(renderCard(post)));
    el.results.append(frag);
  }

  function renderCard(post) {
    const card = el.template.content.firstElementChild.cloneNode(true);
    card.querySelector(".confidence").textContent = `${post.confidence}% confidence`;
    const projectName = (post.projectName || "").trim() || "Unknown";
    const title = `${LABELS.listingType[post.listingType]} ${LABELS.propertyType[post.propertyType]} - ${projectName}`;
    card.querySelector(".card-title").textContent = title;

    const postedLabel = post.postedAt
      ? `${formatLocalDate(post.postedAt)}${post.timestampText ? ` (${post.timestampText})` : ""}`
      : post.timestampText || "ไม่พบเวลาโพสต์";
    card.querySelector(".posted-at").textContent = postedLabel;

    card.querySelector(".tags").append(...post.categories.map(makeTag));
    card.querySelector(".fields").append(...buildFieldRows(post));
    card.querySelector("pre").textContent = post.rawText;
    const postLink = card.querySelector(".post-link");
    if (post.url) {
      postLink.href = post.url;
      postLink.textContent = "Open original post →";
    } else {
      postLink.remove();
    }

    const authorLink = card.querySelector(".author-link");
    if (post.authorUrl) {
      authorLink.href = post.authorUrl;
      authorLink.textContent = `View ${post.author || "author"}'s profile →`;
    } else {
      authorLink.remove();
    }
    return card;
  }

  function formatLocalDate(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleString();
    } catch (_) {
      return iso;
    }
  }

  function buildFieldRows(post) {
    const rows = [
      ["Listing", LABELS.listingType[post.listingType]],
      ["Property", LABELS.propertyType[post.propertyType]],
      ["Project", post.projectName || "-"],
      ["Price", post.priceText || "-"],
      ["Location", post.locationText || "-"],
      ["Beds/Baths", [post.bedrooms && `${post.bedrooms} bed`, post.bathrooms && `${post.bathrooms} bath`].filter(Boolean).join(", ") || "-"],
      ["Size", post.sizeText || "-"],
      ["Contact", post.contactText || "-"],
      ["Author", post.author || "-"],
    ];
    return rows.map(([k, v]) => {
      const wrap = document.createElement("div");
      wrap.style.display = "contents";
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = k;
      dd.textContent = v;
      wrap.append(dt, dd);
      return wrap;
    });
  }

  function makeTag(category) {
    const tag = document.createElement("span");
    tag.className = "tag";
    if (["sale", "rent", "wanted", "has-price", "has-contact"].includes(category)) tag.classList.add("important");
    if (["duplicate", "incomplete"].includes(category)) tag.classList.add("warning");
    if (category === "ai-enhanced") tag.classList.add("ai");
    tag.textContent = category;
    return tag;
  }

  function exportJson() {
    download(
      "fb-real-estate-posts.json",
      JSON.stringify({ groupUrl: state.groupUrl, fromDate: el.fromDate.value || null, exportedAt: new Date().toISOString(), posts: state.filtered }, null, 2),
      "application/json"
    );
  }

  function exportCsv() {
    const headers = [
      "id", "groupUrl", "url", "author", "authorUrl", "postedAt", "timestampText", "scrapedAt",
      "listingType", "propertyType", "priceText", "priceNumber",
      "locationText", "contactText", "bedrooms", "bathrooms", "sizeText",
      "confidence", "categories", "rawText",
    ];
    const rows = state.filtered.map((p) =>
      headers.map((k) => csv(k === "categories" ? (p.categories || []).join("|") : p[k] == null ? "" : String(p[k])))
    );
    const text = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    download("fb-real-estate-posts.csv", text, "text/csv");
  }

  function csv(v) { return `"${String(v).replace(/"/g, '""')}"`; }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setAiStatus(text) { el.aiStatus.textContent = text || ""; }

  async function loadAiPrefs() {
    try {
      const r = await chrome.storage.local.get([
        "openaiKey", "openaiModel", "aiAuto", "sendToDesktop", "desktopUrl",
      ]);
      if (r.openaiKey) { state.openaiKey = r.openaiKey; el.openaiKey.value = r.openaiKey; }
      if (r.openaiModel) { state.openaiModel = r.openaiModel; el.openaiModel.value = r.openaiModel; }
      if (typeof r.aiAuto === "boolean") { state.aiAuto = r.aiAuto; el.aiAutoToggle.checked = r.aiAuto; }
      if (typeof r.sendToDesktop === "boolean") { state.sendToDesktop = r.sendToDesktop; el.sendToDesktop.checked = r.sendToDesktop; }
      if (r.desktopUrl) { state.desktopUrl = r.desktopUrl; el.desktopUrl.value = r.desktopUrl; }
    } catch (_) {}
  }
  function saveAiPrefs() {
    chrome.storage.local.set({
      openaiKey: state.openaiKey,
      openaiModel: state.openaiModel,
      aiAuto: state.aiAuto,
      sendToDesktop: state.sendToDesktop,
      desktopUrl: state.desktopUrl,
    });
  }

  async function sendToDesktopApp(posts) {
    if (!state.sendToDesktop || !state.desktopUrl || !posts.length) return;
    const enriched = posts.map((p) => ({
      ...p,
      groupUrl: p.groupUrl || state.groupUrl || "",
      groupName: p.groupName || state.groupName || "",
    }));
    try {
      const res = await fetch(state.desktopUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posts: enriched }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      el.desktopStatus.textContent = `→ Desktop: +${data.inserted || 0} ใหม่ (skip ${data.skipped || 0}) รวม ${data.total || "?"}`;
    } catch (e) {
      el.desktopStatus.textContent = `Desktop offline: ${e.message || e} (เปิด FB Real Estate app ก่อน)`;
    }
  }

  function postsNeedingAI() {
    return state.posts.filter((p) => !p.aiEnhanced && (p.confidence < 70 || !p.priceText || !p.locationText));
  }

  function applyAiResult(post, ai) {
    if (!ai || typeof ai !== "object") return;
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
  }

  async function runEnhance(targetPosts) {
    if (state.aiBusy) return;
    if (!state.openaiKey) {
      setAiStatus("ใส่ OpenAI API key ก่อน");
      return;
    }
    if (!targetPosts.length) {
      setAiStatus("ไม่มีโพสต์ที่ต้อง enhance");
      return;
    }
    state.aiBusy = true;
    el.aiEnhance.disabled = true;
    setAiStatus(`กำลัง enhance ${targetPosts.length} โพสต์...`);
    try {
      const results = await window.GPT.enhancePosts(targetPosts, {
        apiKey: state.openaiKey,
        model: state.openaiModel,
        onProgress: (done, total) => setAiStatus(`Enhanced ${done}/${total}`),
      });
      let applied = 0;
      for (const post of targetPosts) {
        const ai = results.get(post.id);
        if (ai) { applyAiResult(post, ai); applied++; }
      }
      updateCategoryFilter();
      applyFilters();
      setAiStatus(`Enhance เสร็จ ${applied}/${targetPosts.length} โพสต์`);
    } catch (e) {
      setAiStatus(`OpenAI error: ${e.message || e}`);
    } finally {
      state.aiBusy = false;
      el.aiEnhance.disabled = false;
    }
  }

  async function autoEnhanceIfEnabled() {
    if (!state.aiAuto || !state.openaiKey) return;
    const targets = postsNeedingAI();
    if (!targets.length) return;
    await runEnhance(targets);
  }

  populateStaticFilters();
  el.extract.addEventListener("click", async () => {
    await handleExtract();
    autoEnhanceIfEnabled();
  });
  el.clear.addEventListener("click", handleClear);
  el.autoStart.addEventListener("click", async () => {
    await startAutoCollect();
    autoEnhanceIfEnabled();
  });
  el.autoStop.addEventListener("click", stopAutoCollect);
  el.search.addEventListener("input", applyFilters);
  el.listing.addEventListener("change", applyFilters);
  el.property.addEventListener("change", applyFilters);
  el.category.addEventListener("change", applyFilters);
  el.exportJson.addEventListener("click", exportJson);
  el.exportCsv.addEventListener("click", exportCsv);
  el.sendToDesktop.addEventListener("change", () => {
    state.sendToDesktop = el.sendToDesktop.checked;
    saveAiPrefs();
  });
  el.desktopUrl.addEventListener("change", () => {
    state.desktopUrl = el.desktopUrl.value.trim();
    saveAiPrefs();
  });
  el.openaiKey.addEventListener("change", () => {
    state.openaiKey = el.openaiKey.value.trim();
    saveAiPrefs();
    setAiStatus(state.openaiKey ? "บันทึก key แล้ว" : "ลบ key แล้ว");
  });
  el.openaiModel.addEventListener("change", () => {
    state.openaiModel = el.openaiModel.value.trim() || "gpt-4o-mini";
    saveAiPrefs();
  });
  el.aiAutoToggle.addEventListener("change", () => {
    state.aiAuto = el.aiAutoToggle.checked;
    saveAiPrefs();
  });
  el.aiEnhance.addEventListener("click", () => {
    runEnhance(state.posts.filter((p) => !p.aiEnhanced));
  });
  loadAiPrefs();
  showCurrentTab();
  render();
})();
