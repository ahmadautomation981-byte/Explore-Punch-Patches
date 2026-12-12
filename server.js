// Explore Punch & Patches — local order system. No dependencies: run `node server.js`.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
// On a host with a persistent disk, set STORAGE_DIR to the disk's mount path (e.g. /storage).
const STORAGE = process.env.STORAGE_DIR || ROOT;
const DATA_DIR = path.join(STORAGE, 'data');
const UPLOAD_DIR = path.join(STORAGE, 'uploads');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DB_FILE = path.join(DATA_DIR, 'orders.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const MAX_BODY = 15 * 1024 * 1024; // ~10MB file after base64

const STATUS_STEPS = ['NEW', 'PAYMENT PENDING', 'PAID', 'IN PROCESS', 'READY', 'SHIPPED', 'DELIVERED', 'COMPLETED'];
const ORDER_TYPES = ['Embroidery', 'Logo', 'Patches', 'Digitizing', 'Other'];

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- config / password ----------
const DEFAULT_PASSWORD = process.env.ADMIN_PASSWORD || '123'; // ADMIN_PASSWORD only sets the *first* password
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
function setPassword(pw) {
  config = { version: 2, salt: crypto.randomBytes(16).toString('hex') };
  config.passwordHash = hashPw(pw, config.salt);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}
function checkPassword(pw) {
  const a = Buffer.from(hashPw(pw || '', config.salt), 'hex'), b = Buffer.from(config.passwordHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
let config = {};
try { config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch {}
// Older or missing config → reset to the default password (stored hashed, never in plain text)
if (config.version !== 2 || !config.passwordHash) setPassword(DEFAULT_PASSWORD);

// Logins live in memory only: restarting the app logs everyone out.
// They also expire after 8 hours without activity.
const sessions = new Map(); // token -> last seen (ms)
const fails = new Map();    // ip -> { n: wrong tries, t: window start }
const SESSION_IDLE_MS = 8 * 60 * 60 * 1000;

// ---------- tiny JSON database ----------
function loadOrders() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { return []; }
}
function saveOrders(orders) {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(orders, null, 2));
  fs.renameSync(tmp, DB_FILE); // atomic swap so a crash never corrupts the db
}
function nextId(orders) {
  const max = orders.reduce((m, o) => Math.max(m, parseInt(String(o.orderId).replace(/\D/g, ''), 10) || 0), 0);
  return 'ORD-' + String(max + 1).padStart(4, '0');
}
const clean = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const safeName = (n) => clean(n, 150).replace(/[^\w.\- ()]+/g, '_') || 'file';

// ---------- http helpers ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.pdf': 'application/pdf' };
function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'Content-Type': isObj ? 'application/json' : 'text/plain', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('File is too large (10 MB max).')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch { reject(new Error('Invalid request.')); } });
  });
}
function cookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? m[1] : null;
}
function authed(req) {
  const t = cookie(req, 'ep_session');
  const seen = t && sessions.get(t);
  if (!seen || Date.now() - seen > SESSION_IDLE_MS) { if (t) sessions.delete(t); return false; }
  sessions.set(t, Date.now());
  return true;
}
const redirect = (res, to) => { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' }); res.end(); };
function serveFile(res, file, extra = {}) {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', ...extra });
    res.end(buf);
  });
}
function stats(orders) {
  const s = { total: orders.length, unpaid: 0, active: 0, revenue: 0 };
  STATUS_STEPS.forEach((st) => (s[st] = 0));
  orders.forEach((o) => {
    s[o.status] = (s[o.status] || 0) + 1;
    if (o.paymentStatus === 'Unpaid') s.unpaid++;
    if (!['DELIVERED', 'COMPLETED'].includes(o.status)) s.active++;
    if (o.paymentStatus === 'Paid') s.revenue += Number(o.price) || 0;
  });
  return s;
}
const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';

