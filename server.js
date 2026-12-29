// Aplikasi Penjualan Perdana & Voucher Telkomsel — server mandiri untuk VPS/STB.
// Jalan di Node.js 22+ (node:sqlite) dan Bun (bun:sqlite, untuk AzzuraPanel).
// Express + SQLite bawaan runtime. Tanpa build step.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const tls = require('tls');
const express = require('express');
const XLSX = require('xlsx');

// Lapisan SQLite kecil agar kode yang sama jalan di Node dan Bun.
// API yang dipakai aplikasi: db.exec(sql) dan db.prepare(sql).get/all/run(...)
// dengan hasil run berupa { lastInsertRowid, changes }.
const IS_BUN = typeof Bun !== 'undefined';
function openDatabase(file) {
  if (IS_BUN) {
    const { Database } = require('bun:sqlite');
    const raw = new Database(file);
    return {
      exec: (sql) => raw.exec(sql),
      prepare: (sql) => {
        const stmt = raw.query(sql);
        return {
          // bun:sqlite mengembalikan null bila tidak ada baris; samakan
          // dengan node:sqlite yang mengembalikan undefined.
          get: (...params) => stmt.get(...params) ?? undefined,
          all: (...params) => stmt.all(...params),
          run: (...params) => stmt.run(...params),
        };
      },
    };
  }
  const { DatabaseSync } = require('node:sqlite');
  return new DatabaseSync(file);
}

// ---------- Konfigurasi (.env sederhana) ----------
const ROOT = __dirname;
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch (_) { /* .env tidak wajib ada */ }
const PORT = parseInt(process.env.PORT || '3000', 10);
const SESSION_SECRET = process.env.SESSION_SECRET || 'rahasia-default-ganti-di-env';
const TZ = 'Asia/Makassar';

// ---------- Database ----------
fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
const db = openDatabase(path.join(ROOT, 'data', 'aplikasi.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS sf_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, regency TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
  pass_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('superadmin','admin','gudang','kasir','sf')),
  sf_member_id INTEGER REFERENCES sf_members(id), regency TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS login_otps (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  code_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  resend_count INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL, last_sent_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'perdana',
  brand TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL DEFAULT 0, cost INTEGER NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0, min_stock INTEGER NOT NULL DEFAULT 5,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_name ON products (lower(name));
CREATE TABLE IF NOT EXISTS product_prices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0, cost INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX IF NOT EXISTS idx_prices_name ON product_prices (lower(name));
CREATE TABLE IF NOT EXISTS outlets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
  regency TEXT NOT NULL DEFAULT '', sf_member_id INTEGER REFERENCES sf_members(id),
  sf_name TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  no_rs TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT, visit_group TEXT NOT NULL,
  sf_member_id INTEGER REFERENCES sf_members(id), outlet_id INTEGER REFERENCES outlets(id),
  outlet_name TEXT NOT NULL DEFAULT '', regency TEXT NOT NULL DEFAULT '',
  product_id INTEGER REFERENCES products(id), product_name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL DEFAULT 0,
  unit_price INTEGER NOT NULL DEFAULT 0, unit_cost INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'Tunai', note TEXT NOT NULL DEFAULT '',
  sold_by INTEGER, sale_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS serials (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
  sn TEXT NOT NULL UNIQUE, msisdn TEXT NOT NULL DEFAULT '',
  sf_member_id INTEGER REFERENCES sf_members(id),
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','sold','out')),
  sale_id INTEGER REFERENCES sales(id), created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
  type TEXT NOT NULL, qty INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
  user_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`);


// Migrasi: database lama belum mengenal role 'superadmin' (dan yang lebih
// lama lagi belum mengenal 'gudang'). SQLite tidak bisa mengubah CHECK,
// jadi tabel users dibangun ulang sekali, lalu akun admin utama lama
// (admin tertua) otomatis menjadi Super Admin.
{
  const schema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (schema && !schema.sql.includes("'superadmin'")) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN;
      CREATE TABLE users_baru (
        id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
        pass_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('superadmin','admin','gudang','kasir','sf')),
        sf_member_id INTEGER REFERENCES sf_members(id), regency TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1, failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO users_baru(id,username,name,pass_hash,salt,role,sf_member_id,regency,active,failed_attempts,locked_until,created_at)
        SELECT id,username,name,pass_hash,salt,role,sf_member_id,regency,active,failed_attempts,locked_until,created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_baru RENAME TO users;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }
  // Pastikan selalu ada Super Admin: bila belum ada, admin tertua dinaikkan.
  const hasSuper = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'superadmin'").get().c;
  if (!hasSuper) {
    db.prepare(`UPDATE users SET role = 'superadmin'
      WHERE id = (SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1)`).run();
  }
}

// Migrasi: snapshot harga modal per transaksi. Penjualan lama diisi harga
// modal produk saat ini (perkiraan terbaik); penjualan baru selalu snapshot.
{
  const cols = db.prepare('PRAGMA table_info(sales)').all().map((c) => c.name);
  if (!cols.includes('unit_cost')) {
    db.exec('ALTER TABLE sales ADD COLUMN unit_cost INTEGER NOT NULL DEFAULT 0');
    db.exec(`UPDATE sales SET unit_cost = COALESCE(
      (SELECT cost FROM products WHERE products.id = sales.product_id), 0)`);
  }
}

// Migrasi: kabupaten pada mutasi stok, agar tracking stok masuk/keluar
// Admin Gudang hanya menampilkan mutasi kabupaten tugasnya.
{
  const cols = db.prepare('PRAGMA table_info(stock_moves)').all().map((c) => c.name);
  if (!cols.includes('regency')) {
    db.exec("ALTER TABLE stock_moves ADD COLUMN regency TEXT NOT NULL DEFAULT ''");
  }
}

// Migrasi: kolom NO RS pada database outlet. Hanya muncul pada laporan
// penjualan unduhan CSV Kasir/Laporan, tidak tampil di layar/print.
{
  const cols = db.prepare('PRAGMA table_info(outlets)').all().map((c) => c.name);
  if (!cols.includes('no_rs')) {
    db.exec("ALTER TABLE outlets ADD COLUMN no_rs TEXT NOT NULL DEFAULT ''");
  }
}

// Migrasi: email per user untuk OTP login Super Admin/Admin.
{
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('email')) {
    db.exec("ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS login_otps (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    code_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    resend_count INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL, last_sent_at INTEGER NOT NULL, created_at INTEGER NOT NULL)`);
}

// ---------- Helper ----------
const app = express();
app.use(express.json({ limit: '30mb' }));
// Manifest PWA dilayani dinamis agar nama aplikasi mengikuti pengaturan
// Super Admin (Pengguna → Nama Aplikasi PWA).
app.get('/manifest.webmanifest', (req, res) => {
  const pwa = pwaNameSettings();
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.json({
    background_color: '#0b0b10',
    description: 'Aplikasi penjualan perdana & voucher Telkomsel untuk tim SF, kasir, dan Admin Gudang.',
    display: 'standalone',
    icons: [
      { purpose: 'any maskable', sizes: '192x192', src: '/icon-192.png', type: 'image/png' },
      { purpose: 'any maskable', sizes: '512x512', src: '/icon-512.png', type: 'image/png' },
    ],
    lang: 'id', name: pwa.name, orientation: 'portrait', scope: '/',
    short_name: pwa.shortName, start_url: '/', theme_color: '#e4002b',
  });
});
app.use(express.static(path.join(ROOT, 'public'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('manifest.webmanifest')) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    }
    if (filePath.endsWith('sw.js')) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Service-Worker-Allowed', '/');
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

const nowMs = () => Date.now();
function todayWita() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 120000, 32, 'sha256').toString('hex');
}
function newToken() { return crypto.randomBytes(32).toString('hex'); }
function tokenHash(token) { return crypto.createHmac('sha256', SESSION_SECRET).update(token).digest('hex'); }
function err(res, status, message) { return res.status(status).json({ ok: false, error: message }); }
const clean = (v) => String(v ?? '').trim();
const toInt = (v) => { const n = parseInt(String(v ?? '').replace(/[^\d-]/g, ''), 10); return Number.isFinite(n) ? n : 0; };

// ---------- Backup database harian ----------
// Sekali sehari (kalender WITA) aplikasi membuat salinan konsisten database
// ke data/backup/aplikasi-YYYY-MM-DD.db memakai VACUUM INTO SQLite, jadi
// aman walau aplikasi sedang jalan. Backup lama di luar masa simpan
// (default 14 hari, BACKUP_RETENTION_DAYS) dihapus otomatis.
const BACKUP_DIR = path.join(ROOT, 'data', 'backup');
const backupEnabled = () => !/^(1|true|yes)$/i.test(clean(process.env.BACKUP_DISABLED));
const backupRetentionDays = () => {
  const n = parseInt(process.env.BACKUP_RETENTION_DAYS || '14', 10);
  return Number.isFinite(n) && n > 0 ? n : 14;
};
const BACKUP_NAME_RE = /^aplikasi-(\d{4}-\d{2}-\d{2})\.db$/;
function listBackups() {
  let names = [];
  try { names = fs.readdirSync(BACKUP_DIR); } catch (_) { return []; }
  return names
    .map((name) => {
      const m = name.match(BACKUP_NAME_RE);
      if (!m) return null;
      try {
        const st = fs.statSync(path.join(BACKUP_DIR, name));
        return { name, date: m[1], size: st.size, modifiedAt: st.mtime.toISOString() };
      } catch (_) { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => b.date.localeCompare(a.date));
}
function rotateBackups() {
  const keepDays = backupRetentionDays();
  const cutoff = new Date(todayWita() + 'T00:00:00Z');
  cutoff.setUTCDate(cutoff.getUTCDate() - (keepDays - 1));
  const cutoffText = cutoff.toISOString().slice(0, 10);
  let removed = 0;
  for (const b of listBackups()) {
    if (b.date < cutoffText) {
      try { fs.unlinkSync(path.join(BACKUP_DIR, b.name)); removed++; } catch (_) {}
    }
  }
  return removed;
}
function createBackup({ force = false } = {}) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const date = todayWita();
  const name = `aplikasi-${date}.db`;
  const target = path.join(BACKUP_DIR, name);
  if (!force && fs.existsSync(target)) {
    rotateBackups();
    return { created: false, name, date, backups: listBackups() };
  }
  // Tulis ke file sementara dulu, lalu rename: file backup harian tidak
  // pernah tampil setengah jadi, dan backup hari ini bisa diperbarui manual.
  const tmp = path.join(BACKUP_DIR, `.tmp-${process.pid}-${Date.now()}.db`);
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    fs.renameSync(tmp, target);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw e;
  }
  const removed = rotateBackups();
  const info = listBackups().find((b) => b.name === name);
  return { created: true, name, date, size: info ? info.size : 0, removed, backups: listBackups() };
}
function runDailyBackup() {
  if (!backupEnabled()) return;
  try {
    const r = createBackup();
    if (r.created) console.log(`Backup harian dibuat: data/backup/${r.name}`);
  } catch (e) {
    console.error('Backup harian gagal:', e.message);
  }
}

// Sesi dari header Authorization: Bearer <token> atau cookie sesi.
function currentUser(req) {
  let token = '';
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) token = auth.slice(7);
  if (!token && req.headers.cookie) {
    const m = req.headers.cookie.match(/(?:^|;\s*)sesi=([^;]+)/);
    if (m) token = decodeURIComponent(m[1]);
  }
  if (!token) return null;
  const row = db.prepare(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1'
  ).get(tokenHash(token), nowMs());
  return row || null;
}
function requireRole(...roles) {
  return (req, res, next) => {
    const user = currentUser(req);
    if (!user) return err(res, 401, 'Silakan masuk lagi.');
    // Super Admin di atas Admin: lolos semua syarat 'admin' operasional.
    const allowed = roles.includes(user.role) || (user.role === 'superadmin' && roles.includes('admin'));
    if (roles.length && !allowed) return err(res, 403, 'Akun Anda tidak punya akses ke menu ini.');
    req.user = user;
    next();
  };
}
const isAdminRole = (u) => !!u && (u.role === 'admin' || u.role === 'superadmin');
function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role, sfMemberId: u.sf_member_id, regency: u.regency, email: u.email || '', active: !!u.active };
}
// Kabupaten dibandingkan tanpa spasi/kapital: "Karang Asem" = "Karangasem".
const regKey = (v) => clean(v).toLowerCase().replace(/[^a-z0-9]/g, '');
// Kabupaten yang berlaku untuk gudang: server memaksa kabupaten tugasnya;
// admin boleh memilih (?regency= / body.regency) untuk melihat seperti gudang.
function gudangRegency(req) {
  if (req.user.role === 'gudang') return req.user.regency || '';
  return clean(req.query.regency || (req.body && req.body.regency) || '');
}
function requireGudangRegency(req, res) {
  if (req.user.role === 'gudang' && !clean(req.user.regency)) {
    err(res, 403, 'Kabupaten tugas Admin Gudang belum diatur admin. Hubungi admin utama.');
    return false;
  }
  return true;
}
const sfInRegency = (member, regency) => !!member && regKey(member.regency) === regKey(regency);
// Tanggal WITA (YYYY-MM-DD) dari timestamp UTC "YYYY-MM-DD HH:MM:SS" database.
function witaDateOf(utcText) {
  const d = new Date(String(utcText || '').replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
// Tracking stok masuk & keluar: mutasi manual/upload/retur dari stock_moves
// digabung penjualan dari sales (jenis "penjualan", qty negatif), lengkap
// tanggal+jam (created_at UTC; frontend menampilkan WITA). Filter tanggal
// memakai kalender WITA. regency terisi = hanya mutasi/penjualan kabupaten
// itu (Admin Gudang); kosong = semua (admin utama).
const MOVE_TYPES = ['masuk', 'keluar', 'opname', 'penjualan', 'retur'];
function stockTracking({ productId = null, regency = '', from = '', to = '', type = '', limit = 200 } = {}) {
  const rows = [];
  if (type !== 'penjualan') {
    const moves = db.prepare(
      `SELECT sm.id, sm.product_id, p.name product_name, sm.type, sm.qty, sm.note,
              sm.regency, sm.created_at
       FROM stock_moves sm JOIN products p ON p.id = sm.product_id
       WHERE (? IS NULL OR sm.product_id = ?) AND (? = '' OR sm.type = ?)
       ORDER BY sm.id DESC`
    ).all(productId, productId, type, type);
    for (const m of moves) {
      if (regency && regKey(m.regency) !== regKey(regency)) continue;
      rows.push(m);
    }
  }
  if (!type || type === 'penjualan') {
    const sales = db.prepare(
      `SELECT s.id, s.product_id, s.product_name, 'penjualan' type, -s.qty qty,
              s.outlet_name note, m.name sf_name, m.regency sf_regency, s.created_at
       FROM sales s LEFT JOIN sf_members m ON m.id = s.sf_member_id
       WHERE (? IS NULL OR s.product_id = ?)
       ORDER BY s.id DESC`
    ).all(productId, productId);
    for (const s of sales) {
      if (regency && regKey(s.sf_regency) !== regKey(regency)) continue;
      rows.push({ ...s, regency: s.sf_regency || '', note: [s.sf_name, s.note].filter(Boolean).join(' · ') });
    }
  }
  return rows
    .filter((r) => {
      const d = witaDateOf(r.created_at);
      return (!from || d >= from) && (!to || d <= to);
    })
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id)
    .slice(0, limit);
}
// Pilihan kabupaten tugas kasir/Admin Gudang: empat kabupaten dasar ditambah
// kabupaten lain dari database outlet/anggota SF. Satu ejaan per kabupaten
// (dibandingkan via regKey, ejaan dasar diutamakan).
const BASE_REGENCIES = ['Gianyar', 'Karangasem', 'Bangli', 'Klungkung'];
function regencyOptions() {
  const seen = new Map();
  for (const r of BASE_REGENCIES) seen.set(regKey(r), r);
  const extra = [
    ...db.prepare("SELECT DISTINCT regency FROM outlets WHERE regency <> ''").all(),
    ...db.prepare("SELECT DISTINCT regency FROM sf_members WHERE regency <> ''").all(),
  ].map((r) => clean(r.regency)).filter(Boolean).sort((a, b) => a.localeCompare(b));
  for (const r of extra) if (!seen.has(regKey(r))) seen.set(regKey(r), r);
  return [...seen.values()];
}
function startSession(res, userId) {
  const token = newToken();
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
    .run(tokenHash(token), userId, nowMs() + 30 * 24 * 3600 * 1000);
  res.setHeader('Set-Cookie', `sesi=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${30 * 24 * 3600}; SameSite=Lax`);
  return token;
}

// Cocokkan nama SF: ejaan persis diutamakan; beda kapitalisasi hanya bila tidak ambigu.
function matchSfMember(name) {
  const n = clean(name);
  if (!n) return { member: null, ambiguous: false };
  const exact = db.prepare('SELECT * FROM sf_members WHERE name = ?').all(n);
  if (exact.length === 1) return { member: exact[0], ambiguous: false };
  if (exact.length > 1) return { member: null, ambiguous: true };
  const ci = db.prepare('SELECT * FROM sf_members WHERE lower(name) = lower(?)').all(n);
  if (ci.length === 1) return { member: ci[0], ambiguous: false };
  if (ci.length > 1) return { member: null, ambiguous: true };
  return { member: null, ambiguous: false };
}
function priceForProductName(name) {
  return db.prepare('SELECT * FROM product_prices WHERE lower(name) = lower(?)').get(clean(name)) || null;
}
function findOrCreateProduct(name, hasMsisdn) {
  let p = db.prepare('SELECT * FROM products WHERE lower(name) = lower(?)').get(clean(name));
  let created = false;
  if (!p) {
    const price = priceForProductName(name);
    const lower = clean(name).toLowerCase();
    const brand = lower.includes('byu') ? 'BYU' : lower.includes('simpati') ? 'Simpati' : 'Telkomsel';
    const category = hasMsisdn ? 'perdana' : 'voucher';
    const info = db.prepare('INSERT INTO products(name,category,brand,price,cost) VALUES(?,?,?,?,?)')
      .run(clean(name), category, brand, price ? price.price : 0, price ? price.cost : 0);
    p = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(info.lastInsertRowid));
    created = true;
  }
  return { product: p, created };
}
// Terapkan harga database harga ke produk bernama sama.
function applyPriceBook(product) {
  const price = priceForProductName(product.name);
  if (!price) return product;
  db.prepare('UPDATE products SET price = ?, cost = ? WHERE id = ?')
    .run(price.price, price.cost, product.id);
  return db.prepare('SELECT * FROM products WHERE id = ?').get(product.id);
}

