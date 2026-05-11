# FB Real Estate Categorizer — Chrome Extension

ดึงโพสต์ Facebook group + จัดหมวดหมู่อัตโนมัติ
ใช้ session ของคุณเอง — ไม่ login แทน, ไม่ bypass อะไร

## ติดตั้ง (Load unpacked)

1. เปิด `chrome://extensions`
2. เปิด **Developer mode** (มุมขวาบน)
3. กด **Load unpacked** → เลือกโฟลเดอร์ `extension/`
4. ปักหมุด extension ไว้ที่ toolbar

## วิธีใช้

1. Login Facebook ตามปกติ → เปิดหน้า group ที่ต้องการ
2. คลิกไอคอน extension
3. เลือกโหมด:
   - **Extract visible** — เก็บเฉพาะโพสต์ที่อยู่บนหน้าจอตอนนี้ (manual)
   - **Start auto-collect** — extension จะ scroll + เก็บอัตโนมัติ
4. ตั้งค่า auto-collect:
   - **เก็บโพสต์ตั้งแต่วันที่** — เลือกวันที่ที่ต้องการ. โพสต์เก่ากว่านี้จะถูกข้าม และ scroll จะหยุดเมื่อเจอโพสต์เก่ากว่า
   - **Max scrolls** — จำนวนรอบสูงสุด (default 40)
   - **Delay (วิ)** — หน่วงเวลาระหว่างรอบ (default 3 วิ + jitter 0–50%)
5. ใช้ Filter / Export JSON / CSV ตามต้องการ

## เงื่อนไขหยุด auto-collect (อย่างใดอย่างหนึ่ง)

- ครบจำนวน Max scrolls
- เจอโพสต์เก่ากว่าวันที่ตั้งไว้
- ไม่มีโพสต์ใหม่ติดต่อกัน 3 รอบ (ถึงจุดสิ้นสุด feed แล้ว)
- ผู้ใช้กดปุ่ม **Stop**

## รูปแบบเวลาที่ parse ได้

- ภาษาไทย: `2 ชั่วโมงที่แล้ว`, `3 วันที่แล้ว`, `เมื่อวาน`, `5 พฤษภาคม`, `5 พ.ค. 2568` (ปี พ.ศ.)
- English: `2 hours ago`, `Yesterday`, `May 5`, `May 5, 2024`
- โพสต์ที่ parse ไม่ออกจะ "ไม่ถูกกรอง" (เผื่อไว้ — ดีกว่าทิ้งของจริงไป)

## ข้อจำกัด & ข้อควรรู้

- **Popup ต้องเปิดค้างไว้** ระหว่าง auto-collect (ปิดเมื่อไหร่ลูปจบ)
- Facebook เปลี่ยน DOM บ่อย — ถ้า extract ไม่ได้, selector อาจต้องปรับใน `content.js`
- การ scroll เร็วเกินไปอาจถูก FB จับว่าเป็น bot — ตั้ง delay ≥ 3 วิ ปลอดภัยกว่า
- ใช้ตามที่ FB อนุญาตให้คุณเห็นเท่านั้น

## OpenAI GPT (ทำให้สกัดข้อมูลแม่นขึ้น)

โพสต์ใน FB เขียน format ต่างกันมาก regex ล้วนๆ ไม่พอ ใช้ GPT ช่วยได้

**วิธีตั้งค่า:**

1. เปิด https://platform.openai.com/api-keys → Create new secret key
2. ใน popup → ขยาย "🤖 OpenAI GPT" → วาง key
3. (Optional) เปลี่ยน model ตามต้องการ default = `gpt-4o-mini`
4. เลือกโหมด:
   - ติ๊ก **Auto-enhance** = ส่งโพสต์ที่ regex confidence < 70% หรือไม่มีราคา/ที่ตั้ง ไปให้ AI หลัง extract
   - หรือกด **Enhance ทุกโพสต์ตอนนี้** ทำเอง

**API:** `https://api.openai.com/v1/chat/completions`
**Default model:** `gpt-4o-mini` (~$0.15/1M input tokens, ~$0.60/1M output tokens)
**ค่าใช้จ่ายโดยประมาณ:** 1000 โพสต์ ≈ $0.05-0.10
**Optimization:** ส่ง batch 5 posts/call + JSON mode

## โครงสร้างไฟล์

- `manifest.json` — Manifest V3
- `background.js` — service worker, relay messages
- `content.js` — รันบน facebook.com, ดึงโพสต์ + parse timestamp + scroll
- `categorizer.js` — regex-based extractor
- `gpt.js` — OpenAI Chat Completions client (batch, JSON mode)
- `popup.html` / `popup.css` / `popup.js` — UI
