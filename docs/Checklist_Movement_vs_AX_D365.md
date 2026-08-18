# Checklist Gap — Modul Movement vs AX / D365 F&O

Pembanding: **Inventory management → Journal entries → Items** (Movement journal) di
Dynamics AX 2012 / D365 F&O.

Implementasi kita:
- Frontend: `src/pages/inventory/MovementPage.tsx`
- Backend: `app/Controllers/InventoryJournal.php` (+ `InventoryJournalName.php`)
- Tabel: `inventory_transaction_header`, `inventory_transaction_line`,
  `inventory_cost_layers`, `inventory_marking`, `inventory_movement_history`,
  `stok`, `buku_besar`

Legenda: ✅ sudah ada · ⚠️ ada sebagian · ❌ belum ada

---

## 1. Ringkasan

| Area | Status |
|---|---|
| Struktur journal (header/lines, Draft→Posted) | ✅ |
| Costing FIFO + cost layer + LOT | ✅ |
| Marking (D365-style) | ✅ |
| Double-entry ke buku besar | ✅ |
| Konversi satuan ke satuan dasar | ✅ |
| Validate / Post preview | ❌ |
| Approval workflow | ❌ (kolom ada, tidak dipakai) |
| Periode akuntansi / posting date control | ❌ |
| Reverse dari UI | ❌ (API ada, tombol tidak ada) |
| Delete journal Draft | ❌ |
| Financial/Inventory dimension | ❌ |
| Batch/serial di input | ⚠️ (hanya tampil dari layer) |

---

## 2. Siklus Hidup Journal (Journal lifecycle)

