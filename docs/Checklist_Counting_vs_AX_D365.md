# Checklist Gap — Modul Counting (Stock Opname) vs AX / D365 F&O

Pembanding: **Inventory management → Journal entries → Item counting** di
Dynamics AX 2012 / D365 F&O.

Cakupan implementasi: [CountingJournal.php](../../new_mis2026_backend/app/Controllers/CountingJournal.php),
[CountingPage.tsx](../src/pages/inventory/CountingPage.tsx),
[CountingDetailPage.tsx](../src/pages/inventory/CountingDetailPage.tsx),
[CountingHistoryPage.tsx](../src/pages/inventory/CountingHistoryPage.tsx),
tabel `counting_header`/`counting_detail`/`counting_schedule`.

Legenda: ✅ sudah ada · ⚠️ ada sebagian · ❌ belum ada · ➖ sengaja tidak dikerjakan

---

## Ringkasan

| Area | Status |
|---|---|
| Dokumen tersendiri (Draft → Counted → Posted → Reversed) | ✅ |
| Generate worksheet (semua gudang 1 cabang) | ✅ |
| Snapshot qty sistem (tidak dibaca ulang saat Post) | ✅ |
| Cetak blanko hitung (qty sistem dikosongkan) | ✅ |
| Cetak hasil hitung terisi (bukti opname) | ✅ |
| Hitung selisih otomatis + nilai rupiah | ✅ |
| Posting → Movement journal, langsung ter-post | ✅ |
| Cakupan worksheet: filter kategori/produk di UI | ✅ |
| Riwayat opname per gudang | ✅ |
| Export/Import Excel (isi offline, upload balik) | ✅ |
| Optimistic-lock + presence (multi-user) | ✅ |
| Reversal Counting (sync dari Movement) | ✅ |
| Hard freeze (blokir transaksi lain saat opname) | ✅ |
| Recurring cycle count — jadwal + reminder (manual trigger) | ✅ |
| Dashboard akurasi opname (variance %, tren, top produk) | ✅ |
| Numbering dari Journal Name | ✅ |
| Reservasi stok baris OUT saat Draft | ✅ |
| **Toleransi selisih + approval berbasis nilai** | ➖ sengaja tidak dikerjakan |
| **Batch/LOT-level counting** | ➖ sengaja tidak dikerjakan (lihat §3) |
| Standard cost vs actual cost variance | ➖ tidak relevan (sistem ini avg cost) |

---

## 1. Yang sudah setara/mendekati AX

- ✅ **Lifecycle dokumen.** AX: `Open → Counted → Posted`. Sistem ini:
  `Draft → Counted → Posted → Reversed` — 1 state tambahan (`Reversed`)
  untuk melacak saat penyesuaian dari Counting dibatalkan dari modul Movement.
- ✅ **Worksheet generation dari on-hand, dgn cakupan fleksibel.**
  `generateWorksheet()` mengambil snapshot `stok.stok_jumlah` per produk+gudang,
  dengan 3 mode cakupan dari UI: semua produk, 1 kategori (`produk_group`),
  atau daftar produk pilihan (`produk_ids`) — setara `Counting group` AX.
- ✅ **Snapshot, bukan re-read saat posting.** `qty_sistem` disimpan di baris
  saat worksheet dibuat, bukan dihitung ulang di titik Post.
- ✅ **Posting via jurnal Movement — 1 klik, langsung ter-post.**
  `CountingJournal::post()` membuat Movement journal dari baris berselisih
  LALU langsung memicu posting-nya lewat `InventoryJournal::postFromExternal()`
  — method internal yang memanggil `doPost()` PERSIS sama dgn tombol Post
  modul Movement (FIFO/avg-cost/GL, approval gate, checkPostable). Kalau
  cabang punya approval workflow aktif, journal berhenti di `Waiting Approval`
  dan Counting tetap `Counted` sampai di-approve — bukan celah, sengaja
  menghormati approval yang sudah dikonfigurasi. Retry aman (tidak membuat
  journal duplikat) dan tidak bisa self-approve journal `Waiting Approval`.
- ✅ **Reservasi otomatis untuk baris OUT.** Sepadan dengan AX yang membuat
  `Reservation` fisik saat baris counting selisih negatif diproses.
