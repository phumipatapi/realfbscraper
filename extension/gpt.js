const GPT_DEFAULT_MODEL = "gpt-4o-mini";
const GPT_ENDPOINT = "https://api.openai.com/v1/chat/completions";
const GPT_BATCH_SIZE = 5;

const SYSTEM_INSTRUCTION = `You extract structured real-estate data from Thai/English Facebook group posts.
Return ONLY valid JSON, no markdown fences, no extra commentary.
Numeric values: convert "5 ล้าน" -> 5000000, "85k" -> 85000.
Use empty string "" for unknown text fields, null for unknown numbers.
priceUnit: "total" for sale, "per_month" for rent (มี /เดือน หรือ /month), else "unknown".
listingType: sale | rent | wanted | unknown.
propertyType: condo | house | townhouse | land | commercial | unknown.

projectName = ชื่อโครงการ/อาคาร/หมู่บ้าน เช่น "Ashton Asoke", "Ideo Mobi Sukhumvit 66", "เดอะคิทท์ พลัส นวมินทร์ 163"
- ไม่ใช่ชื่อย่าน/สถานี/ถนน
- ถ้าไม่เจอ คืน ""

locationText = "ที่ตั้ง/ย่าน/สถานี/ถนน" สั้นๆ เช่น "สุขุมวิท 24", "BTS อโศก", "พร้อมพงษ์", "CBD"
- ห้ามเป็นประโยคบรรยาย, ไม่เกิน 60 ตัวอักษร, ไม่มี emoji
- ถ้าไม่เจอ คืน ""`;

function buildBatchPrompt(posts) {
  const numbered = posts.map((p, i) => `### Post ${i + 1}\n${p.rawText}`).join("\n\n");
  return `Extract data from each of the ${posts.length} posts below.
Return a JSON object with key "items" -> array of one object per post (same order).
Each item schema:
{
  "listingType": "sale|rent|wanted|unknown",
  "propertyType": "condo|house|townhouse|land|commercial|unknown",
  "projectName": string,
  "priceText": string,
  "priceNumber": number|null,
  "priceUnit": "total|per_month|unknown",
  "bedrooms": number|null,
  "bathrooms": number|null,
  "sizeText": string,
  "sizeSqm": number|null,
  "locationText": string,
  "contactText": string,
  "isBroker": boolean,
  "isOwnerDirect": boolean
}

${numbered}

Return JSON only:`;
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
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let bodyText = "";
    try { bodyText = await res.text(); } catch (_) {}
    let hint = "";
    if (res.status === 401) hint = " — key ไม่ถูกหรือหมดอายุ ตรวจที่ platform.openai.com/api-keys";
    if (res.status === 429) hint = " — ใช้ quota หมดหรือยิงเร็วเกิน รอแล้วลองใหม่";
    if (res.status === 404) hint = ` — model "${model || GPT_DEFAULT_MODEL}" ไม่พบ ลองเปลี่ยน model`;
    throw new Error(`HTTP ${res.status}${hint} ${bodyText.slice(0, 300)}`);
  }
  const data = await res.json();
  const text =
    data &&
    data.choices &&
    data.choices[0] &&
    data.choices[0].message &&
    data.choices[0].message.content;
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
  if (parsed && Array.isArray(parsed.data)) return parsed.data;
  if (parsed && typeof parsed === "object") {
    for (const v of Object.values(parsed)) {
      if (Array.isArray(v)) return v;
    }
  }
  throw new Error("Expected JSON array or object with array field");
}

async function enhanceBatch(posts, { apiKey, model }) {
  if (!posts.length) return [];
  const prompt = buildBatchPrompt(posts);
  const raw = await callGpt({ apiKey, model, prompt });
  const parsed = parseJsonLoose(raw);
  const arr = extractItemsArray(parsed);
  if (arr.length !== posts.length) {
    console.warn(`OpenAI returned ${arr.length} items for ${posts.length} posts`);
  }
  return arr;
}

async function enhancePosts(posts, { apiKey, model, onProgress } = {}) {
  if (!apiKey) throw new Error("ไม่มี OpenAI API key");
  const results = new Map();
  const batches = [];
  for (let i = 0; i < posts.length; i += GPT_BATCH_SIZE) {
    batches.push(posts.slice(i, i + GPT_BATCH_SIZE));
  }
  let done = 0;
  for (const batch of batches) {
    try {
      const arr = await enhanceBatch(batch, { apiKey, model });
      batch.forEach((post, j) => {
        if (arr[j]) results.set(post.id, arr[j]);
      });
    } catch (e) {
      console.error("OpenAI batch failed:", e);
      throw e;
    }
    done += batch.length;
    if (onProgress) onProgress(done, posts.length);
  }
  return results;
}

window.GPT = { enhancePosts, GPT_DEFAULT_MODEL };
