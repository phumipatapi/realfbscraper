const LABELS = {
  listing: { sale: "For sale", rent: "For rent", wanted: "Wanted", unknown: "Unknown" },
  property: { condo: "Condo", house: "House", townhouse: "Townhouse", land: "Land", commercial: "Commercial", unknown: "Unknown" },
};
const LISTING_OPTS = ["sale", "rent", "wanted", "unknown"];
const PROPERTY_OPTS = ["condo", "house", "townhouse", "land", "commercial", "unknown"];

const el = {
  // Topbar
  connectionStatus: document.querySelector("#connectionStatus"),
  // Tabs
  tabs: document.querySelectorAll(".tab"),
  panels: document.querySelectorAll(".tab-panel"),
  // Posts tab
  postCount: document.querySelector("#postCount"),
  favCount: document.querySelector("#favCount"),
  aiCount: document.querySelector("#aiCount"),
  results: document.querySelector("#results"),
  template: document.querySelector("#cardTemplate"),
  search: document.querySelector("#searchInput"),
  groupFilter: document.querySelector("#groupFilter"),
  listing: document.querySelector("#listingFilter"),
  property: document.querySelector("#propertyFilter"),
  category: document.querySelector("#categoryFilter"),
  fromDate: document.querySelector("#fromDate"),
  favoritesOnly: document.querySelector("#favoritesOnly"),
  aiEnhancedOnly: document.querySelector("#aiEnhancedOnly"),
  enhance: document.querySelector("#enhanceButton"),
  exportCsv: document.querySelector("#exportCsvButton"),
  exportJson: document.querySelector("#exportJsonButton"),
  clear: document.querySelector("#clearButton"),
  // Setup tab
  exportExtension: document.querySelector("#exportExtensionButton"),
  exportExtStatus: document.querySelector("#exportExtStatus"),
  finishSetup: document.querySelector("#finishSetupButton"),
  // Settings tab
  openaiKey: document.querySelector("#openaiKey"),
  openaiModel: document.querySelector("#openaiModel"),
  saveSettings: document.querySelector("#saveSettingsButton"),
  settingsSavedMsg: document.querySelector("#settingsSavedMsg"),
  serverUrl: document.querySelector("#serverUrl"),
  serverInfo: document.querySelector("#serverInfo"),
  groupsList: document.querySelector("#groupsList"),
  resetSetup: document.querySelector("#resetSetupButton"),
  reenhanceAll: document.querySelector("#reenhanceAllButton"),
  reenhanceStatus: document.querySelector("#reenhanceStatus"),
  // Selection
  selectionBar: document.querySelector("#selectionBar"),
  selectedCount: document.querySelector("#selectedCount"),
  selectAllVisibleBtn: document.querySelector("#selectAllVisibleBtn"),
  clearSelectionBtn: document.querySelector("#clearSelectionBtn"),
  bulkEnhanceBtn: document.querySelector("#bulkEnhanceBtn"),
  bulkFavoriteBtn: document.querySelector("#bulkFavoriteBtn"),
  bulkUnfavoriteBtn: document.querySelector("#bulkUnfavoriteBtn"),
  bulkDeleteBtn: document.querySelector("#bulkDeleteBtn"),
  // Toast
  toastContainer: document.querySelector("#toastContainer"),
};

const state = {
  activeTab: "posts",
  lastReceivedAt: null,
  selectedIds: new Set(),
  visiblePosts: [],
};

/* ===== Toast ===== */
function toast(message, kind = "info", durationMs = 3500) {
  const t = document.createElement("div");
  t.className = `toast ${kind}`;
  t.textContent = message;
  el.toastContainer.append(t);
  setTimeout(() => {
    t.classList.add("fade-out");
    setTimeout(() => t.remove(), 220);
  }, durationMs);
}

/* ===== Tabs ===== */
function switchTab(name) {
  state.activeTab = name;
  el.tabs.forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  el.panels.forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  if (name === "posts") refresh();
  if (name === "settings") refreshGroupsList();
}

