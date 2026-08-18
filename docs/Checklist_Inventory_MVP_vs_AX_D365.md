# Checklist Gap — Modul Inventory (MVP) vs AX / D365 F&O

Pembanding: **Inventory management** di Dynamics AX 2012 / D365 F&O — khususnya
`Inquiries and reports` (On-hand, Aging, Expiry, Slow moving) dan
`Journal entries → Item counting`.

Dokumen ini melengkapi dua checklist yang sudah ada, yang membahas modul per modul:
- [Checklist_Movement_vs_AX_D365.md](./Checklist_Movement_vs_AX_D365.md)
- [Checklist_BOM_vs_AX_D365.md](./Checklist_BOM_vs_AX_D365.md)

Fokus di sini: **report & inquiry yang belum ada sama sekali**, plus gap lintas
modul yang tidak masuk ke dua dokumen di atas. Cakupan sengaja dibatasi pada
yang relevan untuk klinik — lihat §8 untuk yang sengaja **tidak** dikerjakan.

Legenda: ✅ sudah ada · ⚠️ ada sebagian · ❌ belum ada

---

## 1. Ringkasan

| Area | Status | Prioritas |
|---|---|---|
| On-hand: kolom Physical | ✅ | — |
| On-hand: kolom Reserved / Available / Ordered | ✅ | — |
| Report Expiry / Kadaluarsa | ❌ | **P0** |
| Delete Draft (Movement & BOM) | ❌ | **P0** |
| Reverse Posted dari UI | ⚠️ API ada, tombol tidak | **P0** |
| Report Inventory Aging | ❌ | P1 |
| Report Slow Moving / Dead Stock | ❌ | P1 |
| Reorder point / Min-Max | ❌ | P1 |
| Counting Journal (opname sbg dokumen) | ✅ | — |
| Inventory Value / Valuation report | ✅ | — |
| Batch/LOT traceability report | ⚠️ ada per-LOT, tak ada telusur hulu-hilir | P2 |
| Export Excel/PDF untuk report inventory | ❌ | P2 |
| Report negative stock | ✅ | — |
| Retur ke vendor (Credit Note) | ✅ | — |
| Approval workflow (4 modul terdaftar) | ✅ | — |
| Approval utk Transfer / PO / Penerimaan | ❌ | P1 |
| Scrap / barang rusak sbg jenis transaksi | ❌ | P1 |
| Landed cost (ongkir → HPP) | ❌ | P2 |
| Status karantina / blokir stok | ❌ | P2 |
| Warehouse Management (WMS) | ❌ | **di luar cakupan** |
| Quality Management | ❌ | **di luar cakupan** |

**Yang sudah ada hari ini** (8 layar report + 3 modal inquiry), supaya jelas apa
yang *tidak* perlu dibuat ulang: On-Hand, Mutasi Produk, Inventory Transaction,
Inventory Average Cost, Kartu Average Cost, Cost Layer, Closing Period, dan
Inventory 360 — plus modal `inventory-360-modal`, `inv-transactions-modal`,
`pos-transaction-360-modal`.

> **Catatan teknis untuk semua item report baru di bawah:** menu bersifat
> *database-driven* (tabel `menus_new`, dibaca `MenusModel` lalu difilter
> `permissions_new`) — tidak ada daftar menu hardcoded di frontend. Jadi tiap
> report baru butuh: route backend + halaman React + route di `App.tsx` +
> **1 baris SQL di `menus_new`** (parent `41` = Inventory) + hak akses di
> `permissions_new`. Jangan lupa langkah terakhir, kalau tidak menunya tidak muncul.