// ---------- Baca file Excel/CSV (dikirim frontend sebagai base64) ----------
function readRows(body) {
  if (!body || !body.dataBase64) throw new Error('File tidak terkirim.');
  const buf = Buffer.from(body.dataBase64, 'base64');
  const wb = XLSX.read(buf, { type: 'buffer', raw: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error('File kosong.');
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });
  return rows.map((r) => r.map((c) => clean(c))).filter((r) => r.some((c) => c !== ''));
}
// Petakan kolom berdasarkan header; tanpa header pakai urutan baku.
function mapColumns(rows, spec) {
  if (!rows.length) return { records: [], headerFound: false };
  const header = rows[0].map((h) => h.toLowerCase());
  const idx = {};
  let found = 0;
  for (const [key, aliases] of Object.entries(spec)) {
    idx[key] = header.findIndex((h) => aliases.includes(h));
    if (idx[key] >= 0) found++;
  }
  let dataRows = rows;
  if (found >= 2) dataRows = rows.slice(1);
  else Object.keys(spec).forEach((key, i) => { idx[key] = i; });
  const records = dataRows.map((r) => {
    const rec = {};
    for (const key of Object.keys(spec)) rec[key] = idx[key] >= 0 ? clean(r[idx[key]]) : '';
    return rec;
  });
  return { records, headerFound: found >= 2 };
}
function normalizeMsisdn(v) {
  let d = clean(v).replace(/[^\d+]/g, '');
  if (d.startsWith('+62')) d = '0' + d.slice(3);
  else if (d.startsWith('62') && d.length > 10) d = '0' + d.slice(2);
  else if (/^8\d{8,}$/.test(d)) d = '0' + d;
  return d;
}
const validSn = (sn) => /^\d{8,25}$/.test(sn);
const validMsisdn = (m) => /^0\d{9,14}$/.test(m);

// ---------- Captcha Cloudflare Turnstile (form login) ----------
// Key diatur admin di menu Pengguna (tersimpan di app_settings) atau lewat
// .env TURNSTILE_SITE_KEY/TURNSTILE_SECRET_KEY (env didahulukan). Selama
// key belum lengkap captcha nonaktif dan login jalan seperti biasa.
// Jalan pulih bila key salah/terkunci: isi TURNSTILE_DISABLED=1 di .env
// lalu restart aplikasi, login, perbaiki/nonaktifkan key, hapus baris itu.
const turnstileDisabledByEnv = () => /^(1|true|yes)$/i.test(clean(process.env.TURNSTILE_DISABLED));
function getSetting(key) {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row ? row.value : '';
}
function setSetting(key, value) {
  db.prepare('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value);
}
function turnstileConfig() {
  const envSite = clean(process.env.TURNSTILE_SITE_KEY), envSecret = clean(process.env.TURNSTILE_SECRET_KEY);
  const siteKey = envSite || getSetting('turnstile_site_key');
  const secretKey = envSecret || getSetting('turnstile_secret_key');
  return {
    siteKey, secretKey,
    source: envSite || envSecret ? 'env' : 'database',
    disabledByEnv: turnstileDisabledByEnv(),
    enabled: !turnstileDisabledByEnv() && !!siteKey && !!secretKey,
  };
}
async function turnstileSiteverify(secretKey, token, remoteIp) {
  const body = new URLSearchParams({ secret: secretKey, response: token || '' });
  if (remoteIp) body.set('remoteip', remoteIp);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body, signal: AbortSignal.timeout(8000),
  });
  return res.json();
}


// ---------- OTP email login Admin ----------
// OTP hanya untuk Super Admin dan Admin, setelah password benar.
// SF/Kasir/Admin Gudang cukup password. Selama pengirim email belum
// lengkap/aktif, atau admin belum punya email, login password saja
// (supaya tidak ada yang terkunci sebelum pengaturan selesai).
// Kode 6 digit berlaku 5 menit, sekali pakai, tersimpan ter-hash,
// maksimal 5x percobaan dan kirim ulang dibatasi jeda 60 detik / 3x.
// Jalan pulih pemilik bila email bermasalah: isi OTP_DISABLED=1 di .env
// lalu restart aplikasi, login tanpa OTP, perbaiki pengaturan di menu
// Pengguna → OTP Email Login Admin, hapus baris itu dan restart lagi.
const otpDisabledByEnv = () => /^(1|true|yes)$/i.test(clean(process.env.OTP_DISABLED));
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(v));
const OTP_TTL_MS = 5 * 60000;
const OTP_RESEND_COOLDOWN_MS = 60000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_RESENDS = 3;
function otpEmailConfig() {
  let saved = {};
  try { saved = JSON.parse(getSetting('otp_email') || '{}') || {}; } catch (_) { saved = {}; }
  const cfg = {
    enabled: saved.enabled === true,
    provider: ['resend', 'brevo', 'smtp'].includes(saved.provider) ? saved.provider : 'resend',
    fromName: clean(saved.fromName) || 'Aplikasi Perdana Telkomsel',
    fromEmail: clean(saved.fromEmail),
    apiKey: clean(saved.apiKey),
    smtpHost: clean(saved.smtpHost),
    smtpPort: parseInt(saved.smtpPort, 10) || 587,
    smtpSecure: saved.smtpSecure === true,
    smtpUser: clean(saved.smtpUser),
    smtpPass: String(saved.smtpPass || ''),
  };
  const missing = [];
  if (!validEmail(cfg.fromEmail)) missing.push('email pengirim');
  if (cfg.provider === 'smtp') {
    if (!cfg.smtpHost) missing.push('host SMTP');
    if (!cfg.smtpPort) missing.push('port SMTP');
  } else if (!cfg.apiKey) {
    missing.push(cfg.provider === 'brevo' ? 'kunci API Brevo' : 'kunci API Resend');
  }
  cfg.missing = missing;
  cfg.complete = missing.length === 0;
  cfg.active = cfg.enabled && cfg.complete && !otpDisabledByEnv();
  cfg.disabledByEnv = otpDisabledByEnv();
  return cfg;
}
function otpConfigFromBody(body) {
  const current = otpEmailConfig();
  const b = body || {};
  const next = {
    enabled: b.enabled === true,
    provider: ['resend', 'brevo', 'smtp'].includes(clean(b.provider)) ? clean(b.provider) : current.provider,
    fromName: clean(b.fromName).slice(0, 80) || 'Aplikasi Perdana Telkomsel',
    fromEmail: clean(b.fromEmail).slice(0, 160),
    // Rahasia kosong = pakai yang tersimpan; tidak pernah dikirim balik.
    apiKey: clean(b.apiKey) || current.apiKey,
    smtpHost: clean(b.smtpHost).slice(0, 160),
    smtpPort: parseInt(b.smtpPort, 10) || 587,
    smtpSecure: b.smtpSecure === true,
    smtpUser: clean(b.smtpUser).slice(0, 160),
    smtpPass: String(b.smtpPass || '') || current.smtpPass,
  };
  if (b.clearSecrets) { next.apiKey = ''; next.smtpPass = ''; }
  return next;
}
function otpConfigMissing(cfg) {
  const missing = [];
  if (!validEmail(cfg.fromEmail)) missing.push('email pengirim');
  if (cfg.provider === 'smtp') {
    if (!cfg.smtpHost) missing.push('host SMTP');
    if (!cfg.smtpPort || cfg.smtpPort < 1 || cfg.smtpPort > 65535) missing.push('port SMTP');
  } else if (!cfg.apiKey) {
    missing.push(cfg.provider === 'brevo' ? 'kunci API Brevo' : 'kunci API Resend');
  }
  return missing;
}
function maskEmail(email) {
  const [name, domain] = clean(email).split('@');
  if (!domain) return '';
  const shown = name.length <= 2 ? name[0] + '***' : name.slice(0, 2) + '***';
  return shown + '@' + domain;
}
function adminsWithoutEmail() {
  return db.prepare(
    "SELECT username, name, role, email FROM users WHERE active = 1 AND role IN ('superadmin','admin') ORDER BY role, username"
  ).all().filter((u) => !validEmail(u.email))
    .map((u) => ({ username: u.username, name: u.name, role: u.role }));
}
async function sendEmailViaApi(cfg, to, subject, text) {
  let res;
  if (cfg.provider === 'resend') {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + cfg.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${cfg.fromName} <${cfg.fromEmail}>`, to: [to], subject, text,
      }),
      signal: AbortSignal.timeout(15000),
    });
  } else {
    res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': cfg.apiKey, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: cfg.fromEmail, name: cfg.fromName },
        to: [{ email: to }], subject, textContent: text,
      }),
      signal: AbortSignal.timeout(15000),
    });
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    throw new Error(`Layanan email menolak kiriman (HTTP ${res.status})${detail ? ': ' + detail : ''}`);
  }
}
// Klien SMTP minimal (tanpa dependensi tambahan): koneksi polos,
// STARTTLS (port 587), atau TLS langsung (port 465), AUTH LOGIN bila
// username/password diisi. Cukup untuk Gmail (kata sandi aplikasi) dan
// penyedia SMTP umum.
function sendEmailViaSmtp(cfg, to, subject, text) {
  return new Promise((resolve, reject) => {
    const timeoutMs = 20000;
    let socket = null;
    let buffer = '';
    let settled = false;
    const queue = [];
    let waiter = null;
    const fail = (e) => {
      if (settled) return;
      settled = true;
      try { if (socket) socket.destroy(); } catch (_) {}
      reject(e instanceof Error ? e : new Error(String(e)));
    };
    const feed = (chunk) => {
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        // Baris lanjutan multi-line SMTP: "250-..." diakhiri "250 ...".
        if (/^\d{3}-/.test(line)) continue;
        const m = line.match(/^(\d{3})[ ]?(.*)$/);
        if (!m) continue;
        const reply = { code: parseInt(m[1], 10), text: line };
        if (waiter) { const w = waiter; waiter = null; w(reply); }
        else queue.push(reply);
      }
    };
    const readReply = () => new Promise((res2, rej2) => {
      if (queue.length) return res2(queue.shift());
      const timer = setTimeout(() => rej2(new Error('SMTP tidak membalas (timeout).')), timeoutMs);
      waiter = (reply) => { clearTimeout(timer); res2(reply); };
    });
    const expect = async (codes, label) => {
      const reply = await readReply();
      if (!codes.includes(reply.code)) {
        throw new Error(`SMTP menolak ${label}: ${reply.text.slice(0, 200)}`);
      }
      return reply;
    };
    const send = (line) => socket.write(line + '\r\n');
    const attach = (sock) => {
      socket = sock;
      sock.setTimeout(timeoutMs, () => fail(new Error('Koneksi SMTP timeout.')));
      sock.on('data', feed);
      sock.on('error', fail);
    };
    const run = async () => {
      const host = cfg.smtpHost;
      const port = cfg.smtpPort;
      const ehloName = 'aplikasi-perdana.local';
      if (cfg.smtpSecure || port === 465) {
        attach(tls.connect({ host, port, servername: host }));
        await new Promise((res2, rej2) => {
          socket.once('secureConnect', res2);
          socket.once('error', rej2);
        });
      } else {
        attach(net.connect({ host, port }));
        await new Promise((res2, rej2) => {
          socket.once('connect', res2);
          socket.once('error', rej2);
        });
      }
      await expect([220], 'sambungan awal');
      send('EHLO ' + ehloName);
      await expect([250], 'EHLO');
      if (!cfg.smtpSecure && port !== 465 && cfg.smtpStartTls !== false && port === 587) {
        send('STARTTLS');
        await expect([220], 'STARTTLS');
        const plain = socket;
        plain.removeAllListeners('data');
        plain.removeAllListeners('error');
        buffer = '';
        queue.length = 0;
        const secure = tls.connect({ socket: plain, servername: host });
        attach(secure);
        await new Promise((res2, rej2) => {
          secure.once('secureConnect', res2);
          secure.once('error', rej2);
        });
        send('EHLO ' + ehloName);
        await expect([250], 'EHLO setelah STARTTLS');
      }
      if (cfg.smtpUser) {
        send('AUTH LOGIN');
        await expect([334], 'AUTH LOGIN');
        send(Buffer.from(cfg.smtpUser, 'utf8').toString('base64'));
        await expect([334], 'username SMTP');
        send(Buffer.from(cfg.smtpPass || '', 'utf8').toString('base64'));
        await expect([235], 'password SMTP');
      }
      send(`MAIL FROM:<${cfg.fromEmail}>`);
      await expect([250], 'MAIL FROM');
      send(`RCPT TO:<${to}>`);
      await expect([250, 251], 'RCPT TO');
      send('DATA');
      await expect([354], 'DATA');
      const headers = [
        `From: ${cfg.fromName} <${cfg.fromEmail}>`,
        `To: <${to}>`,
        `Subject: ${subject}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        '',
      ].join('\r\n');
      const bodyText = String(text).replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
      socket.write(headers + '\r\n' + bodyText + '\r\n.\r\n');
      await expect([250], 'isi email');
      try { send('QUIT'); } catch (_) {}
      settled = true;
      try { socket.end(); } catch (_) {}
      resolve();
    };
    run().catch(fail);
  });
}
async function sendOtpEmail(cfg, to, subject, text) {
  if (cfg.provider === 'smtp') return sendEmailViaSmtp(cfg, to, subject, text);
  return sendEmailViaApi(cfg, to, subject, text);
}
function otpCodeHash(challengeId, userId, code) {
  return crypto.createHmac('sha256', SESSION_SECRET)
    .update(`otp:${challengeId}:${userId}:${code}`).digest('hex');
}
function otpRequiredFor(user, cfg) {
  return cfg.active && (user.role === 'superadmin' || user.role === 'admin') && validEmail(user.email);
}
async function issueOtpChallenge(user, cfg) {
  const now = nowMs();
  db.prepare('DELETE FROM login_otps WHERE expires_at <= ?').run(now);
  const existing = db.prepare(
    'SELECT * FROM login_otps WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1'
  ).get(user.id, now);
  // Login ulang dalam jeda kirim: pakai tantangan yang sama, jangan
  // membanjiri email dengan kode baru.
  if (existing && now - existing.last_sent_at < OTP_RESEND_COOLDOWN_MS) {
    return {
      challengeId: existing.id, emailMasked: maskEmail(user.email),
      expiresInSeconds: Math.max(1, Math.ceil((existing.expires_at - now) / 1000)),
      resendAfterSeconds: Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.last_sent_at)) / 1000),
      alreadySent: true,
    };
  }
  db.prepare('DELETE FROM login_otps WHERE user_id = ?').run(user.id);
  const challengeId = crypto.randomBytes(24).toString('hex');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  db.prepare('INSERT INTO login_otps(id,user_id,code_hash,attempts,resend_count,expires_at,last_sent_at,created_at) VALUES(?,?,?,0,0,?,?,?)')
    .run(challengeId, user.id, otpCodeHash(challengeId, user.id, code), now + OTP_TTL_MS, now, now);
  try {
    await sendOtpEmail(cfg, clean(user.email),
      'Kode OTP login Aplikasi Perdana Telkomsel',
      `Kode OTP login Anda: ${code}\n\nKode berlaku 5 menit dan hanya bisa dipakai sekali. ` +
      'Jangan berikan kode ini kepada siapa pun. Bila Anda tidak sedang login, abaikan email ini dan ganti password Anda.');
  } catch (e) {
    db.prepare('DELETE FROM login_otps WHERE id = ?').run(challengeId);
    throw e;
  }
  return {
    challengeId, emailMasked: maskEmail(user.email),
    expiresInSeconds: OTP_TTL_MS / 1000, resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    alreadySent: false,
  };
}

