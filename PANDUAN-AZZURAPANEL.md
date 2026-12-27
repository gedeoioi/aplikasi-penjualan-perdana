# Panduan Deploy di AzzuraPanel (STB / Raspberry Pi di Rumah)

Panduan ini untuk menjalankan Aplikasi Penjualan Perdana & Voucher Telkomsel
di perangkat rumah (STB Android bekas atau Raspberry Pi) memakai
[AzzuraPanel](https://github.com/dypras666/azzurapanel), panel server ringan
khusus perangkat arm64. Aplikasi ini jalan sebagai **aplikasi Bun** di panel
tersebut — kodenya sudah disesuaikan dan dites jalan di Bun maupun Node.js.

> Catatan kejujuran: panduan ini disusun dari dokumentasi AzzuraPanel dan
> pengujian aplikasi di Bun, tetapi belum dicoba langsung di STB asli.
> Nama menu di panel bisa sedikit berbeda tergantung versi panelnya.
> Kalau ada langkah yang tampilannya beda, foto layarnya dan tanyakan.

## 1. Yang harus disiapkan

- STB arm64 (mis. Fiberhome HG680P) atau Raspberry Pi 3/4/5, RAM 1–2 GB cukup.
- Sistem **Armbian atau Debian 13 (trixie) 64-bit** sudah terpasang dan menyala
  (di STB biasanya Armbian jalan dari microSD), dengan systemd.
- Ruang kosong sekitar 300 MB di penyimpanan sistem.
- Internet di perangkat (untuk mengunduh panel dan paket).
- Akses terminal sebagai root atau `sudo`, biasanya lewat SSH dari laptop/HP.
- HP atau PC di jaringan rumah yang sama untuk membuka panel.

PC/server x86 dan sistem 32-bit **tidak didukung** panel ini.

## 2. Pasang AzzuraPanel

Di terminal perangkat (SSH), jalankan perintah pemasang resmi panel:

```sh
curl -fsSL https://github.com/dypras666/azzurapanel/releases/latest/download/pasang.sh | sudo bash
```

Pemasang memeriksa perangkat, mengunduh rilis terbaru, lalu menampilkan
**alamat panel** dan **kode awal**. Catat keduanya. Kalau perangkat punya
WiFi, tampil juga nama dan sandi hotspot darurat (panel bisa dibuka di
`http://10.77.0.1:8088` saat perangkat tidak dapat jaringan).

## 3. Buka panel dan buat sandi

1. Dari HP/PC di jaringan yang sama, buka alamat panel yang ditampilkan
   pemasang (port **8088**), contoh `http://192.168.1.10:8088`.
2. Masukkan kode awal, lalu buat sandi panel. Simpan sandi ini baik-baik.
3. Ikuti panduan awal di panel: nyalakan bagian **aplikasi** dan **domain**
   (database/container tidak perlu untuk aplikasi ini — databasenya SQLite
   bawaan, tersimpan sebagai file di dalam folder aplikasi).

## 4. Buat aplikasi Bun dari GitHub

1. Di panel, buka halaman **Aplikasi** → **Buat aplikasi** → pilih jenis
   **Bun** (JavaScript/TypeScript).
2. Ambil kode dari GitHub: isi alamat repo
   `https://github.com/gedeoioi/aplikasi-penjualan-perdana`
   (repo ini public, jadi tidak perlu token).
3. File utama/entry aplikasi: `server.js`.
   Perintah jalan bila ditanyakan: `bun server.js`
   (di `package.json` juga sudah ada script `start:bun`).
4. Isi **environment variable** aplikasi:
   - `PORT` — port yang diberikan panel untuk aplikasi ini (ikuti angka
     dari panel; aplikasi membaca port dari variabel ini).
   - `SESSION_SECRET` — teks acak panjang buatanmu sendiri, misalnya hasil
     `openssl rand -hex 32` di terminal, atau gabungan huruf/angka acak
     minimal 32 karakter. Jangan dibagikan ke siapa pun.
   - File `.env` tidak wajib ada; aplikasi membaca environment dari panel.
5. Simpan, lalu nyalakan/start aplikasinya. Dependensi (`express`, `xlsx`)
   dipasang panel dari `package.json` saat aplikasi dibuat/dinyalakan.

## 5. Buka aplikasi dan buat akun admin pertama

1. Buka alamat aplikasi yang diberikan panel dari HP di jaringan rumah.
2. Layar pertama meminta membuat **akun admin pertama** — buat username dan
   password (minimal 8 karakter). Ini akun admin aplikasinya, beda dari
   sandi panel.
3. Setelah masuk sebagai admin, isi data awal seperti biasa:
   - Menu **Stok**: isi Database Harga, lalu upload SN
     (format `Nama Produk | SN | MSISDN | Nama SF`).
   - Menu **Tim SF**: upload database outlet
     (format `ID | Nama Outlet | Kabupaten | Nama SF`) — nama SF baru
     otomatis jadi anggota SF.
   - Menu **Pengguna**: buat akun kasir (wajib kabupaten tugas, satu kasir
     aktif per kabupaten) dan akun SF sesuai nama SF.
   - (Opsional) **Captcha Cloudflare Turnstile** di form login: buat widget
     di dashboard Cloudflare → Turnstile → Add widget (mode Managed, isi
     domain aplikasi), lalu tempel Site Key & Secret Key di menu
     **Pengguna → Captcha Cloudflare**. Selama belum diisi login seperti biasa;
     setelah mengaktifkan, coba keluar lalu masuk lagi.

## 6. Buka akses dari luar rumah (untuk tim SF)

Di jaringan rumah saja, tim SF di lapangan tidak bisa membuka aplikasi.
AzzuraPanel menyediakan **Cloudflare Tunnel** di halaman **Domain** supaya
aplikasi bisa dibuka dari internet tanpa IP publik:

1. Siapkan akun Cloudflare dan domain yang DNS-nya dikelola Cloudflare
   (domain murah apa saja bisa; subdomain juga bisa).
2. Di panel, buka halaman **Domain**, sambungkan Cloudflare sesuai panduan
   di panel, lalu arahkan domain/subdomain ke aplikasi perdana ini.
3. Setelah aktif, aplikasi dibuka lewat `https://domainmu` dari mana saja,
   dan tim SF login dari HP masing-masing.

Tanpa langkah ini aplikasi hanya bisa dibuka dari jaringan rumah (WiFi yang
sama dengan STB). Untuk pemakaian tim, langkah ini penting.

## 7. Migrasi data dari aplikasi Muse

Data tidak berpindah otomatis. Cara memindahkannya memakai file yang sama
seperti dulu:

1. Upload ulang file outlet (PJP) di menu Tim SF.
2. Upload database harga di menu Stok.
3. Upload file SN di menu Stok.
4. Buat ulang akun user (admin/kasir/SF) di menu Pengguna.

Riwayat penjualan lama tidak ikut pindah; aplikasi di STB mulai dari data
stok/outlet/harga yang diupload itu.

## 8. Backup

Backup berjalan **otomatis dari aplikasi**: sekali sehari (kalender WITA)
aplikasi membuat salinan konsisten database ke folder `data/backup/` di
folder aplikasi, dengan nama `aplikasi-YYYY-MM-DD.db`, memakai cara aman
SQLite (`VACUUM INTO`) walau aplikasi sedang jalan. Backup yang lebih lama
dari **14 hari** dihapus otomatis.

Admin bisa melihat daftar backup, menekan **Buat backup sekarang**, dan
mengunduh file backup dari menu **Pengguna → Backup database harian**.
Sesekali unduh backup ke laptop/HP juga, jangan hanya di STB yang sama —
file backup berisi seluruh data aplikasi, simpan di tempat aman.

**Restore:** matikan aplikasi di panel, ganti `data/aplikasi.db` dengan
file backup (hapus juga `aplikasi.db-wal` dan `aplikasi.db-shm` bila ada),
lalu nyalakan lagi. Data kembali seperti saat backup itu dibuat; transaksi
setelah tanggal backup tidak ikut kembali.

Karena STB di rumah bisa mati listrik, backup berkala ini penting — microSD
juga bisa rusak. Pertimbangkan microSD yang bagus dan, bila ada, UPS kecil.

## 9. Update aplikasi

Kalau ada perbaikan fitur, kode terbaru di-push ke repo GitHub yang sama.
Di panel, perbarui aplikasi dari GitHub (tombol update/pull di halaman
aplikasi bila tersedia), lalu restart aplikasinya. Data di `data/` tidak
ikut terhapus saat update kode.

## 10. Masalah umum

- **Panel tidak bisa dibuka**: pastikan HP dan STB satu jaringan; coba
  alamat IP STB port 8088; bila STB kehilangan jaringan, sambung ke hotspot
  daruratnya dan buka `http://10.77.0.1:8088`.
- **Aplikasi error saat start**: cek log aplikasi di panel. Penyebab paling
  sering: `SESSION_SECRET` belum diisi, atau `PORT` bentrok — pakai port
  yang diberikan panel.
- **Tim tidak bisa akses dari luar**: Cloudflare Tunnel di halaman Domain
  belum aktif/terhubung (langkah 6).
- **Lupa password admin aplikasi**: tidak ada tombol reset mandiri; jaga
  password admin baik-baik dan backup database sebelum utak-atik.
- **Terkunci captcha / key Turnstile salah**: isi `TURNSTILE_DISABLED=1`
  pada environment aplikasi di panel (atau file `.env`), restart aplikasi,
  login, perbaiki/nonaktifkan key di menu Pengguna → Captcha Cloudflare,
  lalu hapus baris itu dan restart lagi.

## Catatan teknis

- Aplikasi jalan di Bun (dites di Bun 1.4.4; panel menyediakan Bun 1.3.9+)
  dan tetap jalan di Node.js 22+ untuk VPS biasa — lihat `README.md`.
- Database SQLite dibuat otomatis di `data/aplikasi.db` saat pertama jalan;
  file yang sama bisa dibuka kedua runtime.
- Tidak ada build step dan tidak ada font/library eksternal yang dimuat
  dari internet saat aplikasi dibuka, jadi ringan di STB dan HP tim.
  Satu-satunya pengecualian: script captcha Cloudflare Turnstile di form
  login, hanya bila captcha diaktifkan admin.
