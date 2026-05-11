const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

let db = null;

function init(userDataDir) {
  const dataDir = path.join(userDataDir, "data");
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "posts.db");
  db = new Database(dbPath);
  db.pragma("journal_mode = WAL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fingerprint TEXT UNIQUE NOT NULL,
      group_url TEXT,
      post_url TEXT,
      author TEXT,
      author_url TEXT,
      raw_text TEXT NOT NULL,
      timestamp_text TEXT,
      posted_at TEXT,
      posted_at_ms INTEGER,
      listing_type TEXT,
      property_type TEXT,
      price_text TEXT,
      price_number REAL,
      price_unit TEXT,
      bedrooms TEXT,
      bathrooms TEXT,
      size_text TEXT,
      size_sqm REAL,
      location_text TEXT,
      contact_text TEXT,
      is_broker INTEGER DEFAULT 0,
      is_owner_direct INTEGER DEFAULT 0,
      confidence INTEGER DEFAULT 0,
      categories TEXT DEFAULT '[]',
      ai_enhanced INTEGER DEFAULT 0,
      images TEXT DEFAULT '[]',
      image_count INTEGER DEFAULT 0,
      is_favorite INTEGER DEFAULT 0,
      favorited_at TEXT,
      group_name TEXT,
      project_name TEXT,
      scraped_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  migrateAddColumn("is_favorite", "INTEGER DEFAULT 0");
  migrateAddColumn("favorited_at", "TEXT");
  migrateAddColumn("group_name", "TEXT");
  migrateAddColumn("project_name", "TEXT");

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_posted_at ON posts(posted_at_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_listing ON posts(listing_type);
    CREATE INDEX IF NOT EXISTS idx_property ON posts(property_type);
    CREATE INDEX IF NOT EXISTS idx_group ON posts(group_url);
    CREATE INDEX IF NOT EXISTS idx_favorite ON posts(is_favorite);
  `);

  return db;
}

function migrateAddColumn(name, type) {
  try { db.exec(`ALTER TABLE posts ADD COLUMN ${name} ${type}`); } catch (_) {}
}

function fingerprint(text) {
  return String(text || "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 200);
}

function upsertPosts(posts) {
  if (!posts.length) return { inserted: 0, skipped: 0 };
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO posts (
      fingerprint, group_url, group_name, post_url, author, author_url,
      raw_text, timestamp_text, posted_at, posted_at_ms,
      listing_type, property_type, project_name, price_text, price_number, price_unit,
      bedrooms, bathrooms, size_text, size_sqm,
      location_text, contact_text,
      is_broker, is_owner_direct, confidence, categories, ai_enhanced,
      images, image_count, scraped_at
    ) VALUES (
      @fingerprint, @group_url, @group_name, @post_url, @author, @author_url,
      @raw_text, @timestamp_text, @posted_at, @posted_at_ms,
      @listing_type, @property_type, @project_name, @price_text, @price_number, @price_unit,
      @bedrooms, @bathrooms, @size_text, @size_sqm,
      @location_text, @contact_text,
      @is_broker, @is_owner_direct, @confidence, @categories, @ai_enhanced,
      @images, @image_count, @scraped_at
    )
  `);

  const updateGroupStmt = db.prepare(`
    UPDATE posts SET group_name = @group_name
    WHERE fingerprint = @fingerprint AND (group_name IS NULL OR group_name = '')
      AND @group_name != ''
  `);

  let inserted = 0;
  let skipped = 0;
  const tx = db.transaction((rows) => {
    for (const row of rows) {
      const r = insertStmt.run(row);
      if (r.changes > 0) inserted++;
      else { skipped++; updateGroupStmt.run({ fingerprint: row.fingerprint, group_name: row.group_name }); }
    }
  });

  const normalized = posts.map((p) => ({
    fingerprint: fingerprint(p.rawText || p.text || ""),
    group_url: p.groupUrl || "",
    group_name: p.groupName || "",
    post_url: p.url || "",
    author: p.author || "",
    author_url: p.authorUrl || "",
    raw_text: p.rawText || p.text || "",
    timestamp_text: p.timestampText || "",
    posted_at: p.postedAt || null,
    posted_at_ms: p.postedAtMs || null,
    listing_type: p.listingType || "unknown",
    property_type: p.propertyType || "unknown",
    project_name: p.projectName || "",
    price_text: p.priceText || "",
    price_number: p.priceNumber == null ? null : Number(p.priceNumber),
    price_unit: p.priceUnit || "",
    bedrooms: p.bedrooms == null ? "" : String(p.bedrooms),
    bathrooms: p.bathrooms == null ? "" : String(p.bathrooms),
    size_text: p.sizeText || "",
    size_sqm: p.sizeSqm == null ? null : Number(p.sizeSqm),
    location_text: p.locationText || "",
    contact_text: p.contactText || "",
    is_broker: p.isBroker ? 1 : 0,
    is_owner_direct: p.isOwnerDirect ? 1 : 0,
    confidence: p.confidence || 0,
    categories: JSON.stringify(p.categories || []),
    ai_enhanced: p.aiEnhanced ? 1 : 0,
    images: JSON.stringify(p.images || []),
    image_count: p.imageCount || (p.images || []).length || 0,
    scraped_at: p.scrapedAt || new Date().toISOString(),
  }));

  tx(normalized);
  return { inserted, skipped };
}

