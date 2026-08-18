# Checklist Gap — Modul **POS Treatment (SO → Production Order → Invoice)** vs AX / D365 F&O

Pembanding: alur **Sales order → Production order (Picking list) → kembali ke
Sales order → Invoice** di Dynamics AX 2012 / D365 F&O — pola "tarik biaya dari
Finished Goods saat invoice" yang memang dipakai sebagai acuan desain modul ini
(lihat komentar `// COGS Treatment (pola AX D365)` di kode).

Implementasi kita:
- Frontend: `src/pages/pos/PosPage.tsx`
- Backend: `app/Controllers/Pos.php`, `app/Controllers/PickingList.php`
- Tabel: `master_rekam_medis`, `rekam_medis_tindakan_master`,
  `rekam_medis_tindakan`, `rekam_medis_produk` (sumber SO — rekam medis
  eksternal), `detail_pakai_cabin` (≈ Production Order/Picking List),
  `perawatan_konsumsi` (BOM), `pos_invoice`/`pos_invoice_line` (≈ Sales
  order/Invoice), `new_pemakaian_bahan`, `inventory_cost_layers`,
  `inventory_movement_history`, `buku_besar`, `approval_workflow_config`

Legenda: ✅ sudah ada · ⚠️ ada sebagian · ❌ belum ada

> **Revisi 1 — 10 Agustus 2026.** Dokumen baru.
>
> **Revisi 2 — 10 Agustus 2026.** Koreksi arsitektur penting: PRJ pada jalur
> resmi **tidak** dibuat dari POS. `generateCabinForRmedis()` di aplikasi rekam
> medis eksternal (`mis-medicalrecord-new/app/Controllers/CHome.php:3927-4026`)
> membuat & (bila `autopost_pickinglist` aktif) langsung memposting PRJ saat
> tindakan diklik "Proses" — **sebelum kasir membuka POS sama sekali**.
> `Pos::productionOrderCreate()` yang sebelumnya dikira jalur utama, ternyata
> jalur **fallback manual** khusus mode bypass ("Treatment Tanpa Rekam Medis").
> Konsekuensi: item "Urutan PRJ vs Invoice terbalik dari alur AX" **dicabut**
> dari daftar gap — bahan memang secara fisik dipakai saat tindakan selesai,
> jauh sebelum uang diterima; menahan PRJ sampai invoice ada tidak mungkin
> dilakukan tanpa mengubah kenyataan operasional klinik. Ini pola yang benar,
> bukan cacat desain. Item terkait di §5 (gate PRJ-posted-sebelum-bayar)
> direformulasi jadi soal **peringatan**, bukan soal urutan.

---

## 1. Ringkasan

| Area | Status |
|---|---|
| SO ditarik dari sumber eksternal (rekam medis) + baris auto-fill | ✅ |
| Production Order dari BOM (`perawatan_konsumsi`) | ✅ |
| Posting PRJ benar-benar memindahkan stok (cost layer/stok/movement/GL) | ✅ |
| COGS Treatment ditarik dari Finished Goods saat invoice (pola AX) | ✅ |
| Approval gate untuk posting PRJ | ✅ |
| Reconciliation produk saran (Ya/Sebagian/Tidak) | ✅ |
| Auto-post PRJ (setara "Report as finished" otomatis) | ✅ |
| **Jejak audit invoice → PRJ terputus** (`detail()` query filter salah kolom) | ❌ |
| **Dua mekanisme reversal PRJ yang tidak seragam** | ⚠️ |
| **Tidak ada guard cross-cabang / dobel-pakai PRJ di sisi invoice** | ❌ |
| **Satu tindakan = satu PRJ selamanya** (tidak bisa re-supply) | ❌ |
| **Approval gate tidak simetris** (ada di PRJ, tidak ada di SO/diskon) | ❌ |
| PRJ dibuat & posted otomatis saat tindakan "Proses" (di rekam medis, bukan POS) | ✅ |
| Tidak ada peringatan saat invoice diposting padahal PRJ terkait belum `posted` | ❌ |
| Partial invoicing terhadap partial PRJ | ❌ |
| Status siklus hidup PRJ lengkap (`open→waiting_approval→posted→canceled`) | ✅ |
| Reversal PRJ generik (independen dari POS) dengan audit field lengkap | ✅ |
| Deteksi PRJ "posted" tanpa bukti pendukung (orphan setelah data reset) | ❌ |

