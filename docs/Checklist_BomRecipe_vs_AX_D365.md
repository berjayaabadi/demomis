# Checklist Gap — Modul **BOM Recipe** vs AX / D365 F&O

Pembanding: **Production control → Bill of materials** (master data BOM) di
Dynamics AX 2012 / D365 F&O — bukan BOM *journal*-nya. Untuk sisi transaksi
(rakit/bongkar, costing, GL), lihat dokumen terpisah
[`Checklist_BOM_vs_AX_D365.md`](./Checklist_BOM_vs_AX_D365.md).

Implementasi kita:
- Frontend: `src/pages/inventory/BomRecipePage.tsx`
- Backend: `app/Controllers/BomRecipe.php` (801 baris)
- Tabel: `produk_racikan` (master tipe Produk), `perawatan_konsumsi` (master tipe
  Perawatan), `gudang`, `satuan`, `satuan_konversi`, `kategori`, `new_audit_trail`,
  `permissions_new` + `menus_new`

Legenda: ✅ sudah ada · ⚠️ ada sebagian · ❌ belum ada

> **Revisi 1 — 8 Agustus 2026.** Dokumen baru. Sebelumnya BOM Recipe hanya
> dibahas sekilas di §4 `Checklist_BOM_vs_AX_D365.md`, dan isi bagian itu
> **sudah tidak berlaku** setelah modul ini dirombak: versioning + approval
> workflow dihapus atas permintaan, diganti tulis-langsung dengan gate
> permission RCUDS. Dokumen ini menggantikannya sebagai acuan BOM Recipe.

---

## 1. Ringkasan

| Area | Status |
|---|---|
| Master BOM: produk racikan **dan** perawatan dalam 1 layar | ✅ |
| Penomoran BOM per jenis/kategori (BOM-R/M/A/MB) | ✅ |
| Publish multi-cabang sekaligus (checklist + "Semua Cabang") | ✅ |
| Pemetaan gudang otomatis lintas cabang | ✅ |
| Konversi satuan (dropdown tervalidasi) | ✅ |
| Tolak komponen duplikat | ✅ |
| Tolak qty ≤ 0 (tidak dibuang diam-diam) | ✅ |
| Validasi master ≠ komponen (self-reference) | ✅ |
| Where-used (bahan dipakai di resep apa saja) | ✅ |
| Riwayat perubahan dengan **diff isi** (bahan/qty/cabang) | ✅ |
| Sinkronisasi flag "Racikan" di master produk | ✅ |
| Satu pintu — modul lain tidak bisa ubah resep | ✅ |
| Hapus massal transaksional | ✅ |
| Permission RCUDS per user group | ✅ |
| Komponen bertingkat dikenali (badge Racikan) | ⚠️ |
| **Versi BOM + effective date** | ❌ **(dihapus, disengaja)** |
| **Approval workflow** | ❌ **(dihapus, disengaja)** |
| **Deteksi circular BOM** | ❌ |
| **Scrap / susut (%)** | ❌ |
| BOM per site/qty-range (BOM version) | ❌ |
| Line type (Phantom/Pegged/Vendor) | ❌ |
| Formula/co-product & by-product | ❌ |
| Copy BOM antar master | ❌ |
| BOM calculation (roll-up biaya) | ❌ |
| Multi-level explosion otomatis | ❌ |

---

## 2. Struktur Master Data

- [x] ✅ **Dua tipe master dalam satu modul.** `brv_master_type` setara `Produk`
      (→ `produk_racikan`) dan `Perawatan` (→ `perawatan_konsumsi`). Di AX
      keduanya sama-sama "BOM untuk released product"; di sini perawatan adalah
      entitas terpisah, jadi penyatuannya di satu layar sudah tepat.