- ✅ **Hard freeze — blokir transaksi lain saat opname berjalan.**
  `BaseController::checkCountingFreeze()` menolak transaksi stok LAIN
  (Movement, Transfer, BOM, Picking List, POS, Penerimaan Barang, Credit
  Note) untuk (produk, gudang) yang sedang ada di worksheet Draft/Counted —
  scope-nya hanya produk yang ADA di worksheet (bukan seluruh gudang), supaya
  operasional gudang untuk produk lain tetap jalan normal. Self-exclusion
  dijaga eksplisit supaya Counting tidak memblokir Movement journal hasil
  Post-nya sendiri (verified end-to-end, lihat riwayat kerja).
- ✅ **Reversal Counting.** `BaseController::syncLinkedCountingOnReversal()`
  dipanggil dari `InventoryJournal::reverse()` — begitu Movement hasil Post
  Counting di-reverse, `counting_header.status` ikut berubah jadi `Reversed`
  (bukan tetap `Posted` yang menyesatkan).
- ✅ **Cycle count terjadwal (manual trigger, tanpa cron).** `produk_abc_class`
  + tabel `counting_schedule` (interval hari per kelas ABC per cabang).
  Sistem menghitung & menampilkan "jatuh tempo" (`CountingHistoryPage`), user
  tetap yang menekan tombol Buat Worksheet — TIDAK ada job background
  otomatis (keputusan sadar: environment ini belum tentu punya cron
  terpasang, dan cycle count yang gagal diam-diam lebih berbahaya daripada
  reminder yang harus diklik manual).
- ✅ **Dashboard akurasi opname.** `accuracyDashboard()` — tren bulanan
  (jumlah opname, total selisih), % opname tanpa selisih sama sekali, dan 15
  produk paling sering selisih (indikasi masalah berulang: susut, salah
  catat) untuk periode N bulan terakhir.
- ✅ **Multi-user: presence + optimistic-lock.** Pola sama persis dgn
  Movement (`document_edit_presence`, `expected_updated_at`) — user lain yang
  sedang mengisi Counting yang sama ditandai (advisory), dan simpan yang
  tabrakan ditolak server dgn pesan jelas + auto-reload.
- ✅ **Cetak hasil hitung terisi.** `printResults()` — qty sistem, qty fisik,
  selisih, dan nilai rupiah per baris, untuk diarsipkan/ditandatangani
  sebagai bukti opname. Beda dari `printBlank()` (qty sistem sengaja
  dikosongkan sebelum dihitung).
- ✅ **Riwayat opname per gudang.** `historyByGudang()` — kapan tiap gudang
  aktif terakhir dihitung, berapa kali, dan opname Posted terakhirnya
  (dgn selisihnya) — turunan query, tanpa tabel/log baru.
- ✅ **Export/Import Excel.** `exportWorksheet()` mengunduh worksheet sbg
  .xlsx (kolom `Detail ID` wajib ikut — kunci pencocokan baris, BUKAN kode
  produk yang bisa ambigu kalau 1 produk ada di beberapa gudang sekaligus,
  terverifikasi lewat data nyata). `importCounts()` membaca file itu balik
  (hanya baca & validasi — TIDAK langsung menulis DB), hasilnya dituang ke
  form untuk ditinjau user sebelum Simpan, sama seperti isi manual. Menutup
  kebutuhan opname offline (dibawa ke gudang tanpa laptop terhubung).
  Sepadan dgn AX yang mendukung import/export counting journal lines lewat
  Excel add-in.

## 2. Sengaja tidak dikerjakan — alasan eksplisit