- [ ] ❌ **Tombol Reverse di UI.**
      Endpoint `inventory-journal/reverse` sudah lengkap dan dites, route
      terdaftar, tapi `MovementPage.tsx` tidak pernah memanggilnya
      (`API.inventoryJournalReverse` hanya dideklarasikan di
      [api.ts:383](src/lib/api.ts#L383), nol pemakaian). Praktis journal Posted
      tidak bisa dibatalkan lewat aplikasi. **Prioritas tinggi — effort kecil.**
- [ ] ❌ **Hapus journal Draft.** AX bisa delete journal yang belum posted.
      Kita tidak punya endpoint maupun tombol; Draft yang salah menumpuk selamanya.
- [ ] ❌ **Validate (Post preview).** AX punya `Validate` untuk mengecek journal
      tanpa memposting. Guard oversell kita
      ([InventoryJournal.php:490-514](../../new_mis2026_backend/app/Controllers/InventoryJournal.php#L490))
      baru jalan saat Post, jadi error stok baru ketahuan di detik terakhir.
- [ ] ❌ **Post sebagian / lanjut saat error.** AX punya opsi "Transfer errors to
      a new journal". Kita all-or-nothing (`transStart`/`transComplete`).
- [ ] ❌ **Copy from journal / Copy lines.** AX bisa menyalin journal lama atau
      membalik (`Reverse sign`) sebagai baris baru. Kita hanya bisa input manual.
      (Catatan: Copy antar-cabang sudah ada, tapi untuk **Journal Name**, bukan journal.)
- [ ] ⚠️ **Recall / Reopen.** Tidak relevan sampai approval workflow ada.

## 3. Approval & Kontrol

- [ ] ❌ **Approval workflow.** Kolom `approval_workflow` ada di
      `inventory_journal_name` dan ikut disalin saat copy-from-branch
      ([InventoryJournalName.php:231](../../new_mis2026_backend/app/Controllers/InventoryJournalName.php#L231)),
      tapi **tidak pernah dibaca saat Post**. Siapa pun yang bisa buka form bisa
      langsung Post tanpa persetujuan. Di AX ini gerbang utama journal.
      **Prioritas tinggi.**
- [ ] ❌ **Kontrol periode akuntansi.** Tidak ada satu pun referensi
      closing/period di `InventoryJournal.php`. `InventoryClosingPeriod`
      controller sudah ada (closing, reverse, recalculate) tapi **tidak ada
      controller mana pun yang memvalidasi tanggal posting terhadap periode
      tertutup**. Artinya journal masih bisa diposting ke bulan yang sudah
      di-closing dan merusak nilai persediaan yang sudah dihitung.
      **Prioritas tinggi.**
- [ ] ❌ **Batas tanggal posting.** Tidak ada validasi tanggal mundur/maju
      (AX: date range per journal name / user).
- [ ] ⚠️ **Pemisahan hak Post vs Create.** Sudah ada `private_user_group` di
      level Journal Name ([InventoryJournal.php:182-213](../../new_mis2026_backend/app/Controllers/InventoryJournal.php#L182)),
      tapi tidak ada hak terpisah "boleh create, tidak boleh post".
- [ ] ❌ **Journal-in-use / locking.** AX mengunci journal saat dibuka user lain.
      Dua user bisa membuka Draft yang sama dan saling menimpa (update mengganti
      **seluruh** lines, [InventoryJournal.php:329](../../new_mis2026_backend/app/Controllers/InventoryJournal.php#L329)).

## 4. Dimensi & Master Data

- [ ] ❌ **Financial dimensions** (Cost center, Department, Purpose). AX punya
      dimensi di header *dan* per baris, ikut ke voucher GL. Kita hanya punya
      `cabang` sebagai satu-satunya dimensi.
- [ ] ❌ **Inventory dimensions lengkap.** Kita punya Site(=cabang) + Warehouse
      (=gudang). AX juga punya Location, Pallet, Batch, Serial, Color/Size/Style
      sebagai dimensi yang bisa dipilih saat input.
- [ ] ⚠️ **Batch number & expiry saat input.** Kolom `movement_batch_number` /
      `movement_exp_date` hanya **diwariskan dari cost layer saat OUT**
      ([InventoryJournal.php:643](../../new_mis2026_backend/app/Controllers/InventoryJournal.php#L643)).
      Baris **IN tidak bisa mengisi batch/expiry** — layer baru dibuat tanpa
      keduanya ([InventoryJournal.php:563-580](../../new_mis2026_backend/app/Controllers/InventoryJournal.php#L563)),
      jadi barang masuk lewat Movement kehilangan jejak batch. **Prioritas sedang-tinggi**
      untuk klinik (obat & consumable ber-expiry).
- [ ] ❌ **Serial number tracking.**
- [ ] ❌ **Validasi gudang.** `source_warehouse_id` disimpan apa adanya tanpa
      dicek keberadaannya, dan **boleh kosong** — baris tanpa gudang tetap bisa
      diposting dan membuat baris `stok` dengan `stok_gudang = ''`.
      Frontend juga tidak mewajibkan (`handleSave` hanya cek produk + qty,
      [MovementPage.tsx:601](src/pages/inventory/MovementPage.tsx#L601)).
      **Prioritas tinggi — data korup senyap.**
- [ ] ❌ **Item blocking / stopped items.** Tidak ada cek item non-aktif.

## 5. Costing & Akuntansi

- [x] ✅ FIFO cost layer per LOT, konsumsi marking → FIFO.
- [x] ✅ Marking D365-style (OUT↔IN) dengan validasi arah + sisa qty.
- [x] ✅ Double-entry Inventory vs Offset account per baris.
- [x] ✅ Perpetual moving-average ledger (`postAvgLedger`) + reversal-nya.
- [x] ✅ Konversi satuan input → satuan dasar (qty ×, harga ÷).
- [ ] ❌ **Offset account per baris.** AX mengizinkan offset account berbeda
      tiap baris; kita mengunci satu offset dari Journal Name untuk seluruh journal.
- [ ] ⚠️ **Reversal yang akurat untuk baris OUT.** Reverse baris OUT tidak
      mengembalikan qty ke layer asal, melainkan **membuat layer koreksi baru**
      ([InventoryJournal.php:755-769](../../new_mis2026_backend/app/Controllers/InventoryJournal.php#L755)),
      diberi komentar "best-effort". Akibatnya urutan FIFO bergeser: barang lama
      yang dikembalikan masuk sebagai layer bertanggal hari ini.
- [ ] ⚠️ **Reversal baris IN saat layer sudah terpakai.** Kode mem-void layer
      (`qty_remaining = 0`) **tanpa mengecek apakah layer sudah dikonsumsi**
      transaksi lain ([InventoryJournal.php:743-754](../../new_mis2026_backend/app/Controllers/InventoryJournal.php#L743)).
      Kalau sudah terpakai sebagian, nilai persediaan jadi timpang dan stok bisa
      negatif tanpa peringatan. **Prioritas tinggi — risiko salah saldo.**
- [ ] ❌ **Tanggal reversal = tanggal asli.** Reverse memakai `date('Y-m-d')`
      (hari ini), bukan tanggal journal asli — di AX reversal bisa diarahkan ke
      periode asal.
- [ ] ❌ **Voucher number terpisah.** Kita memakai `transaction_no` sebagai
      nomor voucher sekaligus. AX memisahkan Journal number dan Voucher number
      (satu journal bisa banyak voucher, per baris atau per tanggal).
- [ ] ❌ **Bridging/interim account.** Tidak ada.

## 6. Input & Usability

- [x] ✅ Auto-fill harga FIFO saat pilih produk.
- [x] ✅ Marking modal per baris dengan sisa qty.
- [x] ✅ Tab Lines / Transaction / Vouchers ala AX F&O.
- [x] ✅ Audit trail per journal dan per modul.
- [ ] ❌ **Import dari Excel / template.** AX punya Excel add-in & data entity.
      Untuk stock opname puluhan-ratusan baris ini terasa. **Prioritas sedang.**
- [ ] ❌ **Cetak / Export journal.** Tidak ada tombol print maupun export
      (AX: Journal report, Posted journal report).
- [ ] ❌ **Aksi massal.** Checkbox pilih-banyak sudah ada di tabel
      ([MovementPage.tsx:855-867](src/pages/inventory/MovementPage.tsx#L855))
      tapi **tidak ada aksi apa pun** yang memakai `selectedIds` — tidak ada
      Post massal / Delete massal. UI menjanjikan sesuatu yang tidak berfungsi.
- [ ] ❌ **Line number.** Kolom `line_number` ada di tipe `JournalLine` tapi
      tidak ditampilkan dan tidak bisa diatur ulang.
- [ ] ❌ **Filter tanggal.** Filter hanya status + free-text. Tidak ada rentang
      tanggal / filter Journal Name / filter produk.
- [ ] ❌ **Hitung ulang total sebelum simpan.** Total qty/value baru muncul
      setelah tersimpan (dihitung server di `writeLines`), tidak ada footer total
      live di form input.
- [ ] ❌ **Counting journal / Tag counting.** AX membedakan Movement, Counting,
      Transfer, dan BOM journal. Kita punya Movement, Transfer, BOM terpisah —
      **Counting (stock opname) belum ada** padahal ini kebutuhan rutin klinik.
      `journal_type` sudah disiapkan sebagai pembeda, jadi pondasinya ada.

---

## 3 hal yang saya sarankan dikerjakan lebih dulu

1. **Kontrol periode tertutup + tombol Reverse di UI.** Dua-duanya kecil, dan
   sekarang menganga: journal bisa masuk ke periode yang sudah di-closing, dan
   yang salah tidak bisa dibatalkan.
2. **Wajibkan gudang + validasi keberadaannya.** Baris tanpa gudang lolos post
   dan mengotori tabel `stok` secara senyap.
3. **Guard reversal saat cost layer sudah terkonsumsi.** Ini bug nilai
   persediaan, bukan sekadar fitur kurang.
