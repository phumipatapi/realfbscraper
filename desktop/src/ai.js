const GPT_DEFAULT_MODEL = "gpt-4o-mini";
const GPT_ENDPOINT = "https://api.openai.com/v1/chat/completions";
const GPT_BATCH_SIZE = 5;

const SYSTEM_INSTRUCTION = `You are a Thai real-estate post parser. Read the FULL raw post text below and extract structured data.

CRITICAL RULES:
1. ONLY use information explicitly stated in the post text. Do NOT guess, infer, or fabricate.
2. If a field is not in the text, return "" (text) or null (number).
3. Return valid JSON only — no markdown fences, no commentary.

FIELD GUIDE:

listingType (string enum): sale | rent | wanted | unknown
- ขาย / for sale → "sale"
- ให้เช่า / ปล่อยเช่า / for rent → "rent"
- ต้องการซื้อ / ต้องการเช่า / wanted / looking for → "wanted"

propertyType (string enum): condo | house | townhouse | land | commercial | unknown
- คอนโด / condo / อาคารชุด → "condo"
- บ้านเดี่ยว / house → "house"
- ทาวน์โฮม / ทาวน์เฮ้าส์ / townhouse → "townhouse"
- ที่ดิน / land → "land"
- อาคารพาณิชย์ / ตึกแถว / shop → "commercial"

projectName (string): ชื่อโครงการ/อาคาร/หมู่บ้าน เท่านั้น
- ✅ "Ashton Asoke", "Ideo Mobi Sukhumvit 66", "The Belgravia รัชดา 17", "เดอะคิทท์ พลัส นวมินทร์ 163", "The Crest Park Residences"
- ❌ ห้าม: ชื่อย่าน/สถานี/ถนน — "BTS อโศก", "สุขุมวิท 24" คือ location ไม่ใช่ project
- ไม่เจอชื่อโครงการ → ""

priceText (string): ข้อความราคาดิบจาก post (ตามที่เขียน) เช่น "42,000/เดือน", "5.8 ล้าน", "เริ่มต้น 25,000"
priceNumber (number|null): แปลงเป็นบาท เช่น "5 ล้าน" → 5000000, "85k" → 85000, "42,000" → 42000
priceUnit: "total" (ขาย/sale) | "per_month" (เช่า มี /เดือน) | "unknown"

bedrooms / bathrooms (number|null): จำนวนห้องนอน/ห้องน้ำ. "1 + ห้องทำงาน" = 1 (นับเฉพาะห้องนอนจริง). null ถ้าไม่ระบุ.
sizeText (string): ขนาดดิบจาก post เช่น "50 ตร.ม", "29.13 sqm"
sizeSqm (number|null): ขนาดเป็นตารางเมตร number only

locationText (string): ที่ตั้งทางภูมิศาสตร์ — ย่าน, ถนน, สถานี, แขวง/เขต, แลนด์มาร์ค
- ✅ ตัวอย่าง: "สุขุมวิท 24", "BTS อโศก", "MRT รัชดาภิเษก", "พร้อมพงษ์", "ทองหล่อ", "พัฒนาการ", "ศรีนครินทร์", "อ่อนนุช", "ลาดพร้าว", "CBD", "นวมินทร์ 163"
- ลำดับการหา:
   1. หาคำว่า "ย่าน/ทำเล/โซน/ถนน/แถว/บน/ใน/ที่/ใกล้/ติด" + ชื่อสถานที่ → ใช้ชื่อสถานที่
   2. ถ้าไม่เจอ ดูที่ section "สถานที่ใกล้เคียง" / "Nearby" — หยิบชื่อย่าน/ถนน/รถไฟฟ้าที่อยู่ในนั้น
   3. ถ้าชื่อ project มีคำที่เป็นย่าน เช่น "iCondo พัฒนาการ", "ทรี โซโห สุขุมวิท 64", "Plum รามอินทรา" → extract ส่วนที่เป็นย่าน ("พัฒนาการ", "สุขุมวิท 64", "รามอินทรา") เป็น location ด้วย
- ❌ ห้าม:
   • CTA: "ต่อด่วน Agent", "ติดต่อด่วน", "ทักแชท", "DM", "Inbox", "นัดดูห้อง"
   • สถานะ: "เจ้าของขายเอง", "owner direct", "agent welcome"
   • คุณสมบัติ: "ทำเลดี", "ห้องสวย", "เฟอร์ครบ", "พร้อมอยู่", "วิวสวย"
   • ประโยคบรรยาย: "นี้ออกไวมากในทำเล CBD" → ตัดเหลือ "CBD"
- ≤ 60 ตัวอักษร, ห้ามใส่ emoji หรือเครื่องหมาย ".../!"
- หาไม่เจอจริงๆ → ""

contactText (string): เบอร์โทร / Line ID / FB / WhatsApp / inbox info ดิบ
- ✅ "094-5988995 (Ag.Jame)", "Line: jamenut28"
- ห้ามใส่ประโยค

isBroker (boolean): true ถ้าโพสต์เขียนว่าเป็น Agent/นายหน้า/Broker (เช่น "Ag.X", "co-agent welcome", "นายหน้า")
isOwnerDirect (boolean): true ถ้าโพสต์เขียนว่าเป็น "เจ้าของขายเอง"/"owner direct"/"owner post"

แต่ละโพสต์ดูแยกกัน — ห้ามเอาข้อมูลจากโพสต์อื่นมา`;