---

## 2. Sales Order (Rekam Medis → Baris POS)

- [x] ✅ **SO ditarik dari sumber eksternal, bukan diketik manual.**
      `rekamMedisSearch()`/`rekamMedisDetail()` (`Pos.php:408-516`) menarik
      tindakan (`rekam_medis_tindakan`) dan produk saran (`rekam_medis_produk`)
      dari rekam medis, auto-fill jadi baris POS terkunci (`locked: true`,
      `source: 'RekamMedis'`) — setara SO yang dibuat dari referensi luar
      (mis. sales quotation) di AX, bukan free-input.
- [x] ✅ **Draft existing di-reuse, bukan dobel.** `rekamMedisDetail()`
      mengembalikan `existing_draft` (`Pos.php:501-506`) — kalau rekam medis
      yang sama sudah punya draft POS, dimuat ulang alih-alih membuat SO baru.
- [x] ✅ **Reconciliation produk saran — tri-state, bukan biner.**
      Saat invoice diposting, tiap `rmp_id` di-set `rmp_dibeli` = `Ya` (qty
      terbeli ≥ saran) / `Sebagian` (0 < qty < saran) / `Tidak` (qty ≤ 0)
      (`Pos.php:2405-2439`) — tidak ada baris saran yang "menggantung" tanpa
      status setelah transaksi disentuh.
- [ ] ⚠️ **Bypass "Treatment Tanpa Rekam Medis"** memungkinkan SO dibuat tanpa
      sumber (walk-in) — item Tipe dipilih manual, tanpa PRJ wajib
      (`Pos.php:2201`, guard `!(isTreatment && treatmentTanpaRm)`). Ini
      simplifikasi yang disengaja untuk kasus walk-in, bukan bug — tapi
      berarti untuk baris jenis ini **tidak ada jejak BOM/konsumsi bahan sama
      sekali**, murni jual jasa tanpa cost tracking. Perlu disadari saat
      bypass diaktifkan: laporan HPP Treatment untuk baris ini akan selalu 0.

## 3. Production Order (PRJ / Picking List)

- [x] ✅ **PRJ dibuat dari BOM (`perawatan_konsumsi`), bukan input manual.**
      `productionOrderCreate()` (`Pos.php:702-796`) resolve produk/satuan per
      baris BOM, insert `detail_pakai_cabin` dengan `cabin_jumlah_proposal`
      terkunci ke qty standar resep (`Pos.php:753-756`) — setara BOM
      explosion otomatis saat Production Order dibuat di AX.
- [x] ✅ **Cegah PRJ dobel per tindakan.** Guard di `Pos.php:718-721`: satu
      `cabin_dtindakan` hanya boleh punya satu PRJ.