// ---------- Kop & format cetakan (print penjualan SF) ----------
// Kop bawaan PT Cahaya Gemilang Cellular; admin utama bisa mengubah nama
// perusahaan, alamat, telepon, teks kop tambahan, dan catatan kaki di menu
// Pengguna → Kop & Format Cetakan. Tersimpan sebagai JSON di app_settings
// dan berlaku pada cetakan berikutnya untuk semua role.
const DEFAULT_PRINT_SETTINGS = {
  companyName: 'PT Cahaya Gemilang Cellular',
  address: '',
  phone: '',
  headerNote: '',
  footerNote: '',
};
function printSettings() {
  let saved = {};
  try { saved = JSON.parse(getSetting('print_settings') || '{}') || {}; } catch (_) { saved = {}; }
  const out = { ...DEFAULT_PRINT_SETTINGS };
  for (const key of Object.keys(DEFAULT_PRINT_SETTINGS)) {
    if (typeof saved[key] === 'string') out[key] = saved[key];
  }
  if (!clean(out.companyName)) out.companyName = DEFAULT_PRINT_SETTINGS.companyName;
  return out;
}

// ---------- Nama aplikasi PWA ----------
// Judul PWA bisa diganti Super Admin di Pengguna → Nama Aplikasi PWA:
// nama panjang (manifest name + judul tab) dan nama pendek ikon
// (short_name + kartu pasang). HP yang sudah memasang perlu pasang ulang
// agar nama ikonnya berubah.
const DEFAULT_PWA_NAME = {
  name: 'Aplikasi Penjualan Perdana & Voucher Telkomsel',
  shortName: 'Perdana Telkomsel',
};
function pwaNameSettings() {
  let saved = {};
  try { saved = JSON.parse(getSetting('pwa_name') || '{}') || {}; } catch (_) { saved = {}; }
  return {
    name: clean(saved.name) || DEFAULT_PWA_NAME.name,
    shortName: clean(saved.shortName) || DEFAULT_PWA_NAME.shortName,
  };
}