function listPosts({ search, listingType, propertyType, category, fromDateMs, favoritesOnly, aiEnhancedOnly, groupUrl, limit = 500 } = {}) {
  const where = [];
  const params = {};
  if (search) { where.push("(raw_text LIKE @s OR location_text LIKE @s OR author LIKE @s OR project_name LIKE @s)"); params.s = `%${search}%`; }
  if (listingType && listingType !== "all") { where.push("listing_type = @lt"); params.lt = listingType; }
  if (propertyType && propertyType !== "all") { where.push("property_type = @pt"); params.pt = propertyType; }
  if (category && category !== "all") { where.push("categories LIKE @cat"); params.cat = `%"${category}"%`; }
  if (fromDateMs) { where.push("(posted_at_ms IS NULL OR posted_at_ms >= @fm)"); params.fm = fromDateMs; }
  if (favoritesOnly) { where.push("is_favorite = 1"); }
  if (aiEnhancedOnly) { where.push("ai_enhanced = 1"); }
  if (groupUrl && groupUrl !== "all") { where.push("group_url = @gu"); params.gu = groupUrl; }

  const sql = `SELECT * FROM posts ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY is_favorite DESC, posted_at_ms DESC NULLS LAST, scraped_at DESC LIMIT @lim`;
  params.lim = limit;
  const rows = db.prepare(sql).all(params);
  return rows.map(deserializeRow);
}

function deserializeRow(r) {
  return {
    ...r,
    categories: safeJson(r.categories, []),
    images: safeJson(r.images, []),
    is_broker: !!r.is_broker,
    is_owner_direct: !!r.is_owner_direct,
    ai_enhanced: !!r.ai_enhanced,
    is_favorite: !!r.is_favorite,
  };
}

function safeJson(text, fallback) {
  try { return JSON.parse(text); } catch (_) { return fallback; }
}

function totalCount() {
  return db.prepare("SELECT COUNT(*) AS c FROM posts").get().c;
}

function categoryList() {
  const rows = db.prepare("SELECT categories FROM posts").all();
  const set = new Set();
  for (const r of rows) {
    for (const c of safeJson(r.categories, [])) set.add(c);
  }
  return [...set].sort();
}

function getPostsForEnhance(limit = 50) {
  // Targets:
  //   - never enhanced posts
  //   - already enhanced but missing project_name (= old logic / fixable)
  return db.prepare(`
    SELECT * FROM posts
    WHERE ai_enhanced = 0
       OR project_name IS NULL OR project_name = ''
    ORDER BY ai_enhanced ASC, scraped_at DESC
    LIMIT @lim
  `).all({ lim: limit }).map(deserializeRow);
}

function getAllPostsForReenhance(limit = 1000) {
  return db.prepare(`
    SELECT * FROM posts
    ORDER BY scraped_at DESC LIMIT @lim
  `).all({ lim: limit }).map(deserializeRow);
}

const NON_LOCATION_PATTERNS = [
  /ต่อด่วน|ติดต่อด่วน|ทักแชท|ทักได้|inbox|dm\b|chat me|message me|call me/i,
  /agent|นายหน้า|broker|เจ้าของ|owner/i,
  /^(ราคา|price|cost|เริ่มต้น|เพียง|free|ฟรี)/i,
  /^(ดี|สวย|ครบ|พร้อม|ใหม่|ลด|hot|new)$/i,
  /^[\d,.]+(ล้าน|บาท|k|m|thb|usd)?/i,
  /พร้อมอยู่|ห้องสวย|เฟอร์(?:นิเจอร์)?ครบ/i,
];

function looksLikeBadLocation(s) {
  if (!s) return true;
  const t = s.trim();
  if (t.length < 2 || t.length > 80) return true;
  return NON_LOCATION_PATTERNS.some((re) => re.test(t));
}