function buildBatchPrompt(posts) {
  const numbered = posts
    .map((p, i) => `=== Post ${i + 1} ===\n${(p.raw_text || p.rawText || "").trim()}`)
    .join("\n\n");
  return `อ่าน RAW TEXT ของ ${posts.length} โพสต์ด้านล่างแล้วสกัดข้อมูลใหม่ทั้งหมดตาม schema ที่กำหนด

ตอบเป็น JSON object เดียว มี key "items" เป็น array (เรียงตามลำดับโพสต์):
{
  "items": [
    {
      "listingType": "sale|rent|wanted|unknown",
      "propertyType": "condo|house|townhouse|land|commercial|unknown",
      "projectName": "...",
      "priceText": "...",
      "priceNumber": 0 | null,
      "priceUnit": "total|per_month|unknown",
      "bedrooms": 0 | null,
      "bathrooms": 0 | null,
      "sizeText": "...",
      "sizeSqm": 0.0 | null,
      "locationText": "...",
      "contactText": "...",
      "isBroker": true,
      "isOwnerDirect": false
    }
  ]
}

${numbered}

Output JSON only:`;
}

async function callGpt({ apiKey, model, prompt }) {
  const body = {
    model: model || GPT_DEFAULT_MODEL,
    messages: [
      { role: "system", content: SYSTEM_INSTRUCTION },
      { role: "user", content: prompt },
    ],
    temperature: 0.1,
    max_tokens: 4096,
    response_format: { type: "json_object" },
  };

  const res = await fetch(GPT_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let bodyText = "";
    try { bodyText = await res.text(); } catch (_) {}
    throw new Error(`HTTP ${res.status} ${bodyText.slice(0, 300)}`);
  }
  const data = await res.json();
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!text) throw new Error("OpenAI returned empty content");
  return text;
}

function parseJsonLoose(text) {
  const cleaned = String(text).trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  return JSON.parse(cleaned);
}

function extractItemsArray(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.items)) return parsed.items;
  if (parsed && Array.isArray(parsed.posts)) return parsed.posts;
  if (parsed && typeof parsed === "object") {
    for (const v of Object.values(parsed)) if (Array.isArray(v)) return v;
  }
  throw new Error("Expected JSON array or object with array field");
}

async function enhanceBatch(posts, opts) {
  if (!posts.length) return [];
  const raw = await callGpt({ ...opts, prompt: buildBatchPrompt(posts) });
  return extractItemsArray(parseJsonLoose(raw));
}

async function enhancePosts(posts, { apiKey, model, onProgress } = {}) {
  if (!apiKey) throw new Error("missing OpenAI API key");
  const results = new Map();
  let done = 0;
  for (let i = 0; i < posts.length; i += GPT_BATCH_SIZE) {
    const batch = posts.slice(i, i + GPT_BATCH_SIZE);
    const arr = await enhanceBatch(batch, { apiKey, model });
    batch.forEach((p, j) => { if (arr[j]) results.set(p.id, arr[j]); });
    done += batch.length;
    if (onProgress) onProgress(done, posts.length);
  }
  return results;
}

module.exports = { enhancePosts, GPT_DEFAULT_MODEL };