- [x] ✅ **Posting PRJ benar-benar memindahkan stok** — bukan sekadar ganti
      status. `PickingList::doPost()` (`PickingList.php:1200-1417`)
      melakukan FIFO consume `inventory_cost_layers`, catat
      `new_pemakaian_bahan`, kurangi `stok`, tulis
      `inventory_movement_history` (`movement_type='Picking List'`), update
      avg-cost ledger, **dan** posting GL `Dr WIP(1140200) / Cr
      Inventory(1140100)` per tindakan (`PickingList.php:1377-1404`). Setara
      penuh dengan *Report as finished*/*end job* di AX Production Order.
- [x] ✅ **Auto-post opsional.** Setting `autopost_pickinglist` — kalau
      aktif, PRJ langsung diposting begitu dibuat (`Pos.php:777-793`), tanpa
      perlu buka modul Picking List terpisah. Kegagalan auto-post tidak
      membatalkan pembuatan PRJ (tetap `open`, bisa diposting manual).
- [x] ✅ **Line Alternatif dikenali** (`cabin_alternatif`) — dikecualikan dari
      dampak stok/FIFO/COGS (`PickingList.php:1158`) — mendekati konsep
      *alternative BOM line* AX.
- [x] ✅ **Guard stok lintas-dokumen.** `scanStokKurang()`
      (`PickingList.php:1486-1605`) mengakumulasi kebutuhan qty **lintas
      beberapa dokumen** yang diposting bersamaan per (produk, gudang) — dua
      PRJ yang masing-masing cukup tapi gabungannya kurang tetap tertangkap.
- [ ] ⚠️ **All-or-nothing per tindakan, batch-partial antar tindakan.** Dalam
      satu `cabin_dtindakan`, semua baris BOM diposting sekaligus — gagal satu
      baris (stok/gudang/freeze), seluruh dokumen batal
      (`PickingList.php:1094-1099`, "harus, karena transaksinya
      all-or-nothing"). Posting **banyak** PRJ/tindakan sekaligus tetap boleh
      partial (dokumen A sukses, B gagal, independen). AX punya *partial
      report as finished* per Production Order — kita tidak.
- [ ] ❌ **Satu tindakan = satu PRJ selamanya.** Guard dedup di
      `Pos.php:718-721` tidak punya jalur "PRJ tambahan/susulan". Kalau
      suster butuh bahan lebih dari resep standar di tengah tindakan
      (kasus nyata di klinik), satu-satunya jalan adalah edit `cabin_jumlah`
      pada baris PRJ **yang sudah ada** via `updateJumlah()`
      (`PickingList.php:400-435`) — dan itu pun **hanya selama status masih
      `open`** (baris 420-422). Setelah PRJ posted, qty beku permanen. AX
      mendukung penambahan *Picking list* susulan ke Production Order yang
      sama. **Gap fungsional nyata untuk operasional klinik.**
- [x] ✅ **PRJ dibuat & posted otomatis di titik tindakan selesai, bukan di
      POS.** `generateCabinForRmedis()`
      (`mis-medicalrecord-new/app/Controllers/CHome.php:3927-4026`), dipanggil
      saat rekam medis diklik "Proses" — 1 PRJ per tindakan, dan bila
      `autopost_pickinglist` aktif langsung diposting (FIFO consume + jurnal +
      stok) lewat `autoPostCabinTindakan()` (`CHome.php:4042` dst, mengikuti
      pola `PickingList::doPost()` di backend `new_mis2026_backend`). **Ini
      justru pola yang benar**: bahan secara fisik dikonsumsi saat tindakan
      dilakukan, bukan saat kasir memproses pembayaran — menahan PRJ sampai
      invoice ada akan bertentangan dengan kenyataan operasional (barang sudah
      terpakai duluan). `Pos::productionOrderCreate()` di backend POS
      (`Pos.php:702-796`) adalah **fallback manual**, hanya relevan untuk mode
      bypass "Treatment Tanpa Rekam Medis" saat tidak ada rekam medis sebagai
      sumber tindakan. Kaitan ke invoice tetap lewat string `cabin_numb`
      (`posline_cabin_numb`, `Pos.php:1452`) tanpa FK — lihat §5 untuk gap
      validasi yang tersisa di titik itu (bukan soal urutan, tapi soal
      integritas referensi).
- [ ] ❌ **Deteksi PRJ "posted" tanpa bukti pendukung.** Ditemukan secara
      empiris: setelah utilitas `DataReset.php` (wipe demo/testing) berjalan,
      `detail_pakai_cabin` **tidak ikut dikosongkan** (disengaja — komentar
      class-nya menyebut *"POS hanya meng-update statusnya, bukan
      memilikinya"*), sementara `new_pemakaian_bahan`,
      `inventory_cost_layers`, `inventory_movement_history`, dan `buku_besar`
      (jenis Picking List) **ikut terhapus**. Hasilnya: baris `cabin_status =
      'posted'` bisa eksis di database **tanpa satupun bukti pendukung** di
      ledger/movement/COGS manapun — dan tidak ada job/query yang mendeteksi
      atau menandai kondisi ini. Di data live: 8 baris `posted`, 0 baris
      pendukung di `inventory_movement_history`/`new_pemakaian_bahan`/
      `buku_besar` untuk PRJ manapun; 2 di antaranya bahkan punya
      `cabin_dtindakan = 0` (mustahil dari alur normal). Risiko: laporan HPP
      atau audit stok yang percaya begitu saja pada `cabin_status` akan salah
      simpul di lingkungan yang pernah di-reset.

## 4. Reversal & Pembatalan

- [x] ✅ **Reversal PRJ generik (dari modul Picking List) — audit lengkap.**
      `PickingList::reverse()` (`PickingList.php:~1832-2050`) membuat PRJ
      cermin baru (`cabin_reverse_of`) dan menandai dokumen asal
      (`cabin_reversed_by`), dengan guard anti reversal-berulang
      (`PickingList.php:1859-1866`). `accounting()` bisa menampilkan
      pasangan jurnal asal+reversal by `cabin_numb`
      (`PickingList.php:338-342`).
- [ ] ⚠️ **Reversal dari sisi POS pakai model berbeda, minim jejak.**
      `Pos::reversePickingBahan()` (`Pos.php:3634-3721`) — dipanggil saat
      retur invoice yang sudah dibayar — membalik cost layer/stok/GL dengan
      benar, tapi **mengembalikan `cabin_status` langsung ke `'open'`**
      (`Pos.php:3717-3720`) alih-alih status "reversed" tersendiri, dan
      **tidak** mengisi `cabin_reverse_of`/`cabin_reversed_by`. PRJ yang sama
      jadi bisa diposting ulang seolah belum pernah tersentuh — satu-satunya
      jejak bahwa ia pernah dibalik ada di `new_pemakaian_bahan.is_reversed`,
      bukan di `detail_pakai_cabin` sendiri. Dua mekanisme reversal untuk
      konsep yang sama (retur POS vs reverse manual Picking List) memakai
      **model data yang tidak seragam** — harus disatukan atau minimal
      didokumentasikan silang.
- [x] ✅ **Cancel draft tidak berdampak stok.** `Pos::cancel()`
      (`Pos.php:2627-2644`) hanya berlaku untuk `pos_status='Draft'` (belum
      ada stok bergerak di titik ini) — setara *Cancel SO* sebelum firm di AX.
- [x] ✅ **Cancel PRJ terpisah dari reverse.** `PickingList::batal()`
      (`PickingList.php:836-910`) hanya untuk `cabin_status='open'` — PRJ
      yang sudah posted wajib lewat `reverse()`, tidak bisa "dibatalkan"
      langsung. Pemisahan yang benar (setara *Cancel* vs *Reverse* di AX).

## 5. Integritas PRJ ↔ Invoice

- [ ] ❌ **Tidak ada validasi cabang pada `cabin_numb` di baris POS.**
      `posline_cabin_numb` tersimpan sebagai teks bebas
      (`Pos.php:1452`) — tidak ada pengecekan bahwa
      `detail_pakai_cabin.cabin_cabang` untuk nomor itu sama dengan cabang
      invoice. Secara struktural PRJ selalu same-cabang **saat dibuat**
      (`Pos.php:730,758`), tapi kalau nilai `cabin_numb` tersalin/diketik
      manual ke baris lain, tidak ada apapun yang menolaknya.
- [ ] ❌ **Tidak ada guard dobel-pakai PRJ lintas invoice.** `doPost()`
      menjumlahkan `new_pemakaian_bahan.total_COGS WHERE reff_number =
      $cabinNumb` (`Pos.php:1998-2003`) tanpa mengecek apakah `cabin_numb`
      itu sudah "dipakai" invoice lain. Satu-satunya dedup di seluruh alur
      ada di **titik pembuatan PRJ** (`Pos.php:718-721`, keyed
      `cabin_dtindakan`), bukan di titik konsumsi/invoicing — kalau dua baris
      POS (mis. draft yang di-copy) menyimpan `cabin_numb` yang sama,
      keduanya akan menjurnal COGS yang sama tanpa terdeteksi.
- [ ] ❌ **Tidak ada peringatan saat invoice diposting padahal PRJ terkait
      belum `posted`.** Pada jalur resmi, PRJ semestinya sudah `posted` sejak
      tindakan diklik "Proses" di rekam medis (lihat §3) — tapi kalau
      auto-post gagal di sana (mis. stok kurang saat itu dan
      `allowzero_pickinglist` mati, `CHome.php:4019-4021`) atau approval gate
      PRJ sedang `waiting_approval` (§7), PRJ bisa tertinggal `open`/
      `waiting_approval` sampai invoice diposting. Baris Treatment tanpa
      `posline_cabin_numb` terisi memang ditolak sebelum posting
      (`Pos.php:2201`, khusus mode dengan rekam medis), tapi **tidak ada
      pengecekan bahwa PRJ yang direferensikan sudah berstatus `posted`** —
      kalau PRJ masih `open`/`waiting_approval` saat invoice dibayar,
      transaksi tetap lanjut dan COGS-nya otomatis 0 (karena
      `new_pemakaian_bahan` belum ada baris `posted` untuk nomor itu,
      `Pos.php:1998-2009`). Revenue diakui, cost tidak — kegagalan auto-post
      atau approval yang masih menggantung di rekam medis tidak diberi
      peringatan apapun di titik pembayaran POS.

## 6. Costing (Inventory → WIP → Finished Goods)

- [x] ✅ **Pola AX dua-tahap diikuti secara eksplisit.** Komentar kode
      sendiri: *"COGS Treatment (pola AX D365) — 'menarik' biaya dari
      Finished Goods. Bahan treatment sudah keluar Inventory→WIP saat
      Picking List; di sini saat SI terbit, biaya diakui: Dr COGS (per pool)
      / Cr Finished Goods (1140300)"* (`Pos.php:1987-2011`). Retail `Produk`
      pakai jalur FIFO/avg-cost langsung yang terpisah
      (`Pos.php:1956-1971`) — pemisahan yang benar karena retail tidak
      melalui tahap produksi.
- [x] ✅ **Journal selalu ditulis walau COGS 0** — `bukuBesarCogs` dipanggil
      tanpa syarat (`Pos.php:2005-2009`, komentar "SELALU dijurnal walau 0")
      supaya tidak ada baris jurnal yang hilang diam-diam untuk baris tanpa
      PRJ.
- [ ] ❌ **Traceability invoice → PRJ terputus di layar detail.** Endpoint
      `Pos::detail()` mengambil `movement`/`pemakaian` dengan filter
      `WHERE movement_no = $no` / `WHERE reff_number = $no` memakai **nomor
      POS** (`Pos.php:286-297`). Tapi konsumsi bahan Treatment ditulis
      `PickingList::doPost()` dengan `reff_number`/`movement_no` = **nomor
      PRJ** (`PickingList.php:1259-1260,1311-1317`) — dua kunci yang berbeda,
      jadi query di layar detail invoice **secara struktural tidak pernah
      match** dengan baris konsumsi Treatment. Detail invoice menampilkan
      lot/FIFO retail dengan benar, tapi kosong untuk bagian Treatment.
      Untuk menelusuri lot mana yang terpakai di satu baris Treatment, user
      harus manual: baca `posline_cabin_numb` → query
      `new_pemakaian_bahan WHERE reff_number = cabin_numb` → join ke
      `inventory_cost_layers`. Di AX, genealogy SO→Production Order→lot
      langsung terlihat dari form SO. **Ini gap traceability paling konkret
      di seluruh alur.**

## 7. Approval Workflow

- [x] ✅ **Approval gate di sisi PRJ.** `approvalGateConfig()`
      (`PickingList.php:276-284`) — kalau `approval_workflow_config` aktif
      untuk `awc_modul='PickingList'` di cabang itu, posting PRJ berhenti di
      status `waiting_approval` (`PickingList.php:1043-1074`) alih-alih
      langsung memindahkan stok. `approve()`/`reject()`
      (`PickingList.php:1676,1753`) memproses keputusannya. Berlaku sama
      baik posting manual maupun auto-post dari POS.
- [ ] ❌ **Tidak ada gate simetris di sisi SO/Invoice.** Grep menyeluruh atas
      `Pos.php` untuk `approval`/`override`/`awc_modul` — nol hasil di luar
      komentar yang merujuk approval PRJ. Diskon manual, All Diskon,
      Voucher, dan Trade Agreement semuanya diterapkan langsung tanpa
      approver kedua. AX biasanya punya *workflow* approval terpisah untuk
      diskon/price override di level SO — di sini kontrolnya murni preventif
      di PRJ saja, sisi harga jual sepenuhnya percaya kasir.

## 8. Yang Sengaja Tidak Diikuti dari AX

| Fitur AX | Alasan tidak diikuti |
|---|---|
| Firm/unfirm Production Order sebagai status terpisah dari SO | Skala klinik — satu tindakan = satu PRJ, tidak perlu tahap perencanaan produksi berjenjang |
| Scheduling/route/resource (jam kerja, mesin) | Konsumsi bahan saja yang dilacak, bukan kapasitas produksi |
| Costing sheet / indirect cost / overhead allocation | Overhead belum dibebankan ke PRJ, hanya biaya bahan langsung |
| Production pooling / batch order | Satu tindakan pasien = satu PRJ, tidak ada penggabungan lintas pasien |
| Sales order line dengan quotation → confirmation formal | Rekam medis eksternal berperan sebagai "SO source", tanpa tahap quotation terpisah |
| Production Order selalu dieksekusi dari sistem ERP yang sama dengan SO | PRJ dibuat & di-auto-post dari **aplikasi rekam medis terpisah** (`mis-medicalrecord-new`) saat tindakan selesai — konsumsi bahan mengikuti momen fisik tindakan, bukan momen invoicing. Desain yang tepat untuk klinik: dua sistem (rekam medis klinis vs POS transaksi) memang punya siklus hidup berbeda |

## 9. Sisa Prioritas

| | Item | Alasan |
|---|---|---|
| **P1** | Traceability invoice → PRJ (§6) | Query `detail()` memfilter kolom yang salah (nomor POS, bukan nomor PRJ) — bukan fitur belum ada, tapi **bug konkret** yang membuat data yang sebenarnya sudah tercatat tidak pernah tampil. Perbaikan murah: tambah `WHERE reff_number IN (SELECT posline_cabin_numb FROM pos_invoice_line WHERE posline_pos = $posId)`. |
| **P1** | Guard dobel-pakai & lintas-cabang `cabin_numb` (§5) | Tidak ada validasi sama sekali di titik paling sensitif (COGS/jurnal). Risiko kecil secara probabilitas (butuh data tersalin/duplikat) tapi dampaknya langsung ke laporan keuangan kalau terjadi. |
| **P1** | Satu tindakan = satu PRJ selamanya (§3) | Gap operasional nyata — nurse kehabisan bahan mid-treatment tidak punya jalur resmi menambah konsumsi; kemungkinan besar saat ini diakali di luar sistem (dicatat manual/tidak dicatat sama sekali), yang berarti HPP Treatment underreported secara sistematis. |
| **P2** | Deteksi PRJ "posted" tanpa bukti pendukung (§3) | Ditemukan sebagai artefak `DataReset.php`, bukan bug produksi harian — tapi kalau reset serupa pernah/akan terjadi di server produksi (bukan cuma demo), risikonya nyata. Minimal: query rekonsiliasi berkala yang membandingkan `cabin_status='posted'` vs keberadaan baris `new_pemakaian_bahan`. |
| **P2** | Reversal PRJ dua model berbeda (§4) | Bukan bug fungsional (keduanya bekerja), tapi inkonsistensi data model yang menyulitkan audit dan berisiko jadi bug nyata kalau kedua jalur suatu saat perlu berinteraksi (mis. retur atas PRJ yang sudah pernah di-reverse manual). |
| **P2** | Approval gate tidak simetris (§7) | PRJ (sisi cost) dijaga, SO/diskon (sisi revenue) tidak — untuk klinik dengan volume diskon manual tinggi, ini kemungkinan gap kontrol yang lebih besar daripada sisi PRJ. |
| **P2** | Peringatan invoice-vs-PRJ-belum-posted (§5) | Bukan soal urutan (dicabut, lihat Revisi 2) — murni soal kegagalan senyap: auto-post gagal atau approval PRJ menggantung di rekam medis, invoice tetap bisa lanjut dengan COGS 0 tanpa peringatan sama sekali di titik pembayaran. |
| **P3** | Partial fulfillment per tindakan (§3) | All-or-nothing dalam satu PRJ konsisten dengan sifat tindakan medis (jarang masuk akal "setengah tindakan") — prioritas rendah kecuali ada kasus nyata yang butuh. |

---

## 10. Catatan Verifikasi

Checklist ini disusun dari pembacaan **kode aktual** (`Pos.php`,
`PickingList.php`, migration status enum) dan **query langsung ke database
live** (`miracledb_mdn`), bukan asumsi:

- Klaim "posting PRJ memindahkan stok sungguhan" awalnya diragukan (hipotesis
  awal: mungkin cuma ganti status) — **dibuktikan salah** dengan membaca
  `doPost()` baris-per-baris: FIFO consume, `stok`, `inventory_movement_history`,
  avg-cost, GL semuanya ditulis (§3).
- Temuan pendukung hipotesis awal (0 baris `inventory_movement_history` ber-
  prefix `PRJ-%` di data live) **dikonfirmasi benar secara empiris**, tapi
  akar penyebabnya ditelusuri ke `DataReset.php` yang sengaja tidak
  mengosongkan `detail_pakai_cabin` sementara tabel-tabel pendukungnya
  dikosongkan — bukan cacat logika posting. Dikonfirmasi silang lewat
  `cabin_date_update === cabin_date_create` dan 2 baris dengan
  `cabin_dtindakan = 0` (mustahil dari alur normal) pada baris `posted` yang
  live.
- Traceability terputus (§6) diverifikasi dengan membandingkan literal nama
  kolom filter di `Pos::detail()` (`movement_no = $no`, `$no` = nomor POS)
  vs literal kolom yang ditulis `PickingList::doPost()`
  (`movement_no = $item['cabin_numb']`, nomor PRJ) — dua string yang berbeda
  jenis, dikonfirmasi lewat pembacaan kode langsung, bukan diuji di
  database.
- Grep menyeluruh `approval|override|awc_modul` di `Pos.php` untuk klaim
  "tidak ada approval gate SO" — nol hasil relevan.
- Grep `posline_cabin_numb`/`cabin_numb` di `Pos.php` untuk klaim "tidak ada
  validasi cabang/dobel-pakai" — 3 hasil total, seluruhnya baca/tulis string
  polos, tidak satupun validasi.

**Revisi 2 — koreksi arsitektur yang diverifikasi ulang.** Riset awal hanya
menyisir `new_mis2026`/`new_mis2026_backend` dan salah menyimpulkan
`Pos::productionOrderCreate()` sebagai titik pembuatan PRJ utama, sehingga
urutan "PRJ posted sebelum invoice" sempat dibingkai sebagai gap urutan
ala-AX. Setelah pengguna mengoreksi dan `mis-medicalrecord-new/app/Controllers/
CHome.php` dibaca langsung, terbukti PRJ pada jalur resmi dibuat & di-auto-post
oleh **aplikasi rekam medis eksternal** (`generateCabinForRmedis()`,
`CHome.php:3927-4026`) tepat saat tindakan diklik "Proses" — bukan oleh POS.
Item itu dicabut dari daftar gap (§3) dan direformulasi jadi soal peringatan
kegagalan auto-post/approval (§5), yang merupakan gap nyata dan berbeda.
Pelajaran untuk checklist berikutnya: konfirmasi dulu ke pemilik sistem titik
mana yang benar-benar men-trigger sebuah alur lintas-aplikasi, jangan simpulkan
dari satu sisi codebase saja.
