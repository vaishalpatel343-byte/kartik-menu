// Usage: node qr.js http://192.168.1.5:3000 10
// Makes QR images for tables 1..10 in the "qr" folder.
const QRCode = require('qrcode');
const fs = require('fs');
const base = process.argv[2];
const count = parseInt(process.argv[3] || '10', 10);
if (!base) { console.log('Use: node qr.js http://IP:3000 10'); process.exit(1); }
fs.mkdirSync('qr', { recursive: true });
(async () => {
  for (let t = 1; t <= count; t++) {
    const link = base.replace(/\/$/, '') + '/menu.html?table=' + t;
    await QRCode.toFile('qr/table-' + t + '.png', link, { width: 600, margin: 2 });
    console.log('Bana: qr/table-' + t + '.png');
  }
  console.log('Done. "qr" folder kholo aur print karo.');
})();