function tidyShortField(s, maxLen = 60) {
  if (!s) return "";
  let t = String(s).replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").trim();
  const cut = t.search(/[.()\[\]"\u0e2f]|\.\.\.|—| {2,}/);
  if (cut > 0) t = t.slice(0, cut);
  t = t.replace(/\s+/g, " ").replace(/[|•:,\-]+$/g, "").trim();
  if (t.length > maxLen) t = t.slice(0, maxLen).trim();
  return t;
}

function applyAiResult(id, ai) {
  if (!ai || typeof ai !== "object") return false;
  const cur = db.prepare("SELECT id FROM posts WHERE id = @id").get({ id });
  if (!cur) return false;

  // Sanitize AI output — AI is the source of truth for these fields.
  // Empty/null from AI means "no value found in raw text" — overwrite stored value.
  const lt = ai.listingType || "unknown";
  const pt = ai.propertyType || "unknown";
  const pj = tidyShortField(ai.projectName || "", 80);
  let loc = tidyShortField(ai.locationText || "", 60);
  if (looksLikeBadLocation(loc)) loc = "";
  const pr = (ai.priceText || "").trim();
  const pn = typeof ai.priceNumber === "number" ? ai.priceNumber : null;
  const pu = ai.priceUnit || "unknown";
  const bd = ai.bedrooms == null ? "" : String(ai.bedrooms);
  const ba = ai.bathrooms == null ? "" : String(ai.bathrooms);
  const sz = (ai.sizeText || "").trim();
  const sq = typeof ai.sizeSqm === "number" ? ai.sizeSqm : null;
  const con = (ai.contactText || "").trim();
  const ib = ai.isBroker ? 1 : 0;
  const io = ai.isOwnerDirect ? 1 : 0;

  // Re-derive categories from AI's fresh extraction (don't carry over regex artifacts)
  const cats = new Set();
  if (lt !== "unknown") cats.add(lt);
  if (pt !== "unknown") cats.add(pt);
  if (pr) cats.add("has-price");
  if (loc) cats.add("has-location");
  if (con) cats.add("has-contact");
  if (ib) cats.add("broker");
  if (io) cats.add("owner-direct");
  cats.add("ai-enhanced");

  db.prepare(`
    UPDATE posts SET
      listing_type = @lt,
      property_type = @pt,
      project_name = @pj,
      price_text = @pr,
      price_number = @pn,
      price_unit = @pu,
      bedrooms = @bd,
      bathrooms = @ba,
      size_text = @sz,
      size_sqm = @sq,
      location_text = @loc,
      contact_text = @con,
      is_broker = @ib,
      is_owner_direct = @io,
      confidence = 90,
      categories = @cats,
      ai_enhanced = 1
    WHERE id = @id
  `).run({
    id, lt, pt, pj, pr, pn, pu, bd, ba, sz, sq, loc, con, ib, io,
    cats: JSON.stringify([...cats]),
  });
  return true;
}

function clearAll() {
  db.exec("DELETE FROM posts");
}

function getPostsByIds(ids) {
  if (!ids || !ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const rows = db.prepare(`SELECT * FROM posts WHERE id IN (${placeholders})`).all(...ids);
  return rows.map(deserializeRow);
}

function bulkSetFavorite(ids, value) {
  if (!ids || !ids.length) return { ok: true, changed: 0 };
  const isFav = value ? 1 : 0;
  const ts = isFav ? new Date().toISOString() : null;
  const stmt = db.prepare("UPDATE posts SET is_favorite = ?, favorited_at = ? WHERE id = ?");
  let changed = 0;
  const tx = db.transaction((items) => {
    for (const id of items) { changed += stmt.run(isFav, ts, id).changes; }
  });
  tx(ids);
  return { ok: true, changed };
}

function cleanBadLocations() {
  const rows = db.prepare("SELECT id, location_text FROM posts WHERE location_text != '' AND location_text IS NOT NULL").all();
  let cleaned = 0;
  const stmt = db.prepare("UPDATE posts SET location_text = '' WHERE id = ?");
  const tx = db.transaction((items) => {
    for (const r of items) {
      if (looksLikeBadLocation(r.location_text)) { stmt.run(r.id); cleaned++; }
    }
  });
  tx(rows);
  return cleaned;
}

function bulkDelete(ids) {
  if (!ids || !ids.length) return { ok: true, deleted: 0 };
  const placeholders = ids.map(() => "?").join(",");
  const r = db.prepare(`DELETE FROM posts WHERE id IN (${placeholders})`).run(...ids);
  return { ok: true, deleted: r.changes };
}

function setFavorite(id, value) {
  const isFav = value ? 1 : 0;
  const ts = isFav ? new Date().toISOString() : null;
  const r = db.prepare(
    "UPDATE posts SET is_favorite = @v, favorited_at = @t WHERE id = @id"
  ).run({ v: isFav, t: ts, id });
  return { ok: r.changes > 0, isFavorite: !!isFav };
}

function favoriteCount() {
  return db.prepare("SELECT COUNT(*) AS c FROM posts WHERE is_favorite = 1").get().c;
}

function aiEnhancedCount() {
  return db.prepare("SELECT COUNT(*) AS c FROM posts WHERE ai_enhanced = 1").get().c;
}

function groupSummary() {
  return db.prepare(`
    SELECT
      group_url,
      COALESCE(NULLIF(MAX(group_name), ''), '') AS group_name,
      COUNT(*) AS count,
      MAX(scraped_at) AS last_scraped_at
    FROM posts
    WHERE group_url IS NOT NULL AND group_url != ''
    GROUP BY group_url
    ORDER BY MAX(scraped_at) DESC
  `).all();
}

function lastReceivedAt() {
  const r = db.prepare("SELECT MAX(scraped_at) AS t FROM posts").get();
  return r ? r.t : null;
}

module.exports = {
  init,
  upsertPosts,
  listPosts,
  totalCount,
  categoryList,
  getPostsForEnhance,
  applyAiResult,
  clearAll,
  setFavorite,
  favoriteCount,
  aiEnhancedCount,
  groupSummary,
  lastReceivedAt,
  getPostsByIds,
  getAllPostsForReenhance,
  bulkSetFavorite,
  bulkDelete,
  cleanBadLocations,
};
