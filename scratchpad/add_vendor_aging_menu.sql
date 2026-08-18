-- Tambah item menu "Vendor Aging Report" ke sidebar, grup Accounting.
--
-- CARA PAKAI:
-- 1. Jalankan dulu query CEK di bawah untuk menemukan menu_parent & menu_sub_parent
--    yang dipakai menu Accounting lain (mis. Trial Balance / Jurnal Harian) yang
--    sudah tampil di sidebar sekarang.
-- 2. Ganti nilai <MENU_PARENT> dan <MENU_SUB_PARENT> di INSERT dengan angka hasil
--    query CEK (harus SAMA dengan baris menu Accounting lain, supaya nangkring
--    di grup yang sama).
-- 3. Sesuaikan menu_position (urutan tampil dalam grup) kalau perlu — nilai di
--    bawah cuma menaruh di akhir (MAX+1) grup itu, aman kalau tidak dipedulikan.
-- 4. Jalankan INSERT.

-- ── 1. CEK: lihat menu Accounting yang sudah ada, catat menu_parent/menu_sub_parent ──
SELECT menu_id, menu_kode, menu_parent, menu_position, menu_sub_parent, menu_title, menu_link, menu_aktif
FROM menus_new
WHERE menu_link LIKE '/accounting/%'
   OR menu_title LIKE '%Trial Balance%'
   OR menu_title LIKE '%Jurnal Harian%'
ORDER BY menu_parent, menu_sub_parent, menu_position;

-- ── 2. INSERT: ganti <MENU_PARENT> dan <MENU_SUB_PARENT> sesuai hasil query di atas ──
INSERT INTO menus_new (menu_kode, menu_parent, menu_position, menu_sub_parent, menu_title, menu_link, menu_aktif)
VALUES (
  NULL,
  <MENU_PARENT>,      -- ganti: sama dengan menu_parent baris Trial Balance
  (SELECT COALESCE(MAX(menu_position), 0) + 1 FROM menus_new m2 WHERE m2.menu_sub_parent = <MENU_SUB_PARENT>),
  <MENU_SUB_PARENT>,  -- ganti: sama dengan menu_sub_parent baris Trial Balance
  'Vendor Aging Report',
  '/accounting/vendor-aging-report',
  'Aktif'
);

-- ── 3. Beri akses permission ke role yang perlu (contoh: Administrator + Finance) ──
-- Setelah INSERT di atas jalan, catat menu_id barunya (SELECT LAST_INSERT_ID();),
-- lalu tambahkan baris permission di permissions_new (menu ini butuh perm_read
-- minimal agar muncul & bisa dibuka; laporan ini read-only jadi perm_special tidak perlu):
--
-- INSERT INTO permissions_new (perm_menu, perm_group, perm_read, perm_create, perm_update, perm_delete, perm_special)
-- VALUES (<MENU_ID_BARU>, <GROUP_ID_FINANCE>, 1, 0, 0, 0, 0);
--
-- Cek dulu group_id yang relevan (mis. Finance Accounting Tax) dari tabel usergroups
-- sebelum menjalankan ini — sesuaikan sesuai role mana saja yang boleh lihat laporan.
