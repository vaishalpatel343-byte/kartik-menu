// Hotel QR order server - no extra packages needed to run
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = process.env.PORT || 3000;
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || '1234';
const DATA_FILE = path.join(__dirname, 'data.json');
const PUBLIC = path.join(__dirname, 'public');

const defaultMenu = [
  { id: 1, name: 'Paneer Butter Masala', price: 220, category: 'Sabzi', available: true },
  { id: 2, name: 'Dal Tadka', price: 150, category: 'Sabzi', available: true },
  { id: 3, name: 'Butter Naan', price: 40, category: 'Roti', available: true },
  { id: 4, name: 'Tandoori Roti', price: 25, category: 'Roti', available: true },
  { id: 5, name: 'Veg Biryani', price: 200, category: 'Rice', available: true },
  { id: 6, name: 'Jeera Rice', price: 120, category: 'Rice', available: true },
  { id: 7, name: 'Masala Chai', price: 20, category: 'Drinks', available: true },
  { id: 8, name: 'Cold Drink', price: 40, category: 'Drinks', available: true }
];

let db = { menu: defaultMenu, orders: [], nextOrderId: 1 };
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) {}
function save() { try { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); } catch (e) { console.log('Save error', e.message); } }

const clients = new Set();
function broadcast(event, data) {
  const msg = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const res of clients) res.write(msg);
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { resolve({}); } });
  });
}
function isOwner(req, url) {
  return (req.headers['x-pass'] || url.searchParams.get('pass')) === OWNER_PASSWORD;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (p === '/api/menu' && req.method === 'GET') {
    return send(res, 200, db.menu);
  }
  if (p === '/api/order' && req.method === 'POST') {
    const body = await readBody(req);
    const lines = [];
    let total = 0;
    for (const it of body.items || []) {
      const m = db.menu.find((x) => x.id === it.id && x.available);
      const qty = parseInt(it.qty, 10);
      if (m && qty > 0 && qty <= 50) {
        lines.push({ name: m.name, price: m.price, qty });
        total += m.price * qty;
      }
    }
    if (!lines.length) return send(res, 400, { error: 'Koi item nahi chuna' });
    const order = {
      id: db.nextOrderId++,
      table: String(body.table || '?').slice(0, 10),
      note: String(body.note || '').slice(0, 200),
      items: lines, total, status: 'new', time: Date.now()
    };
    db.orders.push(order);
    save();
    broadcast('order', order);
    return send(res, 200, { ok: true, id: order.id });
  }
  if (p === '/api/order-status' && req.method === 'GET') {
    const o = db.orders.find((x) => x.id === parseInt(url.searchParams.get('id'), 10));
    return send(res, 200, { status: o ? o.status : 'unknown' });
  }
  if (p === '/api/orders' && req.method === 'GET') {
    if (!isOwner(req, url)) return send(res, 401, { error: 'Wrong password' });
    return send(res, 200, db.orders.slice(-200));
  }
  if (p === '/api/status' && req.method === 'POST') {
    if (!isOwner(req, url)) return send(res, 401, { error: 'Wrong password' });
    const body = await readBody(req);
    const o = db.orders.find((x) => x.id === body.id);
    if (o) { o.status = body.status; save(); broadcast('update', o); }
    return send(res, 200, { ok: true });
  }
  if (p === '/api/menu' && req.method === 'POST') {
    if (!isOwner(req, url)) return send(res, 401, { error: 'Wrong password' });
    const body = await readBody(req);
    if (Array.isArray(body.menu)) {
      let next = Math.max(0, ...body.menu.map((m) => m.id || 0)) + 1;
      db.menu = body.menu.filter((m) => m.name).map((m) => ({
        id: m.id || next++, name: String(m.name).slice(0, 60),
        price: Number(m.price) || 0, category: String(m.category || 'Other').slice(0, 30),
        available: m.available !== false
      }));
      save();
    }
    return send(res, 200, { ok: true, menu: db.menu });
  }
  if (p === '/api/events') {
    if (!isOwner(req, url)) { res.writeHead(401); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 3000\n\n');
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clients.delete(res); clearInterval(ping); });
    return;
  }

  // static files
  let file = p === '/' ? '/menu.html' : p;
  let full = path.normalize(path.join(PUBLIC, file));
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); return res.end('No'); }
  // Agar public folder me file nahi hai, to sirf menu.html / owner.html bahar se uthao
  if (!fs.existsSync(full) && (file === '/menu.html' || file === '/owner.html')) {
    full = path.join(__dirname, file);
  }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(full)] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Server chalu: http://localhost:' + PORT);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list) {
      if (i.family === 'IPv4' && !i.internal) console.log('Phone ke liye: http://' + i.address + ':' + PORT + '/owner.html');
    }
  }
  console.log('Is window ko band mat karna.');
});
