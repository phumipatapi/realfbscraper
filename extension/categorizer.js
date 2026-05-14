const LABELS = {
  listingType: { sale: "For sale", rent: "For rent", wanted: "Wanted", unknown: "Unknown" },
  propertyType: {
    condo: "Condo", house: "House", townhouse: "Townhouse",
    land: "Land", commercial: "Commercial", unknown: "Unknown",
  },
};

const KEYWORDS = {
  wanted: [/ต้องการซื้อ/i, /ต้องการเช่า/i, /รับซื้อ/i, /หา\s*(บ้าน|คอนโด|ที่ดิน|เช่า|ซื้อ)/i, /\bwanted\b/i, /\blooking for\b/i],
  rent: [/ให้เช่า/i, /ปล่อยเช่า/i, /เช่า/i, /\bfor rent\b/i, /\brent\b/i, /\/\s*month/i, /\/\s*เดือน/i],
  sale: [/ขาย/i, /\bfor sale\b/i, /\bsell\b/i],
  condo: [/คอนโด/i, /condo/i, /apartment/i],
  house: [/บ้านเดี่ยว/i, /\bhouse\b/i, /\bhome\b/i, /villa/i],
  townhouse: [/ทาวน์โฮม/i, /ทาวน์เฮ้าส์/i, /town\s?home/i, /town\s?house/i],
  land: [/ที่ดิน/i, /\bland\b/i, /ไร่/i, /งาน/i, /ตารางวา/i],
  commercial: [/อาคารพาณิชย์/i, /ตึกแถว/i, /office/i, /shop/i, /commercial/i],
  broker: [/นายหน้า/i, /\bagent\b/i, /\bbroker\b/i, /รับฝากขาย/i],
  owner: [/เจ้าของขายเอง/i, /owner/i, /direct owner/i],
};

function matchesAny(text, patterns) {
  return patterns.some((p) => p.test(text));
}

function detectListingType(text) {
  if (matchesAny(text, KEYWORDS.wanted)) return "wanted";
  if (matchesAny(text, KEYWORDS.rent)) return "rent";
  if (matchesAny(text, KEYWORDS.sale)) return "sale";
  return "unknown";
}

function detectPropertyType(text) {
  if (matchesAny(text, KEYWORDS.condo)) return "condo";
  if (matchesAny(text, KEYWORDS.townhouse)) return "townhouse";
  if (matchesAny(text, KEYWORDS.house)) return "house";
  if (matchesAny(text, KEYWORDS.land)) return "land";
  if (matchesAny(text, KEYWORDS.commercial)) return "commercial";
  return "unknown";
}

function extractPrice(text) {
  const patterns = [
    /(?:ราคา|ขาย|เช่า|rent|price|งบ(?:ไม่เกิน)?)\s*[:\-]?\s*(\d[\d,]*(?:\.\d+)?)\s*(ล้าน|ลบ\.?|บาท|thb|m|mb|k)?(?:\s*(?:บาท|thb))?(?:\s*\/?\s*(?:เดือน|month))?/i,
    /(\d[\d,]*(?:\.\d+)?)\s*(ล้าน|ลบ\.?|บาท|thb|m|mb|k)(?:\s*\/?\s*(?:เดือน|month))?/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const amount = parseFloat(match[1].replace(/,/g, ""));
      const unit = (match[2] || "").toLowerCase();
      const multiplier =
        unit.includes("ล้าน") || unit === "m" || unit === "mb" || unit.startsWith("ลบ")
          ? 1000000
          : unit === "k" ? 1000 : 1;
      return {
        text: match[0].trim(),
        number: Number.isFinite(amount) ? Math.round(amount * multiplier) : null,
      };
    }
  }
  return { text: "", number: null };
}

function extractFirstNumber(text, patterns) {
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m[1];
  }
  return "";
}

function extractSize(text) {
  const patterns = [
    /\d[\d,]*(?:\.\d+)?\s*(?:ตร\.?\s*ม\.?|ตารางเมตร|sqm|sq\.?\s*m\.?)/i,
    /\d[\d,]*(?:\.\d+)?\s*(?:ไร่|งาน|ตารางวา|ตร\.?\s*ว\.?)/i,
    /พื้นที่(?:ใช้สอย)?\s*[:\-]?\s*\d[\d,]*(?:\.\d+)?\s*\S*/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m[0].trim();
  }
  return "";
}

function cleanupField(value) {
  return value.replace(/\s+/g, " ").replace(/[|•]+$/g, "").trim();
}

function tidyLocation(s) {
  if (!s) return "";
  let t = s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").trim();
  t = t.replace(/\s+/g, " ").replace(/[|•:,\-]+$/g, "").trim();
  if (t.length <= 60) return t;
  const m = t.match(/((?:BTS|MRT|ARL)\s*\S{1,20}|สุขุมวิท\s*\d{1,3}|พระราม\s*\d{1,2}|รัชดา(?:ภิเษก)?\s*\d{0,3}|ทองหล่อ\s*\d{0,3}|พร้อมพงษ์|อโศก|สีลม|สาทร|ลาดพร้าว|นวมินทร์\s*\d{0,3}|CBD)/i);
  if (m) return m[0].trim();
  return t.slice(0, 60).trim();
}