// ---------- Auth (tanpa login hanya form login) ----------
app.get('/api/bootstrap', (req, res) => {
  const userCount = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  const user = currentUser(req);
  // Tanpa login tidak ada data produk/stok/penjualan yang dikirim:
  // hanya status perlu-setup dan user sesi (bila sudah login).
  const ts = turnstileConfig();
  res.json({
    ok: true, needsSetup: userCount === 0,
    user: user ? publicUser(user) : null,
    // Site Key memang publik (tampil di form login); Secret Key tidak
    // pernah dikirim ke browser.
    turnstile: { enabled: ts.enabled, siteKey: ts.enabled ? ts.siteKey : '' },
    pwaName: pwaNameSettings(),
  });
});
app.post('/api/setup-admin', (req, res) => {
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) return err(res, 400, 'Akun admin pertama sudah dibuat. Silakan masuk.');
  const username = clean(req.body.username), name = clean(req.body.name) || username, password = String(req.body.password || '');
  const email = clean(req.body.email);
  if (!username || password.length < 8) return err(res, 400, 'Username wajib diisi dan password minimal 8 karakter.');
  if (email && !validEmail(email)) return err(res, 400, 'Format email tidak benar.');
  const salt = crypto.randomBytes(16).toString('hex');
  const info = db.prepare('INSERT INTO users(username,name,pass_hash,salt,role,email) VALUES(?,?,?,?,?,?)')
    .run(username, name, hashPassword(password, salt), salt, 'superadmin', email);
  const token = startSession(res, Number(info.lastInsertRowid));
  res.json({ ok: true, token, user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid))) });
});
app.post('/api/login', async (req, res) => {
  // Captcha diverifikasi sebelum username/password diperiksa.
  const ts = turnstileConfig();
  if (ts.enabled) {
    const tokenCaptcha = clean(req.body.turnstileToken);
    if (!tokenCaptcha) return err(res, 400, 'Selesaikan captcha Cloudflare dulu, lalu masuk lagi.');
    let hasil;
    try {
      hasil = await turnstileSiteverify(ts.secretKey, tokenCaptcha, req.ip);
    } catch (_) {
      return err(res, 503, 'Captcha Cloudflare tidak terjangkau dari server. Coba lagi; bila tetap gagal, admin dapat menonaktifkan sementara lewat TURNSTILE_DISABLED=1 di .env.');
    }
    if (!hasil || hasil.success !== true) return err(res, 400, 'Captcha Cloudflare tidak valid. Selesaikan captcha lalu masuk lagi.');
  }
  const username = clean(req.body.username), password = String(req.body.password || '');
  const user = db.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').get(username);
  if (!user || !user.active) return err(res, 401, 'Username atau password salah.');
  if (user.locked_until > nowMs()) {
    const menit = Math.ceil((user.locked_until - nowMs()) / 60000);
    return err(res, 429, `Akun terkunci karena 5x password salah. Coba lagi ${menit} menit lagi.`);
  }
  if (hashPassword(password, user.salt) !== user.pass_hash) {
    const failed = user.failed_attempts + 1;
    if (failed >= 5) db.prepare('UPDATE users SET failed_attempts = 0, locked_until = ? WHERE id = ?').run(nowMs() + 15 * 60000, user.id);
    else db.prepare('UPDATE users SET failed_attempts = ? WHERE id = ?').run(failed, user.id);
    return err(res, 401, 'Username atau password salah.');
  }
  db.prepare('UPDATE users SET failed_attempts = 0, locked_until = 0 WHERE id = ?').run(user.id);
  // OTP email khusus Super Admin/Admin setelah password benar. Selama
  // pengirim belum lengkap/aktif atau admin belum punya email, login
  // password saja. SF/Kasir/Admin Gudang tidak pernah kena OTP.
  const otpCfg = otpEmailConfig();
  if (otpRequiredFor(user, otpCfg)) {
    try {
      const challenge = await issueOtpChallenge(user, otpCfg);
      return res.json({ ok: true, otpRequired: true, ...challenge,
        message: challenge.alreadySent
          ? `Kode OTP sudah dikirim ke ${challenge.emailMasked}. Periksa email Anda.`
          : `Kode OTP dikirim ke ${challenge.emailMasked}.` });
    } catch (e) {
      return err(res, 503, 'Kode OTP gagal dikirim ke email Anda: ' + e.message +
        ' Coba lagi; bila tetap gagal, pemilik server dapat menonaktifkan sementara lewat OTP_DISABLED=1 di .env.');
    }
  }
  const token = startSession(res, user.id);
  res.json({ ok: true, token, user: publicUser(user) });
});
app.post('/api/login/otp', (req, res) => {
  const challengeId = clean(req.body.challengeId);
  const code = clean(req.body.code);
  if (!challengeId || !/^\d{6}$/.test(code)) return err(res, 400, 'Masukkan kode OTP 6 digit dari email.');
  const row = db.prepare('SELECT * FROM login_otps WHERE id = ?').get(challengeId);
  if (!row) return err(res, 400, 'Kode OTP tidak berlaku lagi. Masuk ulang dengan username dan password.');
  if (row.expires_at <= nowMs()) {
    db.prepare('DELETE FROM login_otps WHERE id = ?').run(challengeId);
    return err(res, 400, 'Kode OTP sudah kedaluwarsa (berlaku 5 menit). Masuk ulang untuk menerima kode baru.');
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    db.prepare('DELETE FROM login_otps WHERE id = ?').run(challengeId);
    return err(res, 429, 'Terlalu banyak kode salah. Masuk ulang dengan username dan password.');
  }
  const expected = Buffer.from(row.code_hash, 'hex');
  const given = Buffer.from(otpCodeHash(challengeId, row.user_id, code), 'hex');
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
    const attempts = row.attempts + 1;
    if (attempts >= OTP_MAX_ATTEMPTS) db.prepare('DELETE FROM login_otps WHERE id = ?').run(challengeId);
    else db.prepare('UPDATE login_otps SET attempts = ? WHERE id = ?').run(attempts, challengeId);
    return err(res, 401, attempts >= OTP_MAX_ATTEMPTS
      ? 'Kode OTP salah dan batas percobaan habis. Masuk ulang dengan username dan password.'
      : `Kode OTP salah. Sisa percobaan ${OTP_MAX_ATTEMPTS - attempts}x.`);
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(row.user_id);
  // Sekali pakai: tantangan dihapus sebelum sesi dibuat.
  db.prepare('DELETE FROM login_otps WHERE id = ?').run(challengeId);
  if (!user) return err(res, 401, 'Akun tidak aktif. Hubungi admin utama.');
  const token = startSession(res, user.id);
  res.json({ ok: true, token, user: publicUser(user) });
});
app.post('/api/login/otp/resend', async (req, res) => {
  const challengeId = clean(req.body.challengeId);
  const row = challengeId ? db.prepare('SELECT * FROM login_otps WHERE id = ?').get(challengeId) : null;
  if (!row) return err(res, 400, 'Kode OTP tidak berlaku lagi. Masuk ulang dengan username dan password.');
  const now = nowMs();
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM login_otps WHERE id = ?').run(challengeId);
    return err(res, 400, 'Kode OTP sudah kedaluwarsa (berlaku 5 menit). Masuk ulang untuk menerima kode baru.');
  }
  const waitMs = OTP_RESEND_COOLDOWN_MS - (now - row.last_sent_at);
  if (waitMs > 0) return err(res, 429, `Tunggu ${Math.ceil(waitMs / 1000)} detik sebelum meminta kode baru.`);
  if (row.resend_count >= OTP_MAX_RESENDS) {
    return err(res, 429, 'Batas kirim ulang kode OTP habis. Masuk ulang dengan username dan password.');
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(row.user_id);
  const cfg = otpEmailConfig();
  if (!user || !otpRequiredFor(user, cfg)) {
    return err(res, 400, 'OTP email tidak lagi aktif untuk akun ini. Masuk ulang dengan username dan password.');
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  try {
    await sendOtpEmail(cfg, clean(user.email),
      'Kode OTP login Aplikasi Perdana Telkomsel',
      `Kode OTP login Anda: ${code}\n\nKode berlaku 5 menit dan hanya bisa dipakai sekali. ` +
      'Jangan berikan kode ini kepada siapa pun. Bila Anda tidak sedang login, abaikan email ini dan ganti password Anda.');
  } catch (e) {
    return err(res, 503, 'Kode OTP gagal dikirim ulang: ' + e.message);
  }
  // Kode baru menggantikan kode lama; masa berlaku diperpanjang 5 menit.
  db.prepare('UPDATE login_otps SET code_hash = ?, attempts = 0, resend_count = resend_count + 1, expires_at = ?, last_sent_at = ? WHERE id = ?')
    .run(otpCodeHash(challengeId, user.id, code), now + OTP_TTL_MS, now, challengeId);
  res.json({ ok: true, emailMasked: maskEmail(user.email),
    expiresInSeconds: OTP_TTL_MS / 1000, resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    message: `Kode OTP baru dikirim ke ${maskEmail(user.email)}.` });
});
app.post('/api/logout', (req, res) => {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(auth.slice(7)));
  res.setHeader('Set-Cookie', 'sesi=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
  res.json({ ok: true });
});
app.post('/api/change-password', requireRole(), (req, res) => {
  const oldPass = String(req.body.oldPassword || ''), newPass = String(req.body.newPassword || '');
  if (hashPassword(oldPass, req.user.salt) !== req.user.pass_hash) return err(res, 400, 'Password lama salah.');
  if (newPass.length < 8) return err(res, 400, 'Password baru minimal 8 karakter.');
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?').run(hashPassword(newPass, salt), salt, req.user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id);
  const token = startSession(res, req.user.id);
  res.json({ ok: true, token });
});
// Pengaturan captcha Turnstile (admin). Secret Key tidak pernah dikirim
// kembali ke browser; hanya status tersimpan/tidak.
app.get('/api/turnstile', requireRole('superadmin'), (req, res) => {
  const ts = turnstileConfig();
  res.json({
    ok: true, enabled: ts.enabled, siteKey: ts.siteKey,
    hasSecret: !!ts.secretKey, source: ts.source, disabledByEnv: ts.disabledByEnv,
  });
});
app.post('/api/turnstile', requireRole('superadmin'), async (req, res) => {
  if (turnstileDisabledByEnv()) {
    return err(res, 400, 'Captcha sedang dinonaktifkan lewat TURNSTILE_DISABLED=1 di .env. Hapus baris itu dan restart aplikasi untuk mengatur key di sini.');
  }
  if (clean(process.env.TURNSTILE_SITE_KEY) || clean(process.env.TURNSTILE_SECRET_KEY)) {
    return err(res, 400, 'Key Turnstile diatur lewat .env (TURNSTILE_SITE_KEY/TURNSTILE_SECRET_KEY), ubah di sana lalu restart aplikasi.');
  }
  const siteKey = clean(req.body.siteKey);
  let secretKey = clean(req.body.secretKey);
  if (req.body.disable || (!siteKey && !secretKey)) {
    setSetting('turnstile_site_key', '');
    setSetting('turnstile_secret_key', '');
    return res.json({ ok: true, enabled: false, message: 'Captcha Cloudflare dinonaktifkan. Login kembali seperti biasa.' });
  }
  if (!siteKey) return err(res, 400, 'Site Key wajib diisi.');
  if (!secretKey) secretKey = getSetting('turnstile_secret_key');
  if (!secretKey) return err(res, 400, 'Secret Key wajib diisi.');
  // Tes Secret Key ke Cloudflare sebelum disimpan: token uji memang gagal,
  // tetapi Secret Key yang salah ditandai invalid-input-secret.
  let warning = '';
  try {
    const hasil = await turnstileSiteverify(secretKey, 'token-uji-pengaturan', req.ip);
    const codes = (hasil && hasil['error-codes']) || [];
    if (codes.includes('invalid-input-secret')) {
      return err(res, 400, 'Secret Key ditolak Cloudflare (invalid-input-secret). Periksa lagi Secret Key dari dashboard Turnstile; key tidak disimpan.');
    }
  } catch (_) {
    warning = 'Server tidak bisa mengetes key ke Cloudflare saat ini; key tetap disimpan. Segera coba keluar lalu masuk lagi untuk memastikan captcha bekerja.';
  }
  setSetting('turnstile_site_key', siteKey);
  setSetting('turnstile_secret_key', secretKey);
  res.json({ ok: true, enabled: true, warning, message: 'Captcha Cloudflare aktif di form login. Coba keluar lalu masuk lagi untuk memastikan.' });
});
// Pengaturan OTP email login Admin (Super Admin). Kunci API/password SMTP
// tidak pernah dikirim kembali ke browser; hanya status tersimpan/tidak.
function otpSettingsResponse() {
  const cfg = otpEmailConfig();
  return {
    ok: true, enabled: cfg.enabled, active: cfg.active, complete: cfg.complete,
    missing: cfg.missing, disabledByEnv: cfg.disabledByEnv,
    provider: cfg.provider, fromName: cfg.fromName, fromEmail: cfg.fromEmail,
    hasApiKey: !!cfg.apiKey, smtpHost: cfg.smtpHost, smtpPort: cfg.smtpPort,
    smtpSecure: cfg.smtpSecure, smtpUser: cfg.smtpUser, hasSmtpPass: !!cfg.smtpPass,
    adminsWithoutEmail: adminsWithoutEmail(),
  };
}
app.get('/api/otp-email', requireRole('superadmin'), (req, res) => {
  res.json(otpSettingsResponse());
});
app.post('/api/otp-email', requireRole('superadmin'), (req, res) => {
  const next = otpConfigFromBody(req.body);
  const missing = otpConfigMissing(next);
  if (next.enabled && missing.length) {
    return err(res, 400, 'OTP belum bisa diaktifkan, lengkapi dulu: ' + missing.join(', ') + '.');
  }
  setSetting('otp_email', JSON.stringify(next));
  const out = otpSettingsResponse();
  out.message = out.active
    ? 'OTP email aktif untuk Super Admin dan Admin yang punya email. Coba keluar lalu masuk lagi untuk memastikan.'
    : 'Pengaturan OTP email tersimpan. Selama belum aktif/lengkap, login admin cukup password.';
  res.json(out);
});
app.post('/api/otp-email/test', requireRole('superadmin'), async (req, res) => {
  const cfg = otpConfigFromBody(req.body);
  const missing = otpConfigMissing(cfg);
  if (missing.length) return err(res, 400, 'Pengirim email belum lengkap: ' + missing.join(', ') + '.');
  const to = clean(req.body.testEmail) || clean(req.user.email);
  if (!validEmail(to)) return err(res, 400, 'Isi email tujuan tes yang benar (atau isi email akun Anda di daftar user).');
  try {
    await sendOtpEmail(cfg, to, 'Email tes OTP Aplikasi Perdana Telkomsel',
      'Email tes ini membuktikan pengirim OTP Aplikasi Perdana Telkomsel bekerja. ' +
      'Tidak ada kode di email ini; kode OTP hanya dikirim saat Super Admin/Admin login.');
  } catch (e) {
    return err(res, 503, 'Email tes gagal dikirim: ' + e.message);
  }
  res.json({ ok: true, message: `Email tes terkirim ke ${to}. Periksa kotak masuk (termasuk folder spam).` });
});
// Backup database harian (admin): lihat daftar, buat/perbarui backup hari
// ini, dan unduh file backup. File backup berisi seluruh data aplikasi,
// jadi hanya admin utama yang boleh mengaksesnya.
app.get('/api/backups', requireRole('superadmin'), (req, res) => {
  res.json({
    ok: true, enabled: backupEnabled(), retentionDays: backupRetentionDays(),
    today: todayWita(), backups: listBackups(),
  });
});
app.post('/api/backups', requireRole('superadmin'), (req, res) => {
  try {
    const r = createBackup({ force: true });
    res.json({ ok: true, ...r, enabled: backupEnabled(), retentionDays: backupRetentionDays() });
  } catch (e) { return err(res, 500, 'Backup gagal dibuat: ' + e.message); }
});
app.get('/api/backups/:name/download', requireRole('superadmin'), (req, res) => {
  const name = clean(req.params.name);
  if (!BACKUP_NAME_RE.test(name)) return err(res, 404, 'File backup tidak ditemukan.');
  const file = path.join(BACKUP_DIR, name);
  if (!fs.existsSync(file)) return err(res, 404, 'File backup tidak ditemukan.');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.sendFile(file);
});
// Reset data tes (Super Admin): hapus penjualan, SN, produk, Database
// Harga, dan mutasi stok. Outlet (+NO RS), anggota SF, user/role, dan
// pengaturan tetap. Konfirmasi wajib ketik RESET persis.
function resetTestCounts() {
  const one = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
  return {
    sales: one('sales'), serials: one('serials'), products: one('products'),
    productPrices: one('product_prices'), stockMoves: one('stock_moves'),
    outlets: one('outlets'), sfMembers: one('sf_members'), users: one('users'),
  };
}
app.get('/api/reset-test-data', requireRole('superadmin'), (req, res) => {
  res.json({ ok: true, counts: resetTestCounts() });
});
app.post('/api/reset-test-data', requireRole('superadmin'), (req, res) => {
  if (!req.body || req.body.confirm !== 'RESET') {
    return err(res, 400, 'Konfirmasi tidak cocok. Ketik RESET persis untuk melanjutkan.');
  }
  const before = resetTestCounts();
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM serials; DELETE FROM stock_moves; DELETE FROM sales; DELETE FROM products; DELETE FROM product_prices;');
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    return err(res, 500, 'Reset gagal, tidak ada data yang dihapus: ' + e.message);
  }
  const after = resetTestCounts();
  res.json({ ok: true, before, after, message: 'Data tes sudah direset. Outlet, anggota SF, user, dan pengaturan tetap.' });
});
// Kop & format cetakan: semua role yang login boleh membaca (untuk mencetak
// bukti/laporan), hanya admin utama yang boleh mengubah.
app.get('/api/print-settings', requireRole(), (req, res) => {
  res.json({ ok: true, printSettings: printSettings() });
});
app.post('/api/print-settings', requireRole('superadmin'), (req, res) => {
  const b = req.body || {};
  const next = {
    companyName: clean(b.companyName).slice(0, 120),
    address: clean(b.address).slice(0, 200),
    phone: clean(b.phone).slice(0, 60),
    headerNote: clean(b.headerNote).slice(0, 200),
    footerNote: clean(b.footerNote).slice(0, 300),
  };
  if (!next.companyName) return err(res, 400, 'Nama perusahaan pada kop wajib diisi.');
  setSetting('print_settings', JSON.stringify(next));
  res.json({ ok: true, printSettings: printSettings(), message: 'Kop & format cetakan tersimpan. Berlaku pada cetakan berikutnya.' });
});
// Nama aplikasi PWA: dibaca semua orang lewat bootstrap/manifest,
// hanya Super Admin yang boleh mengubah.
app.get('/api/pwa-name', requireRole(), (req, res) => {
  res.json({ ok: true, pwaName: pwaNameSettings() });
});
app.post('/api/pwa-name', requireRole('superadmin'), (req, res) => {
  const name = clean(req.body.name).slice(0, 80);
  const shortName = clean(req.body.shortName).slice(0, 30);
  if (!name || !shortName) return err(res, 400, 'Nama panjang dan nama pendek ikon wajib diisi.');
  setSetting('pwa_name', JSON.stringify({ name, shortName }));
  res.json({ ok: true, pwaName: pwaNameSettings(), message: 'Nama aplikasi PWA tersimpan. HP yang sudah memasang perlu pasang ulang agar nama ikon berubah.' });
});
// ---------- Beranda (admin) ----------
app.get('/api/dashboard', requireRole('admin'), (req, res) => {
  const today = todayWita();
  const agg = db.prepare('SELECT COALESCE(SUM(total),0) omzet, COALESCE(SUM(qty),0) qty, COUNT(*) trx FROM sales WHERE sale_date = ?').get(today);
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const row = db.prepare('SELECT COALESCE(SUM(total),0) omzet, COALESCE(SUM(qty),0) qty FROM sales WHERE sale_date = ?').get(key);
    days.push({ date: key, omzet: row.omzet, qty: row.qty });
  }
  const perType = db.prepare(
    "SELECT category, COALESCE(SUM(qty),0) qty, COALESCE(SUM(total),0) omzet FROM sales WHERE substr(sale_date,1,7) = substr(?,1,7) GROUP BY category"
  ).all(today);
  const lowStock = db.prepare('SELECT id,name,stock,min_stock FROM products WHERE active = 1 AND stock <= min_stock ORDER BY stock, name').all();
  const recent = db.prepare(
    `SELECT s.*, m.name sf_name FROM sales s LEFT JOIN sf_members m ON m.id = s.sf_member_id ORDER BY s.id DESC LIMIT 10`
  ).all();
  res.json({ ok: true, today, omzet: agg.omzet, qty: agg.qty, trx: agg.trx, days, perType, lowStock, recent });
});

