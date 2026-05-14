(function () {
  function isGroupUrl() {
    return /facebook\.com\/groups\//i.test(location.href);
  }

  function getGroupUrl() {
    const m = location.href.match(/(https?:\/\/[^/]*facebook\.com\/groups\/[^/?#]+)/i);
    return m ? m[1] + "/" : location.origin + location.pathname;
  }

  function getGroupName() {
    const sel = [
      'h1[role="heading"]',
      'a[role="link"][aria-label][href*="/groups/"][href$="/"]',
      'header h1',
      'div[role="banner"] h1',
    ];
    for (const s of sel) {
      const els = document.querySelectorAll(s);
      for (const el of els) {
        const t = (el.innerText || el.getAttribute("aria-label") || "").trim();
        if (t && t.length < 200 && !/menu|notification|search/i.test(t)) return t;
      }
    }
    const title = document.title || "";
    const cleaned = title
      .replace(/\s*\|\s*Facebook\s*$/i, "")
      .replace(/^\(\d+\)\s*/, "")
      .trim();
    return cleaned || "";
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function isSeeMoreText(text) {
    if (!text) return false;
    const t = text.trim().toLowerCase();
    if (t.length === 0 || t.length > 60) return false;
    if (t === "see more" || t === "ดูเพิ่มเติม" || t === "see translation" || t === "ดูคำแปล") return true;
    return /(?:^|[…\s.])(see more|ดูเพิ่มเติม|see translation|ดูคำแปล|show more|read more)\s*$/i.test(t);
  }

  async function expandSeeMoreInside(el) {
    for (let round = 0; round < 3; round++) {
      let clicked = 0;
      const buttons = el.querySelectorAll('[role="button"], span[role="button"], div[tabindex]');
      for (const b of buttons) {
        if (isSeeMoreText(b.innerText)) {
          try { b.click(); clicked++; } catch (_) {}
        }
      }
      if (clicked === 0) break;
      await sleep(450);
    }
  }

  const NOISE_LINE_PATTERNS = [
    /^·+$/,
    /^\+\d+$/,
    /^\d+\s*(?:นาที|ชั่วโมง|วัน|สัปดาห์|เดือน|ปี|ชม\.?|ช\.|น\.|ว\.|สัป\.?|ด\.|ป\.)(?:ที่แล้ว)?$/,
    /^\d+\s*(?:m|h|d|w|mo|y|min(?:ute)?s?|hours?|days?|weeks?|months?|years?)\s*(?:ago)?$/i,
    /^(เมื่อสักครู่|just now|yesterday|เมื่อวาน(?:นี้)?)$/i,
    /^[.\s…]*(ดูเพิ่มเติม|see more|see translation|ดูคำแปล|show more|read more)\s*$/i,
    /^(ดูน้อยลง|see less|show less|read less|ย่อ)\s*$/i,
    /^(ถูกใจ|แสดงความคิดเห็น|แชร์|like|comment|share|reply|ตอบกลับ|reactions?)$/i,
    /^แสดงความคิดเห็นในชื่อ\s+.+(?:\s*แบบนี้)?$/,
    /^Comment as\s+.+$/i,
    /^(ดูทั้งหมด|view all|all comments?|most relevant|top comments?|newest)/i,
    /^\d+(?:\.\d+)?[kmKM]?\s*(?:comments?|likes?|shares?|reactions?|ความคิดเห็น|การแชร์|คน)$/i,
    /^.+\s+และคนอื่นๆ(?:\s+\d+\s*คน)?$/,
    /^(public|สาธารณะ|private|ส่วนตัว|members?|สมาชิก)$/i,
    /^\s*$/,
  ];

  const STOP_MARKERS = [
    /^(ความคิดเห็น|comments?)$/i,
    /^(เขียนความคิดเห็น|write a comment|add a comment)/i,
    /^(most relevant|top comments?|newest|ใหม่ที่สุด|ที่เกี่ยวข้อง)$/i,
    /^(ดูความคิดเห็นที่|view \d+ comments?|view more comments)/i,
  ];

  function cleanPostText(text, authorName) {
    if (!text) return "";
    const normalized = text.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n");
    const rawLines = normalized.split("\n").map((l) => l.trim());

    let stopIdx = rawLines.length;
    for (let i = 0; i < rawLines.length; i++) {
      if (STOP_MARKERS.some((re) => re.test(rawLines[i]))) {
        stopIdx = i;
        break;
      }
    }

    const TRAILING_INLINE_NOISE = /\s+(ดูน้อยลง|see less|show less|read less|ย่อ|ดูเพิ่มเติม|see more|see translation|ดูคำแปล)\s*$/i;
    const filtered = [];
    for (let i = 0; i < stopIdx; i++) {
      let line = rawLines[i];
      if (!line) continue;
      if (authorName && line === authorName) continue;
      if (NOISE_LINE_PATTERNS.some((re) => re.test(line))) continue;
      while (TRAILING_INLINE_NOISE.test(line)) {
        line = line.replace(TRAILING_INLINE_NOISE, "").trimEnd();
      }
      if (line) filtered.push(line);
    }

    return filtered.join("\n").trim();
  }

  function pickPostBodyEl(article) {
    const direct = article.querySelector(
      '[data-ad-comet-preview="message"], [data-ad-preview="message"], [data-testid="post_message"]'
    );
    if (direct) return direct;

    const dirAutos = article.querySelectorAll('[dir="auto"]');
    let best = null;
    let bestScore = 0;
    for (const d of dirAutos) {
      if (d.closest('[role="button"], [role="link"][aria-label]')) continue;
      const t = (d.innerText || "").trim();
      const len = t.length;
      const newlines = (t.match(/\n/g) || []).length;
      const score = len + newlines * 30;
      if (score > bestScore) { bestScore = score; best = d; }
    }
    if (best && bestScore > 40) return best;
    return null;
  }

  async function getPostText(article, authorName) {
    await expandSeeMoreInside(article);
    const bodyEl = pickPostBodyEl(article);
    const source = bodyEl || article;
    const raw = (source.innerText || "").trim();
    return cleanPostText(raw, authorName);
  }

  function getPostLink(article) {
    const links = article.querySelectorAll('a[href*="/posts/"], a[href*="/permalink/"], a[href*="story_fbid"]');
    for (const a of links) {
      try {
        const u = new URL(a.href, location.origin);
        return u.origin + u.pathname;
      } catch (_) {}
    }
    return "";
  }

  function isContentImage(img) {
    if (!img || !img.src) return false;
    if (img.src.startsWith("data:")) return false;
    if (/\/emoji\.php|\/rsrc\.php|\/safe_image\.php/.test(img.src)) return false;
    // Avatar / profile pic patterns:
    //   stp=cp0_dst-jpg_s80x80_tt6  (circular profile)
    //   _s40x40_ / _s60x60_ / _s80x80_ size suffixes
    if (/[?&]stp=[^&]*cp\d/.test(img.src)) return false;
    if (/[?&]stp=[^&]*s\d{2,3}x\d{2,3}/.test(img.src)) return false;
    if (/_s\d{2,3}x\d{2,3}[._]/.test(img.src)) return false;
    const w = img.naturalWidth || img.width || parseInt(img.getAttribute("width") || "0", 10);
    if (w && w < 100) return false;
    return /scontent.*fbcdn\.net|fbsbx\.com/.test(img.src);
  }

  function buildPhotoPermalink(href) {
    try {
      const u = new URL(href, location.origin);
      const fbid = u.searchParams.get("fbid");
      const setp = u.searchParams.get("set");
      const params = new URLSearchParams();
      if (fbid) params.set("fbid", fbid);
      if (setp) params.set("set", setp);
      const q = params.toString();
      return u.origin + u.pathname + (q ? "?" + q : "");
    } catch (_) {
      return href || "";
    }
  }

  function getPostImages(article) {
    const out = [];
    const seenSrc = new Set();

    const pushIfImage = (img, anchorHref, ariaLabel) => {
      if (!img || !isContentImage(img)) return;
      if (seenSrc.has(img.src)) return;
      seenSrc.add(img.src);
      out.push({
        src: img.src,
        alt: (img.alt || ariaLabel || "").trim(),
        permalink: anchorHref ? buildPhotoPermalink(anchorHref) : "",
        width: img.naturalWidth || img.width || null,
        height: img.naturalHeight || img.height || null,
      });
    };

    // Strategy 1: standard photo anchor links
    const photoAnchors = article.querySelectorAll(
      'a[href*="/photo/?fbid="], a[href*="/photo.php?fbid="], a[href*="/photo/"]'
    );
    for (const a of photoAnchors) {
      const img = a.querySelector("img");
      pushIfImage(img, a.href, a.getAttribute("aria-label"));
    }

    // Strategy 2: inside an <a> with set=pcb.<post_id>
    if (out.length === 0) {
      const setAnchors = article.querySelectorAll('a[href*="set=pcb"]');
      for (const a of setAnchors) {
        const img = a.querySelector("img");
        pushIfImage(img, a.href, a.getAttribute("aria-label"));
      }
    }

    // Strategy 3: any large content image with FB CDN URL
    if (out.length === 0) {
      const imgs = article.querySelectorAll("img");
      for (const img of imgs) {
        if (!isContentImage(img)) continue;
        const w = img.naturalWidth || img.width || 0;
        if (w < 150) continue;
        const a = img.closest("a");
        pushIfImage(img, a ? a.href : "", a ? a.getAttribute("aria-label") : "");
      }
    }

    // Read "+N" badge ONLY if we successfully extracted at least one image,
    // otherwise the badge is likely from an unrelated UI element.
    let extraCount = 0;
    if (out.length > 0) {
      const moreBadge = article.querySelector('[class*="x17z8epw"], [class*="x579bpy"]');
      if (moreBadge) {
        const m = (moreBadge.innerText || "").match(/\+(\d+)/);
        if (m) extraCount = parseInt(m[1], 10);
      }
    }

    return { images: out, extraCount };
  }

  function cleanFbUrl(href) {
    try {
      const u = new URL(href, location.origin);
      let out = u.origin + u.pathname;
      if (u.pathname === "/profile.php" && u.searchParams.has("id")) {
        out += "?id=" + u.searchParams.get("id");
      }
      return out;
    } catch (_) { return ""; }
  }

  function isProfileLikeHref(href) {
    if (!href) return false;
    if (!/facebook\.com/.test(href)) return false;
    if (/\/(posts|permalink|story_fbid|photo|reel|videos|share|events|marketplace|stories|watch|gaming)\b/.test(href)) return false;
    if (/\/groups\/[^/]+\/?(\?|$)/.test(href)) return false;
    return /\/(profile\.php|people|groups\/[^/]+\/user|[^/?#]+)(\/|\?|$)/.test(href);
  }

  function looksLikeLabelName(txt) {
    if (!txt) return true;
    if (/^[\[\(]/.test(txt.trim())) return true;
    if (/^(owner\s*post|featured|sponsored|suggested|paid partnership|admin|verified)/i.test(txt.trim())) return true;
    return false;
  }

  function pickAuthorFromLinks(links) {
    for (const a of links) {
      if (!a.href || !isProfileLikeHref(a.href)) continue;
      const txt = (a.innerText || "").trim();
      if (!txt || looksLikeLabelName(txt)) continue;
      if (txt.length > 100) continue;
      return { name: txt, profileUrl: cleanFbUrl(a.href) };
    }
    return null;
  }

  function getAuthor(article) {
    const profileBlocks = article.querySelectorAll('[data-ad-rendering-role="profile_name"]');
    for (const block of profileBlocks) {
      const found = pickAuthorFromLinks(block.querySelectorAll('a[href]'));
      if (found && found.name) return found;
    }

    const headerFound = pickAuthorFromLinks(
      article.querySelectorAll('h1 a[href], h2 a[href], h3 a[href], h4 a[href]')
    );
    if (headerFound && headerFound.name) return headerFound;

    const anyFound = pickAuthorFromLinks(article.querySelectorAll('a[href]'));
    if (anyFound && anyFound.name) return anyFound;

    let name = "";
    const nameEl = article.querySelector(
      'h2 a b, h3 a b, h4 a b, h2 a strong, h3 a strong, h4 a strong, h2 strong, h3 strong, h4 strong, h2 b, h3 b, h4 b'
    );
    if (nameEl) name = (nameEl.innerText || "").trim();
    if (looksLikeLabelName(name)) name = "";
    return { name, profileUrl: "" };
  }

  const TH_MONTHS_FULL = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
  const TH_MONTHS_SHORT = ["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
  const EN_MONTHS = { jan:0, feb:1, mar:2, apr:3, may:4, jun:5, jul:6, aug:7, sep:8, oct:9, nov:10, dec:11 };

  function parseFbTimestamp(raw) {
    if (!raw) return null;
    const t = String(raw).trim();
    if (!t) return null;
    const now = new Date();

    if (/^(just now|เมื่อสักครู่|ตอนนี้|now)$/i.test(t)) return now;
    if (/^(yesterday|เมื่อวาน(นี้)?)/i.test(t)) {
      const d = new Date(now); d.setDate(d.getDate() - 1); return d;
    }

    const rels = [
      [/(\d+)\s*(?:นาที(?:ที่แล้ว)?|น\.?(?=\s|$|[^ก-๙])|min(?:ute)?s?\b\s*(?:ago)?|m\b\s*(?:ago)?)/i, "minute"],
      [/(\d+)\s*(?:ชั่วโมง(?:ที่แล้ว)?|ชม\.?|ช\.(?=\s|$|[^ก-๙])|hour|hrs?\b\s*(?:ago)?|h\b\s*(?:ago)?)/i, "hour"],
      [/(\d+)\s*(?:วัน(?:ที่แล้ว)?|ว\.(?=\s|$|[^ก-๙])|day|d\b\s*(?:ago)?)/i, "day"],
      [/(\d+)\s*(?:สัปดาห์(?:ที่แล้ว)?|สัป\.?|week|wks?\b\s*(?:ago)?|w\b\s*(?:ago)?)/i, "week"],
      [/(\d+)\s*(?:เดือน(?:ที่แล้ว)?|months?|mos?\b\s*(?:ago)?)/i, "month"],
      [/(\d+)\s*(?:ปี(?:ที่แล้ว)?|years?|yrs?\b\s*(?:ago)?|y\b\s*(?:ago)?)/i, "year"],
    ];
    for (const [re, unit] of rels) {
      const m = t.match(re);
      if (m) {
        const n = parseInt(m[1], 10);
        const d = new Date(now);
        if (unit === "minute") d.setMinutes(d.getMinutes() - n);
        else if (unit === "hour") d.setHours(d.getHours() - n);
        else if (unit === "day") d.setDate(d.getDate() - n);
        else if (unit === "week") d.setDate(d.getDate() - n * 7);
        else if (unit === "month") d.setMonth(d.getMonth() - n);
        else if (unit === "year") d.setFullYear(d.getFullYear() - n);
        return d;
      }
    }

    const thMonthRe = new RegExp(
      "(\\d{1,2})\\s*(" +
      [...TH_MONTHS_FULL, ...TH_MONTHS_SHORT.map((s) => s.replace(/\./g, "\\."))].join("|") +
      ")\\s*(\\d{2,4})?",
      "i"
    );
    const thM = t.match(thMonthRe);
    if (thM) {
      const day = parseInt(thM[1], 10);
      let monthIdx = TH_MONTHS_FULL.indexOf(thM[2]);
      if (monthIdx === -1) monthIdx = TH_MONTHS_SHORT.indexOf(thM[2]);
      if (monthIdx >= 0) {
        let year = thM[3] ? parseInt(thM[3], 10) : now.getFullYear();
        if (year < 100) year += 2500;
        if (year > 2400) year -= 543;
        const d = new Date(year, monthIdx, day);
        if (d > now && !thM[3]) d.setFullYear(year - 1);
        return d;
      }
    }

    const enM = t.match(
      /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:,\s*(\d{4}))?/i
    );
    if (enM) {
      const monthIdx = EN_MONTHS[enM[1].slice(0, 3).toLowerCase()];
      const day = parseInt(enM[2], 10);
      const year = enM[3] ? parseInt(enM[3], 10) : now.getFullYear();
      const d = new Date(year, monthIdx, day);
      if (d > now && !enM[3]) d.setFullYear(year - 1);
      return d;
    }

    return null;
  }

  function extractTimestamp(article) {
    const candidates = article.querySelectorAll(
      'a[href*="/posts/"], a[href*="/permalink/"], a[href*="story_fbid"], a[role="link"][aria-label], abbr'
    );
    for (const c of candidates) {
      const sources = [c.getAttribute("aria-label"), c.getAttribute("title"), c.innerText];
      for (const s of sources) {
        const parsed = parseFbTimestamp(s);
        if (parsed) return { date: parsed.toISOString(), dateMs: parsed.getTime(), text: (s || "").trim() };
      }
    }
    const head = (article.innerText || "").slice(0, 600).split("\n");
    for (const line of head) {
      const parsed = parseFbTimestamp(line);
      if (parsed) return { date: parsed.toISOString(), dateMs: parsed.getTime(), text: line.trim() };
    }
    return { date: null, dateMs: null, text: "" };
  }

  function isCommentArticle(article) {
    const label = (article.getAttribute("aria-label") || "").trim();
    if (label) {
      if (/^(comment|reply)\b/i.test(label)) return true;
      if (/^(ความคิดเห็น|ตอบกลับ)/i.test(label)) return true;
      if (/\bcommented\b/i.test(label)) return true;
    }
    const parent = article.parentElement && article.parentElement.closest('[role="article"]');
    if (parent && parent !== article) return true;
    if (article.closest('[aria-label^="Comment"], [aria-label^="Reply"], [aria-label^="ความคิดเห็น"], [aria-label^="ตอบกลับ"]')) return true;
    return false;
  }

  async function extractPosts() {
    if (!isGroupUrl()) {
      return { ok: false, error: "เปิดหน้า Facebook group ก่อน (URL ต้องมี /groups/)" };
    }
    const articles = Array.from(document.querySelectorAll('div[role="article"]'))
      .filter((a) => !isCommentArticle(a));
    const seen = new Set();
    const posts = [];
    let oldestDateMs = null;
    for (const a of articles) {
      const author = getAuthor(a);
      const text = await getPostText(a, author.name);
      if (!text || text.length < 20) continue;
      const fingerprint = text.slice(0, 200);
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      const ts = extractTimestamp(a);
      if (ts.dateMs != null) {
        if (oldestDateMs == null || ts.dateMs < oldestDateMs) oldestDateMs = ts.dateMs;
      }
      const imgInfo = getPostImages(a);
      posts.push({
        text,
        author: author.name,
        authorUrl: author.profileUrl,
        url: getPostLink(a),
        timestampText: ts.text,
        postedAt: ts.date,
        postedAtMs: ts.dateMs,
        images: imgInfo.images,
        imageCount: imgInfo.images.length + (imgInfo.extraCount || 0),
        extraImageCount: imgInfo.extraCount || 0,
        scrapedAt: new Date().toISOString(),
      });
    }
    return {
      ok: true,
      groupUrl: getGroupUrl(),
      groupName: getGroupName(),
      postCount: posts.length,
      oldestDateMs,
      pageHeight: document.documentElement.scrollHeight,
      scrollY: window.scrollY,
      viewportH: window.innerHeight,
      posts,
    };
  }

  function findScrollableAncestors(start) {
    const found = new Set();
    let el = start;
    while (el && el !== document.body && el !== document.documentElement) {
      const cs = getComputedStyle(el);
      if (
        (cs.overflowY === "auto" || cs.overflowY === "scroll") &&
        el.scrollHeight > el.clientHeight + 4
      ) {
        found.add(el);
      }
      el = el.parentElement;
    }
    return [...found];
  }

  function scrollToBottom() {
    const beforeDocH = document.documentElement.scrollHeight;
    const beforeY = window.scrollY;
    const beforeArticles = document.querySelectorAll('div[role="article"]').length;

    window.scrollTo(0, document.documentElement.scrollHeight);
    document.documentElement.scrollTop = document.documentElement.scrollHeight;
    document.body.scrollTop = document.body.scrollHeight;

    const feeds = document.querySelectorAll('[role="feed"]');
    const scrollables = new Set();
    for (const feed of feeds) {
      findScrollableAncestors(feed).forEach((el) => scrollables.add(el));
    }
    for (const el of scrollables) {
      el.scrollTop = el.scrollHeight;
    }

    const articles = document.querySelectorAll('div[role="article"]');
    const last = articles[articles.length - 1];
    if (last && typeof last.scrollIntoView === "function") {
      try { last.scrollIntoView({ block: "end" }); } catch (_) {}
    }

    window.dispatchEvent(new Event("scroll"));

    return {
      ok: true,
      beforeY,
      afterY: window.scrollY,
      beforeDocH,
      afterDocH: document.documentElement.scrollHeight,
      beforeArticles,
      scrollableCount: scrollables.size,
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "EXTRACT_POSTS") {
      extractPosts()
        .then(sendResponse)
        .catch((e) => sendResponse({ ok: false, error: String(e && e.message ? e.message : e) }));
      return true;
    }
    if (msg && msg.type === "SCROLL_BOTTOM") {
      try { sendResponse(scrollToBottom()); } catch (e) {
        sendResponse({ ok: false, error: String(e && e.message ? e.message : e) });
      }
      return true;
    }
    if (msg && msg.type === "PING") { sendResponse({ ok: true }); return true; }
  });
})();