function locationFromKeyword(line, keyword) {
  const re = new RegExp(`${keyword}(?:\\s*(\\d{1,3}(?:[/-]\\d{1,4})?))?`, "i");
  const m = line.match(re);
  return m ? m[0].replace(/\s+/g, " ").trim() : keyword;
}

function extractLocation(text) {
  const patterns = [
    /\b(?:BTS|MRT|ARL|SRT)\s+([A-Za-zก-๙][A-Za-zก-๙0-9\s\-./]{1,40}?)(?=\s+(?:สถานี|station|line|ทาง)|[,.\(\)\n])/i,
    /(?:ย่าน|โซน|ทำเล|แถว|ถนน)(?:[:\-]\s*|\s+)([A-Za-zก-๙][^\n,.()"]{1,60}?)(?=\s+(?:อยู่|ใน|ราคา|เช่า|ขาย|และ|หรือ|กับ|ที่|มี|ครับ|ค่ะ)|[,.\(\)"\n])/i,
    /(?:ใกล้|ติด|อยู่ตรง)\s+([A-Za-zก-๙][A-Za-zก-๙\s\-./0-9]{2,40}?)(?=\s+(?:และ|กับ|หรือ|ใน|ที่|ขาย|เช่า|ราคา|ครับ|ค่ะ)|[,.\(\)"\n])/i,
    /(?:location|area|near)\s*[:\-]?\s*([^\n,.()"]{2,60})/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) {
      const cleaned = tidyLocation(m[1]);
      if (cleaned.length >= 2) return cleaned;
    }
  }
  const keywords = [
    "กรุงเทพ", "กทม", "สุขุมวิท", "อโศก", "ทองหล่อ", "พร้อมพงษ์", "เอกมัย",
    "บางนา", "รามอินทรา", "พัฒนาการ", "ศรีนครินทร์", "อ่อนนุช", "บางจาก",
    "พระราม 9", "พระราม 4", "พระราม 2", "พระราม 3",
    "สีลม", "สาทร", "ลาดพร้าว", "รัชดา", "นวมินทร์", "ห้วยขวาง", "วิภาวดี",
    "พญาไท", "อารีย์", "ราชเทวี", "ราชดำริ", "เพลินจิต", "ชิดลม",
    "บางซื่อ", "บางบอน", "บางแค", "บางกะปิ", "หทัยราษฎร์",
    "เกษตร", "นวมินทร์", "รามคำแหง", "ลาดกระบัง",
    "เชียงใหม่", "ภูเก็ต", "พัทยา", "นนทบุรี", "ปทุมธานี", "CBD",
    "Bangkok", "Thonglor", "Sukhumvit", "Chiang Mai", "Phuket", "Pattaya",
  ];
  for (const line of text.split("\n").map((l) => l.trim())) {
    for (const k of keywords) {
      if (line.toLowerCase().includes(k.toLowerCase())) {
        return locationFromKeyword(line, k);
      }
    }
  }
  return "";
}

const PROJECT_NOISE = /^(ขาย|ขายดี|ปล่อย|ปล่อยเช่า|ให้เช่า|เช่า|รับ|รับเช่า|รับซื้อ|for\s*sale|for\s*rent|sale|rent|condo|คอนโด|บ้าน|บ้านเดี่ยว|ทาวน์โฮม|ทาวน์เฮ้าส์|ที่ดิน|ห้อง|new|now|ลด|ลดราคา|พิเศษ|hot|price|ราคา|owner|post|เจ้าของ|มือ)/i;

function looksLikeProjectName(s) {
  if (!s) return false;
  const t = s.trim();
  if (t.length < 3 || t.length > 80) return false;
  if (PROJECT_NOISE.test(t)) return false;
  if (/^\d+$/.test(t)) return false;
  return /[A-Za-zก-๙]/.test(t);
}

function extractProjectName(text) {
  if (!text) return "";
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  const patterns = [
    /(?:ขาย|ปล่อย(?:เช่า)?|ให้เช่า|เช่า)\s*(?:คอนโด|บ้าน(?:เดี่ยว)?|ทาวน์(?:โฮม|เฮ้าส์)?)\s+([A-Za-zก-๙][A-Za-zก-๙\s\-./0-9]{2,80}?)(?:\s*(?:[,\n()]|ใกล้|ติด|ย่าน|ถนน|ราคา|ขนาด|ห้อง|\u0e0a\u0e31\u0e49\u0e19))/i,
    /(?:condo|house|townhouse)\s*[:\-]\s*([A-Za-zก-๙][A-Za-zก-๙\s\-./0-9]{2,80}?)(?:\s*[,\n(])/i,
    /(?:โครงการ|project)\s*[:\-]?\s*([A-Za-zก-๙][A-Za-zก-๙\s\-./0-9]{2,80}?)(?:\s*[,\n(])/i,
  ];

  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const name = m[1].replace(/\s+/g, " ").trim();
      if (looksLikeProjectName(name)) return name;
    }
  }

  const KNOWN_BRANDS = /\b(Ashton|Ideo(?:\s*Mobi|\s*Q)?|The\s*Base|The\s*Reserve|The\s*Belgravia|The\s*Tree|Park\s*\w+|Niche|Knightsbridge|Aspire|Centric|Plum|Life|Rhythm|Quintara|Maestro|Atmoz|Brixton|Skyye|Skye|U\s*Delight|Whizdom|Noble|Nye|XT|Origin|Chapter\s*One|Mazarine|Klass|KnightsBridge|Lumpini|LPN|Rich\s*Park|Supalai|Modiz|Atmoz|Rendezvous)\b[\w\s\-./]{0,40}/i;
  for (const line of lines) {
    const m = line.match(KNOWN_BRANDS);
    if (m && looksLikeProjectName(m[0])) return m[0].trim();
  }
  return "";
}

function extractContact(text) {
  const parts = [];
  const phones = text.match(/(?:\+?66|0)\d[\d\s-]{7,12}\d/g) || [];
  parts.push(...phones.map((p) => p.replace(/\s+/g, " ").trim()));
  const lineMatch = text.match(/(?:line|ไลน์)\s*(?:id)?\s*[:\-]?\s*([@\w.\-]+)/i);
  if (lineMatch) parts.push(`Line: ${lineMatch[1]}`);
  if (/inbox|dm|ทัก|ติดต่อ/i.test(text) && !parts.length) parts.push("Inbox/DM mentioned");
  return [...new Set(parts)].join(", ");
}

function calculateConfidence(f) {
  const checks = [
    f.listingType !== "unknown",
    f.propertyType !== "unknown",
    Boolean(f.priceText),
    Boolean(f.locationText),
    Boolean(f.contactText),
    Boolean(f.bedrooms || f.bathrooms || f.sizeText),
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

function extractPropertyFields(text) {
  const listingType = detectListingType(text);
  const propertyType = detectPropertyType(text);
  const projectName = extractProjectName(text);
  const price = extractPrice(text);
  const bedrooms = extractFirstNumber(text, [
    /(\d+(?:\.\d+)?)\s*(?:ห้องนอน|นอน)/i,
    /(\d+(?:\.\d+)?)\s*(?:bedrooms?|beds?|br)\b/i,
  ]);
  const bathrooms = extractFirstNumber(text, [
    /(\d+(?:\.\d+)?)\s*(?:ห้องน้ำ|น้ำ)/i,
    /(\d+(?:\.\d+)?)\s*(?:bathrooms?|baths?|ba)\b/i,
  ]);
  const sizeText = extractSize(text);
  const locationText = extractLocation(text);
  const contactText = extractContact(text);
  const confidence = calculateConfidence({
    listingType, propertyType, priceText: price.text,
    locationText, contactText, bedrooms, bathrooms, sizeText,
  });
  return {
    listingType, propertyType, projectName,
    priceText: price.text, priceNumber: price.number,
    bedrooms, bathrooms, sizeText, locationText, contactText, confidence,
  };
}

function categorizePost(fields, text, duplicateOf) {
  const cats = new Set();
  if (fields.listingType !== "unknown") cats.add(fields.listingType);
  if (fields.propertyType !== "unknown") cats.add(fields.propertyType);
  if (fields.priceText) cats.add("has-price");
  if (fields.locationText) cats.add("has-location");
  if (fields.contactText) cats.add("has-contact");
  if (matchesAny(text, KEYWORDS.broker)) cats.add("broker");
  if (matchesAny(text, KEYWORDS.owner)) cats.add("owner-direct");
  if (duplicateOf) cats.add("duplicate");
  if (fields.confidence < 50) cats.add("incomplete");
  return [...cats];
}

function normalizeText(t) {
  return t.toLowerCase().replace(/\s+/g, " ").trim();
}

function categorizeMany(rawTexts) {
  const seen = new Map();
  return rawTexts.map((rawText, i) => {
    const fields = extractPropertyFields(rawText);
    const norm = normalizeText(rawText);
    const duplicateOf = seen.get(norm) || null;
    const id = `post-${i + 1}`;
    seen.set(norm, id);
    return {
      id, rawText, ...fields,
      categories: categorizePost(fields, rawText, duplicateOf),
      duplicateOf,
    };
  });
}

{
  const api = { LABELS, extractPropertyFields, categorizePost, categorizeMany, normalizeText };
  if (typeof window !== "undefined") window.Categorizer = api;
  if (typeof self !== "undefined") self.Categorizer = api;
}
