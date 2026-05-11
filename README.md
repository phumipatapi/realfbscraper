# FB Real Estate Collector

เครื่องมือเก็บโพสต์อสังหาฯ จาก Facebook groups แล้วจัดหมวดหมู่อัตโนมัติ — ทำงานบนเครื่องคุณเอง 100%

ประกอบด้วย 2 ส่วน:

| Part | What | Tech |
|---|---|---|
| **Chrome extension** | สแกน DOM ของ FB group ที่คุณเปิดดูอยู่ → ดึงโพสต์ออกมา | Manifest V3, vanilla JS |
| **Desktop app** | รับโพสต์จาก extension, เก็บใน SQLite, จัดหมวดหมู่, AI enhance, browse, export | Electron, better-sqlite3, OpenAI |

**ปลอดภัยจาก FB ban:** ไม่มีการ login แทน, ไม่มี server-side scrape — ใช้ session ของคุณเองใน browser

---

## ⚡ Quick Start

```bash
# 1) ติดตั้ง dependencies + รัน app ใน dev mode
cd desktop
npm install
npm start

# 2) ใน app เข้าแท็บ Setup → ทำตาม wizard 5 ขั้น (จะ export extension ให้ลง Chrome)
# 3) เปิด FB group ใน Chrome → กด extension → Extract

# Build DMG/EXE สำหรับแจกจ่าย:
npm run build:mac     # → dist/*.dmg (universal: Intel + Apple Silicon)
npm run build:win     # → dist/*.exe
```

---

## 🏗 Architecture

```
┌──────────────────────┐         ┌──────────────────────────────┐
│  Chrome Extension    │         │   Electron Desktop App       │
│  (extension/)        │         │   (desktop/)                 │
│                      │         │                              │
│  • DOM scraper       │  HTTP   │   • SQLite (better-sqlite3)  │
│  • Auto-scroll       │ POST →  │   • Express :8787            │
│  • Image extraction  │         │   • OpenAI GPT enhance       │
│  • Project name      │         │   • Filter / Export          │
│  • Sends to local    │         │   • Multi-select bulk ops    │
└──────────────────────┘         │   • Setup wizard             │
                                 │   • Favorite, AI tags        │
                                 └──────────────────────────────┘
                                       ↑
                                 user double-click app icon
```

---

## ✨ Features

### Extraction (Extension)
- Manual extract (visible posts only) หรือ auto-collect (scroll + extract เอง)
- ตั้งวันที่จุดเริ่ม — หยุดอัตโนมัติเมื่อเจอโพสต์เก่ากว่า
- Detect FB Thai/English timestamps (รวม "ชม.", "พ.ค.", พ.ศ. → ค.ศ.)
- เก็บ author + author profile URL + post permalink + image URLs ทั้งหมด
- กรอง avatar/emoji/profile pic ออกจากรูปโพสต์

### Storage & Browse (Desktop)
- SQLite local — ไม่มี cloud
- Filter: search, listing type, property type, category, group, date range, favorites only, AI-enhanced only
- Multi-select + bulk actions: AI Enhance / Favorite / Delete
- Group filter — รองรับเก็บจากหลาย FB group
- Export CSV / JSON

### AI Enhance (Optional, ถ้ามี OpenAI key)
- Hybrid: regex extracts ก่อน → ส่ง raw text ที่ confidence ต่ำให้ GPT ทำใหม่
- AI overwrites เป็น source of truth (ไม่มี garbage จาก regex ค้าง)
- Batch 5 posts/call ประหยัด token
- Default: `gpt-4o-mini` (~$0.0002/post, 1000 posts ≈ 7 บาท)
- "Re-enhance ALL" ใน Settings — สำหรับ migrate ข้อมูลเก่า

### Setup Wizard
- 5-step in-app guide ภาษาไทย — ติดตั้ง Chrome extension ผ่านปุ่มเดียว
- Bundled extension files ใน app bundle — กดส่งออกแล้ว Load Unpacked
- FAQ + Tips ลด FB ban risk

---

## 📁 Project Structure

```
.
├── extension/              # Chrome extension (Manifest V3)
│   ├── manifest.json
│   ├── content.js          # DOM scraper, timestamp parser, image extractor
│   ├── background.js       # Service worker, message relay
│   ├── popup.html/css/js   # Extension popup UI
│   ├── categorizer.js      # Regex-based field extraction
│   └── gpt.js              # OpenAI client (extension-side, optional)
│
├── desktop/                # Electron desktop app
│   ├── package.json
│   ├── src/
│   │   ├── main.js         # Electron main process + IPC
│   │   ├── preload.js      # Context bridge
│   │   ├── server.js       # Express server :8787 (receives from extension)
│   │   ├── db.js           # better-sqlite3 schema + queries
│   │   └── ai.js           # OpenAI batch enhance
│   ├── renderer/           # UI (vanilla HTML/CSS/JS)
│   │   ├── index.html      # Tabs: Posts / Setup / Settings
│   │   ├── styles.css
│   │   └── app.js
│   ├── scripts/
│   │   └── sync-extension.js   # Copy extension/ → resources/ before build
│   ├── assets/icon.png     # App icon (replace before production!)
│   └── installer-readme.txt
│
└── README.md (this file)
```

---

## 🔒 Privacy & Compliance

- **Local-only**: data ทุกชิ้นเก็บใน SQLite บนเครื่องคุณ ไม่มี cloud, telemetry, analytics
- **OpenAI key**: optional, เก็บใน Application Support folder บนเครื่อง — ไม่ส่งไปไหน
- **FB session**: ใช้ session ที่ login ใน browser ของคุณเอง — extension ไม่จับ password
- **Compliance**: ใช้กับโพสต์ที่คุณมีสิทธิ์เข้าถึงเท่านั้น เครื่องมือนี้ **ไม่ใช่** ตัว bypass login/access control ของ FB

---

## ⚠️ Distribution Notes

- DMG ไม่ได้เซ็น cert จาก Apple → ผู้ใช้ครั้งแรกต้อง **right-click → Open** (ดู `desktop/installer-readme.txt`)
- Universal binary: ใช้ได้ทั้ง Intel x64 และ Apple Silicon arm64
- Code signing สำหรับ production จริง: ต้องสมัคร [Apple Developer](https://developer.apple.com/) ($99/ปี)
- Replace `desktop/assets/icon.png` ก่อน build production (ตอนนี้เป็น placeholder)

---

## 📜 License

MIT