// ---------- Admin: pengguna & anggota SF ----------
app.get('/api/users', requireRole('superadmin'), (req, res) => {
  const users = db.prepare(
    `SELECT u.*, m.name sf_name FROM users u LEFT JOIN sf_members m ON m.id = u.sf_member_id ORDER BY u.role, u.username`
  ).all().map((u) => ({ ...publicUser(u), sfName: u.sf_name || '' }));
  const sfMembers = db.prepare('SELECT * FROM sf_members ORDER BY name').all();
  res.json({ ok: true, users, sfMembers, regencies: regencyOptions() });
});
app.post('/api/users', requireRole('superadmin'), (req, res) => {
  const b = req.body;
  const id = b.id ? Number(b.id) : null;
  const username = clean(b.username), name = clean(b.name) || username, role = clean(b.role);
  const sfMemberId = b.sfMemberId ? Number(b.sfMemberId) : null;
  const email = clean(b.email);
  let regency = clean(b.regency);
  const active = b.active === false ? 0 : 1;
  if (!username || !['superadmin', 'admin', 'gudang', 'kasir', 'sf'].includes(role)) return err(res, 400, 'Username dan role wajib benar.');
  if (email && !validEmail(email)) return err(res, 400, 'Format email tidak benar.');
  if (role === 'sf' && !sfMemberId) return err(res, 400, 'Role SF wajib dikaitkan ke anggota SF.');
  if (role === 'kasir' || role === 'gudang') {
    const label = role === 'kasir' ? 'kasir' : 'Admin Gudang';
    if (!regency) return err(res, 400, `Role ${label} wajib punya kabupaten tugas.`);
    // Kabupaten harus dari daftar pilihan yang sama dengan dropdown;
    // ejaan kanonis daftar yang disimpan. Kabupaten lama user yang sedang
    // diubah tetap diterima walau tidak ada di daftar.
    const options = regencyOptions();
    const match = options.find((r) => regKey(r) === regKey(regency));
    if (match) regency = match;
    else {
      const existing = id ? db.prepare('SELECT regency FROM users WHERE id = ?').get(id) : null;
      if (!existing || regKey(existing.regency) !== regKey(regency)) {
        return err(res, 400, `Kabupaten tugas ${label} harus dipilih dari daftar: ${options.join(', ')}.`);
      }
      regency = clean(existing.regency);
    }
    if (active) {
      const clash = db.prepare('SELECT id, regency FROM users WHERE role = ? AND active = 1 AND id IS NOT ?')
        .all(role, id).find((u) => regKey(u.regency) === regKey(regency));
      if (clash) return err(res, 400, `Sudah ada ${label} aktif untuk kabupaten ${regency}. Satu ${label} aktif per kabupaten.`);
    }
  }
  if (id) {
    const target = db.prepare('SELECT role FROM users WHERE id = ?').get(id);
    if (target && target.role === 'superadmin' && (role !== 'superadmin' || !active)) {
      const supers = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'superadmin' AND active = 1").get().c;
      if (supers <= 1) return err(res, 400, 'Ini satu-satunya Super Admin aktif — tidak bisa diturunkan role-nya atau dinonaktifkan.');
    }
  }
  const dup = db.prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id IS NOT ?').get(username, id);
  if (dup) return err(res, 400, 'Username sudah dipakai.');
  if (id) {
    db.prepare('UPDATE users SET username=?, name=?, role=?, sf_member_id=?, regency=?, email=?, active=? WHERE id=?')
      .run(username, name, role, role === 'sf' ? sfMemberId : null, (role === 'kasir' || role === 'gudang') ? regency : '', email, active, id);
    if (b.password) {
      if (String(b.password).length < 8) return err(res, 400, 'Password minimal 8 karakter.');
      const salt = crypto.randomBytes(16).toString('hex');
      db.prepare('UPDATE users SET pass_hash=?, salt=?, failed_attempts=0, locked_until=0 WHERE id=?')
        .run(hashPassword(String(b.password), salt), salt, id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    return res.json({ ok: true, id });
  }
  if (!b.password || String(b.password).length < 8) return err(res, 400, 'Password minimal 8 karakter.');
  const salt = crypto.randomBytes(16).toString('hex');
  const info = db.prepare('INSERT INTO users(username,name,pass_hash,salt,role,sf_member_id,regency,email,active) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(username, name, hashPassword(String(b.password), salt), salt, role,
      role === 'sf' ? sfMemberId : null, (role === 'kasir' || role === 'gudang') ? regency : '', email, active);
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});
app.delete('/api/users/:id', requireRole('superadmin'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return err(res, 400, 'Tidak bisa menghapus akun sendiri.');
  const target = db.prepare('SELECT role FROM users WHERE id = ?').get(id);
  if (target && target.role === 'superadmin'
      && db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'superadmin'").get().c <= 1) {
    return err(res, 400, 'Ini satu-satunya Super Admin — tidak bisa dihapus.');
  }
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM login_otps WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true });
});
app.get('/api/sf-members', requireRole('admin'), (req, res) => {
  res.json({
    ok: true,
    sfMembers: db.prepare('SELECT * FROM sf_members ORDER BY name').all(),
    regencies: regencyOptions(),
  });
});
app.post('/api/sf-members', requireRole('admin'), (req, res) => {
  const id = req.body.id ? Number(req.body.id) : null;
  const name = clean(req.body.name), regency = clean(req.body.regency);
  const active = req.body.active === false ? 0 : 1;
  if (!name) return err(res, 400, 'Nama SF wajib diisi.');
  if (id) {
    db.prepare('UPDATE sf_members SET name=?, regency=?, active=? WHERE id=?').run(name, regency, active, id);
    return res.json({ ok: true, id });
  }
  const info = db.prepare('INSERT INTO sf_members(name,regency,active) VALUES(?,?,?)').run(name, regency, active);
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});
app.delete('/api/sf-members/:id', requireRole('admin'), (req, res) => {
  db.prepare('DELETE FROM sf_members WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
// ---------- Stok (admin & Admin Gudang): produk, database harga, SN ----------
app.get('/api/products', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const regency = gudangRegency(req); // '' = admin melihat semua
  const products = db.prepare('SELECT id,name,category,brand,price,cost,stock,min_stock,active,created_at FROM products ORDER BY category, name').all();
  const prices = db.prepare('SELECT * FROM product_prices ORDER BY name').all();
  // Tracking stok masuk & keluar (mutasi + penjualan + retur) dengan tanggal;
  // Admin Gudang hanya kabupaten tugasnya, admin bisa memfilter kabupaten.
  const moveType = MOVE_TYPES.includes(clean(req.query.moveType)) ? clean(req.query.moveType) : '';
  const moves = stockTracking({
    regency, from: clean(req.query.moveFrom), to: clean(req.query.moveTo), type: moveType, limit: 200,
  });
  let sfMembers = db.prepare('SELECT * FROM sf_members ORDER BY name').all();
  if (regency) sfMembers = sfMembers.filter((m) => sfInRegency(m, regency));
  const memberIds = new Set(sfMembers.map((m) => m.id));
  let serialCounts = db.prepare(
    `SELECT product_id, sf_member_id, COUNT(*) c FROM serials WHERE status = 'available' GROUP BY product_id, sf_member_id`
  ).all();
  if (regency) serialCounts = serialCounts.filter((c) => c.sf_member_id && memberIds.has(c.sf_member_id));
  // Ringkasan jumlah SN untuk kepala accordion Nomor Serial di menu Stok;
  // Admin Gudang hanya SN milik SF kabupaten tugasnya.
  let serialRows = db.prepare('SELECT status, sf_member_id FROM serials').all();
  if (regency) serialRows = serialRows.filter((c) => c.sf_member_id && memberIds.has(c.sf_member_id));
  const serialSummary = { total: serialRows.length, available: 0, sold: 0, out: 0 };
  for (const r of serialRows) if (r.status in serialSummary) serialSummary[r.status]++;
  const regencies = [...new Set(db.prepare("SELECT regency FROM sf_members WHERE regency <> ''").all().map((r) => r.regency))].sort();
  res.json({ ok: true, products, prices, moves, serialCounts, serialSummary, sfMembers, regency, regencies });
});
// Detail stok satu produk: ringkasan, rincian per SF (termasuk stok kasir),
// daftar SN (filter status + cari SN/MSISDN/nama SF, tanggal masuk & terjual),
// dan tracking stok masuk/keluar produk itu. Admin Gudang hanya kabupatennya;
// kasir/SF tidak punya akses (termasuk harga modal).
app.get('/api/products/:id/detail', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const regency = gudangRegency(req);
  const product = db.prepare('SELECT id,name,category,brand,price,cost,stock,min_stock,active,created_at FROM products WHERE id = ?').get(Number(req.params.id));
  if (!product) return err(res, 404, 'Produk tidak ditemukan.');
  let serials = db.prepare(
    `SELECT s.id, s.sn, s.msisdn, s.sf_member_id, s.status, s.created_at,
            m.name sf_name, m.regency sf_regency,
            sa.created_at sold_at, sa.sale_date, sa.outlet_name
     FROM serials s
     LEFT JOIN sf_members m ON m.id = s.sf_member_id
     LEFT JOIN sales sa ON sa.id = s.sale_id
     WHERE s.product_id = ?
     ORDER BY s.id DESC`
  ).all(product.id);
  if (regency) serials = serials.filter((s) => s.sf_member_id && regKey(s.sf_regency) === regKey(regency));
  const summary = { stock: product.stock, available: 0, sold: 0, out: 0 };
  const perSfMap = new Map();
  for (const s of serials) {
    if (s.status === 'available') summary.available++;
    else if (s.status === 'sold') summary.sold++;
    else if (s.status === 'out') summary.out++;
    const key = s.sf_member_id || 0;
    if (!perSfMap.has(key)) {
      perSfMap.set(key, {
        sfMemberId: s.sf_member_id, sfName: s.sf_name || 'stok kasir',
        regency: s.sf_regency || '', available: 0, sold: 0, out: 0,
      });
    }
    const row = perSfMap.get(key);
    if (s.status === 'available') row.available++;
    else if (s.status === 'sold') row.sold++;
    else if (s.status === 'out') row.out++;
  }
  // Stok pcs global hanya untuk admin semua kabupaten; tampilan per
  // kabupaten memakai SN tersedia kabupaten itu.
  if (regency) summary.stock = summary.available;
  const perSf = [...perSfMap.values()].sort((a, b) =>
    b.available - a.available || a.sfName.localeCompare(b.sfName));
  const status = ['available', 'sold', 'out'].includes(clean(req.query.status)) ? clean(req.query.status) : '';
  const q = clean(req.query.q).toLowerCase();
  const filtered = serials.filter((s) =>
    (!status || s.status === status) &&
    (!q || s.sn.toLowerCase().includes(q) || (s.msisdn || '').toLowerCase().includes(q) ||
      (s.sf_name || '').toLowerCase().includes(q)));
  const moveType = MOVE_TYPES.includes(clean(req.query.moveType)) ? clean(req.query.moveType) : '';
  const moves = stockTracking({
    productId: product.id, regency,
    from: clean(req.query.moveFrom), to: clean(req.query.moveTo), type: moveType, limit: 200,
  });
  res.json({
    ok: true, product, regency, summary, perSf,
    serials: filtered.slice(0, 500), serialTotal: filtered.length, moves,
  });
});
app.post('/api/products', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const b = req.body;
  const id = b.id ? Number(b.id) : null;
  const name = clean(b.name);
  if (!name) return err(res, 400, 'Nama produk wajib diisi.');
  const dup = db.prepare('SELECT id FROM products WHERE lower(name) = lower(?) AND id IS NOT ?').get(name, id);
  if (dup) return err(res, 400, 'Nama produk sudah ada.');
  const fields = [name, clean(b.category) || 'perdana', clean(b.brand), toInt(b.price), toInt(b.cost),
    toInt(b.minStock), b.active === false ? 0 : 1];
  let productId = id;
  if (id) {
    db.prepare('UPDATE products SET name=?,category=?,brand=?,price=?,cost=?,min_stock=?,active=? WHERE id=?')
      .run(...fields, id);
  } else {
    const info = db.prepare('INSERT INTO products(name,category,brand,price,cost,stock,min_stock,active) VALUES(?,?,?,?,?,?,?,?)')
      .run(fields[0], fields[1], fields[2], fields[3], fields[4], isAdminRole(req.user) ? toInt(b.stock) : 0, fields[5], fields[6]);
    productId = Number(info.lastInsertRowid);
  }
  // Harga produk ikut tersimpan ke database harga per nama produk.
  db.prepare(`INSERT INTO product_prices(name,price,cost) VALUES(?,?,?)
              ON CONFLICT(lower(name)) DO UPDATE SET price=excluded.price, cost=excluded.cost`)
    .run(name, toInt(b.price), toInt(b.cost));
  res.json({ ok: true, id: productId });
});
app.delete('/api/products/:id', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  db.prepare('DELETE FROM products WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
app.post('/api/prices', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const id = req.body.id ? Number(req.body.id) : null;
  const name = clean(req.body.name);
  if (!name) return err(res, 400, 'Nama produk wajib diisi.');
  const price = toInt(req.body.price), cost = toInt(req.body.cost);
  if (id) db.prepare('UPDATE product_prices SET name=?,price=?,cost=? WHERE id=?').run(name, price, cost, id);
  else db.prepare(`INSERT INTO product_prices(name,price,cost) VALUES(?,?,?)
                   ON CONFLICT(lower(name)) DO UPDATE SET price=excluded.price, cost=excluded.cost`).run(name, price, cost);
  const product = db.prepare('SELECT * FROM products WHERE lower(name) = lower(?)').get(name);
  if (product) applyPriceBook(product);
  res.json({ ok: true });
});
app.delete('/api/prices/:id', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  db.prepare('DELETE FROM product_prices WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
app.post('/api/prices/seed', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const rows = db.prepare('SELECT * FROM products WHERE price > 0').all();
  let added = 0;
  for (const p of rows) {
    if (!priceForProductName(p.name)) {
      db.prepare('INSERT INTO product_prices(name,price,cost) VALUES(?,?,?)').run(p.name, p.price, p.cost);
      added++;
    }
  }
  res.json({ ok: true, added });
});
app.post('/api/stock/adjust', requireRole('admin'), (req, res) => {
  const productId = Number(req.body.productId), type = clean(req.body.type), qty = toInt(req.body.qty);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product) return err(res, 404, 'Produk tidak ditemukan.');
  let delta = 0;
  if (type === 'masuk') delta = Math.abs(qty);
  else if (type === 'keluar') delta = -Math.abs(qty);
  else if (type === 'opname') delta = qty - product.stock;
  else return err(res, 400, 'Jenis mutasi harus masuk, keluar, atau opname.');
  if (product.stock + delta < 0) return err(res, 400, 'Stok tidak cukup.');
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(delta, productId);
    if (delta < 0) {
      const olds = db.prepare(
        "SELECT id FROM serials WHERE product_id = ? AND status = 'available' ORDER BY id LIMIT ?"
      ).all(productId, -delta);
      for (const s of olds) db.prepare("UPDATE serials SET status = 'out' WHERE id = ?").run(s.id);
    }
    db.prepare('INSERT INTO stock_moves(product_id,type,qty,note,user_id) VALUES(?,?,?,?,?)')
      .run(productId, type, delta, clean(req.body.note), req.user.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ ok: true, stock: product.stock + delta });
});
// Daftar SN disimpelkan dengan dropdown Per SF (termasuk stok kasir) dan
// Per produk, dropdown Status, dan pencarian SN/MSISDN. Jumlah pada tiap
// pilihan dropdown mengikuti filter lain yang sedang aktif. Admin Gudang
// hanya SN milik SF kabupaten tugasnya (stok kasir tidak tampil untuknya).
function serialScopeRows(req) {
  const regency = gudangRegency(req);
  let rows = db.prepare(
    `SELECT s.*, p.name product_name, m.name sf_name, m.regency sf_regency,
            sa.created_at sold_at, sa.outlet_name
     FROM serials s
     JOIN products p ON p.id = s.product_id
     LEFT JOIN sf_members m ON m.id = s.sf_member_id
     LEFT JOIN sales sa ON sa.id = s.sale_id
     ORDER BY s.id DESC`
  ).all();
  if (regency) rows = rows.filter((r) => r.sf_member_id && regKey(r.sf_regency) === regKey(regency));
  return { regency, rows };
}
function serialFilterOf(src) {
  const sf = clean(src.sf);
  return {
    sf: sf === 'kasir' ? 'kasir' : (Number(sf) > 0 ? String(Number(sf)) : ''),
    productId: Number(src.productId) > 0 ? Number(src.productId) : 0,
    status: ['available', 'sold', 'out'].includes(clean(src.status)) ? clean(src.status) : '',
    q: clean(src.q).toLowerCase(),
  };
}
const matchSerialSf = (r, f) => !f.sf || (f.sf === 'kasir' ? !r.sf_member_id : r.sf_member_id === Number(f.sf));
const matchSerialProduct = (r, f) => !f.productId || r.product_id === f.productId;
const matchSerialStatus = (r, f) => !f.status || r.status === f.status;
const matchSerialQ = (r, f) => !f.q || r.sn.toLowerCase().includes(f.q) || (r.msisdn || '').toLowerCase().includes(f.q);
const matchSerial = (r, f) =>
  matchSerialSf(r, f) && matchSerialProduct(r, f) && matchSerialStatus(r, f) && matchSerialQ(r, f);
