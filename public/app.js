'use strict';
/* Aplikasi Penjualan Perdana & Voucher Telkomsel — frontend vanilla JS. */
const $app = document.getElementById('app');
const $tabbar = document.getElementById('tabbar');
const $toast = document.getElementById('toast');
let state = { user: null, needsSetup: false, tab: 'login', turnstile: { enabled: false, siteKey: '' },
  pwaName: { name: 'Aplikasi Penjualan Perdana & Voucher Telkomsel', shortName: 'Perdana Telkomsel' } };
const isAdminRole = () => !!state.user && (state.user.role === 'admin' || state.user.role === 'superadmin');
let token = localStorage.getItem('token') || '';

// ---------- Tema Terang/Gelap (tersimpan di perangkat) ----------
function currentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}
function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('tema', t); } catch (e) { /* abaikan */ }
  document.querySelectorAll('[data-theme-choice]').forEach((b) =>
    b.classList.toggle('active', b.dataset.themeChoice === t));
  const btn = document.getElementById('btn-theme');
  if (btn) btn.innerHTML = t === 'light' ? '🌙<span class="btn-label"> Gelap</span>' : '☀️<span class="btn-label"> Terang</span>';
}
function themeToggleHtml() {
  const t = currentTheme();
  return `<div class="theme-toggle" role="group" aria-label="Pilihan tema">
    <button type="button" data-theme-choice="light" class="${t === 'light' ? 'active' : ''}">☀️ Terang</button>
    <button type="button" data-theme-choice="dark" class="${t === 'dark' ? 'active' : ''}">🌙 Gelap</button>
  </div>`;
}
function bindThemeToggle() {
  document.querySelectorAll('[data-theme-choice]').forEach((b) =>
    b.addEventListener('click', () => applyTheme(b.dataset.themeChoice)));
}
applyTheme(currentTheme());