- ➖ **Batch/LOT-level counting.** Awalnya direncanakan (worksheet 1 baris
  per LOT), tapi ditemukan blocker arsitektur nyata: `inventory_cost_layers`
  (sumber `batch_number`/`exp_date`) di-scope per **CABANG**, bukan per
  gudang — kode `InventoryTransfer::doPost()` yang sudah ada bahkan punya
  catatan eksplisit soal ini ("tidak ada cara valid mengetahui batch mana
  yang secara fisik ada di gudang asal"). Sempat dicoba turunkan qty per
  (LOT, gudang) dari `inventory_movement_history`, tapi diverifikasi TIDAK
  cocok dengan `qty_remaining` resmi cost layer pada data nyata (selisih 2x
  di 1 kasus uji) — cukup berisiko untuk tidak dilanjutkan. Diputuskan:
  tetap 1 baris per produk+gudang (mode yang sudah ada), tanpa breakdown lot.
  Kalau nanti benar-benar dibutuhkan, ini perlu proyek desain terpisah yang
  menyentuh fondasi `inventory_cost_layers` sendiri.
- ➖ **Toleransi selisih otomatis + approval berbasis nilai.** AX punya
  `Item counting parameters → tolerance percentage` (selisih kecil auto-post,
  besar perlu approval). Sistem ini: semua selisih diperlakukan sama:
  langsung diposting (kecuali cabang punya approval workflow generic modul
  Movement yang aktif — itu pun levelnya cabang, bukan nilai transaksi).
  Ditunda — bisa ditambah lewat kolom threshold baru di `inventory_journal_name`
  (pola sama dgn `max_backdate_days`) kalau dibutuhkan.

## 2a. Gap akuntansi/traceability — audit 2026-08-09

Audit lebih dalam terhadap `post()` menemukan 6 area. 4 di antaranya bug nyata
dan sudah diperbaiki; 2 lainnya (nilai layar vs jurnal, penomoran di Buku
Besar) ternyata BUKAN kesalahan hitung melainkan keterbatasan desain yang
didokumentasikan sebagai catatan pembacaan / ditutup sebagian lewat panel
bantu — bukan "diperbaiki" dalam arti mengubah angka. Semua perbaikan kode
dilakukan tanpa menyentuh `InventoryJournal::doPost()` (mesin
FIFO/avg-cost/GL tetap 1 sumber kebenaran):

- ✅ **Tanggal jurnal = tanggal opname, bukan tanggal Post.** Sebelumnya
  `post()` selalu memakai `date('Y-m-d')` (hari ini) saat membuat Movement
  journal — opname 31 Juli yang baru diposting 5 Agustus masuk periode
  Agustus. Sekarang memakai `header['counting_date']`. Konsekuensi: kalau
  Journal Name Movement tujuan punya `max_backdate_days`, Post bisa sekarang
  ditolak `checkPostable()` untuk opname yang tanggalnya terlalu mundur —
  perilaku yang BENAR secara akuntansi (sebelumnya lolos diam-diam karena
  selalu pakai tanggal hari ini).
- ⚠️ **Nilai layar vs jurnal — BUKAN bug, catatan pembacaan.** `cost_per_unit`
  yang dipakai membangun baris Movement dihitung ULANG (`avgCostNow()`) tepat
  sebelum Post — beda dari nilai yang tersimpan di `counting_detail` (dihitung
  saat worksheet dibuat/terakhir Simpan). Kalau ada pembelian/transaksi lain
  di antaranya, average cost bisa berubah, dan KEDUA angka tetap benar
  menurut caranya masing-masing — bukan salah hitung. Yang tidak ada (dan
  sengaja tidak dibuat) adalah rekonsiliasi otomatis antara keduanya.
  **Aturan baca: angka di layar Counting bersifat INDIKATIF (perkiraan saat
  itu), angka di Buku Besar yang MENGIKAT (nilai final akuntansi).** `post()`
  tetap mengembalikan `warning` eksplisit saat cost berubah sejak worksheet
  ("N dari M baris memakai average cost yang sudah berubah...") — sekadar
  info bagi user, bukan blocker Post.
- ⚠️ **Penomoran Counting belum langsung muncul di Buku Besar — keputusan
  sadar, bukan celah yang belum sempat ditutup.** `buku_besar.buku_ref2`
  untuk baris hasil Post Counting tetap berisi `transaction_no` Movement
  (bukan `counting_no`) — sama seperti semua baris dari Movement/BOM/Transfer,
  karena SEMUANYA melewati `InventoryJournal::doPost()` → `bukuBesar()` yang
  satu, tanpa pengecualian per modul. Beda dari Picking List, yang menulis
  `buku_besar` SENDIRI (bukan lewat `doPost()`) sehingga bebas memakai tag
  custom `buku_ref2 = 'COGS:PICK:{id}'`.
  Sudah dipertimbangkan & ditolak: menambah parameter opsional di `doPost()`
  supaya Counting bisa menitip tag `buku_ref2` sendiri (mis.
  `COGS:COUNT:{id}`) — ditolak karena artinya menyentuh mesin GL bersama yang
  dipakai Movement/BOM/Transfer/Counting sekaligus, untuk manfaat yang sudah
  tercukupi lewat cara lain. Keputusan: `buku_besar` TETAP murni tanpa
  pengecualian per modul.
  Yang dibangun sebagai gantinya, cukup untuk kebutuhan PEMAKAIAN (bukan
  penomoran struktural di tabelnya): endpoint `CountingJournal::accounting()`
  (`GET /api/counting/accounting?counting_id=X`) resolve `counting_id` →
  `movement_journal_id` → query `buku_besar` (query yang SAMA dgn
  `InventoryJournal::accounting()`, tidak menduplikasi logic GL), ditampilkan
  lewat tombol "Jurnal GL" di `CountingDetailPage` — 1 klik dari Counting,
  user tidak perlu tahu/cari nomor Movement-nya secara manual. `keterangan`
  tiap baris jurnal tetap diawali `"Opname {counting_no}"` sbg jejak tambahan
  yang terbaca di kartu stok/jurnal itu sendiri.
  **Implikasi yang tetap berlaku:** query LANGSUNG ke `buku_besar` (laporan
  GL umum, audit, export akuntansi) TIDAK bisa mencari `counting_no` —
  hanya alur lewat Counting (panel di atas) yang bisa.
- ✅ **Departemen terbawa ke jurnal.** Kolom baru `counting_header.departemen_id`
  (migration `2026-08-09-000001_AddDepartemenToCounting.php`, opsional, field
  di form Buat Worksheet) — dibawa ke `inventory_transaction_header.departemen_id`
  saat Post, lalu otomatis mengalir ke `buku_besar.buku_departemen` lewat
  `doPost()` yang sudah ada (path yang sama dgn Movement/BOM, tidak diubah).
- ✅ **Baris "belum dihitung" dibedakan dari "tidak ada selisih" di UI.**
  Data sudah membedakannya sejak awal (`qty_counted IS NULL` vs `qty_variance
  = 0`) — yang tadinya kurang adalah PERMUKAANNYA: sekarang ada badge kuning
  di halaman detail ("N dari M baris belum diisi..."), highlight per-baris,
  DAN peringatan yang sama di dialog konfirmasi Post supaya tidak jadi
  kejutan setelah jurnal terlanjur dibuat.
- ✅ **Dashboard akurasi tidak lagi salah-hitung dari selisih bersih.**
  `accuracyDashboard()` sebelumnya menghitung "opname bersih" dari
  `SUM(total_variance_qty) = 0` di level header — dokumen dgn baris +5 dan −5
  lolos terhitung "bersih". Sekarang dihitung dari `counting_detail`: 1
  dokumen "bersih" hanya kalau TIDAK ADA satu pun baris `qty_variance != 0`.
  Ditambah kartu baru "Baris Belum Dihitung" (`total_not_counted_lines`) di
  `CountingHistoryPage` supaya baris yang diam-diam terlewat tetap kelihatan.

Yang TIDAK diperbaiki (bukan bug, atau sengaja ditunda) — dicatat eksplisit
supaya tidak dianggap hilang dari radar:

- ⚠️ Nilai layar vs jurnal — beda by design, lihat catatan pembacaan di atas.
- ⚠️ Penomoran Counting belum jadi field queryable di `buku_besar` sendiri —
  baru dibantu 1 panel penelusuran, lihat catatan di atas.
- ➖ **Batch/kedaluwarsa tidak dihitung** — tetap status ➖, lihat §2 di atas
  (blocker arsitektur `inventory_cost_layers`, alasannya tidak berubah).
- ➖ **Tidak ada approval khusus opname** — tetap status ➖, lihat §2 di atas
  (yang berlaku approval workflow generic Movement per cabang, kalau aktif).

## 3. Sengaja di luar cakupan (padanan AX yang tidak relevan)

| Fitur AX | Alasan dilewati |
|---|---|
| Standard cost vs actual cost variance | Sistem ini pakai **average cost**, bukan standard costing — tidak ada 2 rezim biaya yang perlu direkonsiliasi seperti di AX manufaktur. |
| Physical inventory journal terpisah dari Item counting | AX membedakan `Physical inventory` (formal, utk laporan keuangan) vs `Item counting` (operasional). Klinik ini cukup 1 jenis. |
| Warehouse Management counting (mobile device, RF scanner integration) | Sudah tercatat "di luar cakupan" di [Checklist_Inventory_MVP_vs_AX_D365.md §10](./Checklist_Inventory_MVP_vs_AX_D365.md) — gudang klinik tidak sekompleks itu. |

---

## Setup yang diperlukan sebelum modul ini bisa dipakai penuh

1. Minimal 1 **Journal Name bertipe Counting** per cabang (menu Journal
   Name) — tanpa ini, Buat Worksheet gagal dgn pesan eksplisit.
2. Minimal 1 **Journal Name bertipe Movement** per cabang — dipakai saat
   Post Counting untuk menampung jurnal penyesuaian.
3. (Opsional) **Jadwal cycle count** per kelas ABC di halaman Riwayat per
   Gudang, dan **kelas ABC** (`produk_abc_class`) per produk — tanpa ini,
   reminder jatuh tempo tidak muncul (fitur tetap berfungsi normal tanpa
   jadwal, hanya tidak ada pengingatnya).
