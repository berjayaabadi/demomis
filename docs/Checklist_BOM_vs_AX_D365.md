# Checklist Gap — Modul BOM Journal vs AX / D365 F&O

Pembanding: **Inventory management → Journal entries → Items → Bill of materials**
(BOM journal) di Dynamics AX 2012 / D365 F&O, plus **Production control → Bill of
materials** untuk sisi master data.

Implementasi kita:
- Frontend: `src/pages/inventory/BomJournalPage.tsx` (journal),
  `src/pages/inventory/BomRecipePage.tsx` (resep berversi),
  `src/pages/inventory/BillOfMaterialsPage.tsx` (master resep legacy)
- Backend: `app/Controllers/BomJournal.php`, `app/Controllers/BomRecipe.php`,
  `app/Controllers/BomMaterialConsumptionReport.php`, `app/Controllers/BillOfMaterials.php`
- Tabel: `inventory_transaction_header` (`transaction_type='BOM'`),
  `inventory_transaction_line` (`bom_master_kode`, `bom_master_qty`, `bom_master_gudang`),
  `bom_recipe_version`, `bom_recipe_line`, `produk_racikan`, `perawatan_konsumsi`,
  `approval_workflow_config`, `inventory_cost_layers`, `inventory_movement_history`,
  `inventory_reservation`, `inventory_avg_ledger`, `new_pemakaian_bahan`, `new_hpp`,
  `stok`, `buku_besar`

Legenda: ✅ sudah ada · ⚠️ ada sebagian · ❌ belum ada

> **Revisi 3 — 7 Agustus 2026.** Verifikasi ulang terhadap kode terkini
> (`BomJournal.php` kini **1755 baris**; revisi 1 dibuat dari versi 765 baris,
> revisi 2 dari 1677 baris). Perubahan sejak revisi 2: **Posting Setup ala AX**
> (akun WIP + Variance per item-group) dan **GL 3-leg sesungguhnya** —
> Inventory ↔ WIP, bukan lagi net-zero. Bagian §10 mencatat riwayatnya.

---

## 1. Ringkasan

| Area | Status |
|---|---|
| Struktur journal (header/lines, Draft→Posted) | ✅ |
| Multi-master dalam satu journal | ✅ |
| Auto-explode komponen dari resep | ✅ |
| Bongkar / disassembly (qty negatif) | ✅ |
| Costing FIFO + cost layer + LOT | ✅ |
| **Konsistensi costing rakit vs bongkar** | ✅ **(sudah diperbaiki)** |
| **Production variance** | ✅ **(baru)** |
| Reservasi stok saat Draft | ✅ |
| Guard Available Physical lintas modul | ✅ |
| Journal Name + Voucher Series + private group | ✅ |
| **Delete journal Draft** | ✅ **(baru)** |
| **Reverse journal Posted** | ✅ **(baru)** |
| **Approval workflow** | ✅ **(baru)** |
| **Kontrol periode closing** | ✅ **(baru)** |
| **Konversi satuan** | ✅ **(baru)** |
| **Gudang output master** | ✅ **(baru)** |
| **Akun GL terpisah (offset + per item group)** | ✅ **(baru)** |
| **Versi BOM + effective date + approval** | ✅ **(baru)** |
| **Validate / Post preview** | ✅ **(baru)** |
| **Print voucher produksi** | ✅ **(baru)** |
| **Laporan konsumsi bahan** | ✅ **(baru)** |
| **Financial voucher number** | ✅ **(baru)** |
| **Departemen (dimensi) — header s/d Buku Besar** | ✅ **(baru)** |
| Scrap / susut | ❌ |
| Multi-level explosion | ❌ |
| Deteksi circular BOM | ❌ |
| Line type (Phantom/Pegged) | ❌ |
| Copy from journal | ❌ |
| Site / location / dimensi finansial penuh | ❌ |

---

## 2. Siklus Hidup Journal