app.get('/api/serials', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const { regency, rows } = serialScopeRows(req);
  const f = serialFilterOf(req.query);
  const filtered = rows.filter((r) => matchSerial(r, f));
  // Jumlah pilihan Per SF mengikuti filter produk + status + pencarian.
  const sfBase = rows.filter((r) => matchSerialProduct(r, f) && matchSerialStatus(r, f) && matchSerialQ(r, f));
  const sfCounts = new Map();
  for (const r of sfBase) sfCounts.set(r.sf_member_id || 0, (sfCounts.get(r.sf_member_id || 0) || 0) + 1);
  let members = db.prepare('SELECT * FROM sf_members ORDER BY name').all();
  if (regency) members = members.filter((m) => sfInRegency(m, regency));
  const sfOptions = [
    ...(regency ? [] : [{ id: 'kasir', name: 'Stok kasir (tanpa SF)', regency: '', count: sfCounts.get(0) || 0 }]),
    ...members.map((m) => ({ id: String(m.id), name: m.name, regency: m.regency, count: sfCounts.get(m.id) || 0 })),
  ];
  // Jumlah pilihan Per produk mengikuti filter SF + status + pencarian.
  const productBase = rows.filter((r) => matchSerialSf(r, f) && matchSerialStatus(r, f) && matchSerialQ(r, f));
  const productCounts = new Map();
  for (const r of productBase) productCounts.set(r.product_id, (productCounts.get(r.product_id) || 0) + 1);
  const productOptions = db.prepare('SELECT id, name FROM products ORDER BY name').all()
    .map((p) => ({ id: p.id, name: p.name, count: productCounts.get(p.id) || 0 }));
  // Jumlah pilihan Status mengikuti filter SF + produk + pencarian.
  const statusBase = rows.filter((r) => matchSerialSf(r, f) && matchSerialProduct(r, f) && matchSerialQ(r, f));
  const statusCounts = { all: statusBase.length, available: 0, sold: 0, out: 0 };
  for (const r of statusBase) if (statusCounts[r.status] !== undefined) statusCounts[r.status]++;
  res.json({
    ok: true, regency, filter: f,
    serials: filtered.slice(0, 2000), total: filtered.length,
    availableTotal: filtered.filter((r) => r.status === 'available').length,
    sfOptions, productOptions, statusCounts,
  });
});
app.delete('/api/serials/:id', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const s = db.prepare('SELECT * FROM serials WHERE id = ?').get(Number(req.params.id));
  if (!s) return err(res, 404, 'SN tidak ditemukan.');
  if (req.user.role === 'gudang') {
    const member = s.sf_member_id ? db.prepare('SELECT * FROM sf_members WHERE id = ?').get(s.sf_member_id) : null;
    if (!sfInRegency(member, req.user.regency)) return err(res, 403, 'SN ini bukan milik SF kabupaten Anda.');
  }
  if (s.status !== 'available') return err(res, 400, 'Hanya SN tersedia yang bisa dihapus.');
  const member = s.sf_member_id ? db.prepare('SELECT * FROM sf_members WHERE id = ?').get(s.sf_member_id) : null;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM serials WHERE id = ?').run(s.id);
    db.prepare('UPDATE products SET stock = MAX(stock - 1, 0) WHERE id = ?').run(s.product_id);
    db.prepare('INSERT INTO stock_moves(product_id,type,qty,note,user_id,regency) VALUES(?,?,?,?,?,?)')
      .run(s.product_id, 'keluar', -1, 'Hapus SN ' + s.sn, req.user.id, member ? member.regency : '');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ ok: true, deleted: 1 });
});
// Hapus SN terpilih (centang di Daftar SN): stok berkurang dan mutasi
// keluar tercatat. SN terjual/keluar tidak bisa dihapus — pilihan yang
// memuatnya ditolak seluruhnya. Admin Gudang hanya SN kabupaten tugasnya.
app.post('/api/serials/delete-bulk', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(Boolean))];
  if (!ids.length) return err(res, 400, 'Pilih SN yang akan dihapus dulu.');
  const rows = ids.map((id) => db.prepare(
    `SELECT s.*, m.regency sf_regency FROM serials s
     LEFT JOIN sf_members m ON m.id = s.sf_member_id WHERE s.id = ?`).get(id));
  if (rows.some((r) => !r)) return err(res, 404, 'Ada SN yang tidak ditemukan.');
  if (req.user.role === 'gudang') {
    const bad = rows.find((r) => !r.sf_member_id || regKey(r.sf_regency) !== regKey(req.user.regency));
    if (bad) return err(res, 403, `SN ${bad.sn} bukan milik SF Kabupaten ${req.user.regency}.`);
  }
  const notAvailable = rows.find((r) => r.status !== 'available');
  if (notAvailable) {
    return err(res, 400, `SN ${notAvailable.sn} sudah ${notAvailable.status === 'sold' ? 'terjual' : 'keluar'}, tidak bisa dihapus.`);
  }
  db.exec('BEGIN');
  try {
    const groups = new Map(); // produk + kabupaten -> jumlah
    for (const r of rows) {
      db.prepare('DELETE FROM serials WHERE id = ?').run(r.id);
      const key = r.product_id + '|' + (r.sf_regency || '');
      groups.set(key, (groups.get(key) || 0) + 1);
    }
    for (const [key, n] of groups) {
      const [productId, regency] = key.split('|');
      db.prepare('UPDATE products SET stock = MAX(stock - ?, 0) WHERE id = ?').run(n, Number(productId));
      db.prepare('INSERT INTO stock_moves(product_id,type,qty,note,user_id,regency) VALUES(?,?,?,?,?,?)')
        .run(Number(productId), 'keluar', -n, `Hapus SN terpilih (${n} SN)`, req.user.id, regency);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ ok: true, deleted: rows.length });
});
app.post('/api/serials/reassign', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  let ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  const target = req.body.sfMemberId ? Number(req.body.sfMemberId) : null;
  // Tanpa centang: pindah berlaku untuk semua SN tersedia hasil pilihan
  // dropdown Daftar SN (filter Per SF / Per produk / Status / pencarian).
  if (!ids.length && req.body.filter) {
    const f = serialFilterOf(req.body.filter);
    ids = serialScopeRows(req).rows
      .filter((r) => r.status === 'available' && matchSerial(r, f))
      .map((r) => r.id);
  }
  if (!ids.length) return err(res, 400, 'Tidak ada SN tersedia pada pilihan ini untuk dipindahkan.');
  if (req.user.role === 'gudang') {
    const targetMember = target ? db.prepare('SELECT * FROM sf_members WHERE id = ?').get(target) : null;
    if (!sfInRegency(targetMember, req.user.regency)) {
      return err(res, 403, 'Admin Gudang hanya bisa memindahkan SN ke SF kabupatennya.');
    }
    for (const id of ids) {
      const s = db.prepare('SELECT * FROM serials WHERE id = ?').get(id);
      const member = s && s.sf_member_id ? db.prepare('SELECT * FROM sf_members WHERE id = ?').get(s.sf_member_id) : null;
      if (!sfInRegency(member, req.user.regency)) return err(res, 403, 'Ada SN yang bukan milik SF kabupaten Anda.');
    }
  }
  const stmt = db.prepare("UPDATE serials SET sf_member_id = ? WHERE id = ? AND status = 'available'");
  let moved = 0;
  for (const id of ids) moved += Number(stmt.run(target, id).changes);
  res.json({ ok: true, moved });
});

// ---------- Upload: database harga ----------
app.post('/api/upload/prices', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  let records;
  try {
    records = mapColumns(readRows(req.body), {
      name: ['nama produk', 'produk', 'name'],
      price: ['harga jual', 'harga', 'price'],
      cost: ['harga modal', 'modal', 'cost'],
    }).records;
  } catch (e) { return err(res, 400, e.message); }
  const valid = records.filter((r) => r.name);
  if (req.body.preview) return res.json({ ok: true, preview: true, total: records.length, valid: valid.length, sample: valid.slice(0, 10) });
  let inserted = 0, updated = 0;
  db.exec('BEGIN');
  try {
    for (const r of valid) {
      const exists = priceForProductName(r.name);
      db.prepare(`INSERT INTO product_prices(name,price,cost) VALUES(?,?,?)
                  ON CONFLICT(lower(name)) DO UPDATE SET price=excluded.price, cost=excluded.cost`)
        .run(r.name, toInt(r.price), toInt(r.cost));
      if (exists) updated++; else inserted++;
      const product = db.prepare('SELECT * FROM products WHERE lower(name) = lower(?)').get(r.name);
      if (product) applyPriceBook(product);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ ok: true, inserted, updated, skipped: records.length - valid.length });
});

// ---------- Upload: SN dari file ----------
function analyzeSerialRows(records, scopeRegency = '') {
  const seen = new Set();
  const rows = [], warnings = [];
  for (const r of records) {
    const name = clean(r.name), sn = clean(r.sn).replace(/\s/g, ''), msisdnRaw = clean(r.msisdn), sfName = clean(r.sf);
    const msisdn = msisdnRaw ? normalizeMsisdn(msisdnRaw) : '';
    const row = { name, sn, msisdn, sfName, status: 'ok', reason: '', sfMemberId: null };
    if (!name || !sn) { row.status = 'invalid'; row.reason = 'Nama produk/SN kosong'; }
    else if (!validSn(sn)) { row.status = 'invalid'; row.reason = 'SN tidak terbaca (pastikan kolom SN format Text, bukan notasi ilmiah Excel)'; }
    else if (msisdn && !validMsisdn(msisdn)) { row.status = 'invalid'; row.reason = 'MSISDN tidak terbaca'; }
    else if (seen.has(sn)) { row.status = 'duplicate'; row.reason = 'SN dobel di file'; }
    else if (db.prepare('SELECT id FROM serials WHERE sn = ?').get(sn)) { row.status = 'duplicate'; row.reason = 'SN sudah ada di database'; }
    else if (sfName) {
      const { member, ambiguous } = matchSfMember(sfName);
      if (ambiguous) { row.status = 'invalid'; row.reason = `Nama SF "${sfName}" ambigu (mirip beberapa anggota)`; }
      else if (!member) { row.status = 'invalid'; row.reason = `Nama SF "${sfName}" tidak cocok dengan anggota SF mana pun`; }
      else if (scopeRegency && !sfInRegency(member, scopeRegency)) {
        row.status = 'invalid'; row.reason = `SF "${sfName}" bukan kabupaten ${scopeRegency}, tidak dimasukkan`;
      }
      else row.sfMemberId = member.id;
    } else if (scopeRegency) {
      row.status = 'invalid'; row.reason = 'Nama SF kosong (stok kasir) hanya bisa diupload admin utama';
    }
    if (row.status === 'ok' && !msisdn && /perdana/i.test(name)) warnings.push(`Perdana tanpa MSISDN: ${name} · ${sn}`);
    seen.add(sn);
    rows.push(row);
  }
  return { rows, warnings };
}
app.post('/api/upload/serials-file', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  let records;
  try {
    records = mapColumns(readRows(req.body), {
      name: ['nama produk', 'produk', 'name'],
      sn: ['sn', 'nomor serial', 'serial', 'serial number'],
      msisdn: ['msisdn', 'nomor', 'no hp', 'nomor hp'],
      sf: ['nama sf', 'sf'],
    }).records;
  } catch (e) { return err(res, 400, e.message); }
  const { rows, warnings } = analyzeSerialRows(records, req.user.role === 'gudang' ? req.user.regency : '');
  const okRows = rows.filter((r) => r.status === 'ok');
  const perProduct = {};
  const perSf = {};
  for (const r of okRows) {
    perProduct[r.name] = (perProduct[r.name] || 0) + 1;
    const key = r.sfName || '(stok kasir)';
    perSf[key] = (perSf[key] || 0) + 1;
  }
  const unpriced = [...new Set(okRows.map((r) => r.name))].filter((n) => !priceForProductName(n));
  const summary = {
    total: rows.length, ready: okRows.length,
    invalid: rows.filter((r) => r.status === 'invalid').length,
    duplicate: rows.filter((r) => r.status === 'duplicate').length,
    perProduct, perSf, unpriced, warnings,
    problems: rows.filter((r) => r.status !== 'ok').slice(0, 30),
  };
  if (req.body.preview) return res.json({ ok: true, preview: true, ...summary });
  let inserted = 0;
  const createdProducts = [];
  db.exec('BEGIN');
  try {
    const byProduct = {};
    const moveGroups = new Map(); // "productId|kabupaten" -> qty, untuk tracking per kabupaten
    for (const r of okRows) {
      const { product, created } = findOrCreateProduct(r.name, !!r.msisdn);
      if (created) createdProducts.push(product.name);
      const p = applyPriceBook(product);
      db.prepare('INSERT INTO serials(product_id,sn,msisdn,sf_member_id) VALUES(?,?,?,?)')
        .run(p.id, r.sn, r.msisdn, r.sfMemberId);
      byProduct[p.id] = (byProduct[p.id] || 0) + 1;
      const member = r.sfMemberId ? db.prepare('SELECT regency FROM sf_members WHERE id = ?').get(r.sfMemberId) : null;
      const key = p.id + '|' + (member ? member.regency : '');
      moveGroups.set(key, (moveGroups.get(key) || 0) + 1);
      inserted++;
    }
    for (const [pid, qty] of Object.entries(byProduct)) {
      db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(qty, Number(pid));
    }
    for (const [key, qty] of moveGroups) {
      const [pid, moveRegency] = key.split('|');
      db.prepare('INSERT INTO stock_moves(product_id,type,qty,note,user_id,regency) VALUES(?,?,?,?,?,?)')
        .run(Number(pid), 'masuk', qty, 'Upload SN dari file', req.user.id, moveRegency);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ ok: true, inserted, createdProducts: [...new Set(createdProducts)], ...summary });
});
// Upload SN cara baru: petugas memilih produk (dropdown) dan SF (dropdown),
// lalu hanya mengupload/tempel SN + MSISDN. SN otomatis tercatat sebagai
// produk + SF terpilih, harga mengikuti Database Harga.
app.post('/api/upload/serials-manual', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const productId = Number(req.body.productId);
  const sfMemberId = req.body.sfMemberId ? Number(req.body.sfMemberId) : null;
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product) return err(res, 404, 'Produk tidak ditemukan. Pilih produk dari dropdown.');
  const member = sfMemberId ? db.prepare('SELECT * FROM sf_members WHERE id = ?').get(sfMemberId) : null;
  if (sfMemberId && !member) return err(res, 404, 'Anggota SF tidak ditemukan. Pilih SF dari dropdown.');
  if (req.user.role === 'gudang' && !sfInRegency(member, req.user.regency)) {
    return err(res, 403, `Admin Gudang ${req.user.regency} hanya bisa upload SN untuk SF kabupatennya.`);
  }
  let records;
  if (req.body.dataBase64) {
    // File dua kolom SN | MSISDN (header boleh ada).
    let fileRecords;
    try {
      fileRecords = mapColumns(readRows(req.body), {
        sn: ['sn', 'nomor serial', 'serial', 'serial number'],
        msisdn: ['msisdn', 'nomor', 'no hp', 'nomor hp'],
      }).records;
    } catch (e) { return err(res, 400, e.message); }
    records = fileRecords.map((r) => ({ name: product.name, sn: r.sn, msisdn: r.msisdn, sf: member ? member.name : '' }));
  } else {
    const lines = String(req.body.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    records = lines.map((line) => {
      const parts = line.split(/[\t,;]/).map((s) => s.trim());
      return { name: product.name, sn: parts[0] || '', msisdn: parts[1] || '', sf: member ? member.name : '' };
    });
  }
  const { rows, warnings } = analyzeSerialRows(records, req.user.role === 'gudang' ? req.user.regency : '');
  const okRows = rows.filter((r) => r.status === 'ok');
  const priceEntry = priceForProductName(product.name);
  const priceInfo = {
    productName: product.name, sfName: member ? member.name : '(stok kasir)',
    price: priceEntry ? priceEntry.price : product.price,
    cost: priceEntry ? priceEntry.cost : product.cost,
    priced: !!priceEntry,
  };
  if (req.body.preview) {
    return res.json({ ok: true, preview: true, total: rows.length, ready: okRows.length,
      invalid: rows.filter((r) => r.status === 'invalid').length,
      duplicate: rows.filter((r) => r.status === 'duplicate').length,
      warnings, ...priceInfo, problems: rows.filter((r) => r.status !== 'ok').slice(0, 30) });
  }
  db.exec('BEGIN');
  try {
    applyPriceBook(product);
    for (const r of okRows) {
      db.prepare('INSERT INTO serials(product_id,sn,msisdn,sf_member_id) VALUES(?,?,?,?)').run(productId, r.sn, r.msisdn, sfMemberId);
    }
    if (okRows.length) {
      db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(okRows.length, productId);
      db.prepare('INSERT INTO stock_moves(product_id,type,qty,note,user_id,regency) VALUES(?,?,?,?,?,?)')
        .run(productId, 'masuk', okRows.length, 'Upload SN manual', req.user.id, member ? member.regency : '');
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ ok: true, inserted: okRows.length, skipped: rows.length - okRows.length, ...priceInfo });
});

