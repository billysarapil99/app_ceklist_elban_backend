const bcrypt = require('bcrypt');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

exports.daftar = asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    "SELECT id, nama, username, aktif FROM pengguna WHERE peran = 'operator' ORDER BY nama"
  );
  res.json(rows);
});

exports.buat = asyncHandler(async (req, res) => {
  const nama = String(req.body.nama || '').trim();
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!nama || !username) {
    return res.status(400).json({ pesan: 'Nama dan username wajib diisi' });
  }
  if (password.length < 8) {
    return res.status(400).json({ pesan: 'Kata sandi minimal 8 karakter' });
  }
  try {
    const hash = await bcrypt.hash(password, 10);
    const [r] = await db.query(
      "INSERT INTO pengguna (nama, username, password_hash, peran) VALUES (?, ?, ?, 'operator')",
      [nama, username, hash]
    );
    res.status(201).json({ pesan: 'Operator dibuat', id: r.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: 'Username sudah dipakai' });
    }
    throw err;
  }
});

exports.ubah = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [[ada]] = await db.query(
    "SELECT id FROM pengguna WHERE id = ? AND peran = 'operator'",
    [id]
  );
  if (!ada) return res.status(404).json({ pesan: 'Operator tidak ditemukan' });

  const sets = [];
  const isi = [];
  if (req.body.nama !== undefined) {
    const nama = String(req.body.nama).trim();
    if (!nama) return res.status(400).json({ pesan: 'Nama tidak boleh kosong' });
    sets.push('nama = ?');
    isi.push(nama);
  }
  if (req.body.aktif !== undefined) {
    sets.push('aktif = ?');
    isi.push(req.body.aktif ? 1 : 0);
  }
  if (req.body.password) {
    if (String(req.body.password).length < 8) {
      return res.status(400).json({ pesan: 'Kata sandi minimal 8 karakter' });
    }
    sets.push('password_hash = ?');
    isi.push(await bcrypt.hash(String(req.body.password), 10));
  }
  if (!sets.length) {
    return res.status(400).json({ pesan: 'Tidak ada yang diubah' });
  }
  await db.query(`UPDATE pengguna SET ${sets.join(', ')} WHERE id = ?`, [...isi, id]);
  res.json({ pesan: 'Tersimpan' });
});