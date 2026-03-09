/**
 * Roses of Leary — Backend Server
 * Run with: node server.js
 * Serves the Vite dev proxy target AND provides a REST API for persistent shared storage.
 *
 * API endpoints (all JSON):
 *   GET    /api/store/:key          → { value } or 404
 *   PUT    /api/store/:key          → { ok: true }   body: { value: "..." }
 *   DELETE /api/store/:key          → { ok: true }
 *   GET    /api/store?prefix=vote:  → { keys: [...] }
 */

import express from "express";
import cors    from "cors";
import fs      from "fs";
import path    from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, "data.json");
const PORT      = 3001;

// ── Persistence helpers ──────────────────────────────────────────────────────

function readStore() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch (_) {
    return {};
  }
}

function writeStore(store) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
}

// ── Server ───────────────────────────────────────────────────────────────────

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

// GET single key
app.get("/api/store/*key", (req, res) => {
  const store = readStore();
  const key   = req.params.key;
  if (store[key] === undefined) return res.status(404).json({ error: "not found" });
  res.json({ value: store[key] });
});

// PUT / upsert
app.put("/api/store/*key", (req, res) => {
  const store = readStore();
  const key   = req.params.key;
  store[key]  = req.body.value;
  writeStore(store);
  res.json({ ok: true });
});

// DELETE
app.delete("/api/store/*key", (req, res) => {
  const store = readStore();
  const key   = req.params.key;
  delete store[key];
  writeStore(store);
  res.json({ ok: true });
});

// LIST keys by prefix
app.get("/api/store", (req, res) => {
  const prefix = req.query.prefix || "";
  const store  = readStore();
  const keys   = Object.keys(store).filter(k => k.startsWith(prefix));
  res.json({ keys });
});

app.listen(PORT, () => {
  console.log(`✓ Roses of Leary API running on http://localhost:${PORT}`);
  console.log(`  Data stored in: ${DATA_FILE}`);
});
