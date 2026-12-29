# Aplikasi Penjualan Perdana & Voucher Telkomsel — Paket Deploy VPS

Aplikasi web mandiri untuk penjualan perdana & voucher Telkomsel:

- **OTP email login**: setelah password benar, Super Admin, Admin, Admin Gudang, dan Kasir yang punya email menerima kode OTP 6 digit lewat email (berlaku 5 menit, sekali pakai, batas percobaan dan kirim ulang); SF cukup password. Pengirim diatur Super Admin di menu **Pengguna → OTP Email Login Admin**: Resend/Brevo dengan kunci API, atau SMTP langsung dari server paket ini (mis. Gmail dengan kata sandi aplikasi, port 587 STARTTLS atau 465 TLS), lengkap tombol kirim email tes dan peringatan user role OTP yang belum punya email. Selama pengirim belum lengkap/aktif atau user belum punya email, login tetap password saja. Kunci API/password SMTP tidak pernah dikirim ke browser. Jalan pulih pemilik bila email bermasalah: `OTP_DISABLED=1` di `.env` lalu restart.
- **Login wajib**: saat website pertama dibuka hanya form login yang tampil (kartu di tengah layar, header merah LOGIN; termasuk buat akun admin pertama dengan gaya kartu sama); menu baru muncul setelah login sesuai role. Tanpa login server tidak mengirim data produk/stok/penjualan, dan tidak ada katalog publik.
- **Print penjualan SF**: ikon printer di riwayat Jualan SF dan tiap transaksi menu Kasir/Laporan membuka pratinjau bukti penjualan bersih berkop **PT Cahaya Gemilang Cellular** (tanggal, SF, outlet, metode pembayaran, rincian produk, qty, harga, total, kolom tanda tangan SF & outlet (tanpa kolom SN/MSISDN)); tombol **Print laporan** di Kasir/Laporan mencetak laporan sesuai filter aktif lengkap ringkasan per metode pembayaran dan rincian per SF. Dari pratinjau bukti, tombol **Print** mengirim struk langsung ke printer thermal Bluetooth 58mm/80mm (ESC/POS lewat Web Bluetooth, Chrome Android; lebar kertas dan printer terakhir diingat di perangkat, ada tombol **Ganti printer**; browser tanpa Web Bluetooth diarahkan ke Cetak/Simpan PDF). Dari pratinjau juga bisa cetak ke printer biasa atau simpan PDF, dan menu/tombol aplikasi tidak ikut tercetak. Admin utama bisa mengubah kop & format cetakan (nama perusahaan, alamat, telepon, teks kop tambahan, catatan kaki) di menu **Pengguna → Kop & Format Cetakan** dengan pratinjau kop langsung; perubahan berlaku pada cetakan berikutnya untuk semua role, dan hak kabupaten kasir/Admin Gudang tetap berlaku pada data yang dicetak.
- **PWA (pasang di HP)**: aplikasi bisa dipasang di layar utama HP Android/iPhone seperti aplikasi (nama bawaan "Perdana Telkomsel", ikon merah, layar penuh). Judulnya bisa diganti Super Admin di menu **Pengguna → Nama Aplikasi PWA** (nama panjang + nama pendek ikon; manifest dilayani dinamis, judul tab dan kartu pasang ikut berubah; HP yang sudah memasang perlu pasang ulang agar nama ikon berubah). Kartu petunjuk pasang ada di bawah form login dan tombol ikon HP di header; tombol **Pasang aplikasi** muncul bila browser mendukung, selain itu ikuti langkah menu browser. Syaratnya alamat HTTPS (domain sendiri/Cloudflare Tunnel). Service worker hanya meng-cache aset statis, data penjualan dan sesi tidak di-cache.
- **Layout mobile menyeluruh**: di HP tidak ada overflow horizontal; header tombolnya ikon saja, kartu statistik muat, label tanggal grafik 14 hari bertumpuk dalam layar, daftar Produk & stok/Database Harga/Pengguna/outlet/anggota SF full-width dengan tombol dua per baris, baris transaksi/riwayat dan Daftar SN tidak terjepit harga/tombol/badge (nomor SN tidak patah), nama SF di daftar outlet tampil penuh, filter outlet/mutasi bertumpuk lebar penuh, badge role Pengguna di atas keterangannya, dan ganti menu selalu mulai dari atas.
- **Animasi ganti menu**: isi menu baru muncul memudar sambil naik sedikit dan bloknya masuk berurutan halus dari kanan (tab utama, sidebar Stok, dan tab Nomor Serial), selesai di bawah 0,5 detik dan otomatis mati bila perangkat memakai `prefers-reduced-motion`.
- **Tema Terang/Gelap**: tombol pilihan tema di bawah kartu login dan di header setelah login. Tema terang berlatar cerah, kartu putih, teks gelap, aksen merah tetap; tema gelap seperti sebelumnya. Pilihan tersimpan di perangkat (localStorage) dan tetap dipakai saat aplikasi dibuka lagi.
- **Super Admin** membuka semua menu: Beranda, Kasir, Tim SF, Jualan SF, Stok, Pengguna. Hanya Super Admin yang bisa kelola user/role, mengatur captcha, kop print, nama aplikasi PWA, dan backup. Akun admin utama lama otomatis menjadi Super Admin saat update (migrasi otomatis, database tidak tereset); akun pertama pada instalasi baru juga Super Admin.
- **Reset Data Tes** khusus Super Admin di menu **Pengguna → Reset Data Tes**: konfirmasi ketik `RESET` persis, lalu penjualan, SN, produk, Database Harga, dan mutasi stok dihapus permanen; outlet (termasuk NO RS), anggota SF, user/role, dan pengaturan tetap. Ringkasan jumlah tampil sebelum reset dan laporannya sesudah. Buat backup dulu bila ragu.
- **Admin** (biasa) operasional semua kabupaten: Beranda, Kasir, Tim SF, Jualan SF, Stok — tanpa menu Pengguna, dan tidak bisa mengubah/menghapus akun Super Admin. Batasannya ditegakkan di server.
- **Admin Gudang per kabupaten** (seperti kasir: wajib kabupaten tugas, satu gudang aktif per kabupaten) hanya menu Stok, Outlet & Laporan kabupatennya: upload SN untuk SF kabupatennya (cara baru: pilih produk → pilih SF → upload SN+MSISDN, atau file lengkap), Database Harga jual & modal serta master produk (tambah/ubah/hapus; berlaku bersama semua kabupaten), data outlet kabupatennya, dan menu **Laporan** untuk mengunduh laporan penjualan SF kabupaten tugasnya (CSV untuk Excel, filter periode + checkbox metode pembayaran Tunai/Transfer/Finpay + pencarian, ringkasan total transaksi/qty/uang per metode; kabupaten dikunci server). Mutasi stok manual hanya admin utama. Tanpa Beranda omzet keseluruhan, menu Kasir, Jualan SF, rekap Tim SF, dan Pengguna — batasannya ditegakkan di server. Akun gudang lama tanpa kabupaten diblokir sampai diatur admin.
- **Snapshot harga**: tiap transaksi menyimpan harga jual + modal saat itu; perubahan harga produk/Database Harga tidak mengubah penjualan, rekap, riwayat kasir, dan laporan lama — penjualan baru memakai harga terbaru.
- **Kasir** hanya menu Kasir: riwayat transaksi SF di kabupaten tugasnya (jumlah transaksi, qty, uang per metode pembayaran) dengan filter pembayaran berupa checkbox **Semua metode/Tunai/Transfer/Finpay** (beberapa metode bisa dicentang sekaligus, misalnya Tunai + Finpay; semua/tidak ada yang dicentang = semua metode), dan tombol **Unduh laporan penjualan** (CSV untuk Excel sesuai kabupaten + filter aktif, termasuk metode tercentang, dengan ringkasan total per metode yang ditampilkan).
- **SF** hanya menu Jualan SF: input penjualan per outlet dengan baris dropdown produk yang bisa ditambah (+ Tambah produk untuk lebih dari 1 jenis produk satu kunjungan; produk sama tidak dobel, jumlah tidak melebihi SN tersedia, SN tertua otomatis atau Pilih SN manual, Tunai/Transfer/Finpay), edit/hapus di hari yang sama.
- Database outlet (upload Excel), upload SN per nama SF, dan Database Harga (harga jual & modal otomatis mengikuti nama produk). Outlet punya kolom **NO RS** (diisi di form Tambah/Ubah outlet atau kolom tambahan opsional saat upload `ID | Nama Outlet | Kabupaten | Nama SF | NO RS`; format lama 4 kolom tetap jalan dan tidak menghapus NO RS tersimpan) yang tidak tampil di layar/print, hanya muncul sebagai kolom NO RS pada laporan penjualan unduhan CSV Kasir/Laporan.
- **Daftar SN dropdown**: di menu Stok, Daftar SN disimpelkan dengan dropdown Per SF (termasuk stok kasir) dan Per produk — jumlah pada tiap pilihan mengikuti filter lain yang aktif — ditambah dropdown Status berjumlah dan pencarian SN/MSISDN. Daftar hanya menampilkan SN pilihan itu (50 pertama, bisa tampilkan semua) dengan tanggal masuk/terjual, ringkasan hasil, dan tombol Reset pilihan. Pilih banyak berfungsi dalam hasil filter: centang per SN atau pilih semua yang tampil, lalu **Hapus terpilih** (stok berkurang, mutasi keluar tercatat; SN terjual tidak bisa dihapus) atau **Pindahkan** ke SF/stok kasir lain; tanpa centang, pindah berlaku untuk semua SN tersedia hasil pilihan. Hak Admin Gudang per kabupaten berlaku pada pilihan SF, daftar, hapus, dan pindah.
- **Menu Stok ringkas + Detail produk**: daftar produk satu panel ringkas (nama, brand/kategori, harga jual & modal, SN tersedia dan pemegangnya, stok pcs) dengan tombol Detail/Mutasi/Ubah/Hapus. Detail membuka semua data stok SF produk itu (ringkasan, rincian per SF termasuk stok kasir, daftar SN filter status Semua/Tersedia/Terjual/Keluar dan pencarian SN/MSISDN/nama SF). **Tracking stok bertanggal**: tiap SN menampilkan tanggal+jam masuk dan terjual; riwayat mutasi di Detail dan menu Stok menampilkan tanggal+jam WITA tiap stok masuk/keluar/opname/penjualan/retur dengan filter dari–sampai tanggal dan jenis mutasi. Admin Gudang hanya melihat data kabupaten tugasnya.
- **Menu Stok accordion**: bagian Produk & stok, Database Harga, Nomor Serial (SN), dan Riwayat mutasi stok tertutup secara default — terlihat hanya judul, ringkasan singkat (jumlah produk/SN/mutasi), dan tombol Detail; klik judul membuka isi lengkap, klik lagi menutup. Di dalam Nomor Serial, Upload SN per produk & SF, upload file lengkap, dan Daftar SN juga masing-masing tertutup dan tampil saat diklik. Semua fungsi tetap sama.