// ---------- Database Outlet (admin & Admin Gudang) ----------
app.get('/api/outlets', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const regency = gudangRegency(req);
  const sf = clean(req.query.sf);
  const q = clean(req.query.q);
  let rows = db.prepare(
    `SELECT o.*, m.name member_name FROM outlets o LEFT JOIN sf_members m ON m.id = o.sf_member_id
     WHERE (? = '' OR o.sf_name = ? OR m.name = ?)
       AND (? = '' OR o.name LIKE '%' || ? || '%' OR o.external_id LIKE '%' || ? || '%')
     ORDER BY o.name`
  ).all(sf, sf, sf, q, q, q);
  if (regency) rows = rows.filter((o) => regKey(o.regency) === regKey(regency));
  const all = db.prepare('SELECT regency, sf_name FROM outlets').all()
    .filter((o) => !regency || regKey(o.regency) === regKey(regency));
  const sfNames = [...new Set(all.map((o) => o.sf_name).filter(Boolean))].sort();
  const regencies = [...new Set(db.prepare("SELECT regency FROM outlets WHERE regency <> ''").all().map((r) => r.regency))].sort();
  res.json({ ok: true, outlets: rows.slice(0, 500), total: all.length, sfNames, regency, regencies });
});
app.post('/api/outlets', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  const b = req.body;
  const id = b.id ? Number(b.id) : null;
  const name = clean(b.name), sfName = clean(b.sfName);
  if (!name) return err(res, 400, 'Nama outlet wajib diisi.');
  if (req.user.role === 'gudang') {
    if (id) {
      const old = db.prepare('SELECT * FROM outlets WHERE id = ?').get(id);
      if (!old || regKey(old.regency) !== regKey(req.user.regency)) {
        return err(res, 403, 'Outlet ini bukan kabupaten Anda.');
      }
    }
    b.regency = req.user.regency; // kabupaten dipaksa server
  }
  const { member } = matchSfMember(sfName);
  if (req.user.role === 'gudang' && member && !sfInRegency(member, req.user.regency)) {
    return err(res, 403, `SF "${sfName}" bukan kabupaten ${req.user.regency}.`);
  }
  // NO RS: bila tidak dikirim saat ubah, nilai tersimpan dipertahankan.
  let noRs = clean(b.noRs);
  if (id && b.noRs === undefined) {
    const old = db.prepare('SELECT no_rs FROM outlets WHERE id = ?').get(id);
    noRs = old ? old.no_rs : '';
  }
  const fields = [clean(b.externalId), name, clean(b.regency), member ? member.id : null, sfName, clean(b.address), noRs, b.active === false ? 0 : 1];
  if (id) {
    db.prepare('UPDATE outlets SET external_id=?,name=?,regency=?,sf_member_id=?,sf_name=?,address=?,no_rs=?,active=? WHERE id=?').run(...fields, id);
    return res.json({ ok: true, id });
  }
  const info = db.prepare('INSERT INTO outlets(external_id,name,regency,sf_member_id,sf_name,address,no_rs,active) VALUES(?,?,?,?,?,?,?,?)').run(...fields);
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});
app.delete('/api/outlets/:id', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  if (req.user.role === 'gudang') {
    const old = db.prepare('SELECT * FROM outlets WHERE id = ?').get(Number(req.params.id));
    if (!old || regKey(old.regency) !== regKey(req.user.regency)) {
      return err(res, 403, 'Outlet ini bukan kabupaten Anda.');
    }
  }
  db.prepare('DELETE FROM outlets WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
app.post('/api/upload/outlets', requireRole('admin', 'gudang'), (req, res) => {
  if (!requireGudangRegency(req, res)) return;
  let records;
  try {
    records = mapColumns(readRows(req.body), {
      externalId: ['id', 'id outlet', 'kode outlet'],
      name: ['nama outlet', 'outlet', 'nama'],
      regency: ['kabupaten', 'regency'],
      sf: ['nama sf', 'sf'],
      noRs: ['no rs', 'no. rs', 'no_rs', 'nors', 'rs'],
    }).records;
  } catch (e) { return err(res, 400, e.message); }
  const scope = req.user.role === 'gudang' ? req.user.regency : '';
  const named = records.filter((r) => r.name);
  const valid = scope ? named.filter((r) => regKey(r.regency) === regKey(scope)) : named;
  const skippedOtherRegency = named.length - valid.length;
  if (req.body.preview) {
    return res.json({ ok: true, preview: true, total: records.length, valid: valid.length,
      skippedOtherRegency, regency: scope, sample: valid.slice(0, 10) });
  }
  let inserted = 0, updated = 0, existing = 0;
  const createdMembers = [];
  db.exec('BEGIN');
  try {
    // Anggota SF otomatis dari Nama SF di file.
    const memberByName = new Map();
    for (const r of valid) {
      const sfName = clean(r.sf);
      if (!sfName || memberByName.has(sfName)) continue;
      const { member, ambiguous } = matchSfMember(sfName);
      if (member) memberByName.set(sfName, member.id);
      else if (!ambiguous) {
        const info = db.prepare('INSERT INTO sf_members(name,regency) VALUES(?,?)').run(sfName, clean(r.regency));
        memberByName.set(sfName, Number(info.lastInsertRowid));
        createdMembers.push(sfName);
      } else memberByName.set(sfName, null);
    }
    for (const r of valid) {
      const sfName = clean(r.sf);
      const memberId = sfName ? (memberByName.get(sfName) ?? null) : null;
      // Cocokkan baris yang sama persis (ID+nama+kabupaten+SF) agar upload ulang tidak dobel.
      // Nama sama tetapi beda ID/pemilik/SF tetap outlet terpisah — tidak ada baris dilewati.
      const same = db.prepare(
        'SELECT * FROM outlets WHERE external_id = ? AND name = ? AND regency = ? AND sf_name = ? ORDER BY id'
      ).all(clean(r.externalId), clean(r.name), clean(r.regency), sfName);
      const noRs = clean(r.noRs);
      const unlinked = same.find((o) => !o.sf_member_id && memberId);
      if (unlinked) {
        // Kolom NO RS kosong (format lama 4 kolom) tidak menghapus nilai tersimpan.
        db.prepare('UPDATE outlets SET sf_member_id = ?, no_rs = CASE WHEN ? <> \'\' THEN ? ELSE no_rs END WHERE id = ?')
          .run(memberId, noRs, noRs, unlinked.id);
        updated++;
      } else if (same.length) {
        if (noRs && same[0].no_rs !== noRs) {
          db.prepare('UPDATE outlets SET no_rs = ? WHERE id = ?').run(noRs, same[0].id);
          updated++;
        } else existing++;
      } else {
        db.prepare('INSERT INTO outlets(external_id,name,regency,sf_member_id,sf_name,no_rs) VALUES(?,?,?,?,?,?)')
          .run(clean(r.externalId), clean(r.name), clean(r.regency), memberId, sfName, noRs);
        inserted++;
      }
    }
    // Ikat outlet lama yang Nama SF-nya kini sudah punya anggota.
    for (const [sfName, memberId] of memberByName.entries()) {
      if (memberId) db.prepare('UPDATE outlets SET sf_member_id = ? WHERE sf_name = ? AND sf_member_id IS NULL').run(memberId, sfName);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ ok: true, inserted, updated, existing, createdMembers, skippedOtherRegency, total: records.length });
});

// ---------- Jualan SF ----------
function resolveSfForUser(req, res) {
  // SF login: dirinya sendiri. Admin: boleh memilih SF (?sfMemberId= / body.sfMemberId).
  if (req.user.role === 'sf') {
    if (!req.user.sf_member_id) { err(res, 400, 'Akun SF ini belum dikaitkan ke anggota SF. Hubungi admin.'); return null; }
    return req.user.sf_member_id;
  }
  const id = Number(req.query.sfMemberId || req.body.sfMemberId || 0);
  if (!id) { err(res, 400, 'Pilih SF terlebih dahulu.'); return null; }
  return id;
}
app.get('/api/sf/context', requireRole('admin', 'sf'), (req, res) => {
  const sfMembers = isAdminRole(req.user)
    ? db.prepare('SELECT * FROM sf_members WHERE active = 1 ORDER BY name').all() : [];
  res.json({ ok: true, sfMembers, mySfMemberId: req.user.sf_member_id });
});
app.get('/api/sf/outlets', requireRole('admin', 'sf'), (req, res) => {
  const sfId = resolveSfForUser(req, res); if (!sfId) return;
  const q = clean(req.query.q);
  const rows = db.prepare(
    `SELECT id, external_id, name, regency, sf_member_id, sf_name, address, active, created_at
     FROM outlets WHERE sf_member_id = ? AND active = 1
     AND (? = '' OR name LIKE '%' || ? || '%' OR external_id LIKE '%' || ? || '%')
     ORDER BY name LIMIT 300`
  ).all(sfId, q, q, q);
  res.json({ ok: true, outlets: rows });
});
app.get('/api/sf/products', requireRole('admin', 'sf'), (req, res) => {
  const sfId = resolveSfForUser(req, res); if (!sfId) return;
  const products = db.prepare(
    `SELECT p.id, p.name, p.category, p.brand, p.price,
       (SELECT COUNT(*) FROM serials s WHERE s.product_id = p.id AND s.sf_member_id = ? AND s.status = 'available') available
     FROM products p WHERE p.active = 1 ORDER BY p.category, p.name`
  ).all(sfId);
  res.json({ ok: true, products });
});
app.get('/api/sf/serials', requireRole('admin', 'sf'), (req, res) => {
  const sfId = resolveSfForUser(req, res); if (!sfId) return;
  const rows = db.prepare(
    "SELECT id,sn,msisdn FROM serials WHERE product_id = ? AND sf_member_id = ? AND status = 'available' ORDER BY id LIMIT 500"
  ).all(Number(req.query.productId), sfId);
  res.json({ ok: true, serials: rows });
});
function saleRowsWithSerials(where, params) {
  const sales = db.prepare(
    `SELECT s.*, m.name sf_name FROM sales s LEFT JOIN sf_members m ON m.id = s.sf_member_id
     WHERE ${where} ORDER BY s.id DESC`
  ).all(...params);
  const serialStmt = db.prepare('SELECT sn, msisdn FROM serials WHERE sale_id = ? ORDER BY id');
  for (const s of sales) s.serials = serialStmt.all(s.id);
  return sales;
}
app.get('/api/sf/sales', requireRole('admin', 'sf'), (req, res) => {
  const sfId = resolveSfForUser(req, res); if (!sfId) return;
  const sales = saleRowsWithSerials('s.sf_member_id = ?', [sfId]).slice(0, 200);
  const today = todayWita();
  const agg = db.prepare(
    `SELECT COALESCE(SUM(qty),0) qty, COALESCE(SUM(total),0) total,
       COALESCE(SUM(CASE WHEN payment_method='Tunai' THEN total ELSE 0 END),0) tunai,
       COALESCE(SUM(CASE WHEN payment_method='Transfer' THEN total ELSE 0 END),0) transfer,
       COALESCE(SUM(CASE WHEN payment_method='Finpay' THEN total ELSE 0 END),0) finpay
     FROM sales WHERE sf_member_id = ? AND sale_date = ?`
  ).get(sfId, today);
  res.json({ ok: true, sales, today, todayAgg: agg });
});
// Data cetak bukti satu transaksi (satu kunjungan outlet): rincian produk
// lengkap SN/MSISDN + kop. Hak akses mengikuti role: admin semua, SF hanya
// penjualannya sendiri, kasir/Admin Gudang hanya kabupaten tugasnya.
app.get('/api/print/visit/:group', requireRole(), (req, res) => {
  const sales = saleRowsWithSerials('s.visit_group = ?', [clean(req.params.group)])
    .sort((a, b) => a.id - b.id);
  if (!sales.length) return err(res, 404, 'Penjualan tidak ditemukan.');
  const first = sales[0];
  const u = req.user;
  if (u.role === 'sf' && first.sf_member_id !== u.sf_member_id) {
    return err(res, 403, 'Ini bukan penjualan Anda.');
  }
  if (u.role === 'kasir' || u.role === 'gudang') {
    if (!clean(u.regency)) {
      return err(res, 403, `Kabupaten tugas ${u.role === 'gudang' ? 'Admin Gudang' : 'kasir'} belum diatur admin.`);
    }
    if (regKey(first.regency) !== regKey(u.regency)) {
      return err(res, 403, 'Transaksi ini bukan dari kabupaten tugas Anda.');
    }
  }
  res.json({
    ok: true, printSettings: printSettings(), sales,
    total: sales.reduce((a, s) => a + s.total, 0),
    qty: sales.reduce((a, s) => a + s.qty, 0),
  });
});
function validatePayment(method) {
  const m = clean(method) || 'Tunai';
  if (!['Tunai', 'Transfer', 'Finpay'].includes(m)) throw new Error('Metode pembayaran harus Tunai, Transfer, atau Finpay.');
  return m;
}
// Catat penjualan multi-produk di satu outlet. items: [{productId, qty, serialIds?}]
function recordSfSale(user, sfId, outletId, items, paymentMethod, note, priceOverrides = {}) {
  const outlet = db.prepare('SELECT * FROM outlets WHERE id = ?').get(outletId);
  if (!outlet) throw new Error('Outlet tidak ditemukan.');
  if (outlet.sf_member_id !== sfId) throw new Error('Outlet ini bukan milik SF tersebut.');
  if (!Array.isArray(items) || !items.length) throw new Error('Tambahkan minimal satu produk.');
  const productIds = items.map((i) => Number(i.productId));
  if (new Set(productIds).size !== productIds.length) {
    throw new Error('Produk yang sama tidak bisa dobel dalam satu kunjungan. Gabungkan jumlahnya di satu baris.');
  }
  const allSerialIds = items.flatMap((i) => (Array.isArray(i.serialIds) ? i.serialIds.map(Number) : []));
  if (new Set(allSerialIds).size !== allSerialIds.length) throw new Error('SN yang sama tidak bisa dipilih dua kali.');
  const group = crypto.randomUUID();
  const today = todayWita();
  const saleIds = [];
  for (const item of items) {
    const product = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(Number(item.productId));
    if (!product) throw new Error('Produk tidak ditemukan.');
    let serials;
    if (Array.isArray(item.serialIds) && item.serialIds.length) {
      serials = item.serialIds.map((id) => db.prepare('SELECT * FROM serials WHERE id = ?').get(Number(id)));
      for (const s of serials) {
        if (!s || s.product_id !== product.id || s.sf_member_id !== sfId || s.status !== 'available') {
          throw new Error(`SN ${s ? s.sn : ''} tidak tersedia untuk SF ini.`);
        }
      }
    } else {
      const qty = toInt(item.qty);
      if (qty < 1) throw new Error(`Jumlah ${product.name} minimal 1.`);
      serials = db.prepare(
        "SELECT * FROM serials WHERE product_id = ? AND sf_member_id = ? AND status = 'available' ORDER BY id LIMIT ?"
      ).all(product.id, sfId, qty);
      if (serials.length < qty) throw new Error(`SN ${product.name} milik SF ini hanya tersedia ${serials.length}.`);
    }
    const qty = serials.length;
    // Snapshot harga jual + modal saat transaksi: perubahan harga sesudahnya
    // tidak mengubah penjualan/rekap/laporan lama. Saat edit kunjungan lama,
    // snapshot harga asal dipertahankan (priceOverrides).
    const priced = applyPriceBook(product);
    const snap = priceOverrides[product.id] || { unitPrice: priced.price, unitCost: priced.cost };
    const info = db.prepare(
      `INSERT INTO sales(visit_group,sf_member_id,outlet_id,outlet_name,regency,product_id,product_name,category,
         qty,unit_price,unit_cost,total,payment_method,note,sold_by,sale_date)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(group, sfId, outlet.id, outlet.name, outlet.regency, product.id, product.name, product.category,
      qty, snap.unitPrice, snap.unitCost, qty * snap.unitPrice, paymentMethod, note, user.id, today);
    const saleId = Number(info.lastInsertRowid);
    for (const s of serials) db.prepare("UPDATE serials SET status = 'sold', sale_id = ? WHERE id = ?").run(saleId, s.id);
    db.prepare('UPDATE products SET stock = MAX(stock - ?, 0) WHERE id = ?').run(qty, product.id);
    saleIds.push(saleId);
  }
  return { group, saleIds };
}
app.post('/api/sf/sales', requireRole('admin', 'sf'), (req, res) => {
  const sfId = resolveSfForUser(req, res); if (!sfId) return;
  try {
    const method = validatePayment(req.body.paymentMethod);
    db.exec('BEGIN');
    const result = recordSfSale(req.user, sfId, Number(req.body.outletId), req.body.items, method, clean(req.body.note));
    db.exec('COMMIT');
    res.json({ ok: true, ...result });
  } catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} return err(res, 400, e.message); }
});
function loadVisit(group) {
  return db.prepare('SELECT * FROM sales WHERE visit_group = ? ORDER BY id').all(group);
}
function assertCanEditVisit(req, visit) {
  if (!visit.length) throw new Error('Penjualan tidak ditemukan.');
  if (req.user.role === 'sf') {
    if (visit[0].sf_member_id !== req.user.sf_member_id) throw new Error('Ini bukan penjualan Anda.');
    if (visit[0].sale_date !== todayWita()) throw new Error('Penjualan hari sebelumnya sudah terkunci. Hubungi admin untuk koreksi.');
  }
}
function releaseVisit(visit, userId = null) {
  for (const s of visit) {
    const serials = db.prepare('SELECT id FROM serials WHERE sale_id = ?').all(s.id);
    for (const ser of serials) db.prepare("UPDATE serials SET status = 'available', sale_id = NULL WHERE id = ?").run(ser.id);
    db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(serials.length, s.product_id);
    // Tracking: SN kembali tersedia tercatat sebagai retur bertanggal.
    if (serials.length && s.product_id) {
      const member = s.sf_member_id ? db.prepare('SELECT regency FROM sf_members WHERE id = ?').get(s.sf_member_id) : null;
      db.prepare('INSERT INTO stock_moves(product_id,type,qty,note,user_id,regency) VALUES(?,?,?,?,?,?)')
        .run(s.product_id, 'retur', serials.length, `Retur penjualan ${s.outlet_name || ''}`.trim(), userId,
          member ? member.regency : (s.regency || ''));
    }
    db.prepare('DELETE FROM sales WHERE id = ?').run(s.id);
  }
}
app.put('/api/sf/sales/:group', requireRole('admin', 'sf'), (req, res) => {
  try {
    const visit = loadVisit(req.params.group);
    assertCanEditVisit(req, visit);
    const sfId = visit[0].sf_member_id;
    const method = validatePayment(req.body.paymentMethod);
    const priceOverrides = {};
    for (const r of visit) priceOverrides[r.product_id] = { unitPrice: r.unit_price, unitCost: r.unit_cost };
    db.exec('BEGIN');
    releaseVisit(visit, req.user.id);
    const result = recordSfSale(req.user, sfId, Number(req.body.outletId), req.body.items, method, clean(req.body.note), priceOverrides);
    // Pertahankan tanggal asal bila admin mengoreksi penjualan lama.
    if (visit[0].sale_date !== todayWita()) {
      db.prepare('UPDATE sales SET sale_date = ? WHERE visit_group = ?').run(visit[0].sale_date, result.group);
    }
    db.exec('COMMIT');
    res.json({ ok: true, ...result });
  } catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} return err(res, 400, e.message); }
});
app.delete('/api/sf/sales/:group', requireRole('admin', 'sf'), (req, res) => {
  try {
    const visit = loadVisit(req.params.group);
    assertCanEditVisit(req, visit);
    db.exec('BEGIN');
    releaseVisit(visit, req.user.id);
    db.exec('COMMIT');
    res.json({ ok: true });
  } catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} return err(res, 400, e.message); }
});

// ---------- Menu Kasir & Laporan gudang: transaksi SF per kabupaten ----------
// Dipakai bersama oleh riwayat di layar dan unduhan laporan, supaya
// kabupaten + filter yang berlaku selalu sama persis.
function kasirSales(req) {
  // Server memaksa kabupaten tugas kasir/Admin Gudang; admin boleh memilih.
  const scoped = req.user.role === 'kasir' || req.user.role === 'gudang';
  const regency = scoped ? req.user.regency : clean(req.query.regency);
  if (scoped && !clean(regency)) {
    throw new Error(`Kabupaten tugas ${req.user.role === 'gudang' ? 'Admin Gudang' : 'kasir'} belum diatur admin.`);
  }
  const period = clean(req.query.period) || 'today';
  // Filter pembayaran bisa beberapa metode sekaligus (checkbox):
  // methods=Tunai,Finpay (atau diulang), method lama tetap diterima.
  // Pilihan kosong / semua metode = tanpa filter pembayaran.
  const PAYMENT_METHODS = ['Tunai', 'Transfer', 'Finpay'];
  const rawMethods = []
    .concat(req.query.methods ?? [], req.query.method ?? [])
    .flatMap((v) => String(v).split(','))
    .map((v) => PAYMENT_METHODS.find((m) => m.toLowerCase() === clean(v).toLowerCase()))
    .filter(Boolean);
  const methods = PAYMENT_METHODS.filter((m) => rawMethods.includes(m));
  const method = methods.join(', ');
  const q = clean(req.query.q);
  const today = todayWita();
  let dateCond = '1=1', dateParams = [];
  if (period === 'today') { dateCond = 's.sale_date = ?'; dateParams = [today]; }
  else if (period === 'month') { dateCond = 'substr(s.sale_date,1,7) = substr(?,1,7)'; dateParams = [today]; }
  else if (period === 'date' && clean(req.query.date)) { dateCond = 's.sale_date = ?'; dateParams = [clean(req.query.date)]; }
  const methodCond = (!methods.length || methods.length === PAYMENT_METHODS.length)
    ? '1=1'
    : `s.payment_method IN (${methods.map(() => '?').join(',')})`;
  const where = `(? = '' OR lower(s.regency) = lower(?)) AND ${dateCond}
    AND ${methodCond}
    AND (? = '' OR s.outlet_name LIKE '%' || ? || '%' OR s.product_name LIKE '%' || ? || '%'
         OR EXISTS (SELECT 1 FROM sf_members m WHERE m.id = s.sf_member_id AND m.name LIKE '%' || ? || '%'))`;
  const params = [regency, regency, ...dateParams,
    ...((!methods.length || methods.length === PAYMENT_METHODS.length) ? [] : methods),
    q, q, q, q];
  const sales = saleRowsWithSerials(where, params);
  const visits = new Set(sales.map((s) => s.visit_group));
  const byMethod = (rows, m) => rows.filter((s) => s.payment_method === m).reduce((a, s) => a + s.total, 0);
  const summary = {
    transactions: visits.size,
    qty: sales.reduce((a, s) => a + s.qty, 0),
    total: sales.reduce((a, s) => a + s.total, 0),
    tunai: byMethod(sales, 'Tunai'),
    transfer: byMethod(sales, 'Transfer'),
    finpay: byMethod(sales, 'Finpay'),
  };
  const perSfMap = {};
  for (const s of sales) {
    const key = s.sf_name || '(tanpa SF)';
    perSfMap[key] = perSfMap[key] || { sfName: key, qty: 0, total: 0, tunai: 0, transfer: 0, finpay: 0, transactions: new Set() };
    const r = perSfMap[key];
    r.qty += s.qty; r.total += s.total; r.transactions.add(s.visit_group);
    if (s.payment_method === 'Tunai') r.tunai += s.total;
    else if (s.payment_method === 'Transfer') r.transfer += s.total;
    else if (s.payment_method === 'Finpay') r.finpay += s.total;
  }
  const perSf = Object.values(perSfMap).map((r) => ({ ...r, transactions: r.transactions.size }))
    .sort((a, b) => b.total - a.total);
  return { regency, period, method, methods, q, sales, summary, perSf };
}
app.get('/api/kasir/history', requireRole('admin', 'kasir', 'gudang'), (req, res) => {
  try {
    const { regency, methods, sales, summary, perSf } = kasirSales(req);
    // Daftar pilihan kabupaten hanya untuk admin; kasir/gudang terkunci
    // kabupaten tugasnya sendiri.
    const regencies = isAdminRole(req.user)
      ? db.prepare("SELECT DISTINCT regency FROM outlets WHERE regency <> '' ORDER BY regency").all().map((r) => r.regency)
      : [regency].filter(Boolean);
    res.json({ ok: true, regency, regencies, methods, summary, perSf, sales: sales.slice(0, 300) });
  } catch (e) { return err(res, 400, e.message); }
});
// Data cetak laporan penjualan SF menu Kasir & Laporan Admin Gudang:
// kabupaten + filter yang sama persis dengan riwayat di layar dan CSV,
// lengkap ringkasan per metode, rincian per SF, dan SN/MSISDN tiap baris.
app.get('/api/kasir/laporan', requireRole('admin', 'kasir', 'gudang'), (req, res) => {
  try {
    const { regency, period, methods, q, sales, summary, perSf } = kasirSales(req);
    const shownMethods = (!methods.length || methods.length === 3)
      ? ['Tunai', 'Transfer', 'Finpay'] : methods;
    const periodLabel = { today: 'Hari ini', month: 'Bulan ini', date: clean(req.query.date) || 'Pilih tanggal', all: 'Semua' }[period] || period;
    res.json({
      ok: true, printSettings: printSettings(), regency, period, periodLabel,
      methods, shownMethods, q, summary, perSf,
      sales: [...sales].reverse(),
    });
  } catch (e) { return err(res, 400, e.message); }
});
// Laporan penjualan SF (CSV untuk Excel) menu Kasir & Laporan Admin Gudang:
// kabupaten dipaksa server untuk kasir/gudang, admin mengunduh kabupaten
// pilihannya lewat menu Kasir; filter aktif ikut berlaku.
app.get('/api/kasir/laporan.csv', requireRole('admin', 'kasir', 'gudang'), (req, res) => {
  try {
    const { regency, period, methods, q, sales, summary } = kasirSales(req);
    const shownMethods = (!methods.length || methods.length === 3)
      ? ['Tunai', 'Transfer', 'Finpay'] : methods;
    const methodLabel = shownMethods.length === 3 ? 'Semua metode' : shownMethods.join(' + ');
    const periodLabel = { today: 'Hari ini', month: 'Bulan ini', date: clean(req.query.date) || 'Pilih tanggal', all: 'Semua' }[period] || period;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['Laporan Penjualan SF'].map(esc).join(','),
      ['Kabupaten', regency || 'Semua kabupaten'].map(esc).join(','),
      ['Periode', periodLabel].map(esc).join(','),
      ['Metode Pembayaran', methodLabel].map(esc).join(','),
      ...(q ? [['Pencarian', q].map(esc).join(',')] : []),
      ['Total Transaksi', summary.transactions].map(esc).join(','),
      ['Total Qty', summary.qty].map(esc).join(','),
      ['Total Uang', summary.total].map(esc).join(','),
      ...shownMethods.map((m) => [`Total ${m}`,
        m === 'Tunai' ? summary.tunai : m === 'Transfer' ? summary.transfer : summary.finpay].map(esc).join(',')),
      '',
      'Tanggal,Nama SF,Outlet,NO RS,Kabupaten,Produk,Tipe,Qty,Harga Satuan,Harga Modal Satuan,Total,Total Modal,Metode Pembayaran,SN,MSISDN,Catatan',
    ];
    // NO RS diambil dari database outlet saat unduh (tidak tampil di layar/print).
    const noRsByOutlet = new Map(db.prepare('SELECT id, no_rs FROM outlets').all().map((o) => [o.id, o.no_rs]));
    for (const s of [...sales].reverse()) {
      lines.push([s.sale_date, s.sf_name || '', s.outlet_name, noRsByOutlet.get(s.outlet_id) || '', s.regency, s.product_name, s.category, s.qty,
        s.unit_price, s.unit_cost, s.total, s.qty * s.unit_cost, s.payment_method,
        s.serials.map((x) => x.sn).join(' '), s.serials.map((x) => x.msisdn).filter(Boolean).join(' '), s.note].map(esc).join(','));
    }
    const slug = (regency || 'semua-kabupaten').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="laporan-penjualan-${slug}-${todayWita()}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  } catch (e) { return err(res, 400, e.message); }
});

// ---------- Tim SF: rekap + CSV ----------
app.get('/api/recap', requireRole('admin'), (req, res) => {
  const month = clean(req.query.month) || todayWita().slice(0, 7);
  const base = 'substr(s.sale_date,1,7) = ?';
  const perSf = db.prepare(
    `SELECT m.name label, SUM(s.qty) qty, SUM(s.total) total FROM sales s
     LEFT JOIN sf_members m ON m.id = s.sf_member_id WHERE ${base} GROUP BY m.name ORDER BY qty DESC`
  ).all(month);
  const perRegency = db.prepare(
    `SELECT s.regency label, SUM(s.qty) qty, SUM(s.total) total FROM sales s WHERE ${base} GROUP BY s.regency ORDER BY qty DESC`
  ).all(month);
  const perType = db.prepare(
    `SELECT s.category label, SUM(s.qty) qty, SUM(s.total) total FROM sales s WHERE ${base} GROUP BY s.category ORDER BY qty DESC`
  ).all(month);
  const perOutlet = db.prepare(
    `SELECT s.outlet_name label, SUM(s.qty) qty, SUM(s.total) total FROM sales s WHERE ${base} GROUP BY s.outlet_name ORDER BY qty DESC LIMIT 100`
  ).all(month);
  const perMethod = db.prepare(
    `SELECT s.payment_method label, SUM(s.qty) qty, SUM(s.total) total FROM sales s WHERE ${base} GROUP BY s.payment_method ORDER BY qty DESC`
  ).all(month);
  const daily = db.prepare(
    `SELECT s.sale_date label, SUM(s.qty) qty, SUM(s.total) total FROM sales s WHERE ${base} GROUP BY s.sale_date ORDER BY s.sale_date`
  ).all(month);
  res.json({ ok: true, month, perSf, perRegency, perType, perOutlet, perMethod, daily });
});
app.get('/api/recap.csv', requireRole('admin'), (req, res) => {
  const month = clean(req.query.month) || todayWita().slice(0, 7);
  const sales = saleRowsWithSerials('substr(s.sale_date,1,7) = ?', [month]).reverse();
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['Tanggal,Nama SF,Outlet,Kabupaten,Produk,Tipe,Qty,Harga Satuan,Harga Modal Satuan,Total,Total Modal,Metode Pembayaran,SN,MSISDN,Catatan'];
  for (const s of sales) {
    lines.push([s.sale_date, s.sf_name || '', s.outlet_name, s.regency, s.product_name, s.category, s.qty,
      s.unit_price, s.unit_cost, s.total, s.qty * s.unit_cost, s.payment_method,
      s.serials.map((x) => x.sn).join(' '), s.serials.map((x) => x.msisdn).filter(Boolean).join(' '), s.note].map(esc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="rekap-penjualan-${month}.csv"`);
  res.send('﻿' + lines.join('\r\n'));
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return err(res, 404, 'Tidak ditemukan.');
  res.sendFile(path.join(ROOT, 'public', 'index.html'));
});
app.listen(PORT, () => {
  console.log(`Aplikasi berjalan di http://localhost:${PORT} (${IS_BUN ? 'Bun' : 'Node.js'})`);
  // Backup harian: cek saat aplikasi mulai, lalu tiap jam. File bertanggal
  // hari ini (WITA) hanya dibuat sekali; hari berikutnya dibuat otomatis.
  runDailyBackup();
  setInterval(runDailyBackup, 60 * 60 * 1000).unref?.();
});