**Modal yang sudah tersedia dan belum dimanfaatkan** — ini alasan banyak item
di bawah ber-effort kecil:
- `BaseController::availablePhysical()`
  ([BaseController.php:366-383](../../new_mis2026_backend/app/Controllers/BaseController.php#L366-L383))
  sudah menghitung stok tersedia = fisik − reservasi aktif. Tinggal dipakai di report.
- `inventory_cost_layers` sudah menyimpan `exp_date`, `layer_date`,
  `qty_remaining`, `batch_number`, `harga_per_beli_unit`
  ([InventoryCostLayer.php:61-66](../../new_mis2026_backend/app/Controllers/InventoryCostLayer.php#L61-L66))
  — cukup untuk Expiry, Aging, dan Valuation tanpa tabel baru.
- `inventory_movement_history` sudah merekam tiap pergerakan — cukup untuk Slow Moving.

---

## 2. On-hand Inquiry

Di AX, `Inventory management → Inquiries → On-hand` menampilkan minimal 4 kolom:
Physical inventory, Physical reserved, **Available physical**, dan On order.

- [x] ✅ **Kolom Reserved & Available di On-hand.** `Stok::list`
      ([Stok.php:8](../../new_mis2026_backend/app/Controllers/Stok.php#L8))
      menambahkan subquery `SUM(resv_qty)` dari `inventory_reservation`
      (`resv_type='Physical'`, `resv_status='Active'`) → `stok_reserved`, dan
      `stok_available = stok_jumlah - stok_reserved`. Ditampilkan di
      [OnHandPage.tsx](../src/pages/inventory/OnHandPage.tsx) sebagai kolom
      Reserved (oranye bila >0) dan Available (merah bila ≤0).
- [x] ✅ **Kolom On order (qty PO belum diterima).** Subquery di `Stok::list`
      menjumlah `detail_order_beli.dorder_jumlah − qty diterima` untuk baris
      berstatus `Open`/`Partial Received` pada PO yang belum `Batal` →
      `stok_ordered`, ditampilkan sbg kolom On Order (biru bila >0).
- [x] ✅ **Drill-down dari on-hand ke daftar reservasi.** Klik kanan baris →
      "Trace Reserved / On Order" membuka
      [StockReservationModal](../src/components/ui/stock-reservation-modal.tsx),
      yang memanggil `Stok::reservationDetail`
      ([Stok.php](../../new_mis2026_backend/app/Controllers/Stok.php)) dan
      menampilkan 2 tabel: dokumen yang menahan (modul, no. dokumen, qty, oleh,
      sejak) dan PO terbuka (no. PO, supplier, qty PO/diterima/sisa).
- [ ] ⚠️ **Filter dimensi.** Sudah ada filter cabang + gudang + produk. AX juga
      punya filter batch/LOT di layar yang sama; kita harus pindah ke Cost Layer.

## 3. Report Kadaluarsa (Expiry)

Untuk klinik ini bukan *nice-to-have* — obat lewat tanggal yang masih terpakai
adalah masalah kepatuhan, bukan sekadar kerugian.

- [ ] ❌ **Report "akan kedaluwarsa dalam N hari".** Tidak ada satu pun endpoint
      yang menjawab ini, padahal `exp_date` sudah tersimpan di
      `inventory_cost_layers` dan sudah ikut di-`orderBy`
      ([InventoryCostLayer.php:68](../../new_mis2026_backend/app/Controllers/InventoryCostLayer.php#L68)).
      Query dasarnya: `qty_remaining > 0 AND exp_date <= NOW() + N hari`.
      Parameter N sebaiknya bisa dipilih (30/60/90/custom).
      **Effort kecil — tidak butuh tabel atau kolom baru.**
- [ ] ❌ **Report "sudah kedaluwarsa tapi stok masih ada".** Ini yang paling
      kritis: barang lewat tanggal yang masih tercatat on-hand berarti masih bisa
      terambil FIFO dan terpakai ke pasien.
- [ ] ❌ **Bucket kedaluwarsa** (sudah lewat / <30 hari / 30-60 / 60-90 / >90),
      supaya bisa dibaca sekali lihat tanpa mengatur filter berulang.
- [ ] ❌ **Blokir/peringatan saat mengeluarkan LOT kedaluwarsa.** Sekarang FIFO
      mengambil layer terlama tanpa memeriksa `exp_date`. Minimal beri peringatan
      saat Post; idealnya bisa di-set "tolak" lewat AppSetting.
- [ ] ❌ **Notifikasi/badge di dashboard** untuk jumlah item mendekati ED.

## 4. Aging & Slow Moving

- [ ] ❌ **Inventory Aging report.** AX punya `Inventory aging report` dengan
      bucket umur. Cost layer kita menyimpan `layer_date`, jadi umur tiap lot =
      `NOW() − layer_date`, dan nilainya = `qty_remaining × harga_per_beli_unit`.
      Bucket usulan: 0-30 / 31-60 / 61-90 / 91-180 / >180 hari.
      **Effort sedang — murni query turunan, tanpa tabel baru.**
- [ ] ❌ **Slow moving / Dead stock.** "Produk yang tidak bergerak sejak N hari"
      — sumbernya `inventory_movement_history`. Ini yang mengungkap modal mati.
- [ ] ❌ **Fast moving / ranking pemakaian.** Kebalikannya, untuk menentukan
      produk mana yang perlu buffer stok lebih tebal.
- [ ] ❌ **Analisis ABC.** Klasifikasi A/B/C berdasar nilai pemakaian.
      *Catatan: ini bisa ditunda — nilainya baru terasa kalau jumlah SKU besar.*

## 5. Reorder Point / Min-Max

Nol hasil untuk pencarian `reorder`, `safety_stock`, `min_stok`, `max_stok`
di seluruh `app/Controllers/`. Master produk juga tidak punya kolomnya
(lihat select di [Produk.php:20-26](../../new_mis2026_backend/app/Controllers/Produk.php#L20-L26)).

- [ ] ❌ **Kolom `produk_stok_min` / `produk_stok_max` di master produk**,
      idealnya **per cabang** (pola `released_product_price` bisa ditiru:
      satu tabel anak dengan kunci produk+cabang). Kalau mau lebih cepat untuk
      MVP, boleh global dulu — tapi sadari klinik besar dan kecil butuh angka beda.
- [ ] ❌ **Report "Item di bawah minimum".** Inti dari fitur ini.
      Harus memakai **Available** (fisik − reservasi), bukan fisik mentah —
      kalau tidak, barang yang sudah dipesan Picking List akan terlihat aman.
- [ ] ❌ **Indikator visual di On-hand** (baris merah saat di bawah minimum).
- [ ] ❌ **Usulan pembelian otomatis** dari item di bawah minimum → draft Order
      Beli. *Ini fase berikutnya, bukan MVP.*

## 6. Counting Journal (Opname)

Modul baru: **Counting** ([CountingJournal.php](../../new_mis2026_backend/app/Controllers/CountingJournal.php),
[CountingPage.tsx](../src/pages/inventory/CountingPage.tsx), tabel `counting_header`/
`counting_detail`). Jalur import Excel lama ke Movement
([InventoryJournal.php](../../new_mis2026_backend/app/Controllers/InventoryJournal.php),
`parseOpnameExcelFile()`) tetap ada apa adanya — Counting adalah jalur baru yang
terpisah, bukan pengganti/migrasi jalur lama.

- [x] ✅ **Dokumen Counting tersendiri** — `counting_header`/`counting_detail`,
      lifecycle Draft → Counted → Posted (3 state, beda dari status Movement).
- [x] ✅ **Generate worksheet** — pilih Journal Name (tipe Counting, wajib
      dikonfigurasi dulu di menu Journal Name); TIDAK perlu pilih gudang —
      worksheet mencakup SEMUA gudang milik cabang terpilih sekaligus dalam
      1 dokumen, supaya perpindahan stok antar-gudang yang tidak tercatat
      rapi ikut ketahuan. `gudang` disimpan per baris (`counting_detail.gudang`),
      bukan di header. Snapshot `qty_sistem` DIAMBIL & DISIMPAN saat worksheet
      dibuat (`counting_detail.qty_sistem`, `counting_header.snapshot_at`),
      tidak dibaca ulang saat Post. Cakupan produk MVP: seluruh produk aktif
      (parameter `produk_group`/`produk_ids` sudah didukung backend untuk
      cakupan parsial, belum diekspos di form generate worksheet frontend).
- [x] ✅ **Cetak blanko hitung** — qty sistem sengaja TIDAK dicetak
      (`fetchAndPrintBlankCount` di [counting-shared.ts](../src/pages/inventory/counting-shared.ts)).
- [x] ✅ **Input hasil + hitung selisih otomatis** — `qty_variance` &
      `variance_value` dihitung server-side tiap `saveCounts()`. Halaman
      tersendiri [CountingDetailPage.tsx](../src/pages/inventory/CountingDetailPage.tsx)
      (bukan modal — worksheet bisa berbaris ratusan karena mencakup semua
      gudang cabang sekaligus). Baris yang TIDAK diisi qty hasil hitung
      DIPERBOLEHKAN — dianggap stok tidak berubah (tetap qty sistem), bukan
      wajib dihitung ulang semuanya. Yang DITOLAK server-side: qty hasil
      hitung negatif (`saveCounts()` menolak sebelum menulis apa pun).
- [x] ✅ **Posting ke jurnal penyesuaian — 1 langkah, langsung mempengaruhi
      stok/cost/GL.** `CountingJournal::post()` menerjemahkan baris berselisih
      jadi 1 Movement journal (`inventory_transaction_header`,
      `transaction_type='Movement'`), LALU langsung memicu posting-nya lewat
      `InventoryJournal::postFromExternal()` — method internal baru yang
      memanggil `doPost()` PERSIS yang sama dipakai tombol Post di modul
      Movement (FIFO/avg-cost/GL, checkPostable, approval gate cabang).
      Tidak ada duplikasi mesin posting — Counting hanya menyusun journal-nya,
      lalu meminjam mesin Movement yang sudah teruji untuk benar-benar
      memposting. Kalau cabang punya approval workflow aktif untuk Movement,
      journal-nya berhenti di `Waiting Approval` (Counting tetap `Counted`)
      dan menunggu approve dari modul Movement — bukan celah, sengaja
      menghormati approval yang sudah dikonfigurasi. Kalau posting gagal
      (mis. periode closing, stok kurang), journal Draft-nya tetap tersimpan
      & tertaut (`counting_header.movement_journal_id`) dan tombol Post bisa
      dicoba lagi — tidak membuat journal duplikat pada percobaan berikutnya.
- [x] ✅ **Freeze — soft.** `snapshot_at` dicatat; saat Post, sistem hitung
      berapa baris `inventory_movement_history` menyentuh produk+gudang yang
      sama SETELAH snapshot, lalu kembalikan sbg `warning` (bukan blokir).
- [x] ✅ **(Keputusan MVP) Tanpa approval & tanpa toleransi selisih.** Semua
      user berhak akses modul Counting bisa langsung Post berapa pun
      selisihnya. Bisa ditambah belakangan lewat `ApprovalWorkflowConfig`
      (tinggal daftarkan modul baru — infrastrukturnya generic) kalau
      dibutuhkan.
- [ ] ❌ **Riwayat opname per gudang** (kapan terakhir dihitung) — belum ada
      report tersendiri; bisa didapat sementara dari filter gudang di list
      Counting yang sudah ada.

**Setup wajib sebelum modul ini bisa dipakai:** minimal 1 Journal Name
bertipe `Counting` (menu Journal Name → Journal Type = Counting) untuk
cabang yang bersangkutan — tanpa ini, Buat Worksheet akan gagal dengan pesan
eksplisit, sesuai desain (bukan bug).

## 7. Gap Lintas Modul (sudah didokumentasikan, diulang karena P0)

Detail lengkap ada di dua checklist terdahulu. Diangkat ke sini karena satu di
antaranya menimbulkan **bug stok yang aktif merugikan**:

- [x] ⚠️ **Force-release reservasi (workaround manual).** `Stok::releaseReservationRow`
      ([Stok.php](../../new_mis2026_backend/app/Controllers/Stok.php)) melepas 1
      baris `inventory_reservation` secara langsung (status → `Released`, dicatat
      `resv_released_by = "... (force-release)"`), dipanggil dari tombol Release
      di [StockReservationModal](../src/components/ui/stock-reservation-modal.tsx)
      (trace modal On-hand). Digerbang izin `D` pada menu `inventory/on-hand`.
      **Ini BUKAN pengganti Delete Draft** — dokumen sumbernya (BOM/Movement/dst)
      tidak ikut berubah statusnya, jadi kalau draft itu disimpan ulang reservasinya
      terbentuk lagi. Berguna sebagai jalan keluar darurat sebelum item di bawah
      selesai, bukan solusi permanennya.
- [ ] ❌ **Delete journal Draft.** Tidak ada endpoint di Movement maupun BOM.
      **Dampak terburuk:** draft BOM yang ditinggalkan **menahan reservasi
      komponen selamanya** — `releaseReservation()` hanya terpanggil saat re-save
      atau Post ([BomJournal.php:387](../../new_mis2026_backend/app/Controllers/BomJournal.php#L387),
      [:518](../../new_mis2026_backend/app/Controllers/BomJournal.php#L518)),
      sehingga tidak ada cara melepasnya dari UI. Stok terlihat ada tapi tak bisa
      dipakai. **P0 — dan begitu §2 selesai, gejalanya akan langsung kelihatan
      di kolom Reserved.**
- [ ] ⚠️ **Reverse Posted dari UI.** Endpoint `inventory-journal/reverse` sudah
      lengkap dan `API.inventoryJournalReverse` sudah dideklarasikan di
      [api.ts:383](../src/lib/api.ts#L383) — **nol pemakaian**, tombolnya tidak
      pernah dipasang. Praktis journal Posted tidak bisa dibatalkan lewat aplikasi.
      **P0, effort sangat kecil.** (BOM Journal belum punya endpoint-nya — itu P1.)
- [ ] ❌ **Tombol Post di list BOM Journal.** State `postConfirm` dan handler
      `handlePost()` sudah ada di
      [BomJournalPage.tsx:240-244](../src/pages/inventory/BomJournalPage.tsx#L240-L244)
      tapi tidak ada pemicunya. **Kodenya sudah jadi, tinggal dipasang.**
- [ ] ❌ **Validate / Post preview** di semua journal.
- [ ] ❌ **Kontrol periode** — Closing Period sudah ada sebagai modul, tapi belum
      menjadi guard saat posting journal.

## 8. Report Pelengkap (P2)

- [ ] ❌ **Export Excel/PDF untuk report inventory.** Saat ini export hanya ada di
      `picking-list/export` dan beberapa `*/print-data` (inventory-journal,
      inventory-transfer, order-beli, picking-list). Delapan layar report inventory
      **tidak punya export sama sekali** — user hanya bisa melihat di layar.
      Untuk report opname/aging/expiry ini praktis wajib, karena hasilnya perlu
      dibawa keluar sistem (ditandatangani, dikirim ke manajemen).
- [x] ✅ **Report negative stock.** `inventory/negative-stock` — snapshot
      current, `WHERE stok_jumlah < 0` per cabang/gudang, sertakan
      Reserved/Available. Backend `NegativeStock::list`
      (`app/Controllers/NegativeStock.php`).
- [x] ✅ **Inventory Valuation (rekap nilai persediaan).** `inventory/inventory-valuation`
      — true point-in-time historis (parameter `as_of_date`), rekap per
      gudang & per kategori (produk_group) + grand total. Qty direkonstruksi
      dari `inventory_movement_history.movement_qty_after` (baris terakhir
      per produk+gudang ≤ as_of_date), avg cost dari
      `inventory_avg_ledger.avl_avg_cost` (baris terakhir per produk+cabang
      ≤ as_of_date, exclude Reversed) — cost tidak granular ke level gudang,
      jadi avg_cost cabang dipakai untuk semua gudang di cabang itu. Backend
      `InventoryValuation::list` (`app/Controllers/InventoryValuation.php`).
      Index baru `idx_produk_gudang_tanggal` di `inventory_movement_history`
      untuk performa query as-of.
- [ ] ⚠️ **Batch/LOT traceability (where-used).** `POST inventory-cost-layer/history`
      sudah menampilkan pergerakan satu LOT. Yang belum ada: telusur hulu-hilir —
      dari nomor batch ke pasien/transaksi mana saja barang itu terpakai. Untuk
      klinik ini yang dibutuhkan saat ada recall produk.
- [ ] ❌ **FEFO (First Expired First Out).** Pengeluaran sekarang murni FIFO
      berdasar `layer_date`. Untuk obat, FEFO lebih tepat: ambil yang paling dekat
      kedaluwarsa lebih dulu. *Keputusan bisnis — perubahan ini menyentuh mesin
      costing, jadi jangan digabung ke paket MVP.*

## 9. Proses / Modul (bukan report)

Bagian ini menjawab pertanyaan "modul penting apa lagi yang belum ada", di luar
report. Beberapa ternyata **sudah ada** — dicatat supaya tidak dikerjakan ulang.

### Sudah ada
- ✅ **Retur ke vendor.** `CreditNoteReceipt.php` menangani PO bertipe
      `Returned Order` — lengkap dengan validasi stok cukup sebelum diproses dan
      pengembalian ke lot asal (bukan membuat lot baru). Retur POS juga ada
      (`pos/retur`).
- ✅ **Approval workflow (infrastruktur).** `ApprovalWorkflowConfig.php` sudah
      menyediakan template per (cabang, modul) dengan approver utama + pengganti.
      Modul terdaftar: **InventoryMovement, PickingList, BomJournal, BomRecipe**
      ([ApprovalWorkflowConfig.php:22-27](../../new_mis2026_backend/app/Controllers/ApprovalWorkflowConfig.php#L22-L27)).
      Menambah modul = tambah 1 baris di `AVAILABLE_MODULES`.

### Belum ada
- [ ] ❌ **Scrap / barang rusak sebagai jenis transaksi.** Nol hasil untuk
      `scrap`/`susut`/`rusak` sebagai fitur. Barang pecah/rusak sekarang hanya bisa
      dicatat sebagai Movement adjustment biasa, sehingga **tidak bisa dipisahkan
      dari koreksi opname** saat dianalisis. Untuk klinik yang ingin tahu berapa
      kerugian karena kerusakan, ini perlu jenis transaksi tersendiri (atau minimal
      kolom alasan). Berkaitan dengan §3 — barang kedaluwarsa juga perlu jalur
      pemusnahan yang tercatat.
- [ ] ❌ **Landed cost / biaya angkut ke HPP.** Nol hasil untuk
      `landed`/`freight`/`ongkir`. Ongkos kirim dan bea impor tidak bisa
      dibebankan ke harga pokok barang, sehingga HPP understated kalau biaya
      angkutnya signifikan. *Prioritaskan hanya kalau Anda mengimpor atau ongkos
      kirimnya besar.*
- [ ] ❌ **Approval untuk Transfer, PO, dan Penerimaan.** Infrastrukturnya sudah
      ada (lihat di atas) tapi 3 modul ini belum berlangganan. Transfer antar-cabang
      tanpa approval adalah celah kontrol yang cukup umum dipersoalkan auditor.
- [ ] ❌ **Status kualitas / karantina stok** (Available vs Quarantine vs Blocked).
      Barang yang menunggu pemeriksaan tidak bisa ditahan agar tak terambil FIFO.
      *Menyentuh mesin costing — jangan digabung ke MVP.*
- [ ] ❌ **Konsinyasi.** Nol hasil. Tidak ada model bisnisnya sekarang; dicatat
      untuk kelengkapan saja.

## 10. Sengaja Di Luar Cakupan

Bagian AX ini **tidak** saya rekomendasikan untuk klinik — dicatat supaya
keputusannya eksplisit, bukan terlupa:

| Modul AX | Alasan dilewati |
|---|---|
| Warehouse Management (wave, license plate, put-away) | Untuk gudang berkapasitas besar dengan operator RF. Gudang klinik tidak sekompleks itu. |
| Quality Management (test order, non-conformance) | Relevan untuk manufaktur; QC klinik ditangani prosedur, bukan ERP. |
| Consignment / Vendor-managed inventory | Tidak ada model bisnisnya di sini. |
| Financial Dimension penuh | Cabang + gudang sudah mencukupi sebagai dimensi. |
| Serial number tracking | Batch/LOT sudah cukup untuk obat & consumable. Baru perlu kalau menjual alat bernomor seri. |

Kalau salah satu ternyata dibutuhkan, itu keputusan bisnis — beri tahu dan
checklist ini bisa diperluas.

---

## Urutan yang saya sarankan

Diurutkan dari rasio dampak terhadap effort, bukan dari besarnya modul.

| # | Item | Bagian | Effort | Kenapa lebih dulu |
|---|---|---|---|---|
| 1 | Reserved / Available di On-hand | §2 | Kecil | `availablePhysical()` sudah ada; menutup sumber kebingungan harian |
| 2 | Report Expiry (+ bucket) | §3 | Kecil | Data lengkap; kepatuhan klinik |
| 3 | Delete Draft + tombol Reverse & Post | §7 | Kecil | Sebagian kode sudah jadi; memperbaiki bug reservasi nyangkut |
| 4 | Aging + Slow Moving | §4 | Sedang | Turunan cost layer & movement history |
| 5 | Scrap / alasan penyesuaian | §9 | Kecil | Melengkapi #2 — barang ED butuh jalur pemusnahan tercatat |
| 6 | Approval Transfer / PO / Penerimaan | §9 | Kecil | Infrastruktur sudah ada, tinggal daftarkan modul |
| 7 | Reorder point + report min-stock | §5 | Sedang | Perlu ubah master produk (putuskan dulu: global atau per cabang) |
| 8 | Export Excel report inventory | §8 | Sedang | Report opname/aging perlu dibawa keluar sistem |
| 9 | Counting Journal | §6 | Besar | Modul baru, tapi paling penting jangka panjang |

Nomor 1-3 layak dikerjakan sebagai satu paket: ketiganya menyentuh
reservasi/stok tersedia, dan #3 memperbaiki bug yang akan langsung terlihat
begitu #1 tayang.

**Dua keputusan yang perlu Anda ambil sebelum eksekusi:**
1. **§5** — batas min/max disimpan global per produk, atau per produk+cabang?
   (Per cabang lebih benar, tapi menambah satu tabel dan satu layar.)
2. **§3** — LOT kedaluwarsa saat Post: cukup **diperingatkan**, atau **ditolak**?