/* ===== Connection status ===== */
async function pollConnectionStatus() {
  try {
    const lastTs = await window.api.getLastReceivedAt();
    state.lastReceivedAt = lastTs;
    const now = Date.now();
    const lastMs = lastTs ? new Date(lastTs).getTime() : 0;
    const ageSec = (now - lastMs) / 1000;
    if (lastTs && ageSec < 60) {
      el.connectionStatus.className = "status-pill connected";
      el.connectionStatus.textContent = "Extension active";
    } else if (lastTs) {
      el.connectionStatus.className = "status-pill idle";
      const minutes = Math.round(ageSec / 60);
      el.connectionStatus.textContent = `Last sync ${formatRelative(minutes)}`;
    } else {
      el.connectionStatus.className = "status-pill";
      el.connectionStatus.textContent = "Waiting for extension";
    }
  } catch (_) {}
}
function formatRelative(min) {
  if (min < 1) return "now";
  if (min < 60) return `${min}m ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/* ===== Filters & rendering ===== */
function getFromDateMs() {
  if (!el.fromDate.value) return null;
  const d = new Date(el.fromDate.value + "T00:00:00");
  return Number.isFinite(d.getTime()) ? d.getTime() : null;
}

function makeTag(category) {
  const t = document.createElement("span");
  t.className = "tag";
  if (["sale", "rent", "wanted", "has-price", "has-contact"].includes(category)) t.classList.add("important");
  if (["duplicate", "incomplete"].includes(category)) t.classList.add("warning");
  if (category === "ai-enhanced") t.classList.add("ai");
  t.textContent = category;
  return t;
}

function renderImages(container, images, totalCount) {
  container.innerHTML = "";
  images = images || [];
  totalCount = totalCount || images.length;
  if (totalCount === 0) return;

  // Edge case: counted images but extracted none — badge orphan
  if (images.length === 0 && totalCount > 0) {
    const placeholder = document.createElement("div");
    placeholder.className = "images-placeholder";
    placeholder.textContent = `📷 ${totalCount} รูป (ดึง URL ไม่ได้ — เปิด original post ดู)`;
    container.append(placeholder);
    return;
  }

  const maxThumbs = 7;
  const visible = images.slice(0, maxThumbs);
  visible.forEach((im) => {
    const a = document.createElement("a");
    a.href = im.permalink || im.src;
    a.target = "_blank";
    a.rel = "noopener";
    const img = document.createElement("img");
    img.loading = "lazy";
    img.src = im.src;
    img.alt = im.alt || "";
    img.addEventListener("error", () => {
      // FB CDN URLs expire — replace broken thumb with subtle placeholder
      a.classList.add("img-broken");
      img.alt = "expired";
    });
    a.append(img);
    container.append(a);
  });
  const remaining = totalCount - visible.length;
  if (remaining > 0) {
    const more = document.createElement("div");
    more.className = "images-more";
    more.textContent = `+${remaining}`;
    container.append(more);
  }
}

function fmtDate(iso) { try { return new Date(iso).toLocaleString(); } catch (_) { return iso || ""; } }

function makeCard(post) {
  const card = el.template.content.firstElementChild.cloneNode(true);
  const cats = post.categories || [];
  card.querySelector(".confidence").textContent = `${post.confidence || 0}%`;

  const cb = card.querySelector(".select-checkbox");
  cb.checked = state.selectedIds.has(post.id);
  card.classList.toggle("selected", cb.checked);
  cb.addEventListener("click", (e) => e.stopPropagation());
  cb.addEventListener("change", () => {
    if (cb.checked) state.selectedIds.add(post.id);
    else state.selectedIds.delete(post.id);
    card.classList.toggle("selected", cb.checked);
    updateSelectionBar();
  });

  const groupBadge = card.querySelector(".group-badge");
  const groupLabel = post.group_name || extractGroupIdFromUrl(post.group_url);
  if (groupLabel) {
    groupBadge.hidden = false;
    groupBadge.textContent = groupLabel;
    groupBadge.title = post.group_url || "";
    groupBadge.addEventListener("click", () => {
      el.groupFilter.value = post.group_url || "all";
      refresh();
      switchTab("posts");
    });
  }

  card.querySelector(".tags").append(...cats.map(makeTag));
  if (post.ai_enhanced) card.querySelector(".ai-badge").hidden = false;

  const favBtn = card.querySelector(".fav-button");
  const setFavUI = (isFav) => {
    favBtn.textContent = isFav ? "★" : "☆";
    favBtn.classList.toggle("active", isFav);
    card.classList.toggle("favorited", isFav);
    favBtn.title = isFav ? "ลบจาก favorites" : "เพิ่มเข้า favorites";
  };
  setFavUI(!!post.is_favorite);
  favBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    const newVal = !card.classList.contains("favorited");
    setFavUI(newVal);
    favBtn.disabled = true;
    const r = await window.api.setFavorite(post.id, newVal);
    favBtn.disabled = false;
    if (!r || !r.ok) { setFavUI(!newVal); toast("Toggle favorite ล้มเหลว", "error"); return; }
    post.is_favorite = newVal;
    refreshFavCount();
    if (el.favoritesOnly.checked && !newVal) refresh();
  });

  const projectName = (post.project_name || "").trim() || "Unknown";
  const title = `${LABELS.listing[post.listing_type] || "?"} ${LABELS.property[post.property_type] || "?"} - ${projectName}`;
  card.querySelector(".title").textContent = title;
  const postedLabel = post.posted_at
    ? `${fmtDate(post.posted_at)}${post.timestamp_text ? ` (${post.timestamp_text})` : ""}`
    : post.timestamp_text || "ไม่พบเวลาโพสต์";
  card.querySelector(".posted").textContent = postedLabel;

  const dl = card.querySelector(".fields");
  const beds = [post.bedrooms && `${post.bedrooms} bed`, post.bathrooms && `${post.bathrooms} bath`].filter(Boolean).join(", ");
  const rows = [
    ["Listing", LABELS.listing[post.listing_type] || "-"],
    ["Property", LABELS.property[post.property_type] || "-"],
    ["Project", post.project_name || "-"],
    ["Price", post.price_text || "-"],
    ["Location", post.location_text || "-"],
    ["Beds/Baths", beds || "-"],
    ["Size", post.size_text || "-"],
    ["Contact", post.contact_text || "-"],
    ["Author", post.author || "-"],
    ["Images", String(post.image_count || (post.images || []).length || 0)],
  ];
  for (const [k, v] of rows) {
    const dt = document.createElement("dt"); dt.textContent = k;
    const dd = document.createElement("dd"); dd.textContent = v;
    dl.append(dt, dd);
  }

  renderImages(card.querySelector(".images"), post.images || [], post.image_count);
  card.querySelector("pre").textContent = post.raw_text || "";

  const al = card.querySelector(".author-link");
  if (post.author_url) { al.href = post.author_url; al.textContent = `Profile of ${post.author || "author"} →`; } else { al.remove(); }
  const pl = card.querySelector(".post-link");
  if (post.post_url) { pl.href = post.post_url; pl.textContent = "Original post →"; } else { pl.remove(); }
  return card;
}

function extractGroupIdFromUrl(url) {
  if (!url) return "";
  const m = String(url).match(/\/groups\/([^/?#]+)/);
  return m ? `group/${m[1]}` : "";
}

async function refreshFavCount() {
  const c = await window.api.favoriteCount();
  el.favCount.textContent = `★ ${c}`;
}

function updateSelectionBar() {
  const n = state.selectedIds.size;
  el.selectedCount.textContent = `เลือก ${n} โพสต์`;
  if (n === 0) {
    el.selectionBar.hidden = true;
    el.selectionBar.style.display = "none";
  } else {
    el.selectionBar.hidden = false;
    el.selectionBar.style.display = "";
  }
}

function selectAllVisible() {
  for (const p of state.visiblePosts) state.selectedIds.add(p.id);
  document.querySelectorAll(".card").forEach((card) => {
    const cb = card.querySelector(".select-checkbox");
    if (cb) cb.checked = true;
    card.classList.add("selected");
  });
  updateSelectionBar();
}

function clearSelection() {
  state.selectedIds = new Set();
  document.querySelectorAll(".card").forEach((card) => {
    const cb = card.querySelector(".select-checkbox");
    if (cb) cb.checked = false;
    card.classList.remove("selected");
  });
  updateSelectionBar();
}

async function bulkEnhance() {
  const ids = [...state.selectedIds];
  if (!ids.length) return;
  el.bulkEnhanceBtn.disabled = true;
  toast(`กำลัง enhance ${ids.length} โพสต์...`, "info");
  const r = await window.api.enhanceSelected(ids);
  el.bulkEnhanceBtn.disabled = false;
  if (r.ok) {
    toast(`Enhance เสร็จ ${r.applied}/${r.total}`, "success");
    clearSelection();
    await refreshAll();
  } else {
    toast(`AI error: ${r.error}`, "error", 6000);
  }
}

async function bulkFavorite(value) {
  const ids = [...state.selectedIds];
  if (!ids.length) return;
  const r = await window.api.bulkFavorite(ids, value);
  if (r.ok) {
    toast(`${value ? "เพิ่ม favorite" : "ลบ favorite"} ${r.changed} โพสต์`, "success");
    await refreshAll();
  } else {
    toast("Bulk favorite ล้มเหลว", "error");
  }
}

async function bulkDelete() {
  const ids = [...state.selectedIds];
  if (!ids.length) return;
  const r = await window.api.bulkDelete(ids);
  if (r.cancelled) return;
  if (r.ok) {
    toast(`ลบ ${r.deleted} โพสต์แล้ว`, "warning");
    clearSelection();
    await refreshAll();
  } else {
    toast("ลบล้มเหลว", "error");
  }
}

function bindBadgeShortcuts() {
  el.favCount.style.cursor = "pointer";
  el.favCount.title = "คลิกเพื่อกรองเฉพาะ favorites";
  el.favCount.addEventListener("click", () => {
    el.favoritesOnly.checked = !el.favoritesOnly.checked;
    refresh();
  });
  el.aiCount.style.cursor = "pointer";
  el.aiCount.title = "คลิกเพื่อกรองเฉพาะ AI-enhanced";
  el.aiCount.addEventListener("click", () => {
    el.aiEnhancedOnly.checked = !el.aiEnhancedOnly.checked;
    refresh();
  });
}

async function refreshGroupFilter() {
  const current = el.groupFilter.value;
  const summary = await window.api.groupSummary();
  el.groupFilter.textContent = "";
  el.groupFilter.append(new Option("📂 Group: All", "all"));
  for (const g of summary) {
    const label = `${g.group_name || extractGroupIdFromUrl(g.group_url) || g.group_url} (${g.count})`;
    el.groupFilter.append(new Option(label, g.group_url));
  }
  el.groupFilter.value = summary.some((g) => g.group_url === current) || current === "all" ? current : "all";
}

async function refresh() {
  const filters = {
    search: el.search.value || "",
    listingType: el.listing.value,
    propertyType: el.property.value,
    category: el.category.value,
    fromDateMs: getFromDateMs(),
    favoritesOnly: el.favoritesOnly.checked,
    aiEnhancedOnly: el.aiEnhancedOnly.checked,
    groupUrl: el.groupFilter.value,
    limit: 1000,
  };
  const [posts, total, favs, aiCnt] = await Promise.all([
    window.api.listPosts(filters),
    window.api.totalCount(),
    window.api.favoriteCount(),
    window.api.aiEnhancedCount(),
  ]);
  el.postCount.textContent = `${total} posts`;
  el.favCount.textContent = `★ ${favs}`;
  el.aiCount.textContent = `🤖 ${aiCnt}`;
  el.results.innerHTML = "";
  state.visiblePosts = posts;

  if (!posts.length) {
    el.results.append(makeEmptyState(total));
    updateSelectionBar();
    return;
  }
  const frag = document.createDocumentFragment();
  posts.forEach((p) => frag.append(makeCard(p)));
  el.results.append(frag);
  updateSelectionBar();
}

function makeEmptyState(total) {
  const empty = document.createElement("div");
  empty.className = "empty";
  if (total === 0) {
    empty.innerHTML = `
      <div class="empty-icon">📭</div>
      <h3 class="empty-title">ยังไม่มีโพสต์</h3>
      <p>เริ่มที่แท็บ <strong>📖 Setup</strong> เพื่อติดตั้ง Chrome extension</p>
      <p class="muted small">หลังติดตั้งเสร็จ → เปิดกลุ่ม FB → กด Extract → โพสต์จะมาที่นี่</p>
    `;
    const btn = document.createElement("button");
    btn.textContent = "ไปที่ Setup";
    btn.addEventListener("click", () => switchTab("setup"));
    empty.append(btn);
  } else {
    empty.innerHTML = `
      <div class="empty-icon">🔍</div>
      <h3 class="empty-title">ไม่มีโพสต์ตรงเงื่อนไข</h3>
      <p>ลองเปลี่ยนหรือล้าง filter ดู</p>
    `;
  }
  return empty;
}

async function refreshCategoryFilter() {
  const current = el.category.value;
  const cats = await window.api.categoryList();
  el.category.textContent = "";
  el.category.append(new Option("Category: All", "all"));
  cats.forEach((c) => el.category.append(new Option(`Category: ${c}`, c)));
  el.category.value = cats.includes(current) ? current : "all";
}

function populateStaticFilters() {
  LISTING_OPTS.forEach((v) => el.listing.append(new Option(`Listing: ${LABELS.listing[v]}`, v)));
  PROPERTY_OPTS.forEach((v) => el.property.append(new Option(`Property: ${LABELS.property[v]}`, v)));
}

/* ===== Settings ===== */
async function loadSettingsToUI() {
  const s = await window.api.getSettings();
  el.openaiKey.value = s.openaiKey || "";
  el.openaiModel.value = s.openaiModel || "gpt-4o-mini";
}
async function saveSettings() {
  await window.api.saveSettings({
    openaiKey: el.openaiKey.value.trim(),
    openaiModel: el.openaiModel.value.trim() || "gpt-4o-mini",
  });
  el.settingsSavedMsg.textContent = "✓ บันทึกแล้ว";
  toast("บันทึก settings แล้ว", "success");
  setTimeout(() => { el.settingsSavedMsg.textContent = ""; }, 2500);
}

async function refreshGroupsList() {
  const summary = await window.api.groupSummary();
  el.groupsList.innerHTML = "";
  if (!summary.length) {
    el.groupsList.innerHTML = '<p class="muted small">ยังไม่มีกลุ่ม — extract โพสต์จาก FB group ก่อน</p>';
    return;
  }
  for (const g of summary) {
    const row = document.createElement("div");
    row.className = "group-row";
    const name = g.group_name || extractGroupIdFromUrl(g.group_url) || g.group_url;
    row.innerHTML = `
      <div>
        <div class="group-row-name">${escapeHtml(name)}</div>
        <div class="group-row-meta">${g.count} posts • last ${fmtDate(g.last_scraped_at)}</div>
      </div>
      <a href="#" data-external="${escapeHtml(g.group_url)}" title="เปิดใน browser">→</a>
    `;
    el.groupsList.append(row);
  }
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

/* ===== Setup wizard ===== */
async function checkFirstRun() {
  const s = await window.api.getSettings();
  if (!s.firstRunDone) switchTab("setup");
}

async function exportExtension() {
  el.exportExtension.disabled = true;
  el.exportExtStatus.textContent = "กำลังบันทึก...";
  const r = await window.api.exportExtension();
  el.exportExtension.disabled = false;
  if (r.cancelled) {
    el.exportExtStatus.textContent = "";
    return;
  }
  if (!r.ok) {
    el.exportExtStatus.textContent = `❌ ${r.error}`;
    toast(`Export ล้มเหลว: ${r.error}`, "error");
    return;
  }
  el.exportExtStatus.textContent = `✓ บันทึกที่: ${r.path}`;
  toast(`Extension บันทึกที่ ${r.path} — เปิด Finder ให้แล้ว`, "success", 5000);
}

async function finishSetup() {
  await window.api.saveSettings({ firstRunDone: true });
  toast("Setup เสร็จแล้ว — กลับมาดูที่นี่ได้ตลอด", "success");
  switchTab("posts");
}

async function resetSetup() {
  await window.api.saveSettings({ firstRunDone: false });
  toast("รีเซ็ต setup แล้ว — กลับไปแท็บ Setup", "success");
  switchTab("setup");
}

/* ===== Copy buttons ===== */
function bindCopyButtons() {
  document.addEventListener("click", async (e) => {
    const btn = e.target.closest(".copy-btn");
    if (!btn) return;
    const text = btn.dataset.copy || (btn.dataset.copyTarget && document.getElementById(btn.dataset.copyTarget)?.textContent) || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      const orig = btn.textContent;
      btn.textContent = "✓";
      setTimeout(() => (btn.textContent = orig), 1200);
    } catch (_) {
      toast("คัดลอกไม่ได้", "error");
    }
  });
}

function bindExternalLinks() {
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-external]");
    if (!a) return;
    e.preventDefault();
    const url = a.getAttribute("data-external");
    if (url) window.api.openExternal(url);
  });
}

/* ===== Init ===== */
async function init() {
  populateStaticFilters();
  bindCopyButtons();
  bindExternalLinks();
  bindBadgeShortcuts();

  el.selectAllVisibleBtn.addEventListener("click", selectAllVisible);
  el.clearSelectionBtn.addEventListener("click", clearSelection);
  el.bulkEnhanceBtn.addEventListener("click", bulkEnhance);
  el.bulkFavoriteBtn.addEventListener("click", () => bulkFavorite(true));
  el.bulkUnfavoriteBtn.addEventListener("click", () => bulkFavorite(false));
  el.bulkDeleteBtn.addEventListener("click", bulkDelete);

  // Tabs
  el.tabs.forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));

  // Posts filters
  el.search.addEventListener("input", debounce(refresh, 200));
  el.listing.addEventListener("change", refresh);
  el.property.addEventListener("change", refresh);
  el.category.addEventListener("change", refresh);
  el.fromDate.addEventListener("change", refresh);
  el.favoritesOnly.addEventListener("change", refresh);
  el.aiEnhancedOnly.addEventListener("change", refresh);
  el.groupFilter.addEventListener("change", refresh);

  // Posts actions
  el.clear.addEventListener("click", async () => {
    const r = await window.api.clearAll();
    if (r.ok) { toast("ลบข้อมูลทั้งหมดแล้ว", "warning"); await refreshAll(); }
  });
  el.exportCsv.addEventListener("click", async () => {
    const r = await window.api.exportCsv();
    if (r.ok) toast(`Exported ${r.count} posts`, "success");
    else if (r.cancelled) {} else toast(`Export ล้มเหลว`, "error");
  });
  el.exportJson.addEventListener("click", async () => {
    const r = await window.api.exportJson();
    if (r.ok) toast(`Exported ${r.count} posts`, "success");
    else if (r.cancelled) {} else toast(`Export ล้มเหลว`, "error");
  });
  el.enhance.addEventListener("click", async () => {
    el.enhance.disabled = true;
    toast("กำลัง enhance ด้วย AI...", "info");
    const r = await window.api.enhanceAll();
    el.enhance.disabled = false;
    if (r.ok) { toast(`Enhance เสร็จ ${r.applied}/${r.total}`, "success"); await refreshAll(); }
    else toast(`AI error: ${r.error}`, "error", 6000);
  });

  // Setup
  el.exportExtension.addEventListener("click", exportExtension);
  el.finishSetup.addEventListener("click", finishSetup);

  // Settings
  await loadSettingsToUI();
  el.saveSettings.addEventListener("click", saveSettings);
  el.resetSetup.addEventListener("click", resetSetup);
  el.reenhanceAll.addEventListener("click", async () => {
    el.reenhanceAll.disabled = true;
    el.reenhanceStatus.textContent = "กำลังเริ่ม...";
    const r = await window.api.reenhanceAll();
    el.reenhanceAll.disabled = false;
    if (r.cancelled) {
      el.reenhanceStatus.textContent = "ยกเลิก";
      return;
    }
    if (r.ok) {
      el.reenhanceStatus.textContent = `✓ Re-enhance ${r.applied}/${r.total} เสร็จ`;
      toast(`Re-enhance เสร็จ ${r.applied}/${r.total}`, "success");
      await refreshAll();
    } else {
      el.reenhanceStatus.textContent = `❌ ${r.error}`;
      toast(`Re-enhance error: ${r.error}`, "error", 6000);
    }
  });

  const info = await window.api.getServerInfo();
  el.serverUrl.textContent = `${info.url}/api/posts`;
  el.serverInfo.textContent = `Listening on ${info.url}`;

  // Posts received
  window.api.onPostsReceived(async (data) => {
    const inserted = data.inserted || 0;
    if (inserted > 0) toast(`ได้โพสต์ใหม่ +${inserted} (skip ${data.skipped || 0})`, "success");
    await refreshAll();
    pollConnectionStatus();
  });
  window.api.onAiProgress((p) => toast(`AI ${p.done}/${p.total}`, "info", 1500));

  // Initial loads
  await refreshAll();
  pollConnectionStatus();
  setInterval(pollConnectionStatus, 30000);

  // First-run detection
  checkFirstRun();
}

async function refreshAll() {
  await refreshGroupFilter();
  await refreshCategoryFilter();
  await refresh();
}

function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

init();
