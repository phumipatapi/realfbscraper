# FB Real Estate Collector — Desktop App

Local Electron app ที่จับคู่กับ Chrome extension:
- Extension scrape โพสต์ใน browser คุณเอง (ปลอดภัย)
- Desktop app เก็บ persistent + AI enhance + browse + export
- มี Setup wizard 5 ขั้นในแอป — ติดตั้ง extension ผ่าน app ได้ในคลิกเดียว

## ติดตั้ง / Run dev

```bash
cd desktop
npm install     # ครั้งแรก
npm start       # sync extension folder + เปิด app
```

หน้าต่าง app จะเปิดขึ้นมา + HTTP server listen ที่ `http://127.0.0.1:8787`

ครั้งแรกจะเข้าแท็บ **Setup** อัตโนมัติ — ทำตาม 5 ขั้นเพื่อติดตั้ง extension

## วิธีใช้

1. เปิดเครื่อง desktop app ค้างไว้
2. เปิด Chrome → ไปหน้า FB group → กด extension → Extract / Auto-collect
3. ใน popup ของ extension ติ๊ก **"ส่งไป Desktop App"** (default ติ๊กไว้แล้ว)
4. โพสต์จะถูกส่งมาที่ desktop app ทันที — เห็นในหน้าต่าง app
5. ในหน้า app: filter, search, AI enhance, export CSV/JSON

## Build แจกจ่าย

```bash
# Mac DMG (Intel + Apple Silicon)
npm run build:mac

# Windows installer (cross-compile from Mac/Linux works)
npm run build:win

# Both
npm run build:all
```

ผลลัพธ์อยู่ใน `dist/`

> Mac DMG ต้อง build บน Mac. Windows .exe build ได้ทุก platform.
> ไม่ได้เซ็น code → user เห็น "unidentified developer" warning ครั้งแรก
> (Mac: คลิกขวา → Open. Windows: SmartScreen → Run anyway)

## Settings & Data location

| OS | Path |
|---|---|
| macOS | `~/Library/Application Support/fb-real-estate-app/` |
| Windows | `%APPDATA%/fb-real-estate-app/` |
| Linux | `~/.config/fb-real-estate-app/` |

ภายในโฟลเดอร์มี:
- `data/posts.db` — SQLite database
- `settings.json` — OpenAI key + model

## โครงสร้าง

```
desktop/
├── package.json
├── src/
│   ├── main.js        # Electron main process
│   ├── preload.js     # IPC bridge
│   ├── server.js      # Express :8787 (รับ POST จาก extension)
│   ├── db.js          # better-sqlite3
│   └── ai.js          # OpenAI client
├── renderer/
│   ├── index.html
│   ├── styles.css
│   └── app.js
└── assets/
    └── icon.png       # placeholder — เปลี่ยนได้
```
