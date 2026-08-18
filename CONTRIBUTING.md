# Alur Kerja Git — newmis

Catatan singkat untuk tim. Baca sebelum push pertama kali.

---

## Aturan utama: **pull dulu, baru push**

```bash
git pull --rebase origin master
git push origin master
```

Selalu `--rebase`, bukan `git pull` biasa. Rebase menaruh commit kamu di atas
perubahan terbaru dari tim, sehingga riwayat tetap lurus dan mudah dibaca.

Kalau ingin menjadikannya default supaya tidak perlu mengetik `--rebase` terus:

```bash
git config --global pull.rebase true
```

## Jangan pernah `--force` ke master

```bash
git push --force            # ❌ JANGAN
git push --force-with-lease # ❌ juga jangan, ke master
```

Force-push **menghapus commit orang lain** dari server. Commit yang hilang tidak
memunculkan pesan error apa pun — orang yang kehilangan pekerjaannya baru sadar
berhari-hari kemudian.

Kalau `git push` ditolak dengan pesan `rejected — non-fast-forward`, itu artinya
ada perubahan baru di server. Jawabannya **selalu** pull dulu, bukan force:

```bash
git pull --rebase origin master
git push origin master
```

### Kejadian nyata — 3 Agustus 2026

Force-push ke master menghapus 2 commit CI (`76d94d5`, `3997006`) yang sudah
berada di server. Akibatnya konfigurasi deploy diam-diam kembali menunjuk ke
folder `dummynewmis`, sehingga update tidak pernah sampai ke production.
Tidak ada error, tidak ada notifikasi. Baru ketahuan saat pengecekan manual.

## Jebakan: rebase bisa membuang commit tanpa bilang-bilang

Terjadi saat memperbaiki kejadian di atas, 3 Agustus 2026.

`git pull --rebase` secara default memakai **fork-point detection**: git membaca
reflog `origin/master` untuk menebak commit mana yang "sudah pernah masuk
upstream". Kalau commit-mu pernah berada di server lalu dihapus oleh force-push
orang lain, git menyimpulkan penghapusan itu disengaja — dan ikut membuang
commit-mu saat rebase. Tanpa error, tanpa peringatan.

Cirinya terlihat di baris `Rebasing (n/n)`. Kalau kamu punya 3 commit lokal
tapi tertulis `Rebasing (1/1)`, artinya 2 commit baru saja dibuang diam-diam.

**Selalu hitung commit sebelum dan sesudah rebase:**

```bash
git log --oneline origin/master..master   # jalankan sebelum DAN sesudah
```

Kalau ternyata ada yang hilang, jangan panik — commit lama masih tersimpan di
reflog dan bisa dipasang kembali:

```bash
git reflog                          # cari hash commit yang hilang
git cherry-pick <hash-1> <hash-2>   # urutkan dari yang paling lama
```

Untuk mematikan fork-point detection saat memang sedang memulihkan commit
pasca force-push:

```bash
git fetch origin
git rebase --no-fork-point origin/master
```

## Kalau rebase menemui konflik

Jangan panik dan jangan force-push. Selesaikan file yang konflik, lalu:

```bash
git add <file-yang-sudah-diperbaiki>
git rebase --continue
```

Ingin membatalkan dan kembali ke kondisi semula:

```bash
git rebase --abort
```

## Push ke master = deploy otomatis

`.github/workflows/` berisi GitHub Actions yang **build dan deploy setiap ada
push ke `master`**. Runner-nya self-hosted di server Laragon, dan langkah
deploy memakai `robocopy /MIR` yang akan **menghapus file di folder tujuan**
yang tidak ada di hasil build.

Konsekuensinya:

- Pastikan build lokal lulus (`npm run build`) sebelum push.
- Perhatikan `DEPLOY_BASE` dan `DEPLOY_PATH` di blok `env` workflow — keduanya
  menentukan folder tujuan. Salah nilai berarti deploy ke folder yang salah.
- Workflow yang berjalan adalah yang ada **di server**, bukan yang ada di
  folder lokalmu. Setelah mengubah workflow, ubahannya belum aktif sampai
  ter-push.

## Sebelum mulai kerja

Biasakan menarik perubahan terbaru di awal sesi, bukan hanya saat mau push:

```bash
git pull --rebase origin master
```

## Catatan: error "dubious ownership"

Kalau muncul pesan berikut saat menjalankan perintah git:

```
fatal: detected dubious ownership in repository at 'D:/Project/newmis'
```

Artinya folder repo dimiliki grup Administrators, sementara kamu menjalankan
git sebagai user biasa. Perbaiki sekali saja:

```bash
git config --global --add safe.directory D:/Project/newmis
```