// ---------- routes ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    // pages
    if (req.method === 'GET' && (p === '/' || p === '/order')) return serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
    // dashboard and login are separate pages; the server decides which one you get
    if (req.method === 'GET' && p === '/admin') {
      if (!authed(req)) return redirect(res, '/login');
      return serveFile(res, path.join(PUBLIC_DIR, 'admin.html'), { 'Cache-Control': 'no-store' });
    }
    if (req.method === 'GET' && p === '/login') {
      if (authed(req)) return redirect(res, '/admin');
      return serveFile(res, path.join(PUBLIC_DIR, 'login.html'), { 'Cache-Control': 'no-store' });
    }
    if (req.method === 'GET' && p.startsWith('/public/')) {
      const f = path.join(PUBLIC_DIR, path.normalize(p.slice(8)).replace(/^(\.\.[/\\])+/, ''));
      if (!f.startsWith(PUBLIC_DIR)) return send(res, 403, 'Forbidden');
      return serveFile(res, f);
    }

    // public: meta + submit order
    if (req.method === 'GET' && p === '/api/meta') return send(res, 200, { statusSteps: STATUS_STEPS, orderTypes: ORDER_TYPES });
    if (req.method === 'POST' && p === '/api/orders') {
      const d = await readJson(req);
      if (!clean(d.name) || !clean(d.phone) || !clean(d.orderType) || !clean(d.description))
        return send(res, 400, { error: 'Fill in name, phone, order type and description.' });
      const orders = loadOrders();
      const orderId = nextId(orders);
      const now = new Date().toISOString();
      let fileName = '', filePath = '';
      if (d.fileBase64 && d.fileName) {
        const dir = path.join(UPLOAD_DIR, orderId);
        fs.mkdirSync(dir, { recursive: true });
        fileName = safeName(d.fileName);
        fs.writeFileSync(path.join(dir, fileName), Buffer.from(String(d.fileBase64).split('base64,').pop(), 'base64'));
        filePath = orderId + '/' + fileName;
      }
      const order = {
        orderId, timestamp: now, name: clean(d.name, 200), business: clean(d.business, 200),
        phone: clean(d.phone, 60), email: clean(d.email, 200), address: clean(d.address, 500),
        orderType: ORDER_TYPES.includes(d.orderType) ? d.orderType : 'Other', description: clean(d.description),
        quantity: clean(d.quantity, 20), price: clean(d.price, 20), deadline: clean(d.deadline, 20),
        fileName, filePath, notes: clean(d.notes), status: 'NEW', paymentStatus: 'Unpaid',
        trackingNumber: '', lastUpdated: now, history: [{ status: 'NEW', at: now }],
      };
      orders.push(order);
      saveOrders(orders);
      return send(res, 201, { orderId });
    }

    // auth
    if (req.method === 'POST' && p === '/api/login') {
      const { password } = await readJson(req);
      const ip = req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress;
      const f = fails.get(ip) || { n: 0, t: Date.now() };
      if (Date.now() - f.t > 10 * 60 * 1000) { f.n = 0; f.t = Date.now(); }
      if (f.n >= 5) return send(res, 429, { error: 'Too many wrong tries. Wait 10 minutes and try again.' });
      if (!checkPassword(password)) { f.n++; fails.set(ip, f); }
      if (!checkPassword(password)) return send(res, 401, { error: 'That password isn’t right.' });
      const token = crypto.randomBytes(24).toString('hex');
      sessions.set(token, Date.now());
      // no Max-Age: the cookie is dropped when the browser closes
      return send(res, 200, { ok: true }, { 'Set-Cookie': `ep_session=${token}; HttpOnly; SameSite=Strict; Path=/${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}` });
    }
    if (req.method === 'POST' && p === '/api/logout') {
      sessions.delete(cookie(req, 'ep_session'));
      return send(res, 200, { ok: true }, { 'Set-Cookie': 'ep_session=; Max-Age=0; Path=/' });
    }

    // everything below needs admin login
    if (p.startsWith('/api/') || p.startsWith('/files/')) {
      if (!authed(req)) return send(res, 401, { error: 'Log in first.' });
    }
    if (req.method === 'POST' && p === '/api/password') {
      const { current, next } = await readJson(req);
      if (!checkPassword(current)) return send(res, 400, { error: 'Your current password isn’t right.' });
      if (!next || String(next).length < 3) return send(res, 400, { error: 'Use at least 3 characters for the new password.' });
      setPassword(String(next));
      // log out every other device, keep this one signed in
      const mine = cookie(req, 'ep_session');
      for (const t of sessions.keys()) if (t !== mine) sessions.delete(t);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && p === '/api/orders') {
      const orders = loadOrders().slice().reverse();
      return send(res, 200, { stats: stats(orders), orders });
    }
    if (req.method === 'GET' && p === '/api/export.csv') {
      const orders = loadOrders();
      const keys = ['orderId', 'timestamp', 'name', 'business', 'phone', 'email', 'address', 'orderType', 'description', 'quantity', 'price', 'deadline', 'fileName', 'notes', 'status', 'paymentStatus', 'trackingNumber', 'lastUpdated'];
      const csv = [keys.join(','), ...orders.map((o) => keys.map((k) => csvCell(o[k])).join(','))].join('\n');
      return send(res, 200, csv, { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="orders.csv"' });
    }
    const m = p.match(/^\/api\/orders\/(ORD-\d+)$/);
    if (m && req.method === 'PATCH') {
      const u = await readJson(req);
      const orders = loadOrders();
      const o = orders.find((x) => x.orderId === m[1]);
      if (!o) return send(res, 404, { error: 'Order not found.' });
      const now = new Date().toISOString();
      if (u.status && STATUS_STEPS.includes(u.status) && u.status !== o.status) {
        o.status = u.status; o.history.push({ status: u.status, at: now });
      }
      if (['Paid', 'Unpaid'].includes(u.paymentStatus)) o.paymentStatus = u.paymentStatus;
      if (typeof u.trackingNumber === 'string') o.trackingNumber = clean(u.trackingNumber, 100);
      if (typeof u.notes === 'string') o.notes = clean(u.notes);
      if (u.price !== undefined) o.price = clean(u.price, 20);
      o.lastUpdated = now;
      saveOrders(orders);
      return send(res, 200, { order: o });
    }
    if (m && req.method === 'DELETE') {
      const orders = loadOrders();
      const i = orders.findIndex((x) => x.orderId === m[1]);
      if (i < 0) return send(res, 404, { error: 'Order not found.' });
      orders.splice(i, 1);
      saveOrders(orders);
      fs.rmSync(path.join(UPLOAD_DIR, m[1]), { recursive: true, force: true });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && p.startsWith('/files/')) {
      const f = path.join(UPLOAD_DIR, decodeURIComponent(p.slice(7)));
      if (!f.startsWith(UPLOAD_DIR + path.sep)) return send(res, 403, 'Forbidden');
      return serveFile(res, f, { 'Content-Disposition': `inline; filename="${path.basename(f)}"` });
    }
    send(res, 404, { error: 'Not found' });
  } catch (err) {
    send(res, 400, { error: err.message || 'Something went wrong.' });
  }
});

server.listen(PORT, () => {
  console.log(`\n  Explore Punch & Patches is running\n`);
  console.log(`  Order form  →  http://localhost:${PORT}`);
  console.log(`  Dashboard   →  http://localhost:${PORT}/login`);
  console.log(`  Forgot the password? Delete data/config.json and restart — it goes back to ${DEFAULT_PASSWORD}.\n`);
  console.log(`  Orders saved to  ${DB_FILE}`);
  console.log(`  Files saved to   ${UPLOAD_DIR}\n`);
});
