const express = require("express");
const cors = require("cors");
const db = require("./db");

let server = null;
let onPostsReceived = () => {};

function start({ port = 8787, onPosts } = {}) {
  if (typeof onPosts === "function") onPostsReceived = onPosts;

  const app = express();
  app.use(cors({ origin: true, credentials: false }));
  app.use(express.json({ limit: "20mb" }));

  app.get("/health", (_req, res) => res.json({ ok: true, name: "fb-real-estate-app" }));

  app.post("/api/posts", (req, res) => {
    const posts = Array.isArray(req.body) ? req.body : (req.body && req.body.posts) || [];
    if (!Array.isArray(posts)) return res.status(400).json({ ok: false, error: "expected array" });
    try {
      const result = db.upsertPosts(posts);
      onPostsReceived(result);
      res.json({ ok: true, ...result, total: db.totalCount() });
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e && e.message ? e.message : e) });
    }
  });

  return new Promise((resolve, reject) => {
    server = app.listen(port, "127.0.0.1", (err) => {
      if (err) reject(err); else resolve({ port });
    });
    server.on("error", reject);
  });
}

function stop() {
  if (server) server.close();
  server = null;
}

module.exports = { start, stop };