- [x] ✅ **Penomoran kode BOM per jenis** (`resolveKrawatPrefix()` +
      `nextBomKode()`, [BomRecipe.php:749](../../new_mis2026_backend/app/Controllers/BomRecipe.php#L749)):
      | Master | Prefix |
      |---|---|
      | Produk racikan | `BOM-R#####` |
      | Perawatan — Anti Aging | `BOM-MB#####` |
      | Perawatan — Non Medis / Aesthetic | `BOM-A#####` |
      | Perawatan — Medis / Cek Lab / Surgery / kosong | `BOM-M#####` |
      Sequence per prefix **terisolasi** — `BOM-M00522` tidak bentrok dengan
      `BOM-MB00072` (regex dipatok `^prefix[0-9]+$`).
- [ ] ❌ **BOM version (BOMVersion) — satu master, banyak BOM.** Di AX satu item
      bisa punya beberapa BOM aktif sekaligus, dibedakan **site**, **rentang
      qty** (`FromQty`), dan **periode berlaku** (`FromDate`/`ToDate`). Kita
      hanya punya satu resep per (master, cabang) — cabang kita kira-kira setara
      site AX, tapi tidak ada varian per qty-range maupun per periode.
- [ ] ❌ **Effective date / masa berlaku.** Perubahan resep berlaku **seketika**
      saat disimpan. Tidak bisa menjadwalkan "resep baru mulai 1 September".
      Sebelumnya ada (`brv_effective_date`) tapi ikut terhapus saat penyederhanaan.

## 3. Baris Komponen (BOM Lines)

- [x] ✅ **Validasi lengkap sebelum simpan** (`validateLines()`,
      [baris 658](../../new_mis2026_backend/app/Controllers/BomRecipe.php#L658)) —
      semua **ditolak dengan pesan + nomor baris**, bukan dibuang diam-diam:
      - komponen kosong → `"Baris 3: komponen belum dipilih."`
      - master = komponen (self-reference)
      - **komponen duplikat** → `"Komponen X muncul dua kali (baris 1 & 2)…"`
        (konsumsi & HPP dobel adalah bug yang mahal — ini gap yang ditutup terakhir)
      - **qty ≤ 0 / kosong / non-numerik** → dulu dibuang diam-diam padahal
        sistem bilang "berhasil disimpan"
      - satuan tidak dikenali tabel `satuan`
- [x] ✅ **Konversi satuan.** Dropdown dari `bom-journal/satuan-list` (dipakai
      bersama BOM Journal): satuan dasar + alternatif dari `satuan_konversi`,
      label `PACK (1 PACK = 10 Pieces)`. Kode satuan produk (`PCS`) di-resolve ke
      nama kanonis (`Pieces`) supaya tidak muncul dobel sebagai dua opsi berbeda.
- [x] ✅ **Gudang per baris — dropdown, bukan teks bebas.** `gudangList()`
      ([baris 287](../../new_mis2026_backend/app/Controllers/BomRecipe.php#L287))
      memfilter `gudang_cabang` + `gudang_aktif='Aktif'`. Setara *Warehouse* di
      BOM line AX.
- [ ] ❌ **Scrap / susut (%).** Tidak ada kolom scrap persentase maupun konstanta
      (AX: `BOMLine.Scrap` + `ScrapConstant`). Untuk racikan klinik, susut bahan
      harus dititipkan ke angka qty — resep jadi tidak mencerminkan takaran
      sebenarnya dan HPP ikut bias. **Gap fungsional terbesar yang tersisa.**
- [ ] ❌ **Line type.** Semua baris setara `Item`. Tidak ada Phantom (BOM yang
      di-explode transparan saat produksi), Pegged supply, atau Vendor
      (subcontract).
- [ ] ❌ **Formula / co-product / by-product.** AX membedakan BOM (diskrit) vs
      Formula (proses, punya output sampingan). Untuk racikan klinik — mis. sisa
      campuran yang masih terpakai — belum bisa dimodelkan.
- [ ] ❌ **Variable/constant consumption.** AX bisa menandai komponen yang
      konsumsinya tetap berapa pun qty produksi (mis. 1 wadah per batch).
      Semua baris kita proporsional per unit.

## 4. Multi-Cabang (≈ Site/Warehouse di AX)

- [x] ✅ **Publish ke banyak cabang dalam satu submit.** Checklist multi-cabang +
      opsi "Semua Cabang (All)" — `parseCabangList()` menerima 1 kode, JSON array,
      atau sentinel `ALL` yang fan-out ke semua cabang aktif. Mengikuti idiom yang
      sudah dipakai `TradeAgreement`/`Perawatan` di codebase ini.
- [x] ✅ **Checklist mencerminkan keadaan nyata.** `detail()` mengembalikan
      `published_cabang` — semua cabang tempat master ini sudah terpublish,
      bukan cuma cabang baris yang diklik. Cabang yang sudah terpublish diberi
      **titik hijau**.
- [x] ✅ **Uncheck = lepas dari cabang itu.** Checklist diperlakukan sebagai
      keadaan akhir; cabang yang di-uncheck akan dihapus resepnya
      (`sync_unpublish=1`, hanya mode Edit — Tambah tidak pernah menghapus).
      Dua pengaman: peringatan merah inline **sebelum** klik Simpan, plus dialog
      konfirmasi yang menyebut cabang mana saja.
- [x] ✅ **Pemetaan gudang otomatis lintas cabang.** `resolveGudangForCabang()`
      ([baris 631](../../new_mis2026_backend/app/Controllers/BomRecipe.php#L631)) —
      kode gudang di sistem ini berpola `{CABANG}{N}` dengan suffix bermakna
      konsisten (1=Gudang Besar, 2=Retail, 3=Kabin Suster, 4=Kabin Terapis),
      jadi `TH2` di cabang CL otomatis jadi `CL2`. **Fallback aman**: kalau
      padanannya tidak ada, kode asli dipertahankan — tidak menebak gudang yang
      salah. Ini melampaui AX, yang mengharuskan BOM per-site dibuat manual.
- [ ] ❌ **BOM per site dengan komposisi berbeda.** Semua cabang dapat komposisi
      **identik** (form mengirim satu set komponen). AX bisa punya resep berbeda
      per site untuk item yang sama. Untuk klinik ini biasanya justru
      diinginkan — resep harus seragam — tapi jadi batasan kalau suatu cabang
      perlu substitusi bahan.

## 5. Kontrol Perubahan & Jejak Audit

- [x] ✅ **Riwayat mencatat ISI, bukan cuma "diubah".** `snapshotResep()` +
      `diffResep()` ([baris 182-232](../../new_mis2026_backend/app/Controllers/BomRecipe.php#L182-L232))
      membandingkan komposisi sebelum vs sesudah:
      ```
      Ubah BOM Recipe LLBR008 (BOM-R00012) di TH: ~ACPR159999 qty 1 -> 5; -ACPR151 (sebelumnya 3 GR)
      Hapus BOM Recipe LLBR008 di TH — isi terakhir: ACPR159999 5 GR
      ```
      Format `+` tambah, `~` ubah (qty/satuan/gudang, nilai dari→ke), `-` hapus.
      Cabang dengan perubahan sama digabung satu baris agar log tidak membanjir.
      **Penting** karena penyimpanan memakai hapus-lalu-tulis-ulang — tanpa
      snapshot, nilai lama hilang permanen dan pertanyaan audit *"sejak kapan
      bahan X diganti Y"* tidak bisa dijawab.
- [x] ✅ **Satu pintu — modul lain tidak bisa mengubah resep.** Seluruh codebase
      diverifikasi: **semua** operasi tulis ke `produk_racikan`/`perawatan_konsumsi`
      kini hanya ada di `BomRecipe.php`. Yang ditutup:
      | Modul | Dulu | Sekarang |
      |---|---|---|
      | `BillOfMaterials::create/update/delete` | menulis resep Perawatan | HTTP 409, layar jadi read-only penuh |
      | `Perawatan::konsumsiSave()` | tulis ulang semua cabang | HTTP 409 + arahkan ke BOM Recipe |
      | `Perawatan::create/update` (`bom_rows`) | hapus semua cabang lalu tulis ulang | diabaikan (no-op + audit) |
      | `Produk::update()` (cabut centang Racikan) | **hapus resep di semua cabang diam-diam** | flag dipertahankan kalau BOM masih ada |
      | `Produk::delete()` / `Perawatan::delete()` | hapus resep ikut terhapus | ditolak kalau masih punya/dipakai resep |
- [x] ✅ **Flag "Racikan" tersinkron otomatis.** `syncMasterFlag()` — menyala saat
      BOM dibuat, lepas saat BOM terakhir dihapus. User tidak perlu (dan tidak
      bisa) mengatur flag ini manual, jadi tidak mungkin lagi ada produk bertanda
      racikan tanpa resep atau sebaliknya.
- [x] ✅ **Hapus massal transaksional.** `delete()` dibungkus
      `transStart`/`transComplete` + cek `transStatus()` — gagal di tengah
      membatalkan semuanya, bukan menyisakan separuh terhapus. Audit ditulis
      **setelah** commit sukses supaya log tidak mencatat penghapusan yang
      di-rollback.
- [x] ✅ **Permission RCUDS per user group.** `userCan('inventory/bom-recipe', …)`
      — Create/Update dibedakan (Update dipakai kalau cabang tujuan sudah punya
      baris), Delete terpisah, dan melepas cabang lewat uncheck juga butuh hak D.
      Tombol di UI ikut disembunyikan sesuai hak.
- [ ] ❌ **Approval workflow.** Sengaja dihapus atas permintaan (sebelumnya ada
      Draft → Waiting Approval → Approved dengan approver per-cabang). Perubahan
      resep kini **langsung berlaku** begitu disimpan. AX punya workflow approval
      untuk BOM version. Konsekuensi yang perlu disadari: satu orang dengan hak
      Update bisa mengubah resep produksi tanpa peninjauan kedua — mitigasinya
      hanya jejak audit (§5) yang bersifat *detektif*, bukan *preventif*.
- [ ] ❌ **Status siklus hidup BOM.** AX: `Draft → Approved → Active`. Kita hanya
      punya "ada" atau "tidak ada".

## 6. Analisis & Pelaporan

- [x] ✅ **Where-used (bahan dipakai di resep apa saja).** `whereUsed()`
      ([baris 310](../../new_mis2026_backend/app/Controllers/BomRecipe.php#L310)) +
      tombol rantai di tiap baris komponen. Menampilkan resep mana saja (Produk &
      Perawatan), qty-nya, dan di berapa cabang. Setara **"Where-used" / BOM
      line inquiry** di AX — dipakai saat bahan mau dihentikan atau harganya naik.
- [x] ✅ **Daftar + pencarian + paginasi.** Paginasi server-side (`start`/`limit`/
      `total`) dengan auto-resize baris mengikuti tinggi layar, pola sama dengan
      modul Vouchers/Customers.
- [ ] ⚠️ **Komponen bertingkat dikenali, belum di-explode.** Komponen yang dirinya
      sendiri produk racikan diberi **badge "Racikan"** di dropdown pencarian dan
      di baris komponen — user diarahkan merakitnya lebih dulu lewat BOM Journal
      terpisah. Yang belum ada: explosion **otomatis** dan tampilan **pohon BOM**
      multi-level seperti AX. Untuk skala klinik pendekatan eksplisit ini masuk
      akal dan lebih mudah diaudit.
- [ ] ❌ **Deteksi circular BOM.** Self-reference 1 level sudah ditolak, tapi
      rantai A→B→A masih lolos (grep `circular|cycle|melingkar` di `BomRecipe.php`
      = **nol hasil**). Risikonya **rendah** karena multi-level dirakit manual
      per dokumen (bukan explosion rekursif), jadi tidak bisa jadi loop tak
      terbatas saat posting — paling jauh menghasilkan urutan rakit yang tidak
      masuk akal dan tertahan guard stok. Tetap layak ditutup saat resep makin
      dalam. Catatan: fungsi `detectCircular()` (BFS) **pernah ada** di modul ini
      sebelum penyederhanaan dan ikut terhapus.
- [ ] ❌ **BOM calculation / cost roll-up.** AX bisa menghitung biaya master dari
      penjumlahan biaya komponen berjenjang (`Calculate item cost`), lengkap
      dengan cost breakdown per level. Kita belum punya — HPP baru terbentuk saat
      BOM Journal diposting, bukan bisa disimulasikan dari resep.
- [ ] ❌ **Print / export BOM.** Belum ada cetak daftar resep atau export Excel.
- [ ] ❌ **Copy BOM antar master.** Harus input ulang dari nol. AX punya
      "Copy BOM" (dari item lain atau dari versi lain).

## 7. Yang Sengaja Tidak Diikuti dari AX

Beberapa fitur AX **tidak** dianggap gap karena tidak relevan dengan skala &
domain klinik ini — dicatat supaya tidak salah dinilai di review berikutnya:

| Fitur AX | Alasan tidak diikuti |
|---|---|
| **Approval workflow BOM** | Dihapus atas permintaan eksplisit; alur disederhanakan jadi simpan-langsung dengan gate permission |
| **Versioning + effective date** | Idem — dianggap terlalu berat untuk kebutuhan; tabel `bom_recipe_version`/`bom_recipe_line` ditinggal kosong (tidak di-drop) |
| Route/operation & resource | Kita tidak melacak mesin/jam kerja — konsumsi bahan saja |
| Production order & scheduling | Rakit dilakukan lewat BOM Journal ad-hoc, bukan work order terjadwal |
| Costing sheet / indirect cost | Overhead belum dibebankan ke racikan |
| Configurable BOM (dimension-based) | Tidak ada varian produk berbasis konfigurasi |

## 8. Sisa Prioritas

| | Item | Alasan |
|---|---|---|
| **P1** | Scrap / susut (%) | Gap fungsional terbesar. Susut nyata ada di racikan klinik; menitipkannya ke qty membuat resep tidak mencerminkan takaran sebenarnya **dan** HPP bias — dua-duanya sulit ditelusuri belakangan |
| **P2** | Deteksi circular BOM | Fungsi BFS-nya pernah ada dan ikut terhapus saat penyederhanaan; mengembalikannya relatif murah. Risiko sekarang rendah tapi naik seiring resep makin bertingkat |
| **P2** | Effective date | Tanpa ini, perubahan resep tidak bisa dijadwalkan — perubahan harga/komposisi harus dilakukan tepat di hari berlakunya |
| **P3** | BOM calculation (roll-up biaya) | Berguna untuk menetapkan harga jual racikan sebelum produksi pertama |
| **P3** | Copy BOM antar master | Kemudahan input saat banyak racikan mirip |
| **P3** | Print / export BOM | Kebutuhan dokumentasi & audit eksternal |
| **P3** | Multi-level explosion otomatis + pohon BOM | Pendekatan eksplisit sudah memadai untuk skala sekarang |

---

## 9. Catatan Verifikasi

Checklist ini disusun dari pembacaan **kode aktual** (bukan dokumen sebelumnya),
diverifikasi per-klaim:

- Semua write ke tabel resep di-grep lintas `app/` — hasilnya hanya 8 titik,
  seluruhnya di `BomRecipe.php`.
- `bom_recipe_version` / `bom_recipe_line` dikonfirmasi **tidak dirujuk kode
  manapun** (sisa dari arsitektur sebelumnya; dibiarkan ada di DB, tidak di-drop).
- Klaim ❌ untuk circular & scrap diverifikasi lewat grep, bukan asumsi.
- Penomoran per kategori diuji terhadap keenam kategori (`Anti Aging`,
  `Non Medis`, `Medis`, `Cek Lab`, `Surgery`, kosong) — semua sesuai, dan
  isolasi sequence `BOM-M` vs `BOM-MB` terbukti tidak bentrok.
- Kunci jalur tulis diuji langsung: 6 percobaan (2 source × 3 aksi) ke
  `BillOfMaterials` semuanya ditolak, jumlah baris resep tidak bergeser.

**Perbedaan dengan `Checklist_BOM_vs_AX_D365.md` §4.** Bagian itu menyatakan
versi BOM + approval + adopsi otomatis sebagai ✅. Semua itu **sudah tidak
berlaku** — dihapus saat modul disederhanakan. Dokumen ini yang berlaku untuk
BOM Recipe; dokumen lama tetap sahih untuk BOM *Journal*.