- [x] ✅ **Delete draft.** `BomJournal::delete()` ([baris 911](../../new_mis2026_backend/app/Controllers/BomJournal.php#L911)),
      route terdaftar, dan dipanggil dari UI
      ([BomJournalPage.tsx:340](../src/pages/inventory/BomJournalPage.tsx#L340)).
      Reservasi ikut dilepas — kebocoran stok tertutup.
- [x] ✅ **Reverse posted.** `BomJournal::reverse()` ([baris 953](../../new_mis2026_backend/app/Controllers/BomJournal.php#L953)),
      terpasang di UI ([BomJournalPage.tsx:370](../src/pages/inventory/BomJournalPage.tsx#L370)).
      Membalik cost layer, stok, avg ledger, **dan baris production variance**
      (dicari via `buku_is_variance='Y'`, bukan pattern-match teks —
      [baris 1196-1205](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1196-L1205)).
      Status baru: `Reversed`.
- [x] ✅ **Validate / Post preview.** `validatePost()` ([baris 823](../../new_mis2026_backend/app/Controllers/BomJournal.php#L823))
      mengembalikan simulasi stok before/after per komponen & master tanpa
      menulis apa pun. Terpasang di UI
      ([BomJournalPage.tsx:356](../src/pages/inventory/BomJournalPage.tsx#L356)).
      Logika kelayakan dipusatkan di `checkPostable()` sehingga preview dan Post
      memakai satu sumber kebenaran — tidak bisa beda hasil.
- [x] ✅ **Edit draft penuh.** Journal Name & Tanggal kini bisa diubah saat Draft
      ([update() baris 405-484](../../new_mis2026_backend/app/Controllers/BomJournal.php#L405-L484)).
      Kalau Journal Name berganti, `transaction_no` digenerate ulang dari
      voucher series yang baru.
- [ ] ❌ **Copy from journal.** AX bisa menyalin journal lama sebagai baris baru.
      Masih input manual.
- [ ] ❌ **Post sebagian / transfer errors to new journal.** Masih all-or-nothing.

## 3. Approval & Kontrol

- [x] ✅ **Approval workflow.** Gate lengkap via `approval_workflow_config`
      (modul `BomJournal`): `approvalGateConfig()`, `approve()`
      ([baris 513](../../new_mis2026_backend/app/Controllers/BomJournal.php#L513)),
      `cancelApprovalRequest()`, status `Waiting Approval`.
      Segregation of duties dijaga — requester tidak bisa approve pengajuannya
      sendiri **termasuk kalau dia Admin**
      ([baris 534-536](../../new_mis2026_backend/app/Controllers/BomJournal.php#L534-L536)),
      kecuali `awc_allow_self_approve='Y'`. Kalau re-validasi saat approve gagal,
      BOM dikembalikan ke Draft agar bisa diperbaiki.
- [x] ✅ **Guard periode closing.** `checkPostable()` menolak Post pada tanggal
      ≤ locked date cabang
      ([baris 811-816](../../new_mis2026_backend/app/Controllers/BomJournal.php#L811-L816)),
      dengan pesan yang menyebut tanggal closing dan menyarankan Open Closing.
- [x] ✅ **Financial voucher number.** `voucher_no` diisi saat Post
      ([baris 1287](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1287))
      dan ikut ditampilkan di voucher cetak.
- [x] ✅ **Re-validasi saat approve.** Stok/periode bisa berubah antara pengajuan
      dan persetujuan — `approve()` memanggil ulang `checkPostable()`.
- [x] ✅ **Re-validasi master data saat Post (baru).** Sebelumnya produk aktif,
      gudang output, dan gudang komponen HANYA dicek saat simpan
      (`validateMasters()`), sementara `checkPostable()` cuma mengecek stok,
      reservasi, dan periode closing. Draft yang mengendap lama bisa lolos Post
      memakai master data yang sudah tidak sah — produk yang sudah dinonaktifkan
      ikut bergerak, atau stok masuk ke gudang yang sudah dihapus/nonaktif.
      Kini dicek ulang di `checkPostable()` ([baris 1189-1253](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1189-L1253)),
      jadi `validatePost()` (preview), `post()`, dan `approve()` dapat guard yang
      sama dari satu sumber. Kriteria gudang disamakan di kedua sisi: harus ada
      di cabang **dan** `gudang_aktif='Aktif'` — sebelumnya `validateMasters()`
      hanya mengecek keberadaan, sehingga gudang nonaktif masih bisa dipilih.

## 4. Master Data BOM (Resep)

> ⚠️ **BAGIAN INI SUDAH TIDAK BERLAKU (per 8 Agustus 2026).** Modul BOM Recipe
> dirombak: versioning, effective date, dan approval workflow **dihapus** atas
> permintaan, diganti tulis-langsung dengan gate permission RCUDS. Tabel
> `bom_recipe_version`/`bom_recipe_line` tidak lagi dirujuk kode manapun.
> Acuan yang berlaku: **[`Checklist_BomRecipe_vs_AX_D365.md`](./Checklist_BomRecipe_vs_AX_D365.md)**.
> Isi di bawah dipertahankan sebagai catatan sejarah.

- [x] ✅ **Versi BOM + effective date + approval.** Modul baru `BomRecipe`
      dengan tabel `bom_recipe_version` / `bom_recipe_line`. Status:
      `Draft → Waiting Approval → Approved / Rejected`, plus `Superseded` dan
      `Canceled`. Versi aktif = `status='Approved' AND effective_date <= hari ini`
      dengan effective_date terbesar. Resep lama di `produk_racikan` **diadopsi
      otomatis** jadi v1 Approved saat pertama dibuka — tidak ada data yang
      hilang, tidak perlu migrasi manual.
- [x] ✅ **Approval BOM.** `submitForApproval()` / `approve()` / `reject()` /
      `cancel()` dengan alasan penolakan tersimpan (`brv_rejection_reason`).
- [x] ✅ **Validasi master ≠ komponen.** `validateMasters()`
      ([baris 643-655](../../new_mis2026_backend/app/Controllers/BomJournal.php#L643-L655))
      menolak master yang memuat dirinya sendiri, dibandingkan lewat `produk_id`
      (bukan kode) sehingga tidak bisa diakali beda penulisan kode.
- [ ] ❌ **Scrap / susut (%).** `bom_recipe_line` hanya punya `brl_qty_per_unit`
      — tidak ada kolom scrap persentase maupun konstanta. AX punya
      `BOMLine.Scrap` + `ScrapConstant`. Untuk racikan klinik, susut bahan masih
      harus dititipkan ke angka qty.
- [ ] ⚠️ **Multi-level explosion — ditangani secara eksplisit, belum otomatis
      (berubah di revisi 3).** Komponen yang dirinya sendiri produk racikan
      kini **dikenali dan ditandai**: kolom `produk_racikan` ikut di-select di
      `detail()`/`produkSearch()`/`racikan()`, ditampilkan sebagai badge di UI
      ([BomJournalPage.tsx:91](../src/pages/inventory/BomJournalPage.tsx#L91)),
      dan kalau stoknya kurang pesan errornya spesifik: *"Produk ini adalah
      produk RACIKAN — assemble dulu via BOM Journal terpisah"*
      ([baris 779-788](../../new_mis2026_backend/app/Controllers/BomJournal.php#L779-L788)).
      Jadi user diarahkan merakit bertingkat secara manual. Yang belum ada:
      explosion **otomatis** satu-klik seperti AX. Untuk skala klinik, pendekatan
      eksplisit ini masuk akal — lebih mudah diaudit daripada explosion implisit.
- [ ] ❌ **Deteksi circular BOM.** Validasi self-reference 1 level sudah ada,
      tapi rantai A→B→A masih lolos. Grep `circular|melingkar|cycle` di
      `BomRecipe.php` dan `BomJournal.php` = **nol hasil** (diverifikasi ulang
      revisi 3). Risikonya kini **lebih rendah** dari perkiraan revisi 2: karena
      multi-level dirakit manual per dokumen (bukan explosion rekursif), rantai
      melingkar tidak bisa menjadi loop tak terbatas saat posting — paling jauh
      menghasilkan urutan rakit yang tidak masuk akal dan tertahan guard stok.
      Tetap layak ditutup saat resep bertingkat makin dalam.
- [ ] ❌ **Line type.** Masih hanya setara `Item`; tidak ada Phantom / Pegged
      supply / Vendor.

## 5. Konversi Satuan

- [x] ✅ **Konversi satuan komponen.** Satuan bukan lagi teks bebas —
      `satuanList()` ([baris 293](../../new_mis2026_backend/app/Controllers/BomJournal.php#L293))
      menyajikan dropdown satuan dasar + alternatif dari `satuan_konversi`.
      `resolveKonversi()` dipakai konsisten di **empat** titik: reservasi
      ([baris 715](../../new_mis2026_backend/app/Controllers/BomJournal.php#L715)),
      guard stok cabang ([baris 760](../../new_mis2026_backend/app/Controllers/BomJournal.php#L760)),
      guard per gudang ([baris 786](../../new_mis2026_backend/app/Controllers/BomJournal.php#L786)),
      dan preview validate ([baris 858](../../new_mis2026_backend/app/Controllers/BomJournal.php#L858)),
      plus saat posting. Kasus "5 ml vs stok botol" sudah tertangani.

## 6. Gudang & Dimensi

- [x] ✅ **Gudang output master.** Kolom `bom_master_gudang` di
      `inventory_transaction_line`, **wajib diisi** — `validateMasters()` menolak
      kalau kosong ([baris 641](../../new_mis2026_backend/app/Controllers/BomJournal.php#L641)).
      Tidak lagi menebak dari gudang komponen pertama.
- [x] ✅ **Departemen ikut ke Buku Besar (baru).** `departemen_id` header kini
      dibawa turun ke tiap baris `buku_besar.buku_departemen` saat Post —
      baris Inventory/WIP ([baris 1957-1961](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1957-L1961))
      maupun Production Variance ([baris 1992-1997](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1992-L1997)).
      Sebelumnya kolom ini hanya diisi Movement, sehingga BOM jadi satu-satunya
      modul yang dimensinya berhenti di header. Pada **reverse**, departemen
      diambil dari baris GL yang dibalik (bukan header saat ini) supaya reversal
      tetap menetralkan dimensi yang benar-benar terposting walau header sempat
      diubah setelah Post ([baris 1668](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1668)).
      **Data lama tetap NULL** — BOM yang diposting sebelum perubahan ini tidak
      di-backfill; laporan harus memperlakukan NULL sebagai "Tanpa Departemen".
- [ ] ⚠️ **Dimensi lain.** Belum ada site, location, cost center, atau dimensi
      finansial penuh seperti AX — baru 1 dimensi (departemen).

## 7. Akuntansi & GL

- [x] ✅ **Panel jurnal di layar (baru).** Endpoint
      `GET /api/bom-journal/accounting` ([baris 160-192](../../new_mis2026_backend/app/Controllers/BomJournal.php#L160-L192))
      + panel **Jurnal** di Detail Modal ([BomJournalPage.tsx](../src/pages/inventory/BomJournalPage.tsx)),
      menampilkan akun, keterangan, departemen, Debet/Kredit, dan total.
      Sebelumnya BOM satu-satunya modul tanpa tampilan jurnal — hasil posting
      hanya bisa dicek lewat cetak voucher atau query manual ke `buku_besar`.
      Query lewat `buku_ref2` (bukan `buku_ref`) supaya dokumen generasi lama
      (`buku_ref` = transaction_no) dan baru (`buku_ref` = voucher_no) sama-sama
      ketemu. Baris Production Variance diberi badge **Variance**
      (`buku_is_variance='Y'`), dan dokumen **Reversed** menampilkan jurnal asli
      + pembaliknya sekaligus sehingga netto nol terlihat langsung. Panel hanya
      muncul utk status Posted/Reversed — Draft belum punya baris GL.
- [x] ✅ **Kartu persediaan ikut diperbarui saat tutup buku (baru).** Delapan
      pemanggilan `postAvgLedger()` sebelumnya mengirim `$sourceRef = null`,
      padahal `propagateBomHpp()` di tutup buku mencari baris kartu average lewat
      `avl_source_type='BOM' AND avl_source_ref=<no BOM>`
      ([InventoryClosingPeriod.php baris 806-810](../../new_mis2026_backend/app/Controllers/InventoryClosingPeriod.php#L806-L810)).
      Akibatnya langkah (2) — update `avl_price_satuan`/`avl_total_price` kartu
      master racikan — tidak pernah kena baris apa pun, sementara langkah (1)
      txn, (3) cost layer, dan (4) `new_hpp` sudah benar: HPP master ter-update
      di layer & jurnal tapi kartu persediaannya tertinggal. Kini kedelapan
      pemanggilan mengirim `$bomNo`, konsisten dgn `logAvgCostTxn()` di baris
      sebelahnya yang memang sudah mengirimnya sejak awal. **Belum pernah
      terjadi di data nyata** karena belum ada dokumen BOM yang diposting.
- [x] ✅ **Offset account.** Wajib diisi di Journal Name; `create()` dan
      `update()` menolak kalau kosong
      ([baris 361-362](../../new_mis2026_backend/app/Controllers/BomJournal.php#L361-L362)).
      Draft lama yang dibuat sebelum wiring ini di-resolve ulang otomatis saat
      di-update, jadi tidak ada dokumen yang tersangkut tanpa offset account.
- [x] ✅ **Akun Inventory per item group.** `resolveInventoryAkun()` me-resolve
      dari `produk_group.akun_kode`, fallback ke `AKUN_INVENTORY` (1140100).
- [x] ✅ **Posting Setup ala AX (baru di revisi 3).** Kolom
      `produk_group.akun_wip_kode` dan `akun_variance_kode`
      ([migrasi 2026-08-07-000010](../../new_mis2026_backend/app/Database/Migrations/2026-08-07-000010_AddPostingAkunToProdukGroup.php)),
      di-resolve oleh `resolvePostingAkun()`
      ([baris 1668](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1668))
      dengan fallback berjenjang: item-group → offset account Journal Name →
      konstanta. Ini setara konsep **Posting profile per item group** di AX.
- [x] ✅ **GL double-entry sesungguhnya (baru di revisi 3).** Rakit:
      **Dr Inventory (Master) / Cr WIP Produksi**. Bongkar: dibalik
      ([baris 1497-1503](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1497-L1503)).
      Sebelumnya Dr dan Cr sama-sama ke akun Inventory sehingga jurnalnya
      net-zero — kini benar-benar dua akun berbeda.
- [x] ✅ **WIP wajib — Post ditolak eksplisit kalau kosong.** Kalau item-group
      belum punya akun WIP **dan** Journal Name tidak punya offset account,
      `assembleMaster()` menolak dengan pesan jelas
      ([baris 1358-1360](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1358-L1360)) —
      di-resolve **sebelum** ada efek samping stok/cost layer, jadi tidak ada
      yang perlu di-rollback. Bukan lagi posting diam-diam ke akun default.
- [x] ✅ **Production variance.** Selisih HPP avg-cost vs nilai FIFO riil
      diposting **dua arah** (rakit & bongkar), hanya kalau |variance| > 0.01
      ([baris 1505-1541](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1505-L1541)).
      Akun di-resolve per item-group, fallback konstanta `5990100`.
      Beda perlakuan dari WIP yang disengaja: variance boleh **di-skip + log**
      kalau akun tidak ketemu (nice-to-have), sedangkan WIP fatal (syarat inti
      double-entry). Baris ditandai `buku_is_variance='Y'` supaya reverse
      menemukannya lewat query eksplisit, bukan pattern-match teks.

## 8. UI & Pelaporan

- [x] ✅ **Print voucher produksi.** `printData()`
      ([baris 139](../../new_mis2026_backend/app/Controllers/BomJournal.php#L139))
      + `bom-journal-shared.ts`, lengkap dengan data cabang/PT, voucher_no, dan
      offset account.
- [x] ✅ **Filter tanggal di list.** `date_from` / `date_to`
      ([baris 50-51, 67-68](../../new_mis2026_backend/app/Controllers/BomJournal.php#L50-L51)).
- [x] ✅ **`total_qty` terisi.** Diisi saat Post
      ([baris 1287](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1287)).
- [x] ✅ **Laporan konsumsi bahan.** Controller `BomMaterialConsumptionReport`
      + route + menu, membaca `new_pemakaian_bahan`.
- [x] ✅ **Tombol Post/Delete/Reverse/Approve di UI.** Semua endpoint kini punya
      pemicu di `BomJournalPage.tsx`.

## 9. Temuan Cacat — status

- [x] ✅ **Costing rakit vs bongkar sudah konsisten.** Keduanya kini memakai
      **average cost** (`avgCostNow()`) sebagai basis nilai yang dibebankan;
      `fifoUnitCost()` hanya dipakai untuk menilai komponen yang **kembali** saat
      bongkar ([baris 1378](../../new_mis2026_backend/app/Controllers/BomJournal.php#L1378)).
      Selisih terhadap nilai FIFO riil tidak lagi hilang diam-diam — diposting
      sebagai Production Variance (§7). Rakit lalu bongkar sekarang punya jejak
      finansial yang bisa ditelusuri.
- [x] ✅ **Reservasi draft tidak lagi bocor.** `delete()` melepas reservasi;
      `reverse()` dan Post juga. Pesan error guard bahkan menyebut **dokumen
      penahannya** lewat `reservationHolders()`
      ([baris 803](../../new_mis2026_backend/app/Controllers/BomJournal.php#L803))
      sehingga user tahu harus mengejar dokumen mana.

---

## 10. Yang Berubah Sejak Revisi Pertama

**Revisi 2 menutup (19 item):** delete draft · reverse posted · validate/preview ·
edit draft penuh · approval workflow · guard closing period · financial voucher
no · versi BOM + effective date + approval · validasi master≠komponen · konversi
satuan · gudang output master · offset account · akun Inventory per item group ·
production variance · print voucher · filter tanggal · total_qty · laporan
konsumsi bahan · konsistensi costing · kebocoran reservasi

**Revisi 3 menutup (3 item + 1 naik status):**
- **Posting Setup ala AX** — `akun_wip_kode` / `akun_variance_kode` per
  item-group dengan fallback berjenjang
- **GL double-entry sesungguhnya** — Inventory ↔ WIP, bukan lagi net-zero ke
  akun yang sama
- **WIP wajib** — Post ditolak eksplisit (bukan diam-diam) kalau akun tidak
  lengkap, di-resolve sebelum ada efek samping
- **Multi-level explosion** ❌ → ⚠️ — komponen racikan dikenali, diberi badge,
  dan pesan error mengarahkan user merakit bertingkat

**Masih terbuka (5 item):** scrap/susut · deteksi circular BOM · multi-level
explosion otomatis · line type (Phantom/Pegged) · copy from journal ·
dimensi finansial penuh

**Catatan verifikasi.** Setiap revisi diverifikasi baris-per-baris terhadap kode
aktual, termasuk cek bahwa endpoint benar-benar dipanggil dari UI — bukan sekadar
ada di controller. Riwayat ukuran `BomJournal.php`: 765 → 1677 → 1755 baris.
Pelajaran dari revisi 1: jangan menilai modul dari kode yang belum di-refresh —
saat itu 19 item ditandai ❌ padahal sudah dikerjakan.

---

## 11. Sisa Prioritas

| | Item | Alasan |
|---|---|---|
| **P2** | Scrap / susut (%) | Kini gap fungsional terbesar yang tersisa. Relevan untuk racikan klinik — susut harus dititipkan ke angka qty sehingga resep tidak mencerminkan takaran sebenarnya, dan HPP ikut bias |
| **P2** | Deteksi circular BOM | Turun dari P1: karena multi-level dirakit manual (bukan explosion rekursif), rantai melingkar tidak bisa jadi loop tak terbatas. Tetap layak ditutup saat resep makin dalam |
| **P3** | Multi-level explosion otomatis | Pendekatan eksplisit sekarang sudah memadai untuk skala klinik dan lebih mudah diaudit |
| **P3** | Copy from journal | Kemudahan input |
| **P3** | Line type (Phantom/Pegged) | Jarang dipakai di luar manufaktur diskrit |
| **P3** | Dimensi finansial penuh | `departemen_id` sudah menutup kebutuhan dasar |
