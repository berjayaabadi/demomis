# CLAUDE.md

Panduan untuk AI assistant yang bekerja di repo ini.

## Alur git — WAJIB dibaca

**Baca [CONTRIBUTING.md](./CONTRIBUTING.md) sebelum menjalankan operasi git apa pun
di repo ini.** File itu berisi aturan alur kerja tim beserta alasannya.

Ringkasan aturan yang paling sering dilanggar:

1. **Selalu pull sebelum push.** Gunakan `git pull --rebase origin master`,
   bukan `git pull` biasa.
2. **Jangan pernah force-push ke `master`** — termasuk `--force-with-lease`.
   Pernah terjadi 3 Agustus 2026: force-push menghapus 2 commit CI dari server
   secara diam-diam dan membuat deploy mengarah ke folder yang salah.
3. Kalau push ditolak `non-fast-forward`, jawabannya pull dulu — bukan force.
4. **Push ke `master` memicu deploy production otomatis.** Jangan push kalau
   belum yakin build-nya lulus.
5. **Hitung commit sebelum dan sesudah rebase** dengan
   `git log --oneline origin/master..master`. Fork-point detection bawaan
   `git pull --rebase` bisa membuang commit tanpa error kalau riwayat remote
   pernah di-force-push. Perhatikan angka `Rebasing (n/n)` — kalau lebih kecil
   dari jumlah commit lokal, ada yang dibuang diam-diam. Detail dan cara
   memulihkannya ada di CONTRIBUTING.md.

Kalau user meminta sesuatu yang melanggar aturan di atas, sampaikan risikonya
lebih dulu dan minta konfirmasi eksplisit sebelum menjalankan.

## Perintah

```bash
npm run build    # tsc -b && vite build — jalankan sebelum push ke master
npm run lint     # eslint .
npm run dev      # vite + backend CodeIgniter (../new_mis2026_backend) sekaligus
```

## Stack

React 19 + TypeScript + Vite, React Router v6, Tailwind, Recharts, lucide-react.
Backend terpisah: CodeIgniter/PHP di `../new_mis2026_backend`.

## Deploy

`.github/workflows/` — GitHub Actions di self-hosted runner (server Laragon).
Terpicu tiap push ke `master`. Target ditentukan `DEPLOY_BASE` dan `DEPLOY_PATH`
di blok `env` workflow. Langkah deploy memakai `robocopy /MIR`, yang **menghapus**
file di folder tujuan yang tidak ada di hasil build — jadi pastikan `DEPLOY_PATH`
benar sebelum mengubahnya.

## Catatan lingkungan

Repo dimiliki grup Administrators, sehingga perintah git bisa gagal dengan
`fatal: detected dubious ownership`. Perbaikan sekali jalan:

```bash
git config --global --add safe.directory D:/Project/newmis
```