Teknologi: Node.js 22+ atau Bun, Express, SQLite bawaan runtime (`node:sqlite` / `bun:sqlite`). Tanpa build step, tanpa database server terpisah.

> Mau jalan di STB/Raspberry Pi di rumah memakai AzzuraPanel?
> Lihat [PANDUAN-AZZURAPANEL.md](PANDUAN-AZZURAPANEL.md) — aplikasi ini
> jalan sebagai aplikasi Bun di panel tersebut (`bun server.js`).

---

## 1. Syarat

- VPS Linux **Ubuntu 22.04/24.04** (RAM 1 GB sudah cukup), akses `sudo`/root via SSH.
- **Domain atau subdomain** (mis. `toko.domainanda.com`) yang record DNS **A**-nya diarahkan ke IP VPS.
  Tunggu DNS menyebar (cek: `ping toko.domainanda.com` harus menunjuk IP VPS).

## 2. Install Node.js 22

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs nginx unzip
node -v   # harus v22 atau lebih baru
```

## 3. Upload & ekstrak paket

Upload `paket-deploy-vps-perdana.zip` ke VPS (mis. pakai `scp` dari komputer Anda):

```bash
scp paket-deploy-vps-perdana.zip user@IP-VPS:~/
```

Lalu di VPS:

```bash
sudo mkdir -p /var/www/aplikasi-perdana
sudo unzip ~/paket-deploy-vps-perdana.zip -d /var/www/
sudo mv /var/www/paket-deploy-vps-perdana/* /var/www/aplikasi-perdana/ 2>/dev/null || true
cd /var/www/aplikasi-perdana
ls   # harus ada: server.js, package.json, public/, deploy/, README.md
```

> Kalau hasil unzip sudah langsung bernama folder tujuan, sesuaikan saja — yang penting `server.js` ada di `/var/www/aplikasi-perdana/`.

## 4. Install dependensi & konfigurasi

```bash
cd /var/www/aplikasi-perdana
sudo npm install --omit=dev
cp .env.example .env
nano .env
```

Isi `.env`:

```ini
PORT=3000
SESSION_SECRET=<hasil perintah: openssl rand -hex 32>
```

`SESSION_SECRET` wajib diganti dengan teks acak panjang dan jangan dibagikan.

## 5. Jalankan sebagai service (systemd)

```bash
sudo chown -R www-data:www-data /var/www/aplikasi-perdana
sudo cp deploy/aplikasi-perdana.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now aplikasi-perdana
sudo systemctl status aplikasi-perdana
curl http://127.0.0.1:3000/api/bootstrap
```

`curl` harus membalas JSON berisi `"needsSetup":true` (belum ada user). Database SQLite dibuat otomatis di `data/aplikasi.db`.

Melihat log: `sudo journalctl -u aplikasi-perdana -f`

## 6. Nginx reverse proxy

```bash
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/aplikasi-perdana
sudo nano /etc/nginx/sites-available/aplikasi-perdana   # ganti domain.example.com dengan domain Anda
sudo ln -s /etc/nginx/sites-available/aplikasi-perdana /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Buka `http://domain-anda` — aplikasi harus tampil.

## 7. HTTPS gratis (Let's Encrypt)

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d domain-anda
```

Ikuti petunjuknya (pilih redirect HTTP → HTTPS). Sertifikat diperpanjang otomatis oleh Certbot.

## 8. Langkah pertama di aplikasi

1. Buka domain Anda, **buat akun admin pertama** (password minimal 8 karakter).
2. Menu **Tim SF → Database Outlet**: upload file outlet Excel
   (kolom `ID | Nama Outlet | Kabupaten | Nama SF | NO RS`, NO RS opsional;
   format lama 4 kolom tetap bisa). Nama SF yang belum terdaftar
   otomatis dibuatkan anggota SF.
3. Menu **Stok → Database Harga**: isi harga jual & modal per nama produk
   (manual atau upload file `Nama Produk | Harga Jual | Harga Modal`).
4. Menu **Stok → Upload SN dari file**: upload SN
   (kolom `Nama Produk | SN | MSISDN | Nama SF`; MSISDN kosong untuk voucher,
   Nama SF kosong = stok kasir).
   **Penting:** format kolom SN & MSISDN di Excel sebagai **Text** sebelum mengetik/menempel,
   supaya tidak berubah jadi notasi ilmiah seperti `8,9621E+18`.
5. Menu **Pengguna**: buat akun Admin Gudang per kabupaten, kasir per kabupaten, dan akun SF
   (dikaitkan ke anggota SF). Kabupaten tugas Admin Gudang/kasir dipilih dari dropdown
   (Gianyar, Karangasem, Bangli, Klungkung, ditambah kabupaten lain dari database
   outlet/anggota SF); kabupaten yang sudah dipegang user aktif lain dengan role sama
   ditandai dan tidak bisa dipilih. Bagikan domain aplikasi ke tim;
   mereka login dari form login yang tampil saat website dibuka.
6. (Opsional, disarankan) **Captcha Cloudflare Turnstile** di form login:
   buat widget di dashboard Cloudflare → Turnstile → Add widget (mode Managed,
   isi domain aplikasi ini), lalu tempel **Site Key** & **Secret Key** di menu
   **Pengguna → Captcha Cloudflare**. Server memverifikasi captcha sebelum
   memeriksa username/password; Secret Key tidak pernah dikirim ke browser.
   Selama key belum diisi login berjalan seperti biasa. Setelah mengaktifkan,
   coba keluar lalu masuk lagi untuk memastikan captcha bekerja.
7. (Opsional, disarankan) **OTP email untuk Super Admin/Admin/Admin Gudang/Kasir**: isi email tiap
   akun Super Admin/Admin/Admin Gudang/Kasir di menu **Pengguna** (tombol Ubah user), lalu atur
   pengirim di **Pengguna → OTP Email Login Admin** — Resend/Brevo (kunci API)
   atau SMTP (mis. Gmail `smtp.gmail.com` port 587 dengan kata sandi aplikasi).
   Kirim email tes dulu, aktifkan, lalu coba keluar dan masuk lagi: setelah
   password benar, kode OTP 6 digit dikirim ke email dan berlaku 5 menit.
   SF tidak kena OTP; Admin Gudang/Kasir tanpa email tetap login password saja.

## 9. Backup database

Backup berjalan **otomatis dari aplikasi**, tidak perlu cron: sekali sehari
(kalender WITA, dicek saat aplikasi mulai dan tiap jam) aplikasi membuat
salinan konsisten database ke folder `data/backup/` dengan nama
`aplikasi-YYYY-MM-DD.db`, memakai `VACUUM INTO` SQLite sehingga aman walau
aplikasi sedang dipakai. Backup yang lebih lama dari **14 hari** dihapus
otomatis (ubah lewat `BACKUP_RETENTION_DAYS` di `.env`; nonaktifkan backup
otomatis dengan `BACKUP_DISABLED=1`).

Admin bisa melihat daftar backup, menekan **Buat backup sekarang**, dan
mengunduh file backup dari menu **Pengguna → Backup database harian**.
Sesekali unduh backup ke komputer Anda juga, jangan hanya di VPS yang sama —
file backup berisi seluruh data aplikasi, simpan di tempat aman.

**Restore:** hentikan service, ganti file database dengan file backup,
hapus file `-wal`/`-shm` lama bila ada, lalu jalankan lagi:

```bash
sudo systemctl stop aplikasi-perdana
sudo cp /var/www/aplikasi-perdana/data/backup/aplikasi-YYYY-MM-DD.db /var/www/aplikasi-perdana/data/aplikasi.db
sudo rm -f /var/www/aplikasi-perdana/data/aplikasi.db-wal /var/www/aplikasi-perdana/data/aplikasi.db-shm
sudo chown www-data:www-data /var/www/aplikasi-perdana/data/aplikasi.db
sudo systemctl start aplikasi-perdana
```

Setelah restore, data kembali seperti saat backup itu dibuat; transaksi
setelah tanggal backup tidak ikut kembali.

## 10. Cara update aplikasi

1. Backup database dulu (langkah 9).
2. Upload zip versi baru, ekstrak menimpa file lama **tanpa menghapus folder `data/` dan file `.env`**:

```bash
cd /var/www/aplikasi-perdana
sudo unzip -o ~/paket-deploy-vps-perdana.zip -x "data/*" ".env"
sudo npm install --omit=dev
sudo chown -R www-data:www-data /var/www/aplikasi-perdana
sudo systemctl restart aplikasi-perdana
```

## 11. Migrasi data dari aplikasi Muse

Data di aplikasi Muse tidak berpindah otomatis, tetapi file yang sama bisa diupload ulang di sini:

1. **Outlet**: upload ulang file outlet yang sama (mis. `PJP_Desember.xlsx`) di menu Tim SF.
   Anggota SF terbentuk otomatis dari kolom Nama SF.
2. **Harga**: isi Database Harga (manual/upload) sesuai harga yang dipakai sekarang.
3. **SN**: upload ulang file SN yang sama di menu Stok. SN yang sudah terjual di aplikasi lama
   sebaiknya tidak diupload lagi agar tidak terjual dobel — upload hanya SN yang masih tersedia.
4. **User**: buat ulang akun admin/Admin Gudang/kasir/SF di menu Pengguna (password tidak bisa dipindah).
5. Riwayat penjualan lama tidak ikut pindah; rekap CSV dari aplikasi lama simpan sebagai arsip.

Setelah semua beres dan tim sudah memakai domain VPS, aplikasi lama bisa ditinggalkan.

## 12. Masalah umum

- **502 Bad Gateway**: aplikasi belum jalan. Cek `sudo systemctl status aplikasi-perdana` dan lognya.
- **Port bentrok**: ganti `PORT` di `.env`, sesuaikan `proxy_pass` di Nginx, restart keduanya.
- **Upload SN ditolak "tidak terbaca"**: SN berubah jadi notasi ilmiah di Excel —
  format kolom SN/MSISDN sebagai Text, atau pakai contoh format dari menu Stok.
- **Terkunci captcha / key Turnstile salah**: isi `TURNSTILE_DISABLED=1` di `.env`,
  restart aplikasi (`sudo systemctl restart aplikasi-perdana`), login, perbaiki atau
  nonaktifkan key di menu Pengguna → Captcha Cloudflare, lalu hapus baris itu dari
  `.env` dan restart lagi.
- **Terkunci OTP email**: isi `OTP_DISABLED=1` di `.env`, restart aplikasi,
  login tanpa OTP, perbaiki email/pengirim di menu Pengguna → OTP Email Login
  Admin, lalu hapus baris itu dari `.env` dan restart lagi.
- **Lupa password admin**: tidak ada reset lewat email. Buat password baru langsung di database
  hanya bila Anda paham risikonya, atau restore dari backup sebelum password diganti.
  Jaga password admin baik-baik dan buat akun admin cadangan.