// ---------- PWA: pasang aplikasi di HP ----------
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  document.querySelectorAll('.btn-install-app').forEach((b) => { b.hidden = false; });
});
window.addEventListener('appinstalled', () => { deferredInstallPrompt = null; toast('Aplikasi terpasang di layar utama HP.'); });
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
function installStepsHtml() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return ios
    ? '<ol class="install-steps"><li>Buka alamat aplikasi ini di Safari.</li><li>Ketuk tombol <b>Bagikan</b> (kotak dengan panah ke atas).</li><li>Pilih <b>Tambahkan ke Layar Utama</b>, lalu ketuk <b>Tambah</b>.</li></ol>'
    : '<ol class="install-steps"><li>Buka alamat aplikasi ini di Chrome Android.</li><li>Ketuk menu <b>⋮</b> di kanan atas.</li><li>Pilih <b>Instal aplikasi</b> atau <b>Tambahkan ke layar utama</b>.</li></ol>';
}
function installCardHtml() {
  if (isStandalone()) return '';
  return `<div class="install-card">
    <img src="/icon-192.png" alt="" width="44" height="44">
    <div class="grow"><b>Pasang aplikasi di HP</b>
    <div class="small muted">Ikon ${esc(state.pwaName.shortName)} di layar utama, dibuka layar penuh seperti aplikasi.</div>
    ${installStepsHtml()}</div>
    <button type="button" class="primary small btn-install-app" ${deferredInstallPrompt ? '' : 'hidden'}>Pasang aplikasi</button>
  </div>`;
}
async function promptInstall() {
  if (!deferredInstallPrompt) return toast('Gunakan menu browser untuk memasang aplikasi, ikuti langkah di kartu pasang.');
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice.catch(() => {});
  deferredInstallPrompt = null;
}
function bindInstallButtons() {
  document.querySelectorAll('.btn-install-app').forEach((b) =>
    b.addEventListener('click', promptInstall));
}
function showInstallSheet() {
  document.getElementById('install-sheet')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'install-sheet';
  wrap.className = 'install-sheet';
  wrap.innerHTML = `<div class="install-sheet-card">
    <div class="row"><img src="/icon-192.png" alt="" width="44" height="44">
    <div class="grow"><b>Pasang aplikasi di HP</b>
    <div class="small muted">Ikon ${esc(state.pwaName.shortName)} di layar utama, dibuka layar penuh seperti aplikasi.</div></div>
    <button type="button" class="ghost small shrink" id="install-close">Tutup</button></div>
    ${installStepsHtml()}
    <button type="button" class="primary btn-install-app" ${deferredInstallPrompt ? '' : 'hidden'}>Pasang aplikasi</button>
  </div>`;
  document.body.appendChild(wrap);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.remove(); });
  document.getElementById('install-close').addEventListener('click', () => wrap.remove());
  bindInstallButtons();
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rp = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');
const num = (n) => Number(n || 0).toLocaleString('id-ID');
function toast(msg, isError) {
  $toast.textContent = msg;
  $toast.className = isError ? 'error' : '';
  $toast.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { $toast.hidden = true; }, 4200);
}
async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || 'Terjadi kesalahan.');
  return data;
}
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
async function uploadFile(path, file, preview, extra = {}) {
  const dataBase64 = await fileToBase64(file);
  return api(path, { method: 'POST', body: { filename: file.name, dataBase64, preview, ...extra } });
}
function payBadge(method) {
  const cls = method === 'Transfer' ? 'blue' : method === 'Finpay' ? 'amber' : 'green';
  return `<span class="badge ${cls}">${esc(method)}</span>`;
}
// Timestamp database tersimpan UTC; tampilkan tanggal+jam WITA.
function fmtWita(utcText) {
  if (!utcText) return '-';
  const d = new Date(String(utcText).replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return esc(utcText);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d).replace(',', '') + ' WITA';
}
const MOVE_LABEL = { masuk: 'Masuk', keluar: 'Keluar', opname: 'Opname', penjualan: 'Penjualan', retur: 'Retur' };
function moveBadge(type) {
  const cls = type === 'masuk' || type === 'retur' ? 'green' : type === 'penjualan' || type === 'keluar' ? 'red' : 'amber';
  return `<span class="badge ${cls}">${esc(MOVE_LABEL[type] || type)}</span>`;
}
function moveRowsHtml(moves, showProduct) {
  if (!moves.length) return '<p class="muted">Tidak ada mutasi pada filter ini.</p>';
  return moves.map((m) => `<div class="list-item"><div class="grow">
    ${moveBadge(m.type)} <b>${m.qty > 0 ? '+' : ''}${num(m.qty)}</b>${showProduct ? ' · ' + esc(m.product_name) : ''}
    ${m.note ? `<span class="small muted">· ${esc(m.note)}</span>` : ''}<br>
    <span class="small muted">${fmtWita(m.created_at)}${m.regency ? ' · ' + esc(m.regency) : ''}</span>
  </div></div>`).join('');
}
function moveFilterHtml(prefix, f) {
  return `<div class="row filter-row">
    <div><label>Dari tanggal</label><input type="date" id="${prefix}-from" value="${esc(f.from)}"></div>
    <div><label>Sampai tanggal</label><input type="date" id="${prefix}-to" value="${esc(f.to)}"></div>
    <div><label>Jenis mutasi</label><select id="${prefix}-type">
      <option value="">Semua jenis</option>
      ${Object.entries(MOVE_LABEL).map(([v, l]) => `<option value="${v}" ${f.type === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select></div>
    <button class="ghost shrink" id="${prefix}-apply" style="align-self:flex-end;margin-bottom:12px">Terapkan</button>
  </div>`;
}
function downloadText(filename, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: type + ';charset=utf-8' }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
function modal(html) {
  closeModal();
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.id = 'modal-back';
  back.innerHTML = `<div class="modal">${html}</div>`;
  back.addEventListener('click', (e) => { if (e.target === back) closeModal(); });
  document.body.appendChild(back);
  return back.querySelector('.modal');
}
function closeModal() { document.getElementById('modal-back')?.remove(); }

// ---------- Print penjualan SF (bukti transaksi & laporan) ----------
// Kop bawaan PT Cahaya Gemilang Cellular; admin mengubahnya di menu
// Pengguna → Kop & Format Cetakan, tersimpan di server untuk semua role.
let printSettingsCache = null;
async function fetchPrintSettings(force = false) {
  if (!force && printSettingsCache) return printSettingsCache;
  const d = await api('/api/print-settings');
  printSettingsCache = d.printSettings;
  return printSettingsCache;
}
function fmtTanggal(ymd) {
  const d = new Date(String(ymd || '') + 'T00:00:00+08:00');
  if (Number.isNaN(d.getTime())) return esc(ymd || '-');
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar', day: 'numeric', month: 'long', year: 'numeric',
  }).format(d);
}
function kopHtml(ps) {
  const lines = [ps.address, ps.phone ? 'Telp. ' + ps.phone : '', ps.headerNote].filter(Boolean);
  return `<div class="print-kop">
    <div class="print-company">${esc(ps.companyName || 'PT Cahaya Gemilang Cellular')}</div>
    ${lines.map((l) => `<div class="print-kop-line">${esc(l)}</div>`).join('')}
  </div>`;
}
function printMetaHtml(pairs) {
  return `<div class="print-meta">${pairs.filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => `<div><span class="print-meta-key">${esc(k)}:</span> ${v}</div>`).join('')}</div>`;
}
function printDocHtml(ps, title, bodyHtml) {
  return `<div class="print-doc">
    ${kopHtml(ps)}
    <div class="print-title">${esc(title)}</div>
    ${bodyHtml}
    ${ps.footerNote ? `<div class="print-footer">${esc(ps.footerNote)}</div>` : ''}
  </div>`;
}
// ---------- Print printer thermal Bluetooth (ESC/POS, Web Bluetooth) ----------
// Khusus bukti penjualan SF: tombol Print di pratinjau mengirim struk
// langsung ke printer thermal Bluetooth 58mm/80mm dari Chrome Android.
// Lebar kertas dan printer terakhir diingat di perangkat ini. Browser
// tanpa Web Bluetooth (iPhone/Safari/Firefox) diarahkan ke Cetak/PDF.
const BT_SERVICES = [0x18f0, 0xff00, 0xffe0, 0xfff0, 0xffe5, '6e400001-b5a3-f393-e0a9-e50e24dcca9e'];
let btDevice = null;
let btCharacteristic = null;
function btPaperWidth() {
  try { return localStorage.getItem('btPrinterWidth') === '80' ? 80 : 58; } catch (e) { return 58; }
}
function btCharsPerLine() { return btPaperWidth() === 80 ? 48 : 32; }
function btSavedPrinterName() {
  try { return localStorage.getItem('btPrinterName') || ''; } catch (e) { return ''; }
}
function btClean(text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim();
}
function btWrap(text, width) {
  const words = btClean(text).split(' ').filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let line = '';
  for (const word of words) {
    const parts = word.length > width ? word.match(new RegExp('.{1,' + width + '}', 'g')) : [word];
    for (const part of parts) {
      if (!line) line = part;
      else if ((line + ' ' + part).length <= width) line += ' ' + part;
      else { lines.push(line); line = part; }
    }
  }
  if (line) lines.push(line);
  return lines;
}
function btCenter(text, width) {
  return btWrap(text, width).map((l) => ' '.repeat(Math.max(0, Math.floor((width - l.length) / 2))) + l);
}
function btLeftRight(left, right, width) {
  const l = btClean(left);
  const r = btClean(right);
  if ((l + ' ' + r).length <= width) return [l + ' '.repeat(width - l.length - r.length) + r];
  return [...btWrap(l, width), ' '.repeat(Math.max(0, width - r.length)) + r];
}
// Susun baris struk bukti penjualan; tiap baris tidak melebihi lebar kertas.
function btReceiptLines(d, width) {
  const ps = d.printSettings || {};
  const rows = d.sales || [];
  const first = rows[0] || {};
  const lines = [];
  const push = (text, opts = {}) => lines.push({ text, bold: !!opts.bold, big: !!opts.big });
  btCenter(ps.companyName || 'PT Cahaya Gemilang Cellular', width).forEach((l) => push(l, { bold: true, big: true }));
  [ps.address, ps.phone ? 'Telp. ' + ps.phone : '', ps.headerNote].filter(Boolean)
    .forEach((v) => btCenter(v, width).forEach((l) => push(l)));
  btCenter('BUKTI PENJUALAN SF', width).forEach((l) => push(l, { bold: true }));
  push('-'.repeat(width));
  const tanggal = fmtTanggal(first.sale_date).replace(/<[^>]*>/g, '');
  const jam = fmtWita(first.created_at).replace(/<[^>]*>/g, '');
  btWrap('Tanggal : ' + tanggal + ' ' + jam, width).forEach((l) => push(l));
  btWrap('SF      : ' + (first.sf_name || '-'), width).forEach((l) => push(l));
  btWrap('Outlet  : ' + (first.outlet_name || '-') + (first.regency ? ' - ' + first.regency : ''), width).forEach((l) => push(l));
  btWrap('Bayar   : ' + (first.payment_method || '-'), width).forEach((l) => push(l));
  if (first.note) btWrap('Catatan : ' + first.note, width).forEach((l) => push(l));
  push('-'.repeat(width));
  rows.forEach((s) => {
    btWrap(s.product_name, width).forEach((l) => push(l));
    btLeftRight(' ' + num(s.qty) + ' x ' + rp(s.unit_price), rp(s.total), width).forEach((l) => push(l));
  });
  push('-'.repeat(width));
  btLeftRight('TOTAL ' + num(d.qty) + ' pcs', rp(d.total), width).forEach((l) => push(l, { bold: true }));
  push('');
  const half = Math.floor(width / 2);
  push('SF'.padEnd(half) + 'Outlet');
  push(''); push(''); push('');
  const sfName = btClean(first.sf_name || '').slice(0, half - 1);
  const outletName = btClean(first.outlet_name || '').slice(0, width - half);
  push(sfName.padEnd(half) + outletName);
  if (ps.footerNote) {
    push('');
    btCenter(ps.footerNote, width).forEach((l) => push(l));
  }
  return lines;
}
function btReceiptBytes(d) {
  const width = btCharsPerLine();
  const out = [0x1b, 0x40]; // ESC @ inisialisasi
  const enc = new TextEncoder();
  btReceiptLines(d, width).forEach((line) => {
    out.push(0x1b, 0x61, 0x00); // rata kiri (pemusatan sudah di teks)
    out.push(0x1b, 0x45, line.bold ? 1 : 0); // tebal
    out.push(0x1d, 0x21, line.big ? 0x11 : 0x00); // ukuran huruf
    const text = line.big ? line.text.trim().slice(0, Math.floor(width / 2)) : line.text;
    const centered = line.big
      ? ' '.repeat(Math.max(0, Math.floor((Math.floor(width / 2) - text.length) / 2))) + text
      : text;
    enc.encode(btClean(centered) || ' ').forEach((b) => out.push(b));
    out.push(0x0a);
  });
  out.push(0x1b, 0x45, 0, 0x1d, 0x21, 0x00);
  out.push(0x0a, 0x0a, 0x0a, 0x0a); // umpan kertas
  out.push(0x1d, 0x56, 0x00); // potong kertas (bila printer punya cutter)
  return new Uint8Array(out);
}
async function btFindWritable(server) {
  const services = await server.getPrimaryServices();
  for (const service of services) {
    const chars = await service.getCharacteristics().catch(() => []);
    const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
    if (writable) return writable;
  }
  return null;
}
async function btConnect(forcePick, status) {
  if (!navigator.bluetooth) {
    throw new Error('Browser ini tidak mendukung Print Bluetooth. Pakai Chrome Android, atau gunakan tombol Cetak / Simpan PDF.');
  }
  if (!forcePick && btDevice && btCharacteristic && btDevice.gatt.connected) return btCharacteristic;
  if (!forcePick && !btDevice && navigator.bluetooth.getDevices) {
    // Coba sambung lagi ke printer terakhir tanpa memilih ulang.
    const savedId = (() => { try { return localStorage.getItem('btPrinterId') || ''; } catch (e) { return ''; } })();
    const known = await navigator.bluetooth.getDevices().catch(() => []);
    btDevice = known.find((dev) => dev.id === savedId) || null;
  }
  if (forcePick || !btDevice) {
    if (status) status('Pilih printer thermal Bluetooth…');
    btDevice = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true, optionalServices: BT_SERVICES,
    });
    btCharacteristic = null;
  }
  if (status) status('Menyambung ke ' + (btDevice.name || 'printer') + '…');
  const server = await btDevice.gatt.connect();
  btCharacteristic = await btFindWritable(server);
  if (!btCharacteristic) {
    btDevice.gatt.disconnect();
    throw new Error('Printer terhubung tapi tidak ditemukan jalur cetaknya. Coba tombol Ganti printer dan pilih printer thermal lain.');
  }
  try {
    localStorage.setItem('btPrinterName', btDevice.name || 'Printer Bluetooth');
    localStorage.setItem('btPrinterId', btDevice.id || '');
  } catch (e) { /* abaikan */ }
  return btCharacteristic;
}
async function btPrintVisit(d, forcePick, status) {
  const characteristic = await btConnect(forcePick, status);
  const bytes = btReceiptBytes(d);
  if (status) status('Mencetak ke ' + (btDevice.name || 'printer') + '…');
  const chunkSize = 100;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.slice(i, i + chunkSize);
    if (characteristic.properties.writeWithoutResponse && characteristic.writeValueWithoutResponse) {
      await characteristic.writeValueWithoutResponse(chunk);
    } else {
      await characteristic.writeValue(chunk);
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  if (status) status('Struk terkirim ke ' + (btDevice.name || 'printer') + '.');
}
// Pratinjau cetak bersih di modal; tombol Cetak/Simpan PDF memakai
// window.print() dan CSS cetak hanya mencetak dokumennya (menu/tombol
// aplikasi tidak ikut tercetak). Bila btVisitData ada (bukti penjualan),
// tombol Print mengirim struk ke printer thermal Bluetooth.
function openPrintPreview(title, docHtml, btVisitData) {
  let area = document.getElementById('print-area');
  if (!area) {
    area = document.createElement('div');
    area.id = 'print-area';
    document.body.appendChild(area);
  }
  area.innerHTML = docHtml;
  const btSupported = !!navigator.bluetooth;
  const savedPrinter = btSavedPrinterName();
  const btBox = btVisitData ? `<div class="bt-print-box">
    <div class="row" style="align-items:flex-end">
      <div><label>Lebar kertas printer</label>
        <select id="bt-width">
          <option value="58" ${btPaperWidth() === 58 ? 'selected' : ''}>58mm</option>
          <option value="80" ${btPaperWidth() === 80 ? 'selected' : ''}>80mm</option>
        </select></div>
      <button class="primary shrink" id="bt-print">🖨️ Print</button>
      <button class="ghost shrink" id="bt-change">Ganti printer</button>
    </div>
    <p class="small muted" id="bt-status">${btSupported
      ? (savedPrinter ? 'Printer terakhir: ' + esc(savedPrinter) + '. Ketuk Print untuk mencetak struk ke printer thermal Bluetooth.'
        : 'Ketuk Print lalu pilih printer thermal Bluetooth (Chrome Android).')
      : 'Browser ini tidak mendukung Print Bluetooth (perlu Chrome Android). Gunakan tombol Cetak / Simpan PDF di bawah.'}</p>
  </div>` : '';
  const box = modal(`<h3 style="margin-top:0">${esc(title)}</h3>
    <div class="print-preview">${docHtml}</div>
    ${btBox}
    <p class="small muted">Cetak ke printer atau simpan sebagai PDF dari dialog cetak browser/HP.
    Bila dialog tidak terbuka di aplikasi ini, pakai menu Cetak pada browser.</p>
    <div class="row">
      <button class="primary" id="print-now">🖨️ Cetak / Simpan PDF</button>
      <button class="ghost shrink" id="print-close">Tutup</button>
    </div>`);
  box.querySelector('#print-now').addEventListener('click', () => window.print());
  box.querySelector('#print-close').addEventListener('click', closeModal);
  if (btVisitData) {
    const statusEl = box.querySelector('#bt-status');
    const status = (msg) => { statusEl.textContent = msg; };
    box.querySelector('#bt-width').addEventListener('change', (e) => {
      try { localStorage.setItem('btPrinterWidth', e.target.value); } catch (err) { /* abaikan */ }
    });
    const runPrint = async (forcePick) => {
      const btn = box.querySelector('#bt-print');
      btn.disabled = true;
      try {
        await btPrintVisit(btVisitData, forcePick, status);
        toast('Struk terkirim ke printer Bluetooth.');
      } catch (e) {
        const msg = e && e.name === 'NotFoundError'
          ? 'Tidak ada printer dipilih. Ketuk Print lagi lalu pilih printer thermal Bluetooth.'
          : (e.message || 'Gagal mencetak ke printer Bluetooth.');
        status(msg);
        toast(msg, true);
      } finally { btn.disabled = false; }
    };
    box.querySelector('#bt-print').addEventListener('click', () => runPrint(false));
    box.querySelector('#bt-change').addEventListener('click', () => runPrint(true));
  }
}
async function printVisit(group) {
  const d = await api('/api/print/visit/' + encodeURIComponent(group));
  printSettingsCache = d.printSettings;
  const rows = d.sales;
  const first = rows[0];
  const body = `
    ${printMetaHtml([
      ['Tanggal', `${fmtTanggal(first.sale_date)} · ${fmtWita(first.created_at)}`],
      ['SF', esc(first.sf_name || '-')],
      ['Outlet', `${esc(first.outlet_name)}${first.regency ? ' · ' + esc(first.regency) : ''}`],
      ['Metode pembayaran', esc(first.payment_method)],
      ['Catatan', first.note ? esc(first.note) : ''],
    ])}
    <table class="print-table">
      <tr><th>Produk</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Total</th></tr>
      ${rows.map((s) => `<tr>
        <td>${esc(s.product_name)}</td>
        <td class="num">${num(s.qty)}</td>
        <td class="num">${rp(s.unit_price)}</td>
        <td class="num"><b>${rp(s.total)}</b></td>
      </tr>`).join('')}
      <tr class="print-total-row"><td>TOTAL</td><td class="num">${num(d.qty)}</td><td></td><td class="num">${rp(d.total)}</td></tr>
    </table>
    <div class="print-sign">
      <div>SF<br><br><br><span class="print-sign-line">${esc(first.sf_name || '')}</span></div>
      <div>Outlet<br><br><br><span class="print-sign-line">${esc(first.outlet_name)}</span></div>
    </div>`;
  openPrintPreview('Bukti Penjualan SF', printDocHtml(d.printSettings, 'Bukti Penjualan SF', body), d);
}
async function printKasirReport() {
  const d = await api('/api/kasir/laporan?' + kasirParams().toString());
  printSettingsCache = d.printSettings;
  const methodValue = (row, m) => m === 'Tunai' ? row.tunai : m === 'Transfer' ? row.transfer : row.finpay;
  const methodLabel = d.shownMethods.length === 3 ? 'Semua metode' : d.shownMethods.join(' + ');
  const body = `
    ${printMetaHtml([
      ['Kabupaten', esc(d.regency || 'Semua kabupaten')],
      ['Periode', esc(d.periodLabel)],
      ['Metode pembayaran', esc(methodLabel)],
      ['Pencarian', d.q ? esc(d.q) : ''],
      ['Dicetak', fmtWita(new Date().toISOString().replace('T', ' ').slice(0, 19))],
    ])}
    <table class="print-table">
      <tr><th>Ringkasan</th><th class="num">Jumlah</th></tr>
      <tr><td>Total transaksi</td><td class="num">${num(d.summary.transactions)}</td></tr>
      <tr><td>Total qty</td><td class="num">${num(d.summary.qty)} pcs</td></tr>
      ${d.shownMethods.map((m) => `<tr><td>Total ${esc(m)}</td><td class="num">${rp(methodValue(d.summary, m))}</td></tr>`).join('')}
      <tr class="print-total-row"><td>TOTAL UANG</td><td class="num">${rp(d.summary.total)}</td></tr>
    </table>
    ${d.perSf.length ? `<div class="print-section">Rincian per SF</div>
    <table class="print-table">
      <tr><th>SF</th><th class="num">Transaksi</th><th class="num">Qty</th>${d.shownMethods.map((m) => `<th class="num">${esc(m)}</th>`).join('')}<th class="num">Uang</th></tr>
      ${d.perSf.map((r) => `<tr><td>${esc(r.sfName)}</td><td class="num">${num(r.transactions)}</td><td class="num">${num(r.qty)}</td>${d.shownMethods.map((m) => `<td class="num">${rp(methodValue(r, m))}</td>`).join('')}<td class="num"><b>${rp(r.total)}</b></td></tr>`).join('')}
    </table>` : ''}
    <div class="print-section">Daftar transaksi</div>
    ${d.sales.length ? `<table class="print-table">
      <tr><th>Tanggal</th><th>SF / Outlet</th><th>Produk</th><th class="num">Qty</th><th class="num">Total</th><th>Metode</th></tr>
      ${d.sales.map((s) => `<tr>
        <td>${esc(s.sale_date)}</td>
        <td>${esc(s.sf_name || '-')}<br><span class="print-dim">${esc(s.outlet_name)}${s.regency ? ' · ' + esc(s.regency) : ''}</span></td>
        <td>${esc(s.product_name)}</td>
        <td class="num">${num(s.qty)}</td>
        <td class="num">${rp(s.total)}</td>
        <td>${esc(s.payment_method)}</td>
      </tr>`).join('')}
      <tr class="print-total-row"><td colspan="3">TOTAL</td><td class="num">${num(d.summary.qty)}</td><td class="num">${rp(d.summary.total)}</td><td></td></tr>
    </table>` : '<p>Tidak ada transaksi pada filter ini.</p>'}`;
  openPrintPreview('Laporan Penjualan SF', printDocHtml(d.printSettings, 'Laporan Penjualan SF', body));
}
function bindPrintButtons(root) {
  (root || document).querySelectorAll('[data-print-visit]').forEach((b) =>
    b.addEventListener('click', async () => {
      try { await printVisit(b.dataset.printVisit); } catch (e) { toast(e.message, true); }
    }));
}

const TABS = {
  superadmin: [
    ['beranda', '🏠', 'Beranda'], ['kasir', '🧾', 'Kasir'], ['timsf', '👥', 'Tim SF'],
    ['jualan', '🛒', 'Jualan SF'], ['stok', '📦', 'Stok'], ['pengguna', '🔐', 'Pengguna'],
  ],
  // Admin biasa: operasional semua kabupaten, tanpa menu Pengguna
  // (kelola user, captcha, kop print, nama PWA, backup khusus Super Admin).
  admin: [
    ['beranda', '🏠', 'Beranda'], ['kasir', '🧾', 'Kasir'], ['timsf', '👥', 'Tim SF'],
    ['jualan', '🛒', 'Jualan SF'], ['stok', '📦', 'Stok'],
  ],
  gudang: [['stok', '📦', 'Stok'], ['outlet', '🏪', 'Outlet'], ['laporan', '📊', 'Laporan']],
  kasir: [['kasir', '🧾', 'Kasir']],
  sf: [['jualan', '🛒', 'Jualan SF']],
};
const ROLE_LABEL = { superadmin: 'Super Admin', admin: 'Admin', gudang: 'Admin Gudang', kasir: 'Kasir', sf: 'SF' };
function renderTabbar() {
  if (!state.user) { $tabbar.hidden = true; return; }
  const tabs = TABS[state.user.role] || [];
  $tabbar.innerHTML = tabs.map(([key, ico, label]) =>
    `<button data-tab="${key}" class="${state.tab === key ? 'active' : ''}"><span class="ico">${ico}</span>${label}</button>`).join('');
  $tabbar.hidden = false;
  $tabbar.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
}
function headerHtml(sub) {
  const u = state.user;
  return `<header class="top">
    <div class="header-text"><h1>Aplikasi Perdana & Voucher</h1>
    <div class="sub">${esc(sub || '')}${u ? ` · ${esc(u.name || u.username)} (${esc(ROLE_LABEL[u.role] || u.role)}${u.regency ? ' · ' + esc(u.regency) : ''})` : ''}</div></div>
    ${u ? `<button class="ghost small shrink" id="btn-install" title="Pasang aplikasi di HP" aria-label="Pasang aplikasi di HP">📱</button>
    <button class="ghost small shrink" id="btn-theme" title="Ganti tema Terang/Gelap" aria-label="Ganti tema Terang/Gelap">${currentTheme() === 'light' ? '🌙<span class="btn-label"> Gelap</span>' : '☀️<span class="btn-label"> Terang</span>'}</button>
    <button class="ghost small shrink" id="btn-logout" title="Keluar" aria-label="Keluar">🚪<span class="btn-label"> Keluar</span></button>` : ''}
  </header>`;
}
function bindHeader() {
  document.getElementById('btn-install')?.addEventListener('click', showInstallSheet);
  document.getElementById('btn-theme')?.addEventListener('click', () =>
    applyTheme(currentTheme() === 'light' ? 'dark' : 'light'));
  document.getElementById('btn-logout')?.addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    token = ''; localStorage.removeItem('token'); state.user = null;
    go('login');
  });
}
// Animasi masuk saat ganti menu saja (bukan render ulang form/filter):
// kelas dilepas setelah animasi selesai agar perubahan isi berikutnya
// di menu yang sama tidak ikut beranimasi atau mengganggu isian form.
function animateMenu(el = $app) {
  if (!el) return;
  el.classList.remove('menu-enter');
  void el.offsetWidth; // paksa reflow agar animasi bisa diulang
  el.classList.add('menu-enter');
  clearTimeout(el._menuAnimationTimer);
  el._menuAnimationTimer = setTimeout(() => el.classList.remove('menu-enter'), 480);
}
async function go(tab) {
  state.tab = tab;
  renderTabbar();
  window.scrollTo(0, 0);
  try {
    if (tab === 'login') viewLogin();
    else if (tab === 'setup') viewSetup();
    else if (!state.user) return go('login');
    else if (tab === 'beranda') await viewBeranda();
    else if (tab === 'kasir' || tab === 'laporan') await viewKasir();
    else if (tab === 'timsf') await viewTimSf();
    else if (tab === 'jualan') await viewJualan();
    else if (tab === 'stok') await viewStok();
    else if (tab === 'outlet') await viewOutlet();
    else if (tab === 'pengguna') await viewPengguna();
    window.scrollTo(0, 0);
    animateMenu();
  } catch (e) {
    $app.innerHTML = headerHtml('') + `<div class="card"><p class="warn">${esc(e.message)}</p>
      <button class="primary" onclick="location.reload()">Muat ulang</button></div>`;
    bindHeader();
    window.scrollTo(0, 0);
    animateMenu();
  }
}
async function boot() {
  const data = await api('/api/bootstrap');
  state.needsSetup = data.needsSetup;
  state.user = data.user;
  state.turnstile = data.turnstile || { enabled: false, siteKey: '' };
  if (data.pwaName) state.pwaName = data.pwaName;
  document.title = state.pwaName.name;
  if (data.needsSetup) return go('setup');
  if (state.user) {
    const first = (TABS[state.user.role] || [['login']])[0][0];
    return go(first);
  }
  // Belum login: hanya form login, tanpa menu apa pun.
  return go('login');
}

// ---------- Setup admin pertama & login ----------
// Kartu di tengah layar: header merah besar + badan mengikuti tema,
// tombol pilihan tema Terang/Gelap di bawah kartu.
function authCardHtml(title, sub, bodyHtml) {
  return `<div class="auth-wrap">
    <div class="auth-card">
      <div class="auth-head"><h1>${esc(title)}</h1><div class="sub">${esc(sub)}</div></div>
      <div class="auth-body">${bodyHtml}</div>
    </div>
    ${themeToggleHtml()}
    ${installCardHtml()}
  </div>`;
}
function viewSetup() {
  $tabbar.hidden = true;
  $app.innerHTML = authCardHtml('BUAT SUPER ADMIN', 'Aplikasi Perdana & Voucher', `
      <label>Nama</label><input id="f-name" autocomplete="name" placeholder="Nama admin">
      <label>Username</label><input id="f-username" autocomplete="username" placeholder="admin">
      <label>Email (untuk OTP login, opsional)</label><input id="f-email" type="email" autocomplete="email" placeholder="nama@email.com">
      <label>Password (minimal 8 karakter)</label><input id="f-password" type="password" autocomplete="new-password">
      <button class="primary auth-btn" id="btn-setup">BUAT AKUN ADMIN</button>
      <p class="auth-foot">Buat akun Super Admin pertama untuk mulai memakai aplikasi. Super Admin membuka semua menu termasuk Pengguna.</p>`);
  bindThemeToggle();
  bindInstallButtons();
  document.getElementById('btn-setup').addEventListener('click', async () => {
    try {
      const data = await api('/api/setup-admin', { method: 'POST', body: {
        name: document.getElementById('f-name').value,
        username: document.getElementById('f-username').value,
        email: document.getElementById('f-email').value,
        password: document.getElementById('f-password').value,
      } });
      token = data.token; localStorage.setItem('token', token); state.user = data.user;
      toast('Akun admin dibuat. Selamat bekerja!');
      go('beranda');
    } catch (e) { toast(e.message, true); }
  });
}
let turnstileToken = '';
let turnstileWidgetId = null;
function renderTurnstile() {
  const box = document.getElementById('turnstile-box');
  if (!box || !state.turnstile.enabled) return;
  const draw = () => {
    if (!window.turnstile || !document.getElementById('turnstile-box')) return;
    turnstileToken = '';
    turnstileWidgetId = window.turnstile.render('#turnstile-box', {
      sitekey: state.turnstile.siteKey,
      theme: currentTheme(),
      callback: (t) => { turnstileToken = t; },
      'expired-callback': () => { turnstileToken = ''; },
      'error-callback': () => { turnstileToken = ''; },
    });
  };
  if (window.turnstile) return draw();
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async = true;
  script.onload = draw;
  script.onerror = () => { box.innerHTML = '<p class="small warn">Captcha Cloudflare gagal dimuat. Periksa koneksi internet lalu muat ulang halaman.</p>'; };
  document.head.appendChild(script);
}
function viewLogin() {
  $tabbar.hidden = true;
  turnstileToken = '';
  $app.innerHTML = authCardHtml('LOGIN', 'Aplikasi Perdana & Voucher', `
      <label>Username</label><input id="f-username" autocomplete="username" placeholder="Masukkan username">
      <label>Password</label><input id="f-password" type="password" autocomplete="current-password" placeholder="Masukkan password">
      ${state.turnstile.enabled
        ? '<div id="turnstile-box" style="margin:4px 0 16px"></div>'
        : '<p class="small muted">Captcha Cloudflare belum aktif. Super Admin dapat mengaktifkannya di menu Pengguna → Captcha Cloudflare setelah membuat widget Turnstile di dashboard Cloudflare.</p>'}
      <button class="primary auth-btn" id="btn-do-login">MASUK</button>
      <p class="auth-foot">Masuk sebagai tim untuk membuka menu.</p>`);
  bindThemeToggle();
  bindInstallButtons();
  renderTurnstile();
  const submit = async () => {
    try {
      if (state.turnstile.enabled && !turnstileToken) {
        return toast('Selesaikan captcha Cloudflare dulu, lalu masuk lagi.', true);
      }
      const data = await api('/api/login', { method: 'POST', body: {
        turnstileToken,
        username: document.getElementById('f-username').value,
        password: document.getElementById('f-password').value,
      } });
      if (data.otpRequired) return viewOtp(data);
      token = data.token; localStorage.setItem('token', token); state.user = data.user;
      go((TABS[data.user.role] || [['login']])[0][0]);
    } catch (e) {
      toast(e.message, true);
      // Token captcha sekali pakai: reset widget untuk percobaan berikutnya.
      turnstileToken = '';
      if (window.turnstile && turnstileWidgetId !== null) window.turnstile.reset(turnstileWidgetId);
    }
  };
  document.getElementById('btn-do-login').addEventListener('click', submit);
  document.getElementById('f-password').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
}

// OTP email setelah password (Super Admin/Admin/Gudang/Kasir): kode 6 digit
// berlaku 5 menit, sekali pakai. Kirim ulang dibatasi jeda dari server.
function viewOtp(challenge) {
  $tabbar.hidden = true;
  let wait = challenge.resendAfterSeconds || 60;
  $app.innerHTML = authCardHtml('KODE OTP', 'Verifikasi login', `
      <p class="small muted">Password benar. Kode OTP 6 digit sudah dikirim ke
      <b>${esc(challenge.emailMasked || 'email Anda')}</b> dan berlaku 5 menit.
      Periksa kotak masuk (termasuk folder spam).</p>
      <label>Kode OTP</label>
      <input id="f-otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
        placeholder="6 digit kode" style="font-size:22px;letter-spacing:6px;text-align:center">
      <button class="primary auth-btn" id="btn-otp-verify">VERIFIKASI &amp; MASUK</button>
      <div class="row" style="margin-top:10px">
        <button class="ghost" id="btn-otp-resend" disabled>Kirim ulang kode</button>
        <button class="ghost shrink" id="btn-otp-back">Kembali</button>
      </div>
      <p class="auth-foot" id="otp-note"></p>`);
  bindThemeToggle();
  bindInstallButtons();
  const note = document.getElementById('otp-note');
  const resendBtn = document.getElementById('btn-otp-resend');
  const tick = () => {
    if (!document.getElementById('btn-otp-resend')) return;
    if (wait > 0) {
      resendBtn.disabled = true;
      resendBtn.textContent = `Kirim ulang kode (${wait} dtk)`;
      wait -= 1;
      setTimeout(tick, 1000);
    } else {
      resendBtn.disabled = false;
      resendBtn.textContent = 'Kirim ulang kode';
    }
  };
  tick();
  const verify = async () => {
    try {
      const data = await api('/api/login/otp', { method: 'POST', body: {
        challengeId: challenge.challengeId,
        code: document.getElementById('f-otp').value.trim(),
      } });
      token = data.token; localStorage.setItem('token', token); state.user = data.user;
      go((TABS[data.user.role] || [['login']])[0][0]);
    } catch (e) { toast(e.message, true); if (note) note.textContent = e.message; }
  };
  document.getElementById('btn-otp-verify').addEventListener('click', verify);
  document.getElementById('f-otp').addEventListener('keydown', (e) => { if (e.key === 'Enter') verify(); });
  document.getElementById('f-otp').focus();
  resendBtn.addEventListener('click', async () => {
    try {
      const data = await api('/api/login/otp/resend', { method: 'POST', body: {
        challengeId: challenge.challengeId,
      } });
      toast(data.message || 'Kode OTP baru dikirim.');
      if (note) note.textContent = data.message || '';
      wait = data.resendAfterSeconds || 60;
      tick();
    } catch (e) { toast(e.message, true); if (note) note.textContent = e.message; }
  });
  document.getElementById('btn-otp-back').addEventListener('click', () => go('login'));
}

// ---------- Beranda (admin) ----------
async function viewBeranda() {
  const d = await api('/api/dashboard');
  const max = Math.max(...d.days.map((x) => x.omzet), 1);
  const chart = d.days.map((x) => `
    <div class="bar ${x.date === d.today ? 'today' : ''}" title="${x.date}: ${rp(x.omzet)} · ${num(x.qty)} pcs">
      <div class="fill" style="height:${Math.max(3, Math.round(x.omzet / max * 100))}%"></div>
      <div class="cap"><span>${x.date.slice(8)}</span><span>${x.date.slice(5, 7)}</span></div>
    </div>`).join('');
  $app.innerHTML = headerHtml('Beranda') + `
    <div class="grid cols3">
      <div class="card stat" style="margin:0"><div class="label">Omzet hari ini</div><div class="value red">${rp(d.omzet)}</div></div>
      <div class="card stat" style="margin:0"><div class="label">Terjual hari ini</div><div class="value">${num(d.qty)} pcs</div></div>
      <div class="card stat" style="margin:0"><div class="label">Catatan penjualan</div><div class="value">${num(d.trx)}</div></div>
    </div>
    <div class="card" style="margin-top:14px"><h3 style="margin-top:0">Omzet 14 hari terakhir</h3><div class="chart">${chart}</div></div>
    <div class="card"><h3 style="margin-top:0">Bulan ini per tipe</h3>
      ${d.perType.length ? `<div class="tablewrap"><table><tr><th>Tipe</th><th class="num">Qty</th><th class="num">Omzet</th></tr>
        ${d.perType.map((r) => `<tr><td>${esc(r.category)}</td><td class="num">${num(r.qty)}</td><td class="num">${rp(r.omzet)}</td></tr>`).join('')}</table></div>`
        : '<p class="muted">Belum ada penjualan bulan ini.</p>'}
    </div>
    ${d.lowStock.length ? `<div class="card"><h3 style="margin-top:0">⚠️ Stok menipis</h3>
      ${d.lowStock.map((p) => `<div class="list-item tx-row"><div class="grow">${esc(p.name)}</div><span class="badge amber shrink">Stok ${num(p.stock)}</span></div>`).join('')}</div>` : ''}
    <div class="card"><h3 style="margin-top:0">Penjualan terakhir</h3>
      ${d.recent.length ? d.recent.map((s) => `<div class="list-item tx-row"><div class="grow">
        <b>${esc(s.product_name)}</b> × ${num(s.qty)} · ${rp(s.total)}<br>
        <span class="small muted">${esc(s.sale_date)} · ${esc(s.sf_name || '-')} · ${esc(s.outlet_name)} · ${esc(s.payment_method)}</span>
      </div></div>`).join('') : '<p class="muted">Belum ada penjualan.</p>'}
    </div>
    <div class="card"><h3 style="margin-top:0">Ganti password saya</h3>
      <label>Password lama</label><input id="pw-old" type="password" autocomplete="current-password">
      <label>Password baru (minimal 8 karakter)</label><input id="pw-new" type="password" autocomplete="new-password">
      <button class="ghost" id="btn-password">Ganti password</button>
    </div>`;
  bindHeader();
  document.getElementById('btn-password').addEventListener('click', async () => {
    try {
      const data = await api('/api/change-password', { method: 'POST', body: {
        oldPassword: document.getElementById('pw-old').value,
        newPassword: document.getElementById('pw-new').value,
      } });
      token = data.token; localStorage.setItem('token', token);
      toast('Password diganti. Sesi lain sudah dikeluarkan.');
    } catch (e) { toast(e.message, true); }
  });
}

// ---------- Menu Kasir & Laporan Admin Gudang: transaksi SF per kabupaten ----------
// Tampilan yang sama dipakai kasir (menu Kasir), Admin Gudang (menu Laporan,
// kabupaten terkunci tugasnya), dan admin (memilih kabupaten).
const KASIR_METHODS = ['Tunai', 'Transfer', 'Finpay'];
let kasirFilter = { period: 'today', methods: [...KASIR_METHODS], q: '', date: '', regency: '' };
function kasirParams() {
  const f = kasirFilter;
  return new URLSearchParams({
    period: f.period, methods: f.methods.join(','), q: f.q, date: f.date, regency: f.regency,
  });
}
async function viewKasir() {
  const f = kasirFilter;
  const params = kasirParams();
  const shownLabel = !f.methods.length
    ? 'Semua metode (tidak ada yang dicentang)'
    : f.methods.length === KASIR_METHODS.length ? 'Semua metode' : f.methods.join(' + ');
  const shownMethods = (!f.methods.length || f.methods.length === KASIR_METHODS.length)
    ? KASIR_METHODS : f.methods;
  const methodValue = (row, m) => m === 'Tunai' ? row.tunai : m === 'Transfer' ? row.transfer : row.finpay;
  const d = await api('/api/kasir/history?' + params.toString());
  const isAdmin = isAdminRole();
  const isGudang = state.user.role === 'gudang';
  $app.innerHTML = headerHtml(isGudang ? 'Laporan' : 'Kasir') + `
    <h2>${isGudang ? 'Laporan penjualan SF' : 'Riwayat transaksi SF'}${d.regency ? ' · ' + esc(d.regency) : ''}</h2>
    ${isGudang ? '<p class="small muted">Laporan penjualan SF kabupaten tugas Anda. Atur periode dan metode pembayaran, lalu unduh CSV-nya untuk Excel.</p>' : ''}
    <div class="card">
      <div class="row">
        ${isAdmin ? `<div><label>Kabupaten</label><select id="k-regency">
          <option value="">Semua kabupaten</option>
          ${d.regencies.map((r) => `<option ${r === f.regency ? 'selected' : ''}>${esc(r)}</option>`).join('')}
        </select></div>` : ''}
        <div><label>Periode</label><select id="k-period">
          <option value="today" ${f.period === 'today' ? 'selected' : ''}>Hari ini</option>
          <option value="month" ${f.period === 'month' ? 'selected' : ''}>Bulan ini</option>
          <option value="date" ${f.period === 'date' ? 'selected' : ''}>Pilih tanggal</option>
          <option value="all" ${f.period === 'all' ? 'selected' : ''}>Semua</option>
        </select></div>
        <div><label>Pembayaran</label>
          <div class="check-group" id="k-methods">
            <label class="check-item"><input type="checkbox" id="k-method-all"
              ${f.methods.length === KASIR_METHODS.length ? 'checked' : ''}> Semua metode</label>
            ${KASIR_METHODS.map((m) => `<label class="check-item">
              <input type="checkbox" class="k-method" value="${m}"
                ${f.methods.includes(m) ? 'checked' : ''}> ${m}</label>`).join('')}
          </div>
          <div class="small muted">Menampilkan: ${esc(shownLabel)}</div>
        </div>
      </div>
      ${f.period === 'date' ? `<label>Tanggal</label><input type="date" id="k-date" value="${esc(f.date)}">` : ''}
      <label>Cari nama SF / outlet / produk</label><input id="k-q" value="${esc(f.q)}" placeholder="Ketik lalu tekan Enter">
      <div class="row" style="margin-top:12px">
        <button class="primary" id="k-laporan">Unduh laporan penjualan</button>
        <button class="ghost shrink" id="k-print-laporan">🖨️ Print laporan</button>
      </div>
      <p class="small muted" style="margin:8px 0 0">CSV untuk Excel atau cetak laporan berkop perusahaan, sesuai kabupaten dan filter di atas, lengkap dengan ringkasan total per metode pembayaran.</p>
    </div>
    <div class="grid cols3">
      <div class="card stat" style="margin:0"><div class="label">Transaksi</div><div class="value">${num(d.summary.transactions)}</div></div>
      <div class="card stat" style="margin:0"><div class="label">Jumlah qty</div><div class="value">${num(d.summary.qty)} pcs</div></div>
      <div class="card stat" style="margin:0"><div class="label">Jumlah uang</div><div class="value red">${rp(d.summary.total)}</div>
        <div class="small muted">${shownMethods
          .map((m) => `${m} ${rp(methodValue(d.summary, m))}`).join(' · ')}</div></div>
    </div>
    <div class="card" style="margin-top:14px"><h3 style="margin-top:0">Rincian per SF</h3>
      ${d.perSf.length ? `<div class="tablewrap"><table><tr><th>SF</th><th class="num">Transaksi</th><th class="num">Qty</th>${shownMethods.map((m) => `<th class="num">${m}</th>`).join('')}<th class="num">Uang</th></tr>
        ${d.perSf.map((r) => `<tr><td>${esc(r.sfName)}</td><td class="num">${num(r.transactions)}</td><td class="num">${num(r.qty)}</td>${shownMethods.map((m) => `<td class="num">${rp(methodValue(r, m))}</td>`).join('')}<td class="num">${rp(r.total)}</td></tr>`).join('')}</table></div>`
        : '<p class="muted">Tidak ada transaksi pada filter ini.</p>'}
    </div>
    <div class="card"><h3 style="margin-top:0">Daftar transaksi</h3>
      ${d.sales.length ? d.sales.map((s) => `<div class="list-item tx-row"><div class="grow">
        <b>${esc(s.outlet_name)}</b> · ${esc(s.product_name)} × ${num(s.qty)} · <span class="price">${rp(s.total)}</span>
        ${payBadge(s.payment_method)}<br>
        <span class="small muted">${esc(s.sale_date)} · SF ${esc(s.sf_name || '-')} · ${esc(s.regency)}</span><br>
        <span class="small muted">${s.serials.map((x) => esc(x.sn) + (x.msisdn ? ' (' + esc(x.msisdn) + ')' : '')).join(', ')}</span>
      </div>
      <div class="list-actions"><button class="ghost small" data-print-visit="${esc(s.visit_group)}" title="Print bukti penjualan" aria-label="Print bukti penjualan">🖨️ Print</button></div>
      </div>`).join('') : '<p class="muted">Tidak ada transaksi.</p>'}
    </div>`;
  bindHeader();
  const allBox = document.getElementById('k-method-all');
  if (allBox) allBox.indeterminate = f.methods.length > 0 && f.methods.length < KASIR_METHODS.length;
  const apply = (methods) => {
    kasirFilter = {
      regency: document.getElementById('k-regency')?.value || '',
      period: document.getElementById('k-period').value,
      methods: methods ?? [...document.querySelectorAll('.k-method:checked')].map((el) => el.value),
      date: document.getElementById('k-date')?.value || f.date,
      q: document.getElementById('k-q').value,
    };
    viewKasir();
  };
  ['k-regency', 'k-period', 'k-date'].forEach((id) => document.getElementById(id)?.addEventListener('change', () => apply()));
  document.querySelectorAll('.k-method').forEach((el) => el.addEventListener('change', () => apply()));
  allBox?.addEventListener('change', () => apply(allBox.checked ? [...KASIR_METHODS] : []));
  document.getElementById('k-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(); });
  document.getElementById('k-laporan').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/kasir/laporan.csv?' + kasirParams().toString(),
        { headers: { Authorization: 'Bearer ' + token } });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Gagal mengunduh laporan.');
      const name = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1]
        || 'laporan-penjualan.csv';
      downloadText(name, (await res.text()).replace(/^\uFEFF/, ''));
      toast('Laporan penjualan diunduh.');
    } catch (e) { toast(e.message, true); }
  });
  document.getElementById('k-print-laporan').addEventListener('click', async () => {
    try { await printKasirReport(); } catch (e) { toast(e.message, true); }
  });
  bindPrintButtons($app);
}

// ---------- Jualan SF ----------
let jualan = { sfId: null, outlets: [], products: [], outletId: null, rows: [{ productId: null, qty: 0, serialIds: null }], method: 'Tunai', note: '', editingGroup: null };
const emptyJualanRows = () => [{ productId: null, qty: 0, serialIds: null }];
async function viewJualan() {
  const ctx = await api('/api/sf/context');
  if (state.user.role === 'sf') jualan.sfId = ctx.mySfMemberId;
  else if (!jualan.sfId && ctx.sfMembers.length) jualan.sfId = ctx.sfMembers[0].id;
  $app.innerHTML = headerHtml('Jualan SF') + '<div id="jualan-body"><p class="loading">Memuat…</p></div>';
  bindHeader();
  if (isAdminRole()) {
    const body = document.getElementById('jualan-body');
    body.innerHTML = `<div class="card"><label>Catat penjualan untuk SF</label>
      <select id="j-sf">${ctx.sfMembers.map((m) => `<option value="${m.id}" ${m.id === jualan.sfId ? 'selected' : ''}>${esc(m.name)}${m.regency ? ' · ' + esc(m.regency) : ''}</option>`).join('')}</select></div>
      <div id="jualan-main"></div>`;
    document.getElementById('j-sf').addEventListener('change', (e) => {
      jualan = { ...jualan, sfId: Number(e.target.value), outletId: null, rows: emptyJualanRows(), editingGroup: null };
      renderJualanMain();
    });
  } else {
    document.getElementById('jualan-body').innerHTML = '<div id="jualan-main"></div>';
  }
  await renderJualanMain();
}
async function renderJualanMain() {
  const main = document.getElementById('jualan-main');
  if (!jualan.sfId) { main.innerHTML = '<div class="card"><p class="warn">Belum ada anggota SF. Admin perlu menambahkannya dulu (atau upload database outlet).</p></div>'; return; }
  const [outletsData, productsData, salesData] = await Promise.all([
    api(`/api/sf/outlets?sfMemberId=${jualan.sfId}`),
    api(`/api/sf/products?sfMemberId=${jualan.sfId}`),
    api(`/api/sf/sales?sfMemberId=${jualan.sfId}`),
  ]);
  jualan.outlets = outletsData.outlets;
  jualan.products = productsData.products;
  const agg = salesData.todayAgg;
  if (!jualan.rows.length) jualan.rows = emptyJualanRows();
  const chosenIds = new Set(jualan.rows.map((r) => r.productId).filter(Boolean));
  const productRows = jualan.rows.map((row, idx) => {
    const p = jualan.products.find((x) => x.id === row.productId);
    const options = jualan.products.map((x) => {
      const taken = chosenIds.has(x.id) && x.id !== row.productId;
      return `<option value="${x.id}" ${x.id === row.productId ? 'selected' : ''} ${taken ? 'disabled' : ''}>${esc(x.name)} \u2014 ${rp(x.price)} \u2014 SN tersedia ${num(x.available)}${taken ? ' (sudah dipilih)' : ''}</option>`;
    }).join('');
    return `<div class="product-row">
      <label>Produk ${idx + 1}</label>
      <div class="product-row-main">
        <select data-jproduct="${idx}">
          <option value="">\u2014 Pilih produk \u2014</option>${options}
        </select>
        <div class="stepper shrink">
          <button data-jdec="${idx}" ${!p || row.qty <= 0 ? 'disabled' : ''}>\u2212</button><span class="qty">${row.qty}</span><button data-jinc="${idx}" ${!p || row.qty >= p.available ? 'disabled' : ''}>+</button>
        </div>
        <button class="ghost small shrink" data-pick-sn="${idx}" ${p ? '' : 'disabled'}>Pilih SN${row.serialIds ? ` (${num(row.serialIds.length)} dipilih)` : ''}</button>
        ${jualan.rows.length > 1 ? `<button class="danger small shrink" data-jdel="${idx}" title="Hapus baris produk" aria-label="Hapus baris produk">\u{1F5D1}\uFE0F</button>` : ''}
      </div>
      ${p ? `<span class="small muted product-row-hint">Harga satuan <span class="price">${rp(p.price)}</span> \u00b7 SN tersedia milik SF ini: ${num(p.available)}${row.serialIds ? ' \u00b7 SN dipilih manual' : ' \u00b7 SN tertua otomatis'}</span>`
          : '<span class="small muted product-row-hint">Pilih produk dari dropdown.</span>'}
    </div>`;
  }).join('');
  const filledRows = jualan.rows.filter((r) => r.productId && r.qty > 0);
  const totalQty = filledRows.reduce((a, r) => a + r.qty, 0);
  const total = filledRows.reduce((a, r) => a + r.qty * (jualan.products.find((p) => p.id === r.productId)?.price || 0), 0);
  // Kelompokkan riwayat per kunjungan outlet.
  const visits = {};
  for (const s of salesData.sales) (visits[s.visit_group] = visits[s.visit_group] || []).push(s);
  const history = Object.entries(visits).map(([group, rows]) => {
    const first = rows[0];
    const editable = isAdminRole() || first.sale_date === salesData.today;
    return `<div class="list-item tx-row"><div class="grow">
      <b>${esc(first.outlet_name)}</b> · ${rp(rows.reduce((a, r) => a + r.total, 0))}
      ${payBadge(first.payment_method)}<br>
      <span class="small muted">${esc(first.sale_date)} · ${rows.map((r) => `${esc(r.product_name)} × ${num(r.qty)}`).join(', ')}</span><br>
      <span class="small muted">${rows.flatMap((r) => r.serials.map((x) => esc(x.sn) + (x.msisdn ? ' (' + esc(x.msisdn) + ')' : ''))).join(', ')}</span>
    </div>
    <div class="list-actions"><button class="ghost small" data-print-visit="${esc(group)}" title="Print bukti penjualan" aria-label="Print bukti penjualan">🖨️ Print</button>
    ${editable ? `<button class="ghost small" data-edit-visit="${group}">✏️ Ubah</button>
                  <button class="danger small" data-del-visit="${group}">🗑️ Hapus</button>` : '<span class="badge shrink">Terkunci</span>'}</div>
    </div>`;
  }).join('');
  main.innerHTML = `
    <div class="grid cols4">
      <div class="card stat" style="margin:0"><div class="label">Hari ini</div><div class="value">${num(agg.qty)} pcs</div></div>
      <div class="card stat" style="margin:0"><div class="label">Tunai hari ini</div><div class="value">${rp(agg.tunai)}</div></div>
      <div class="card stat" style="margin:0"><div class="label">Transfer hari ini</div><div class="value">${rp(agg.transfer)}</div></div>
      <div class="card stat" style="margin:0"><div class="label">Finpay hari ini</div><div class="value">${rp(agg.finpay)}</div></div>
    </div>
    <div class="card" style="margin-top:14px">
      <h3 style="margin-top:0">${jualan.editingGroup ? 'Ubah penjualan' : 'Input penjualan'}</h3>
      <label>Outlet (ketik untuk mencari, atau pilih dari dropdown)</label>
      <input id="j-outlet-search" list="j-outlet-list" autocomplete="off"
        placeholder="Cari nama outlet / ID…" value="${esc((jualan.outlets.find((o) => o.id === jualan.outletId) || {}).name || '')}">
      <datalist id="j-outlet-list">
        ${jualan.outlets.map((o) => `<option value="${esc(o.name)} · ${esc(o.regency)} · ID ${esc(o.external_id || o.id)}" data-id="${o.id}"></option>`).join('')}
      </datalist>
      <select id="j-outlet" size="1">
        <option value="">— Pilih outlet (${num(jualan.outlets.length)} outlet SF ini) —</option>
        ${jualan.outlets.map((o) => `<option value="${o.id}" ${o.id === jualan.outletId ? 'selected' : ''}>${esc(o.name)}${o.regency ? ' · ' + esc(o.regency) : ''}${o.external_id ? ' · ID ' + esc(o.external_id) : ''}</option>`).join('')}
      </select>
      ${jualan.outlets.length ? '' : '<p class="small warn">Belum ada outlet untuk SF ini. Admin perlu upload database outlet.</p>'}
      <h3>Produk</h3>
      ${jualan.products.length ? productRows : '<p class="muted">Belum ada produk.</p>'}
      ${jualan.products.length ? `<button class="ghost" id="j-add-product" ${jualan.rows.length >= jualan.products.length ? 'disabled' : ''} style="margin-top:10px">+ Tambah produk</button>` : ''}
      <label style="margin-top:12px">Metode pembayaran</label>
      <div class="seg">
        <button id="j-pay-tunai" class="${jualan.method === 'Tunai' ? 'active' : ''}">Tunai</button>
        <button id="j-pay-transfer" class="${jualan.method === 'Transfer' ? 'active' : ''}">Transfer</button>
        <button id="j-pay-finpay" class="${jualan.method === 'Finpay' ? 'active' : ''}">Finpay</button>
      </div>
      <label>Catatan (opsional)</label><input id="j-note" value="${esc(jualan.note)}">
      <p>Total: <b>${num(totalQty)} pcs dari ${num(filledRows.length)} produk = <span class="price">${rp(total)}</span></b></p>
      <div class="row">
        <button class="primary" id="j-save">${jualan.editingGroup ? 'Simpan perubahan' : 'Catat penjualan'}</button>
        ${jualan.editingGroup ? '<button class="ghost shrink" id="j-cancel-edit">Batal</button>' : ''}
      </div>
    </div>
    <div class="card"><h3 style="margin-top:0">Riwayat penjualan</h3>
      <p class="small muted">Penjualan hari ini masih bisa diubah/dihapus. Lewat hari ini terkunci, hubungi admin.</p>
      ${history || '<p class="muted">Belum ada penjualan.</p>'}
    </div>`;
  const search = document.getElementById('j-outlet-search');
  const select = document.getElementById('j-outlet');
  const outletLabel = (o) => `${o.name} · ${o.regency} · ID ${o.external_id || o.id}`;
  search.addEventListener('input', () => {
    const q = search.value.toLowerCase();
    const exact = jualan.outlets.find((o) => outletLabel(o).toLowerCase() === q);
    if (exact) { jualan.outletId = exact.id; select.value = String(exact.id); return; }
    select.innerHTML = '<option value="">— Pilih outlet —</option>' + jualan.outlets
      .filter((o) => o.name.toLowerCase().includes(q) || String(o.external_id).includes(q))
      .map((o) => `<option value="${o.id}" ${o.id === jualan.outletId ? 'selected' : ''}>${esc(o.name)}${o.regency ? ' · ' + esc(o.regency) : ''}${o.external_id ? ' · ID ' + esc(o.external_id) : ''}</option>`).join('');
  });
  select.addEventListener('change', () => {
    jualan.outletId = Number(select.value) || null;
    const o = jualan.outlets.find((x) => x.id === jualan.outletId);
    if (o) search.value = o.name;
  });
  main.querySelectorAll('[data-jproduct]').forEach((sel) => sel.addEventListener('change', () => {
    const row = jualan.rows[Number(sel.dataset.jproduct)];
    row.productId = Number(sel.value) || null;
    row.serialIds = null;
    const p = jualan.products.find((x) => x.id === row.productId);
    row.qty = p && p.available > 0 ? 1 : 0;
    renderJualanMain();
  }));
  main.querySelectorAll('[data-jinc]').forEach((b) => b.addEventListener('click', () => {
    const row = jualan.rows[Number(b.dataset.jinc)];
    const p = jualan.products.find((x) => x.id === row.productId);
    if (!p) return;
    if (row.qty >= p.available) return toast('SN tersedia tidak cukup.', true);
    row.qty++; row.serialIds = null;
    renderJualanMain();
  }));
  main.querySelectorAll('[data-jdec]').forEach((b) => b.addEventListener('click', () => {
    const row = jualan.rows[Number(b.dataset.jdec)];
    row.qty = Math.max(row.qty - 1, 0); row.serialIds = null;
    renderJualanMain();
  }));
  main.querySelectorAll('[data-jdel]').forEach((b) => b.addEventListener('click', () => {
    jualan.rows.splice(Number(b.dataset.jdel), 1);
    if (!jualan.rows.length) jualan.rows = emptyJualanRows();
    renderJualanMain();
  }));
  document.getElementById('j-add-product')?.addEventListener('click', () => {
    if (jualan.rows.length >= jualan.products.length) return toast('Semua jenis produk sudah ditambahkan.', true);
    jualan.rows.push({ productId: null, qty: 0, serialIds: null });
    renderJualanMain();
  });
  main.querySelectorAll('[data-pick-sn]').forEach((b) => b.addEventListener('click', () => pickSerials(Number(b.dataset.pickSn))));
  document.getElementById('j-pay-tunai').addEventListener('click', () => { jualan.method = 'Tunai'; renderJualanMain(); });
  document.getElementById('j-pay-transfer').addEventListener('click', () => { jualan.method = 'Transfer'; renderJualanMain(); });
  document.getElementById('j-pay-finpay').addEventListener('click', () => { jualan.method = 'Finpay'; renderJualanMain(); });
  document.getElementById('j-note').addEventListener('input', (e) => { jualan.note = e.target.value; });
  document.getElementById('j-cancel-edit')?.addEventListener('click', () => {
    jualan = { ...jualan, outletId: null, rows: emptyJualanRows(), note: '', editingGroup: null };
    renderJualanMain();
  });
  document.getElementById('j-save').addEventListener('click', async () => {
    const items = jualan.rows.filter((r) => r.productId && r.qty > 0)
      .map((r) => ({ productId: r.productId, qty: r.qty, serialIds: r.serialIds || undefined }));
    if (new Set(items.map((i) => i.productId)).size !== items.length) return toast('Produk yang sama tidak bisa dobel. Gabungkan jumlahnya di satu baris.', true);
    if (!jualan.outletId) return toast('Pilih outlet dulu.', true);
    if (!items.length) return toast('Tambahkan minimal satu produk.', true);
    try {
      const body = { sfMemberId: jualan.sfId, outletId: jualan.outletId, items, paymentMethod: jualan.method, note: jualan.note };
      if (jualan.editingGroup) await api('/api/sf/sales/' + jualan.editingGroup, { method: 'PUT', body });
      else await api('/api/sf/sales', { method: 'POST', body });
      toast('Penjualan tercatat.');
      jualan = { ...jualan, outletId: null, rows: emptyJualanRows(), note: '', editingGroup: null };
      renderJualanMain();
    } catch (e) { toast(e.message, true); }
  });
  main.querySelectorAll('[data-edit-visit]').forEach((b) => b.addEventListener('click', () => {
    const rows = visits[b.dataset.editVisit];
    jualan.editingGroup = b.dataset.editVisit;
    jualan.outletId = rows[0].outlet_id;
    jualan.method = rows[0].payment_method;
    jualan.note = rows[0].note || '';
    jualan.rows = rows.map((r) => ({ productId: r.product_id, qty: r.qty, serialIds: null }));
    renderJualanMain();
    window.scrollTo(0, 0);
    toast('Mode ubah: SN akan dipilih ulang dari yang tersedia (SN lama dilepas dulu saat disimpan).');
  }));
  main.querySelectorAll('[data-del-visit]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Hapus penjualan ini? SN-nya kembali tersedia.')) return;
    try {
      await api('/api/sf/sales/' + b.dataset.delVisit, { method: 'DELETE' });
      toast('Penjualan dihapus.');
      renderJualanMain();
    } catch (e) { toast(e.message, true); }
  }));
  bindPrintButtons(main);
}
async function pickSerials(rowIdx) {
  const row = jualan.rows[rowIdx];
  const productId = row?.productId;
  const p = jualan.products.find((x) => x.id === productId);
  if (!p) return;
  const data = await api(`/api/sf/serials?sfMemberId=${jualan.sfId}&productId=${productId}`);
  const chosen = new Set(row.serialIds || []);
  const box = modal(`<h3 style="margin-top:0">Pilih SN · ${esc(p.name)}</h3>
    <p class="small muted">Kosongkan pilihan untuk memakai SN tertua otomatis sesuai jumlah.</p>
    <div style="max-height:50vh;overflow:auto">
    ${data.serials.map((s) => `<label class="list-item sn-row" style="cursor:pointer">
      <input type="checkbox" value="${s.id}" ${chosen.has(s.id) ? 'checked' : ''} style="width:auto;margin:0">
      <span class="grow">${esc(s.sn)}${s.msisdn ? ' · ' + esc(s.msisdn) : ''}</span></label>`).join('') || '<p class="muted">Tidak ada SN tersedia.</p>'}
    </div>
    <div class="row" style="margin-top:14px">
      <button class="primary" id="pick-ok">Pakai SN terpilih</button>
      <button class="ghost shrink" id="pick-auto">Otomatis saja</button>
    </div>`);
  box.querySelector('#pick-ok').addEventListener('click', () => {
    const ids = [...box.querySelectorAll('input:checked')].map((i) => Number(i.value));
    if (ids.length) { row.qty = ids.length; row.serialIds = ids; }
    else { row.qty = 0; row.serialIds = null; }
    closeModal(); renderJualanMain();
  });
  box.querySelector('#pick-auto').addEventListener('click', () => {
    row.serialIds = null;
    closeModal(); renderJualanMain();
  });
}

// ---------- Database Outlet (dipakai menu Tim SF admin & menu Outlet Admin Gudang) ----------
let outletRegency = '';
function outletSectionHtml(outletsData) {
  const isGudang = state.user.role === 'gudang';
  return `
    <h2>Database Outlet${outletsData.regency ? ' · ' + esc(outletsData.regency) : ''}</h2>
    <div class="card">
      ${isGudang ? `<p class="small muted">Anda Admin Gudang kabupaten <b>${esc(state.user.regency)}</b> — hanya outlet kabupaten ini yang tampil dan bisa diatur. Baris kabupaten lain di file upload tidak dimasukkan dan dilaporkan.</p>`
        : `<label>Lihat seperti Admin Gudang kabupaten</label><select id="t-outlet-regency">
            <option value="">Semua kabupaten</option>
            ${(outletsData.regencies || []).map((r) => `<option ${r === outletRegency ? 'selected' : ''}>${esc(r)}</option>`).join('')}
          </select>`}
      <p class="small muted">Total outlet tersimpan: <b>${num(outletsData.total)}</b>. Upload Excel/CSV kolom
      <b>ID | Nama Outlet | Kabupaten | Nama SF | NO RS</b> (NO RS opsional, format lama 4 kolom tetap bisa dan tidak menghapus NO RS tersimpan).
      NO RS tidak tampil di layar/print, hanya muncul pada laporan penjualan unduhan CSV Kasir/Laporan.
      Tidak ada baris yang dilewati — nama sama beda ID/pemilik tetap terpisah,
      upload ulang file yang sama tidak membuat dobel. Nama SF yang belum terdaftar otomatis dibuatkan anggota SF.</p>
      <div class="example tablewrap"><table>
        <tr><th>ID</th><th>Nama Outlet</th><th>Kabupaten</th><th>Nama SF</th><th>NO RS</th></tr>
        <tr><td>3300014761</td><td>ADI YOGA CELL</td><td>BANGLI</td><td>HAMDAN ARIFIN</td><td>RS-001</td></tr>
      </table></div>
      <label style="margin-top:12px">File outlet (.xlsx/.csv)</label>
      <input type="file" id="t-outlet-file" accept=".xlsx,.xls,.csv">
      <div id="t-outlet-preview"></div>
      <div class="row filter-row">
        <div><label>Filter Nama SF</label><select id="t-outlet-sf">
          <option value="">Semua SF</option>
          ${outletsData.sfNames.map((n) => `<option ${n === timsf.outletSf ? 'selected' : ''}>${esc(n)}</option>`).join('')}
        </select></div>
        <div><label>Cari outlet/ID</label><input id="t-outlet-q" value="${esc(timsf.outletQ)}" placeholder="Enter untuk cari"></div>
      </div>
      <button class="ghost" id="t-outlet-add">+ Tambah outlet manual</button>
      <div style="margin-top:10px">
      ${outletsData.outlets.map((o) => `<div class="list-item stack-mobile outlet-row"><div class="grow">
        <b>${esc(o.name)}</b><br><span class="small muted">ID ${esc(o.external_id || '-')} · ${esc(o.regency)}</span><br><span class="small muted outlet-sf">SF ${esc(o.sf_name || '-')}</span>
      </div>
      <div class="list-actions"><button class="ghost small" data-outlet-edit="${o.id}">Ubah</button>
      <button class="danger small" data-outlet-del="${o.id}">Hapus</button></div></div>`).join('') || '<p class="muted">Belum ada outlet.</p>'}
      </div>
    </div>
  `;
}
function bindOutletSection(outletsData, refresh) {
  document.getElementById('t-outlet-regency')?.addEventListener('change', (e) => { outletRegency = e.target.value; refresh(); });
  document.getElementById('t-outlet-sf').addEventListener('change', (e) => { timsf.outletSf = e.target.value; refresh(); });
  document.getElementById('t-outlet-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { timsf.outletQ = e.target.value; refresh(); } });
  document.getElementById('t-outlet-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const prev = await uploadFile('/api/upload/outlets', file, true);
      const box = document.getElementById('t-outlet-preview');
      box.innerHTML = `<p>Terbaca <b>${num(prev.total)}</b> baris, <b>${num(prev.valid)}</b> siap disimpan.</p>
        ${prev.skippedOtherRegency ? `<p class="small warn">${num(prev.skippedOtherRegency)} baris kabupaten lain tidak dimasukkan (di luar kabupaten tugas Anda).</p>` : ''}
        <button class="primary" id="t-outlet-save">Simpan outlet</button>`;
      document.getElementById('t-outlet-save').addEventListener('click', async () => {
        try {
          const r = await uploadFile('/api/upload/outlets', file, false);
          toast(`Outlet: ${num(r.inserted)} baru, ${num(r.updated)} terikat ke SF, ${num(r.existing)} sudah ada.` +
            (r.skippedOtherRegency ? ` ${num(r.skippedOtherRegency)} baris kabupaten lain tidak dimasukkan.` : '') +
            (r.createdMembers.length ? ` Anggota SF baru: ${r.createdMembers.join(', ')}.` : ''));
          refresh();
        } catch (err) { toast(err.message, true); }
      });
    } catch (err) { toast(err.message, true); }
  });
  const outletForm = (o = {}) => {
    const box = modal(`<h3 style="margin-top:0">${o.id ? 'Ubah' : 'Tambah'} outlet</h3>
      <label>ID outlet</label><input id="o-ext" value="${esc(o.external_id || '')}">
      <label>Nama Outlet</label><input id="o-name" value="${esc(o.name || '')}">
      <label>Kabupaten</label><input id="o-reg" value="${esc(o.regency || '')}">
      <label>Nama SF</label><input id="o-sf" value="${esc(o.sf_name || '')}">
      <label>NO RS</label><input id="o-nors" value="${esc(o.no_rs || '')}">
      <p class="small muted">NO RS hanya muncul pada laporan penjualan unduhan CSV Kasir/Laporan, tidak tampil di layar/print.</p>
      <label>Alamat</label><input id="o-addr" value="${esc(o.address || '')}">
      <div class="row"><button class="primary" id="o-save">Simpan</button>
      <button class="ghost shrink" onclick="document.getElementById('modal-back').remove()">Batal</button></div>`);
    box.querySelector('#o-save').addEventListener('click', async () => {
      try {
        await api('/api/outlets', { method: 'POST', body: {
          id: o.id || null, externalId: box.querySelector('#o-ext').value, name: box.querySelector('#o-name').value,
          regency: box.querySelector('#o-reg').value, sfName: box.querySelector('#o-sf').value,
          noRs: box.querySelector('#o-nors').value, address: box.querySelector('#o-addr').value,
        } });
        closeModal(); toast('Outlet tersimpan.'); refresh();
      } catch (err) { toast(err.message, true); }
    });
  };
  document.getElementById('t-outlet-add').addEventListener('click', () => outletForm());
  $app.querySelectorAll('[data-outlet-edit]').forEach((b) => b.addEventListener('click', () =>
    outletForm(outletsData.outlets.find((o) => o.id == b.dataset.outletEdit))));
  $app.querySelectorAll('[data-outlet-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Hapus outlet ini?')) return;
    await api('/api/outlets/' + b.dataset.outletDel, { method: 'DELETE' });
    refresh();
  }));
}
async function viewOutlet() {
  const outletsData = await api(`/api/outlets?regency=${encodeURIComponent(outletRegency)}&sf=${encodeURIComponent(timsf.outletSf)}&q=${encodeURIComponent(timsf.outletQ)}`);
  $app.innerHTML = headerHtml('Outlet') + outletSectionHtml(outletsData);
  bindHeader();
  bindOutletSection(outletsData, viewOutlet);
}

// ---------- Tim SF: rekap + database outlet + anggota SF ----------
let timsf = { month: '', outletSf: '', outletQ: '' };
async function viewTimSf() {
  if (!timsf.month) timsf.month = new Date().toISOString().slice(0, 7);
  const [recap, outletsData, usersData] = await Promise.all([
    api('/api/recap?month=' + timsf.month),
    api(`/api/outlets?regency=${encodeURIComponent(outletRegency)}&sf=${encodeURIComponent(timsf.outletSf)}&q=${encodeURIComponent(timsf.outletQ)}`),
    api('/api/sf-members'),
  ]);
  const table = (title, rows) => `<div class="card"><h3 style="margin-top:0">${title}</h3>
    ${rows.length ? `<div class="tablewrap"><table><tr><th>Nama</th><th class="num">Qty</th><th class="num">Omzet</th></tr>
      ${rows.map((r) => `<tr><td>${esc(r.label || '-')}</td><td class="num">${num(r.qty)}</td><td class="num">${rp(r.total)}</td></tr>`).join('')}</table></div>`
      : '<p class="muted">Belum ada data bulan ini.</p>'}</div>`;
  $app.innerHTML = headerHtml('Tim SF') + `
    <h2>Rekap penjualan</h2>
    <div class="card"><div class="row">
      <div><label>Bulan</label><input type="month" id="t-month" value="${timsf.month}"></div>
      <button class="primary shrink" id="t-csv" style="align-self:flex-end;margin-bottom:12px">Unduh CSV</button>
    </div></div>
    ${table('Per SF', recap.perSf)}
    ${table('Per kabupaten', recap.perRegency)}
    ${table('Per tipe', recap.perType)}
    ${table('Per metode pembayaran', recap.perMethod)}
    ${table('Per outlet (100 teratas)', recap.perOutlet)}
    ${table('Per hari', recap.daily)}
    ${outletSectionHtml(outletsData)}
    <h2>Anggota SF</h2>
    <div class="card">
      <button class="ghost" id="t-sf-add">+ Tambah anggota SF</button>
      <div style="margin-top:10px">
      ${usersData.sfMembers.map((m) => `<div class="list-item stack-mobile"><div class="grow">
        <b>${esc(m.name)}</b> <span class="small muted">${esc(m.regency)}</span>
        ${m.active ? '' : '<span class="badge amber">Nonaktif</span>'}
      </div>
      <div class="list-actions"><button class="ghost small" data-sf-edit="${m.id}">Ubah</button>
      <button class="danger small" data-sf-del="${m.id}">Hapus</button></div></div>`).join('') || '<p class="muted">Belum ada anggota SF.</p>'}
      </div>
    </div>`;
  bindHeader();
  document.getElementById('t-month').addEventListener('change', (e) => { timsf.month = e.target.value; viewTimSf(); });
  document.getElementById('t-csv').addEventListener('click', async () => {
    const res = await fetch('/api/recap.csv?month=' + timsf.month, { headers: { Authorization: 'Bearer ' + token } });
    const text = await res.text();
    downloadText(`rekap-penjualan-${timsf.month}.csv`, text.replace(/^﻿/, ''));
  });
  bindOutletSection(outletsData, viewTimSf);
  const sfForm = (m = {}) => {
    const box = modal(`<h3 style="margin-top:0">${m.id ? 'Ubah' : 'Tambah'} anggota SF</h3>
      <label>Nama SF (persis seperti di file outlet/SN)</label><input id="m-name" value="${esc(m.name || '')}">
      <label>Kabupaten tugas</label><input id="m-reg" value="${esc(m.regency || '')}">
      <label><input type="checkbox" id="m-active" ${m.active === 0 ? '' : 'checked'} style="width:auto"> Aktif</label>
      <div class="row" style="margin-top:10px"><button class="primary" id="m-save">Simpan</button>
      <button class="ghost shrink" onclick="document.getElementById('modal-back').remove()">Batal</button></div>`);
    box.querySelector('#m-save').addEventListener('click', async () => {
      try {
        await api('/api/sf-members', { method: 'POST', body: {
          id: m.id || null, name: box.querySelector('#m-name').value,
          regency: box.querySelector('#m-reg').value, active: box.querySelector('#m-active').checked,
        } });
        closeModal(); toast('Anggota SF tersimpan.'); viewTimSf();
      } catch (err) { toast(err.message, true); }
    });
  };
  document.getElementById('t-sf-add').addEventListener('click', () => sfForm());
  $app.querySelectorAll('[data-sf-edit]').forEach((b) => b.addEventListener('click', () =>
    sfForm(usersData.sfMembers.find((m) => m.id == b.dataset.sfEdit))));
  $app.querySelectorAll('[data-sf-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Hapus anggota SF ini? Riwayat penjualannya tetap tersimpan.')) return;
    await api('/api/sf-members/' + b.dataset.sfDel, { method: 'DELETE' });
    viewTimSf();
  }));
}

// ---------- Stok (admin & Admin Gudang): produk, database harga, SN ----------
let stokRegency = '';
let moveFilter = { from: '', to: '', type: '' };
// Menu Stok model sidebar: daftar menu di kiri (HP: grid menu di atas),
// isi bagian terpilih langsung tampil di area utama. Pilihan diingat
// selama sesi agar render ulang setelah aksi tidak berpindah bagian.
let stokSection = 'produk';
let stokSnTab = 'upload';
async function viewStok() {
  const data = await api('/api/products?regency=' + encodeURIComponent(stokRegency) +
    '&moveFrom=' + encodeURIComponent(moveFilter.from) +
    '&moveTo=' + encodeURIComponent(moveFilter.to) +
    '&moveType=' + encodeURIComponent(moveFilter.type));
  const isAdmin = isAdminRole();
  const usersData = { sfMembers: data.sfMembers || [] };
  const sfName = (id) => id ? (usersData.sfMembers.find((m) => m.id === id)?.name || 'SF #' + id) : 'stok kasir';
  const availByProduct = {};
  const availCount = {};
  for (const c of data.serialCounts) {
    (availByProduct[c.product_id] = availByProduct[c.product_id] || []).push(`${sfName(c.sf_member_id)}: ${num(c.c)}`);
    availCount[c.product_id] = (availCount[c.product_id] || 0) + c.c;
  }
  const totalAvail = Object.values(availCount).reduce((a, b) => a + b, 0);
  const snSum = data.serialSummary || { total: totalAvail, available: totalAvail, sold: 0, out: 0 };
  const sideBtn = (id, title, summary) => `<button type="button" data-stok-section="${id}" class="${stokSection === id ? 'active' : ''}"><span class="stok-nav-title">${title}</span><span class="stok-nav-summary">${summary}</span></button>`;
  const panelHidden = (id) => stokSection === id ? '' : ' hidden';
  const snPanelHidden = (id) => stokSnTab === id ? '' : ' hidden';
  $app.innerHTML = headerHtml('Stok') + `
  <div class="stok-layout">
    <nav class="stok-sidebar" aria-label="Menu Stok">
      ${sideBtn('produk', '📦 Produk & stok', `${num(data.products.length)} produk · ${num(totalAvail)} SN tersedia`)}
      ${sideBtn('harga', '🏷️ Database Harga', `${num(data.prices.length)} harga produk terdaftar`)}
      ${sideBtn('sn', '🔢 Nomor Serial (SN)', `${num(snSum.total)} SN · ${num(snSum.available)} tersedia · ${num(snSum.sold)} terjual`)}
      ${sideBtn('mutasi', '🔁 Riwayat mutasi stok', `${num((data.moves || []).length)} mutasi ditampilkan`)}
    </nav>
    <div class="stok-main">
    <section data-stok-panel="produk"${panelHidden('produk')}>
    <h2 style="margin-top:0">Produk & stok${data.regency ? ' · ' + esc(data.regency) : ''}</h2>
    <div class="card">
      ${isAdmin ? `<label>Lihat seperti Admin Gudang kabupaten</label><select id="s-regency">
          <option value="">Semua kabupaten</option>
          ${(data.regencies || []).map((r) => `<option ${r === stokRegency ? 'selected' : ''}>${esc(r)}</option>`).join('')}
        </select>`
        : `<p class="small muted">Anda Admin Gudang kabupaten <b>${esc(state.user.regency)}</b> — SN dan SF yang tampil hanya kabupaten ini. Database Harga dan master produk berlaku bersama semua kabupaten dan bisa Anda ubah; mutasi stok manual tetap diatur admin utama, Anda input stok lewat upload SN.</p>`}
      <button class="ghost" id="s-product-add">+ Tambah produk</button>
      <div style="margin-top:10px">
      ${data.products.map((p) => `<div class="list-item stack-mobile"><div class="grow">
        <b>${esc(p.name)}</b>
        <span class="badge ${p.category === 'perdana' ? 'red' : 'blue'}">${esc(p.brand || 'Telkomsel')} · ${esc(p.category)}</span>
        ${p.price > 0 ? '' : '<span class="badge amber">harga belum diatur</span>'}
<br>
        <span class="small muted">Jual <span class="price">${rp(p.price)}</span> · Modal ${rp(p.cost)} ·
        <span class="${p.stock <= p.min_stock ? 'warn' : ''}">Stok ${num(p.stock)} pcs</span> ·
        SN tersedia ${num(availCount[p.id] || 0)}${(availByProduct[p.id] || []).length ? ' (' + esc(availByProduct[p.id].join(' · ')) + ')' : ''}</span>
      </div>
      <div class="list-actions"><button class="ghost small" data-product-detail="${p.id}">Detail</button>
      ${isAdmin ? `<button class="ghost small" data-stock-adjust="${p.id}">Mutasi</button>` : ''}
      <button class="ghost small" data-product-edit="${p.id}">Ubah</button>
      <button class="danger small" data-product-del="${p.id}">Hapus</button></div></div>`).join('') || '<p class="muted">Belum ada produk. Upload SN dari file akan membuat produk otomatis.</p>'}
      </div>
    </div>
    </section>
    <section data-stok-panel="harga"${panelHidden('harga')}>
    <h2 style="margin-top:0">Database Harga</h2>
    <div class="card">
      <p class="small muted">Harga jual & modal per nama produk. Setiap upload SN, harga produk otomatis mengikuti database ini sesuai nama produknya.</p>
      <div class="row">
        <button class="ghost shrink" id="s-price-add">+ Tambah harga</button>
        <button class="ghost shrink" id="s-price-seed">Ambil dari produk</button>
        <button class="ghost shrink" id="s-price-example">Unduh contoh format (.csv)</button>
      </div>
      <label style="margin-top:12px">Upload database harga (.xlsx/.csv) — kolom Nama Produk | Harga Jual | Harga Modal</label>
      <input type="file" id="s-price-file" accept=".xlsx,.xls,.csv">
      <div id="s-price-preview"></div>
      <div style="margin-top:10px">
      ${data.prices.map((r) => `<div class="list-item stack-mobile"><div class="grow">
        <b>${esc(r.name)}</b><br><span class="small muted">Jual ${rp(r.price)} · Modal ${rp(r.cost)}</span>
      </div>
      <div class="list-actions"><button class="ghost small" data-price-edit="${r.id}">Ubah</button>
      <button class="danger small" data-price-del="${r.id}">Hapus</button></div></div>`).join('') || '<p class="muted">Database harga masih kosong.</p>'}
      </div>
    </div>
    </section>
    <section data-stok-panel="sn"${panelHidden('sn')}>
    <h2 style="margin-top:0">Nomor Serial (SN)</h2>
    <div class="subtabs" role="tablist" aria-label="Menu Nomor Serial">
      <button type="button" data-sn-tab="upload" class="${stokSnTab === 'upload' ? 'active' : ''}">Upload SN per produk & SF</button>
      <button type="button" data-sn-tab="file" class="${stokSnTab === 'file' ? 'active' : ''}">Upload file lengkap</button>
      <button type="button" data-sn-tab="list" class="${stokSnTab === 'list' ? 'active' : ''}">Daftar SN</button>
    </div>
    <div data-sn-panel="upload"${snPanelHidden('upload')}>
    <div class="card">
      <p class="small muted">Cara paling gampang: <b>1)</b> pilih produk, <b>2)</b> pilih SF,
      <b>3)</b> upload file atau tempel daftar <b>SN + MSISDN</b> saja. SN otomatis tercatat sebagai
      produk dan SF terpilih, harga mengikuti Database Harga.</p>
      <label>1. Produk</label><select id="s-new-product">
        <option value="">— Pilih produk —</option>
        ${data.products.map((p) => `<option value="${p.id}">${esc(p.name)} · Jual ${rp(p.price)}</option>`).join('')}
      </select>
      <label>2. SF pemilik SN</label><select id="s-new-sf">
        ${isAdmin ? '<option value="">Stok kasir (tanpa SF)</option>' : '<option value="">— Pilih SF —</option>'}
        ${usersData.sfMembers.map((m) => `<option value="${m.id}">${esc(m.name)}${m.regency ? ' · ' + esc(m.regency) : ''}</option>`).join('')}
      </select>
      <label>3. File SN + MSISDN (.xlsx/.csv, dua kolom: SN | MSISDN)</label>
      <input type="file" id="s-new-file" accept=".xlsx,.xls,.csv">
      <label>…atau tempel daftar SN (satu per baris; boleh SN,MSISDN)</label>
      <textarea id="s-new-text" rows="6" placeholder="8962101234567890101,081234567801"></textarea>
      <div id="s-new-preview"></div>
      <div class="row">
        <button class="ghost shrink" id="s-new-check">Pratinjau</button>
        <button class="primary" id="s-new-save">Simpan SN</button>
      </div>
    </div>
    </div>
    <div data-sn-panel="file"${snPanelHidden('file')}>
    <div class="card">
      <p class="small muted">Format kolom <b>Nama Produk | SN | MSISDN | Nama SF</b>. MSISDN diisi untuk perdana, kosongkan untuk voucher.
      Nama SF kosong = stok kasir. Nama produk mengikuti file; produk baru dibuat otomatis dan harganya dari Database Harga.
      <b>Penting:</b> format kolom SN & MSISDN di Excel sebagai <b>Text</b> agar tidak berubah jadi notasi ilmiah (8,9621E+18).</p>
      <div class="example tablewrap"><table>
        <tr><th>Nama Produk</th><th>SN</th><th>MSISDN</th><th>Nama SF</th></tr>
        <tr><td>Perdana Simpati 25GB</td><td>8962101234567890101</td><td>081234567801</td><td>${esc(usersData.sfMembers[0]?.name || 'NAMA SF')}</td></tr>
        <tr><td>Voucher Data 5GB</td><td>1234567890123401</td><td></td><td>${esc(usersData.sfMembers[0]?.name || 'NAMA SF')}</td></tr>
        <tr><td>Perdana BYU 10GB</td><td>8962101234567890201</td><td>085712345601</td><td></td></tr>
      </table></div>
      <button class="ghost" id="s-sn-example" style="margin:10px 0">Unduh contoh format (.csv)</button>
      <label>File SN (.xlsx/.csv)</label>
      <input type="file" id="s-sn-file" accept=".xlsx,.xls,.csv">
      <div id="s-sn-preview"></div>
    </div>
    </div>
    <div data-sn-panel="list"${snPanelHidden('list')}>
    <div class="card">
      <p class="small muted">Pilih per SF atau per produk agar daftarnya ringkas; jumlah pada tiap pilihan mengikuti filter lain yang aktif.</p>
      <div id="s-sn-controls"><p class="muted">Memuat…</p></div>
      <div id="s-sn-list"></div>
    </div>
    </div>
    </section>
    <section data-stok-panel="mutasi"${panelHidden('mutasi')}>
    <h2 style="margin-top:0">Riwayat mutasi stok${data.regency ? ' · ' + esc(data.regency) : ''}</h2>
    <div class="card">
      <p class="small muted">Tracking stok masuk & keluar${data.regency ? ' kabupaten ' + esc(data.regency) : ''}:
      upload SN, mutasi manual, opname, penjualan, dan retur — lengkap tanggal dan jam WITA.</p>
      ${moveFilterHtml('mv', moveFilter)}
      ${moveRowsHtml(data.moves || [], true)}
    </div>
    </section>
    </div>
  </div>`;
  bindHeader();
  // Sidebar menu Stok + sub-menu tab Nomor Serial: klik menu menampilkan
  // isinya di area utama (satu bagian tampil pada satu waktu).
  $app.querySelectorAll('[data-stok-section]').forEach((b) => b.addEventListener('click', () => {
    if (stokSection === b.dataset.stokSection) return;
    stokSection = b.dataset.stokSection;
    $app.querySelectorAll('[data-stok-section]').forEach((x) =>
      x.classList.toggle('active', x.dataset.stokSection === stokSection));
    $app.querySelectorAll('[data-stok-panel]').forEach((p) => { p.hidden = p.dataset.stokPanel !== stokSection; });
    window.scrollTo(0, 0);
    animateMenu($app.querySelector(`[data-stok-panel="${stokSection}"]`));
  }));
  $app.querySelectorAll('[data-sn-tab]').forEach((b) => b.addEventListener('click', () => {
    if (stokSnTab === b.dataset.snTab) return;
    stokSnTab = b.dataset.snTab;
    $app.querySelectorAll('[data-sn-tab]').forEach((x) =>
      x.classList.toggle('active', x.dataset.snTab === stokSnTab));
    $app.querySelectorAll('[data-sn-panel]').forEach((p) => { p.hidden = p.dataset.snPanel !== stokSnTab; });
    window.scrollTo(0, 0);
    animateMenu($app.querySelector(`[data-sn-panel="${stokSnTab}"]`));
  }));
  document.getElementById('s-regency')?.addEventListener('change', (e) => { stokRegency = e.target.value; viewStok(); });
  document.getElementById('mv-apply')?.addEventListener('click', () => {
    moveFilter = {
      from: document.getElementById('mv-from').value,
      to: document.getElementById('mv-to').value,
      type: document.getElementById('mv-type').value,
    };
    viewStok();
  });
  // Detail stok satu produk: semua data stok SF + SN + tracking bertanggal.
  const productDetail = async (productId, f = { status: '', q: '', from: '', to: '', type: '' }) => {
    const d = await api('/api/products/' + productId + '/detail?regency=' + encodeURIComponent(stokRegency) +
      '&status=' + encodeURIComponent(f.status) + '&q=' + encodeURIComponent(f.q) +
      '&moveFrom=' + encodeURIComponent(f.from) + '&moveTo=' + encodeURIComponent(f.to) +
      '&moveType=' + encodeURIComponent(f.type));
    const p = d.product, s = d.summary;
    const statusBadge = (st) => st === 'available' ? '<span class="badge green">tersedia</span>'
      : st === 'sold' ? '<span class="badge red">terjual</span>' : '<span class="badge amber">keluar</span>';
    const box = modal(`<h3 style="margin-top:0">Detail stok · ${esc(p.name)}</h3>
      <p class="small muted">${esc(p.brand || 'Telkomsel')} · ${esc(p.category)} · Jual ${rp(p.price)} · Modal ${rp(p.cost)}${d.regency ? ' · Kabupaten ' + esc(d.regency) : ''}</p>
      <div class="grid cols4">
        <div class="stat"><div class="label">Stok pcs</div><div class="value">${num(s.stock)}</div></div>
        <div class="stat"><div class="label">SN tersedia</div><div class="value">${num(s.available)}</div></div>
        <div class="stat"><div class="label">Terjual</div><div class="value">${num(s.sold)}</div></div>
        <div class="stat"><div class="label">Keluar</div><div class="value">${num(s.out)}</div></div>
      </div>
      <h3>Stok per SF</h3>
      ${d.perSf.map((r) => `<div class="list-item"><div class="grow">
        <b>${esc(r.sfName)}</b>${r.regency ? ' <span class="small muted">· ' + esc(r.regency) + '</span>' : ''}<br>
        <span class="small muted">Tersedia ${num(r.available)} · Terjual ${num(r.sold)} · Keluar ${num(r.out)}</span>
      </div></div>`).join('') || '<p class="muted">Belum ada SN untuk produk ini.</p>'}
      <h3>Data SN (${num(d.serialTotal)})</h3>
      <div class="row filter-row">
        <div><label>Status</label><select id="d-status">
          <option value="">Semua status</option>
          <option value="available" ${f.status === 'available' ? 'selected' : ''}>Tersedia</option>
          <option value="sold" ${f.status === 'sold' ? 'selected' : ''}>Terjual</option>
          <option value="out" ${f.status === 'out' ? 'selected' : ''}>Keluar</option>
        </select></div>
        <div><label>Cari SN / MSISDN / nama SF</label><input id="d-q" value="${esc(f.q)}" placeholder="Enter untuk cari"></div>
        <button class="ghost shrink" id="d-sn-apply" style="align-self:flex-end;margin-bottom:12px">Cari</button>
      </div>
      <div style="max-height:320px;overflow:auto">
      ${d.serials.map((r) => `<div class="list-item sn-row"><div class="grow">
        <b class="sn-number">${esc(r.sn)}</b>${r.msisdn ? ' · <span class="sn-number">' + esc(r.msisdn) + '</span>' : ''} ${statusBadge(r.status)}<br>
        <span class="small muted">${esc(r.sf_name || 'stok kasir')}${r.sf_regency ? ' · ' + esc(r.sf_regency) : ''} ·
        Masuk ${fmtWita(r.created_at)}${r.status === 'sold' ? ' · Terjual ' + fmtWita(r.sold_at) + (r.outlet_name ? ' di ' + esc(r.outlet_name) : '') : ''}</span>
      </div></div>`).join('') || '<p class="muted">Tidak ada SN pada filter ini.</p>'}
      </div>
      <h3>Tracking stok masuk & keluar</h3>
      ${moveFilterHtml('d-mv', f)}
      <div style="max-height:320px;overflow:auto">${moveRowsHtml(d.moves || [], false)}</div>
      <div class="row" style="margin-top:12px">
        <button class="ghost shrink" onclick="document.getElementById('modal-back').remove()">Tutup</button></div>`);
    const reload = (patch) => productDetail(productId, { ...f, ...patch }).catch((e) => toast(e.message, true));
    box.querySelector('#d-sn-apply').addEventListener('click', () => reload({
      status: box.querySelector('#d-status').value, q: box.querySelector('#d-q').value,
    }));
    box.querySelector('#d-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') reload({ status: box.querySelector('#d-status').value, q: e.target.value });
    });
    box.querySelector('#d-mv-apply').addEventListener('click', () => reload({
      from: box.querySelector('#d-mv-from').value,
      to: box.querySelector('#d-mv-to').value,
      type: box.querySelector('#d-mv-type').value,
    }));
  };
  $app.querySelectorAll('[data-product-detail]').forEach((b) => b.addEventListener('click', () =>
    productDetail(b.dataset.productDetail).catch((e) => toast(e.message, true))));
  // Daftar SN ringkas: dropdown Per SF / Per produk / Status + pencarian,
  // 50 pertama (bisa tampilkan semua), pilih banyak untuk hapus/pindah.
  const snFilter = { sf: '', productId: '', status: '', q: '' };
  let snShowAll = false;
  const snChecked = new Set();
  const loadSerials = async () => {
    const d = await api('/api/serials?regency=' + encodeURIComponent(stokRegency) +
      '&sf=' + encodeURIComponent(snFilter.sf) +
      '&productId=' + encodeURIComponent(snFilter.productId) +
      '&status=' + encodeURIComponent(snFilter.status) +
      '&q=' + encodeURIComponent(snFilter.q));
    const sfLabel = snFilter.sf === 'kasir' ? 'stok kasir'
      : snFilter.sf ? (d.sfOptions.find((o) => o.id === snFilter.sf)?.name || 'SF terpilih') : 'semua SF';
    const productLabel = snFilter.productId
      ? (d.productOptions.find((o) => o.id == snFilter.productId)?.name || 'produk terpilih') : 'semua produk';
    document.getElementById('s-sn-controls').innerHTML = `
      <div class="row filter-row">
        <div><label>Per SF</label><select id="s-sn-sf">
          <option value="">Semua SF</option>
          ${d.sfOptions.map((o) => `<option value="${esc(o.id)}" ${o.id === snFilter.sf ? 'selected' : ''}>${esc(o.name)}${o.regency ? ' · ' + esc(o.regency) : ''} · ${num(o.count)} SN</option>`).join('')}
        </select></div>
        <div><label>Per produk</label><select id="s-sn-product">
          <option value="">Semua produk</option>
          ${d.productOptions.map((o) => `<option value="${o.id}" ${String(o.id) === snFilter.productId ? 'selected' : ''}>${esc(o.name)} · ${num(o.count)} SN</option>`).join('')}
        </select></div>
        <div><label>Status</label><select id="s-sn-status">
          <option value="">Semua status · ${num(d.statusCounts.all)} SN</option>
          <option value="available" ${snFilter.status === 'available' ? 'selected' : ''}>Tersedia · ${num(d.statusCounts.available)} SN</option>
          <option value="sold" ${snFilter.status === 'sold' ? 'selected' : ''}>Terjual · ${num(d.statusCounts.sold)} SN</option>
          <option value="out" ${snFilter.status === 'out' ? 'selected' : ''}>Keluar · ${num(d.statusCounts.out)} SN</option>
        </select></div>
      </div>
      <div class="row filter-row">
        <div><label>Cari SN / MSISDN</label><input id="s-sn-q" value="${esc(snFilter.q)}" placeholder="Enter untuk cari"></div>
        <button class="ghost shrink" id="s-sn-search" style="align-self:flex-end;margin-bottom:12px">Cari</button>
        <button class="ghost shrink" id="s-sn-reset" style="align-self:flex-end;margin-bottom:12px">Reset pilihan</button>
      </div>
      <p class="small muted">${num(d.total)} SN · ${esc(sfLabel)} · ${esc(productLabel)} · ${num(d.availableTotal)} tersedia</p>`;
    const shown = snShowAll ? d.serials : d.serials.slice(0, 50);
    document.getElementById('s-sn-list').innerHTML = `
      <label class="small"><input type="checkbox" id="s-sn-all" style="width:auto"> Pilih semua yang tampil (tersedia)</label>
      ${shown.map((s) => `<div class="list-item sn-row">
      <input type="checkbox" class="sn-check" value="${s.id}" ${s.status === 'available' ? '' : 'disabled'} ${snChecked.has(s.id) ? 'checked' : ''} style="width:auto;margin:0">
      <div class="grow"><b class="sn-number">${esc(s.sn)}</b>${s.msisdn ? ' · <span class="sn-number">' + esc(s.msisdn) + '</span>' : ''}<br>
      <span class="small muted">${esc(s.product_name)} · ${esc(s.sf_name || 'stok kasir')}${s.sf_regency ? ' · ' + esc(s.sf_regency) : ''} · Masuk ${fmtWita(s.created_at)}${s.status === 'sold' && s.sold_at ? ' · Terjual ' + fmtWita(s.sold_at) + (s.outlet_name ? ' di ' + esc(s.outlet_name) : '') : ''}</span>
      <span class="badge ${s.status === 'available' ? 'green' : s.status === 'sold' ? 'red' : 'amber'}">${s.status === 'available' ? 'tersedia' : s.status === 'sold' ? 'terjual' : 'keluar'}</span></div>
      ${s.status === 'available' ? `<button class="danger small shrink" data-sn-del="${s.id}">Hapus</button>` : ''}
    </div>`).join('') || '<p class="muted">Tidak ada SN pada pilihan ini.</p>'}
      ${!snShowAll && d.total > shown.length ? `<button class="ghost" id="s-sn-showall">Tampilkan semua ${num(d.total)} SN</button>` : ''}
      <div class="row" style="margin-top:12px">
        <button class="danger shrink" id="s-sn-del-bulk" style="align-self:flex-end;margin-bottom:12px">Hapus terpilih (<span id="s-sn-checked-count">${snChecked.size}</span>)</button>
        <div><label>Pindahkan ke SF / stok kasir lain</label><select id="s-sn-target">
          ${isAdmin ? '<option value="">Stok kasir</option>' : '<option value="">— Pilih SF —</option>'}
          ${usersData.sfMembers.map((m) => `<option value="${m.id}">${esc(m.name)}${m.regency ? ' · ' + esc(m.regency) : ''}</option>`).join('')}
        </select></div>
        <button class="ghost shrink" id="s-sn-move" style="align-self:flex-end;margin-bottom:12px">Pindahkan</button>
      </div>
      <p class="small muted">Tanpa centang, Pindahkan berlaku untuk semua SN tersedia hasil pilihan di atas (${num(d.availableTotal)} SN).</p>`;
    const refilter = (patch) => {
      Object.assign(snFilter, patch);
      snShowAll = false;
      snChecked.clear();
      loadSerials().catch((e) => toast(e.message, true));
    };
    document.getElementById('s-sn-sf').addEventListener('change', (e) => refilter({ sf: e.target.value }));
    document.getElementById('s-sn-product').addEventListener('change', (e) => refilter({ productId: e.target.value }));
    document.getElementById('s-sn-status').addEventListener('change', (e) => refilter({ status: e.target.value }));
    document.getElementById('s-sn-search').addEventListener('click', () =>
      refilter({ q: document.getElementById('s-sn-q').value }));
    document.getElementById('s-sn-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') refilter({ q: e.target.value });
    });
    document.getElementById('s-sn-reset').addEventListener('click', () =>
      refilter({ sf: '', productId: '', status: '', q: '' }));
    document.getElementById('s-sn-showall')?.addEventListener('click', () => {
      snShowAll = true;
      loadSerials().catch((e) => toast(e.message, true));
    });
    const syncCheckedCount = () => {
      document.getElementById('s-sn-checked-count').textContent = snChecked.size;
    };
    document.querySelectorAll('.sn-check').forEach((i) => i.addEventListener('change', () => {
      if (i.checked) snChecked.add(Number(i.value)); else snChecked.delete(Number(i.value));
      syncCheckedCount();
    }));
    document.getElementById('s-sn-all').addEventListener('change', (e) => {
      document.querySelectorAll('.sn-check:not(:disabled)').forEach((i) => {
        i.checked = e.target.checked;
        if (i.checked) snChecked.add(Number(i.value)); else snChecked.delete(Number(i.value));
      });
      syncCheckedCount();
    });
    document.querySelectorAll('[data-sn-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Hapus SN ini? Stok berkurang satu.')) return;
      await api('/api/serials/' + b.dataset.snDel, { method: 'DELETE' });
      viewStok();
    }));
    document.getElementById('s-sn-del-bulk').addEventListener('click', async () => {
      const ids = [...snChecked];
      if (!ids.length) return toast('Centang SN yang akan dihapus dulu.', true);
      if (!confirm(`Hapus ${ids.length} SN terpilih? Stok berkurang dan mutasi tercatat.`)) return;
      try {
        const r = await api('/api/serials/delete-bulk', { method: 'POST', body: { ids } });
        toast(`${num(r.deleted)} SN terhapus.`);
        viewStok();
      } catch (err) { toast(err.message, true); }
    });
    document.getElementById('s-sn-move').addEventListener('click', async () => {
      const ids = [...snChecked];
      const target = document.getElementById('s-sn-target').value;
      if (!isAdmin && !target) return toast('Pilih SF tujuan dulu.', true);
      if (!ids.length && !confirm(`Pindahkan semua ${num(d.availableTotal)} SN tersedia hasil pilihan ini?`)) return;
      try {
        const r = await api('/api/serials/reassign', { method: 'POST', body: {
          ids, filter: ids.length ? undefined : { ...snFilter },
          sfMemberId: target || null, regency: stokRegency,
        } });
        toast(`${num(r.moved)} SN dipindahkan.`);
        viewStok();
      } catch (err) { toast(err.message, true); }
    });
  };
  loadSerials().catch((e) => toast(e.message, true));

  const productForm = (p = {}) => {
    const box = modal(`<h3 style="margin-top:0">${p.id ? 'Ubah' : 'Tambah'} produk</h3>
      <label>Nama produk</label><input id="p-name" value="${esc(p.name || '')}">
      <div class="row">
        <div><label>Kategori</label><select id="p-cat">
          <option value="perdana" ${p.category === 'perdana' ? 'selected' : ''}>Perdana</option>
          <option value="voucher" ${p.category === 'voucher' ? 'selected' : ''}>Voucher</option></select></div>
        <div><label>Brand</label><input id="p-brand" value="${esc(p.brand || '')}" placeholder="Simpati / BYU / Telkomsel"></div>
      </div>
      <div class="row">
        <div><label>Harga jual</label><input id="p-price" type="number" value="${p.price || 0}"></div>
        <div><label>Harga modal</label><input id="p-cost" type="number" value="${p.cost || 0}"></div>
      </div>
      <div class="row">
        ${p.id || !isAdmin ? '' : '<div><label>Stok awal</label><input id="p-stock" type="number" value="0"></div>'}
        <div><label>Stok minimum (peringatan)</label><input id="p-min" type="number" value="${p.min_stock ?? 5}"></div>
      </div>
      <div class="row" style="margin-top:10px"><button class="primary" id="p-save">Simpan</button>
      <button class="ghost shrink" onclick="document.getElementById('modal-back').remove()">Batal</button></div>`);
    box.querySelector('#p-save').addEventListener('click', async () => {
      try {
        await api('/api/products', { method: 'POST', body: {
          id: p.id || null, name: box.querySelector('#p-name').value, category: box.querySelector('#p-cat').value,
          brand: box.querySelector('#p-brand').value, price: box.querySelector('#p-price').value,
          cost: box.querySelector('#p-cost').value, stock: box.querySelector('#p-stock')?.value || 0,
          minStock: box.querySelector('#p-min').value,
        } });
        closeModal(); toast('Produk tersimpan.'); viewStok();
      } catch (e) { toast(e.message, true); }
    });
  };
  document.getElementById('s-product-add')?.addEventListener('click', () => productForm());
  $app.querySelectorAll('[data-product-edit]').forEach((b) => b.addEventListener('click', () =>
    productForm(data.products.find((p) => p.id == b.dataset.productEdit))));
  $app.querySelectorAll('[data-product-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Hapus produk ini?')) return;
    try { await api('/api/products/' + b.dataset.productDel, { method: 'DELETE' }); viewStok(); }
    catch (e) { toast(e.message, true); }
  }));
  $app.querySelectorAll('[data-stock-adjust]').forEach((b) => b.addEventListener('click', () => {
    const p = data.products.find((x) => x.id == b.dataset.stockAdjust);
    const box = modal(`<h3 style="margin-top:0">Mutasi stok · ${esc(p.name)}</h3>
      <p class="muted">Stok sekarang ${num(p.stock)}. Stok keluar menandai SN tersedia tertua sebagai keluar.</p>
      <label>Jenis</label><select id="a-type">
        <option value="masuk">Stok masuk</option><option value="keluar">Stok keluar</option><option value="opname">Opname (isi stok akhir)</option>
      </select>
      <label>Jumlah</label><input id="a-qty" type="number" value="0">
      <label>Catatan</label><input id="a-note">
      <div class="row"><button class="primary" id="a-save">Simpan mutasi</button>
      <button class="ghost shrink" onclick="document.getElementById('modal-back').remove()">Batal</button></div>`);
    box.querySelector('#a-save').addEventListener('click', async () => {
      try {
        await api('/api/stock/adjust', { method: 'POST', body: {
          productId: p.id, type: box.querySelector('#a-type').value,
          qty: box.querySelector('#a-qty').value, note: box.querySelector('#a-note').value,
        } });
        closeModal(); toast('Mutasi tersimpan.'); viewStok();
      } catch (e) { toast(e.message, true); }
    });
  }));

  const priceForm = (r = {}) => {
    const box = modal(`<h3 style="margin-top:0">${r.id ? 'Ubah' : 'Tambah'} harga</h3>
      <label>Nama produk (persis seperti di file SN)</label><input id="pr-name" value="${esc(r.name || '')}">
      <div class="row">
        <div><label>Harga jual</label><input id="pr-price" type="number" value="${r.price || 0}"></div>
        <div><label>Harga modal</label><input id="pr-cost" type="number" value="${r.cost || 0}"></div>
      </div>
      <div class="row"><button class="primary" id="pr-save">Simpan</button>
      <button class="ghost shrink" onclick="document.getElementById('modal-back').remove()">Batal</button></div>`);
    box.querySelector('#pr-save').addEventListener('click', async () => {
      try {
        await api('/api/prices', { method: 'POST', body: {
          id: r.id || null, name: box.querySelector('#pr-name').value,
          price: box.querySelector('#pr-price').value, cost: box.querySelector('#pr-cost').value,
        } });
        closeModal(); toast('Harga tersimpan.'); viewStok();
      } catch (e) { toast(e.message, true); }
    });
  };
  document.getElementById('s-price-add').addEventListener('click', () => priceForm());
  $app.querySelectorAll('[data-price-edit]').forEach((b) => b.addEventListener('click', () =>
    priceForm(data.prices.find((r) => r.id == b.dataset.priceEdit))));
  $app.querySelectorAll('[data-price-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Hapus baris harga ini?')) return;
    await api('/api/prices/' + b.dataset.priceDel, { method: 'DELETE' });
    viewStok();
  }));
  document.getElementById('s-price-seed').addEventListener('click', async () => {
    const r = await api('/api/prices/seed', { method: 'POST' });
    toast(`${num(r.added)} harga diambil dari produk.`);
    viewStok();
  });
  document.getElementById('s-price-example').addEventListener('click', () =>
    downloadText('contoh-format-database-harga.csv',
      'Nama Produk,Harga Jual,Harga Modal\r\nPerdana Simpati 25GB,68000,60000\r\nPerdana BYU 10GB,44000,38000\r\nVoucher Data 5GB,10000,8000\r\n'));
  document.getElementById('s-price-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const prev = await uploadFile('/api/upload/prices', file, true);
      const box = document.getElementById('s-price-preview');
      box.innerHTML = `<p>Terbaca <b>${num(prev.total)}</b> baris, <b>${num(prev.valid)}</b> siap disimpan.</p>
        <button class="primary" id="s-price-save">Simpan database harga</button>`;
      document.getElementById('s-price-save').addEventListener('click', async () => {
        try {
          const r = await uploadFile('/api/upload/prices', file, false);
          toast(`Database harga: ${num(r.inserted)} baru, ${num(r.updated)} diperbarui.`);
          viewStok();
        } catch (err) { toast(err.message, true); }
      });
    } catch (err) { toast(err.message, true); }
  });

  document.getElementById('s-sn-example').addEventListener('click', () => {
    const sf = usersData.sfMembers[0]?.name || 'NAMA SF';
    downloadText('contoh-format-upload-sn.csv',
      'Nama Produk,SN,MSISDN,Nama SF\r\n' +
      `Perdana Simpati 25GB,8962101234567890101,081234567801,${sf}\r\n` +
      `Voucher Data 5GB,1234567890123401,,${sf}\r\n` +
      'Perdana BYU 10GB,8962101234567890201,085712345601,\r\n');
  });
  document.getElementById('s-sn-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const prev = await uploadFile('/api/upload/serials-file', file, true);
      const box = document.getElementById('s-sn-preview');
      box.innerHTML = `
        <p>Terbaca <b>${num(prev.total)}</b> baris — <b class="ok-text">${num(prev.ready)} SN baru siap disimpan</b>,
        ${num(prev.invalid)} tidak valid, ${num(prev.duplicate)} dobel.</p>
        <p class="small muted">Per produk: ${Object.entries(prev.perProduct).map(([k, v]) => `${esc(k)}: ${num(v)}`).join(' · ') || '-'}</p>
        <p class="small muted">Pembagian: ${Object.entries(prev.perSf).map(([k, v]) => `${esc(k)}: ${num(v)}`).join(' · ') || '-'}</p>
        ${prev.unpriced.length ? `<p class="small warn">Belum ada di Database Harga (harga Rp0): ${prev.unpriced.map(esc).join(', ')}</p>` : ''}
        ${prev.warnings.map((w) => `<p class="small warn">${esc(w)}</p>`).join('')}
        ${prev.problems.length ? `<details><summary>Baris bermasalah (${num(prev.problems.length)} ditampilkan)</summary>
          ${prev.problems.map((r) => `<div class="small muted">${esc(r.name)} · ${esc(r.sn)} · ${esc(r.reason)}</div>`).join('')}</details>` : ''}
        <button class="primary" id="s-sn-save" ${prev.ready ? '' : 'disabled'}>Simpan ${num(prev.ready)} SN</button>`;
      document.getElementById('s-sn-save').addEventListener('click', async () => {
        try {
          const r = await uploadFile('/api/upload/serials-file', file, false);
          toast(`${num(r.inserted)} SN tersimpan.` + (r.createdProducts.length ? ` Produk baru: ${r.createdProducts.join(', ')}.` : ''));
          viewStok();
        } catch (err) { toast(err.message, true); }
      });
    } catch (err) { toast(err.message, true); }
  });
  const newSnBody = async (preview) => {
    const productId = document.getElementById('s-new-product').value;
    const sfMemberId = document.getElementById('s-new-sf').value || null;
    if (!productId) throw new Error('Pilih produk dulu dari dropdown.');
    if (!isAdmin && !sfMemberId) throw new Error('Pilih SF dulu dari dropdown.');
    const file = document.getElementById('s-new-file').files[0];
    const text = document.getElementById('s-new-text').value.trim();
    if (!file && !text) throw new Error('Upload file SN+MSISDN atau tempel daftar SN dulu.');
    const body = { productId, sfMemberId, preview };
    if (file) body.dataBase64 = await fileToBase64(file);
    else body.text = text;
    return body;
  };
  document.getElementById('s-new-check').addEventListener('click', async () => {
    try {
      const r = await api('/api/upload/serials-manual', { method: 'POST', body: await newSnBody(true) });
      document.getElementById('s-new-preview').innerHTML = `
        <p><b>${esc(r.productName)}</b> untuk <b>${esc(r.sfName)}</b> · Harga jual ${rp(r.price)} · Modal ${rp(r.cost)}
        ${r.priced ? '(dari Database Harga)' : '<span class="warn">(belum ada di Database Harga)</span>'}</p>
        <p>Terbaca <b>${num(r.total)}</b> baris — <b class="ok-text">${num(r.ready)} SN siap disimpan</b>,
        ${num(r.invalid)} tidak valid, ${num(r.duplicate)} dobel.</p>
        ${(r.warnings || []).map((w) => `<p class="small warn">${esc(w)}</p>`).join('')}
        ${r.problems.length ? `<details><summary>Baris bermasalah</summary>
          ${r.problems.map((x) => `<div class="small muted">${esc(x.sn)} · ${esc(x.reason)}</div>`).join('')}</details>` : ''}`;
    } catch (e) { toast(e.message, true); }
  });
  document.getElementById('s-new-save').addEventListener('click', async () => {
    try {
      const r = await api('/api/upload/serials-manual', { method: 'POST', body: await newSnBody(false) });
      toast(`${num(r.inserted)} SN ${r.productName} tersimpan untuk ${r.sfName}, ${num(r.skipped)} dilewati.`);
      viewStok();
    } catch (e) { toast(e.message, true); }
  });
}

// ---------- Pengguna (Super Admin) ----------
async function viewPengguna() {
  const data = await api('/api/users');
  const ts = await api('/api/turnstile').catch(() => null);
  const otp = await api('/api/otp-email').catch(() => null);
  const bk = await api('/api/backups').catch(() => null);
  const rst = await api('/api/reset-test-data').catch(() => null);
  const ps = await fetchPrintSettings(true).catch(() => ({
    companyName: 'PT Cahaya Gemilang Cellular', address: '', phone: '', headerNote: '', footerNote: '',
  }));
  const fmtSize = (n) => n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB'
    : Math.max(1, Math.round(n / 1024)) + ' KB';
  $app.innerHTML = headerHtml('Pengguna') + `
    <h2>Akun tim</h2>
    <div class="card">
      <p class="small muted">Super Admin membuka semua menu termasuk Pengguna ini · Admin operasional semua kabupaten tanpa menu Pengguna · Admin Gudang hanya menu Stok, Outlet & Laporan kabupaten tugasnya
      (wajib kabupaten, satu gudang aktif per kabupaten) ·
      kasir hanya menu Kasir (wajib kabupaten tugas, satu kasir aktif per kabupaten) ·
      SF hanya menu Jualan SF (dikaitkan ke anggota SF).</p>
      <button class="ghost" id="u-add">+ Tambah user</button>
      <div style="margin-top:10px">
      ${data.users.map((u) => `<div class="list-item stack-mobile user-row"><div class="grow">
        <b>${esc(u.name || u.username)}</b><br><span class="badge ${(u.role === 'admin' || u.role === 'superadmin') ? 'red' : u.role === 'gudang' ? 'amber' : u.role === 'kasir' ? 'blue' : 'green'}">${esc(ROLE_LABEL[u.role] || u.role)}</span>
        ${u.active ? '' : '<span class="badge amber">Nonaktif</span>'}<br>
        <span class="small muted">@${esc(u.username)}${u.email ? ' · ' + esc(u.email) : ''}${u.sfName ? ' · SF ' + esc(u.sfName) : ''}${u.regency ? ' · Kabupaten ' + esc(u.regency) : ''}${(u.role === 'kasir' || u.role === 'gudang') && !u.regency ? ' · <span class="warn">kabupaten belum diatur</span>' : ''}${['admin','superadmin','gudang','kasir'].includes(u.role) && !u.email ? ' · <span class="warn">email belum diisi (OTP tidak berlaku)</span>' : ''}</span>
      </div>
      <div class="list-actions"><button class="ghost small" data-user-edit="${u.id}">Ubah</button>
      <button class="danger small" data-user-del="${u.id}">Hapus</button></div></div>`).join('')}
      </div>
    </div>
    <h2>Nama Aplikasi PWA</h2>
    <div class="card">
      <p class="small muted">Judul aplikasi saat dipasang di HP (PWA). Nama panjang tampil di
      manifest dan judul tab browser; nama pendek tampil di bawah ikon layar utama dan kartu
      petunjuk pasang. HP yang sudah memasang perlu <b>pasang ulang</b> agar nama ikonnya berubah.</p>
      <label>Nama panjang</label><input id="pwa-name" value="${esc(state.pwaName.name)}" maxlength="80">
      <label>Nama pendek ikon</label><input id="pwa-short" value="${esc(state.pwaName.shortName)}" maxlength="30">
      <button class="primary" id="pwa-save" style="margin-top:12px">Simpan nama aplikasi</button>
    </div>
    <h2>Kop &amp; Format Cetakan</h2>
    <div class="card">
      <p class="small muted">Kop ini tampil pada bukti penjualan SF dan laporan yang di-print
      (ikon printer di riwayat Jualan SF dan menu Kasir/Laporan, serta tombol Print laporan).
      Perubahan berlaku pada cetakan berikutnya untuk semua role.</p>
      <label>Nama perusahaan</label><input id="ps-company" value="${esc(ps.companyName)}" maxlength="120">
      <label>Alamat (opsional)</label><input id="ps-address" value="${esc(ps.address)}" maxlength="200" placeholder="Mis. Jl. Raya Gianyar, Bali">
      <label>Telepon (opsional)</label><input id="ps-phone" value="${esc(ps.phone)}" maxlength="60" placeholder="Mis. 0361-123456">
      <label>Teks kop tambahan (opsional)</label><input id="ps-header" value="${esc(ps.headerNote)}" maxlength="200" placeholder="Mis. Penjualan perdana &amp; voucher Telkomsel">
      <label>Catatan kaki (opsional)</label><textarea id="ps-footer" rows="2" maxlength="300" placeholder="Mis. Terima kasih. Barang yang sudah dibeli tidak dapat ditukar.">${esc(ps.footerNote)}</textarea>
      <label>Pratinjau kop</label>
      <div class="print-preview" id="ps-preview"></div>
      <button class="primary" id="ps-save" style="margin-top:12px">Simpan kop &amp; format cetakan</button>
    </div>
    <h2>Backup database harian</h2>
    <div class="card">
      <p class="small muted">Aplikasi otomatis membuat salinan database sekali sehari ke folder
      <b>data/backup/</b> di server (file <b>aplikasi-YYYY-MM-DD.db</b>) dan menyimpan
      ${bk ? bk.retentionDays : 14} hari terakhir; yang lebih lama dihapus otomatis.
      Sesekali unduh backup ke laptop/HP Anda juga, jangan hanya di server yang sama.</p>
      ${bk && !bk.enabled ? '<p class="small warn">Backup otomatis sedang dinonaktifkan lewat BACKUP_DISABLED=1 di .env server. Tombol buat backup manual di bawah tetap bisa dipakai.</p>' : ''}
      <p class="small">Status: ${bk && bk.backups.length
        ? `<span class="badge green">Backup terakhir ${esc(bk.backups[0].date)}</span>`
        : '<span class="badge amber">Belum ada backup</span>'}</p>
      <button class="primary" id="bk-create">Buat backup sekarang</button>
      <div style="margin-top:10px">
      ${bk && bk.backups.length ? bk.backups.map((b) => `<div class="list-item"><div class="grow">
        <b>${esc(b.name)}</b><br>
        <span class="small muted">${esc(b.date)} · ${fmtSize(b.size)}</span>
      </div>
      <button class="ghost small shrink" data-backup-download="${esc(b.name)}">Unduh</button></div>`).join('')
        : '<p class="small muted">Belum ada file backup. Tekan "Buat backup sekarang" untuk membuat yang pertama.</p>'}
      </div>
      <p class="small muted">Memulihkan backup: hentikan aplikasi, ganti file <b>data/aplikasi.db</b>
      dengan file backup (hapus juga aplikasi.db-wal dan aplikasi.db-shm bila ada), lalu jalankan lagi.</p>
    </div>
    <h2>Reset Data Tes</h2>
    <div class="card">
      <p class="small muted">Menghapus data tes supaya aplikasi bersih dimulai dari awal:
      <b>penjualan, SN, produk, Database Harga, dan mutasi stok</b> dihapus permanen.
      <b>Outlet (termasuk NO RS), anggota SF, akun user/role, dan pengaturan tetap.</b>
      Tindakan ini tidak bisa dibatalkan — buat backup dulu bila ragu.</p>
      ${rst ? `<p class="small">Saat ini: <b>${rst.counts.sales}</b> penjualan · <b>${rst.counts.serials}</b> SN ·
      <b>${rst.counts.products}</b> produk · <b>${rst.counts.productPrices}</b> harga ·
      <b>${rst.counts.stockMoves}</b> mutasi stok. Yang tetap: <b>${rst.counts.outlets}</b> outlet ·
      <b>${rst.counts.sfMembers}</b> anggota SF · <b>${rst.counts.users}</b> user.</p>` : ''}
      <label>Ketik RESET untuk konfirmasi</label>
      <input id="rst-confirm" autocomplete="off" placeholder="RESET">
      <button class="danger" id="rst-run" style="margin-top:12px">Reset data tes sekarang</button>
      <p class="small muted" id="rst-result"></p>
    </div>

    <h2>OTP Email Login</h2>
    <div class="card">
      <p class="small muted">Setelah password benar, <b>Super Admin, Admin, Admin Gudang, dan Kasir</b> menerima kode OTP
      6 digit lewat email (berlaku 5 menit, sekali pakai). SF cukup password.
      Selama pengirim belum lengkap/aktif atau user belum punya email, login tetap password saja.
      Isi email tiap user lewat tombol Ubah pada daftar user di atas.</p>
      ${otp && otp.disabledByEnv ? '<p class="small warn">OTP sedang dinonaktifkan lewat OTP_DISABLED=1 di .env server (jalan pulih pemilik).</p>' : ''}
      <p class="small">Status: ${otp && otp.active ? '<span class="badge green">Aktif untuk Super Admin, Admin, Admin Gudang &amp; Kasir ber-email</span>'
        : otp && otp.enabled && otp.complete ? '<span class="badge amber">Lengkap tapi nonaktif</span>'
        : '<span class="badge amber">Belum aktif</span>'}
      ${otp && otp.missing && otp.missing.length ? `<span class="small muted">Belum lengkap: ${esc(otp.missing.join(', '))}.</span>` : ''}</p>
      ${otp && otp.adminsWithoutEmail && otp.adminsWithoutEmail.length
        ? `<p class="small warn">Peringatan: user berikut belum punya email, jadi loginnya tanpa OTP: ${otp.adminsWithoutEmail.map((u) => esc(u.name || u.username) + ' (@' + esc(u.username) + ')').join(', ')}.</p>` : ''}
      <label><input type="checkbox" id="otp-enabled" ${otp && otp.enabled ? 'checked' : ''} style="width:auto">
      Aktifkan OTP email untuk Super Admin, Admin, Admin Gudang &amp; Kasir</label>
      <label>Pengirim email</label><select id="otp-provider">
        <option value="resend" ${otp && otp.provider === 'resend' ? 'selected' : ''}>Resend (kunci API)</option>
        <option value="brevo" ${otp && otp.provider === 'brevo' ? 'selected' : ''}>Brevo (kunci API)</option>
        <option value="smtp" ${otp && otp.provider === 'smtp' ? 'selected' : ''}>SMTP (mis. Gmail kata sandi aplikasi)</option>
      </select>
      <label>Nama pengirim</label><input id="otp-from-name" value="${esc(otp ? otp.fromName : '')}" maxlength="80">
      <label>Email pengirim</label><input id="otp-from-email" type="email" value="${esc(otp ? otp.fromEmail : '')}" placeholder="mis. otp@domainanda.com">
      <div id="otp-api-wrap">
        <label>Kunci API ${otp && otp.hasApiKey ? '(sudah tersimpan — kosongkan bila tidak diganti)' : ''}</label>
        <input id="otp-api-key" type="password" autocomplete="new-password" placeholder="${otp && otp.hasApiKey ? '••••••••' : 're_... / xkeysib-...'}">
      </div>
      <div id="otp-smtp-wrap">
        <label>Host SMTP</label><input id="otp-smtp-host" value="${esc(otp ? otp.smtpHost : '')}" placeholder="mis. smtp.gmail.com">
        <label>Port SMTP</label><input id="otp-smtp-port" inputmode="numeric" value="${otp ? otp.smtpPort : 587}">
        <label><input type="checkbox" id="otp-smtp-secure" ${otp && otp.smtpSecure ? 'checked' : ''} style="width:auto">
        TLS langsung (port 465). Port 587 memakai STARTTLS otomatis.</label>
        <label>Username SMTP</label><input id="otp-smtp-user" value="${esc(otp ? otp.smtpUser : '')}" autocomplete="off" placeholder="mis. email Gmail Anda">
        <label>Password SMTP / kata sandi aplikasi ${otp && otp.hasSmtpPass ? '(sudah tersimpan — kosongkan bila tidak diganti)' : ''}</label>
        <input id="otp-smtp-pass" type="password" autocomplete="new-password" placeholder="${otp && otp.hasSmtpPass ? '••••••••' : ''}">
      </div>
      <div class="row" style="margin-top:12px">
        <button class="primary shrink" id="otp-save">Simpan pengaturan OTP</button>
      </div>
      <label>Email tujuan tes</label><input id="otp-test-email" type="email" placeholder="kosongkan = email akun Anda">
      <button class="ghost" id="otp-test">Kirim email tes</button>
      <p class="small muted">Uji dulu dengan email tes, lalu coba keluar dan masuk lagi.
      Bila terkunci karena email bermasalah, pemilik server isi <b>OTP_DISABLED=1</b> di file .env
      lalu restart aplikasi, login tanpa OTP, perbaiki pengaturan di sini, hapus baris itu dan restart lagi.</p>
    </div>
    <h2>Captcha Cloudflare (Turnstile)</h2>
    <div class="card">
      <p class="small muted">Captcha di form login untuk menahan bot coba-coba masuk. Buat widget di
      dashboard Cloudflare → Turnstile → Add widget (mode Managed, isi domain website ini),
      lalu tempel Site Key & Secret Key-nya di sini. Secret Key tidak pernah dikirim ke browser.
      Selama belum diisi, login berjalan seperti biasa.</p>
      ${ts && ts.disabledByEnv ? '<p class="small warn">Captcha sedang dinonaktifkan lewat TURNSTILE_DISABLED=1 di .env server.</p>' : ''}
      ${ts && ts.source === 'env' && (ts.siteKey || ts.hasSecret) ? '<p class="small muted">Key saat ini diatur lewat .env server (TURNSTILE_SITE_KEY/TURNSTILE_SECRET_KEY).</p>' : ''}
      <p class="small">Status: ${ts && ts.enabled ? '<span class="badge green">Aktif di form login</span>' : '<span class="badge amber">Belum aktif</span>'}</p>
      <label>Site Key</label><input id="ts-site" value="${esc(ts ? ts.siteKey : '')}" autocomplete="off" placeholder="0x4AAAAAAA...">
      <label>Secret Key ${ts && ts.hasSecret ? '(sudah tersimpan — kosongkan bila tidak diganti)' : ''}</label>
      <input id="ts-secret" type="password" autocomplete="new-password" placeholder="${ts && ts.hasSecret ? '••••••••' : '0x4AAAAAAA...'}">
      <div class="row">
        <button class="primary shrink" id="ts-save">Simpan & aktifkan</button>
        <button class="ghost shrink" id="ts-disable">Nonaktifkan captcha</button>
      </div>
      <p class="small muted">Setelah mengaktifkan, coba keluar lalu masuk lagi untuk memastikan captcha bekerja.
      Bila terkunci karena key salah, isi <b>TURNSTILE_DISABLED=1</b> di file .env server lalu restart aplikasi,
      login, perbaiki/nonaktifkan key di sini, lalu hapus baris itu dan restart lagi.</p>
    </div>`;
  bindHeader();
  const psValues = () => ({
    companyName: document.getElementById('ps-company').value,
    address: document.getElementById('ps-address').value,
    phone: document.getElementById('ps-phone').value,
    headerNote: document.getElementById('ps-header').value,
    footerNote: document.getElementById('ps-footer').value,
  });
  const psRenderPreview = () => {
    const v = psValues();
    document.getElementById('ps-preview').innerHTML =
      printDocHtml(v, 'Bukti Penjualan SF', '<p style="margin:0">Isi bukti/laporan tampil di sini saat dicetak.</p>');
  };
  ['ps-company', 'ps-address', 'ps-phone', 'ps-header', 'ps-footer'].forEach((id) =>
    document.getElementById(id)?.addEventListener('input', psRenderPreview));
  psRenderPreview();
  document.getElementById('ps-save')?.addEventListener('click', async () => {
    try {
      const r = await api('/api/print-settings', { method: 'POST', body: psValues() });
      printSettingsCache = r.printSettings;
      toast(r.message || 'Kop & format cetakan tersimpan.');
      viewPengguna();
    } catch (e) { toast(e.message, true); }
  });
  document.getElementById('pwa-save')?.addEventListener('click', async () => {
    try {
      const r = await api('/api/pwa-name', { method: 'POST', body: {
        name: document.getElementById('pwa-name').value,
        shortName: document.getElementById('pwa-short').value,
      } });
      state.pwaName = r.pwaName;
      document.title = state.pwaName.name;
      toast(r.message || 'Nama aplikasi PWA tersimpan.');
      viewPengguna();
    } catch (e) { toast(e.message, true); }
  });
  document.getElementById('bk-create')?.addEventListener('click', async () => {
    try {
      const r = await api('/api/backups', { method: 'POST', body: {} });
      toast('Backup dibuat: ' + r.name);
      viewPengguna();
    } catch (e) { toast(e.message, true); }
  });
  document.querySelectorAll('[data-backup-download]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const name = b.dataset.backupDownload;
      const res = await fetch('/api/backups/' + encodeURIComponent(name) + '/download',
        { headers: { Authorization: 'Bearer ' + token } });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Gagal mengunduh backup.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
      toast('Backup diunduh: ' + name);
    } catch (e) { toast(e.message, true); }
  }));
  document.getElementById('rst-run')?.addEventListener('click', async () => {
    const confirmText = document.getElementById('rst-confirm').value;
    if (confirmText !== 'RESET') { toast('Ketik RESET persis untuk konfirmasi.', true); return; }
    if (!confirm('Reset data tes sekarang? Penjualan, SN, produk, harga, dan mutasi stok dihapus permanen. Outlet, anggota SF, user, dan pengaturan tetap.')) return;
    try {
      const r = await api('/api/reset-test-data', { method: 'POST', body: { confirm: confirmText } });
      const msg = `Selesai: ${r.before.sales} penjualan, ${r.before.serials} SN, ${r.before.products} produk, ${r.before.productPrices} harga, ${r.before.stockMoves} mutasi stok dihapus. Tetap: ${r.after.outlets} outlet, ${r.after.sfMembers} anggota SF, ${r.after.users} user.`;
      toast(msg);
      await viewPengguna();
      const el = document.getElementById('rst-result');
      if (el) el.textContent = msg;
    } catch (e) { toast(e.message, true); }
  });
  const otpValues = () => ({
    enabled: document.getElementById('otp-enabled').checked,
    provider: document.getElementById('otp-provider').value,
    fromName: document.getElementById('otp-from-name').value,
    fromEmail: document.getElementById('otp-from-email').value,
    apiKey: document.getElementById('otp-api-key').value,
    smtpHost: document.getElementById('otp-smtp-host').value,
    smtpPort: document.getElementById('otp-smtp-port').value,
    smtpSecure: document.getElementById('otp-smtp-secure').checked,
    smtpUser: document.getElementById('otp-smtp-user').value,
    smtpPass: document.getElementById('otp-smtp-pass').value,
  });
  const otpSyncProvider = () => {
    const provider = document.getElementById('otp-provider')?.value;
    const apiWrap = document.getElementById('otp-api-wrap');
    const smtpWrap = document.getElementById('otp-smtp-wrap');
    if (apiWrap) apiWrap.style.display = provider === 'smtp' ? 'none' : '';
    if (smtpWrap) smtpWrap.style.display = provider === 'smtp' ? '' : 'none';
  };
  document.getElementById('otp-provider')?.addEventListener('change', otpSyncProvider);
  otpSyncProvider();
  document.getElementById('otp-save')?.addEventListener('click', async () => {
    try {
      const r = await api('/api/otp-email', { method: 'POST', body: otpValues() });
      toast(r.message || 'Pengaturan OTP email tersimpan.');
      viewPengguna();
    } catch (e) { toast(e.message, true); }
  });
  document.getElementById('otp-test')?.addEventListener('click', async () => {
    try {
      const r = await api('/api/otp-email/test', { method: 'POST', body: {
        ...otpValues(), testEmail: document.getElementById('otp-test-email').value,
      } });
      toast(r.message || 'Email tes terkirim.');
    } catch (e) { toast(e.message, true); }
  });
  document.getElementById('ts-save')?.addEventListener('click', async () => {
    try {
      const r = await api('/api/turnstile', { method: 'POST', body: {
        siteKey: document.getElementById('ts-site').value,
        secretKey: document.getElementById('ts-secret').value,
      } });
      toast(r.warning || r.message || 'Captcha tersimpan.', !!r.warning);
      viewPengguna();
    } catch (e) { toast(e.message, true); }
  });
  document.getElementById('ts-disable')?.addEventListener('click', async () => {
    if (!confirm('Nonaktifkan captcha Cloudflare di form login?')) return;
    try {
      const r = await api('/api/turnstile', { method: 'POST', body: { disable: true } });
      toast(r.message || 'Captcha dinonaktifkan.');
      viewPengguna();
    } catch (e) { toast(e.message, true); }
  });
  const userForm = (u = {}) => {
    const box = modal(`<h3 style="margin-top:0">${u.id ? 'Ubah' : 'Tambah'} user</h3>
      <label>Nama</label><input id="u-name" value="${esc(u.name || '')}">
      <label>Username</label><input id="u-username" value="${esc(u.username || '')}" autocomplete="off">
      <label>Email (wajib untuk role OTP bila OTP aktif)</label>
      <input id="u-email" type="email" value="${esc(u.email || '')}" autocomplete="off" placeholder="nama@email.com">
      <label>Password ${u.id ? '(kosongkan bila tidak diganti)' : '(minimal 8 karakter)'}</label>
      <input id="u-password" type="password" autocomplete="new-password">
      <label>Role</label><select id="u-role">
        <option value="superadmin" ${u.role === 'superadmin' ? 'selected' : ''}>Super Admin — semua menu termasuk Pengguna</option>
        <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin — operasional, tanpa menu Pengguna</option>
        <option value="gudang" ${u.role === 'gudang' ? 'selected' : ''}>Admin Gudang — Stok, Outlet & Laporan kabupatennya</option>
        <option value="kasir" ${u.role === 'kasir' ? 'selected' : ''}>Kasir — hanya menu Kasir</option>
        <option value="sf" ${u.role === 'sf' ? 'selected' : ''}>SF — hanya menu Jualan SF</option>
      </select>
      <div id="u-sf-wrap"><label>Anggota SF</label><select id="u-sf">
        <option value="">— Pilih anggota SF —</option>
        ${data.sfMembers.map((m) => `<option value="${m.id}" ${m.id === u.sfMemberId ? 'selected' : ''}>${esc(m.name)}${m.regency ? ' · ' + esc(m.regency) : ''}</option>`).join('')}
      </select></div>
      <div id="u-reg-wrap"><label id="u-reg-label">Kabupaten tugas</label><select id="u-reg"></select></div>
      <label><input type="checkbox" id="u-active" ${u.active === false ? '' : 'checked'} style="width:auto"> Aktif</label>
      <div class="row" style="margin-top:10px"><button class="primary" id="u-save">Simpan</button>
      <button class="ghost shrink" onclick="document.getElementById('modal-back').remove()">Batal</button></div>`);
    // Dropdown kabupaten tugas (kasir/Admin Gudang): pilihan dari server,
    // kabupaten yang sudah dipegang user aktif lain dengan role sama
    // ditandai dan tidak bisa dipilih.
    const regKeyUi = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const regOptions = [...(data.regencies || [])];
    if (u.regency && !regOptions.some((r) => regKeyUi(r) === regKeyUi(u.regency))) regOptions.push(u.regency);
    let regValue = u.regency || '';
    const sync = () => {
      const role = box.querySelector('#u-role').value;
      box.querySelector('#u-sf-wrap').style.display = role === 'sf' ? '' : 'none';
      box.querySelector('#u-reg-wrap').style.display = (role === 'kasir' || role === 'gudang') ? '' : 'none';
      box.querySelector('#u-reg-label').textContent = role === 'gudang'
        ? 'Kabupaten tugas Admin Gudang (satu gudang aktif per kabupaten)'
        : 'Kabupaten tugas kasir (satu kasir aktif per kabupaten)';
      const sel = box.querySelector('#u-reg');
      if (sel.value) regValue = sel.value;
      const taken = new Map(data.users
        .filter((x) => x.role === role && x.active && x.id !== u.id && x.regency)
        .map((x) => [regKeyUi(x.regency), x]));
      sel.innerHTML = '<option value="">— Pilih kabupaten —</option>' + regOptions.map((r) => {
        const holder = taken.get(regKeyUi(r));
        const label = holder
          ? `${r} — sudah ada ${role === 'gudang' ? 'Admin Gudang' : 'kasir'} aktif`
          : r;
        return `<option value="${esc(r)}" ${regKeyUi(r) === regKeyUi(regValue) ? 'selected' : ''} ${holder ? 'disabled' : ''}>${esc(label)}</option>`;
      }).join('');
    };
    box.querySelector('#u-role').addEventListener('change', sync);
    sync();
    box.querySelector('#u-save').addEventListener('click', async () => {
      try {
        await api('/api/users', { method: 'POST', body: {
          id: u.id || null, name: box.querySelector('#u-name').value, username: box.querySelector('#u-username').value,
          email: box.querySelector('#u-email').value,
          password: box.querySelector('#u-password').value, role: box.querySelector('#u-role').value,
          sfMemberId: box.querySelector('#u-sf').value || null, regency: box.querySelector('#u-reg').value,
          active: box.querySelector('#u-active').checked,
        } });
        closeModal(); toast('User tersimpan.'); viewPengguna();
      } catch (e) { toast(e.message, true); }
    });
  };
  document.getElementById('u-add').addEventListener('click', () => userForm());
  $app.querySelectorAll('[data-user-edit]').forEach((b) => b.addEventListener('click', () =>
    userForm(data.users.find((u) => u.id == b.dataset.userEdit))));
  $app.querySelectorAll('[data-user-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Hapus user ini? Riwayat penjualan tetap tersimpan.')) return;
    try { await api('/api/users/' + b.dataset.userDel, { method: 'DELETE' }); viewPengguna(); }
    catch (e) { toast(e.message, true); }
  }));
}

boot().catch((e) => {
  $app.innerHTML = `<div class="card"><p class="warn">Gagal memuat aplikasi: ${esc(e.message)}</p>
    <button class="primary" onclick="location.reload()">Muat ulang</button></div>`;
});
