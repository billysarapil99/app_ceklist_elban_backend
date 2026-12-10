const bcrypt = require('bcrypt');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

exports.daftar = asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    'SELECT id, nama, peran FROM pengguna WHERE aktif = 1 ORDER BY nama'
  );
  res.json(rows);
});

exports.buat = asyncHandler(async (req, res) => {
  const { nama, username, password, peran } = req.body;
  if (!nama || !username || !password) {
    return res.status(400).json({ pesan: 'nama, username, password wajib diisi' });
  }
  if (password.length < 8) {
    return res.status(400).json({ pesan: 'Kata sandi minimal 8 karakter' });
  }
  if (!['admin', 'petugas', 'pembimbing'].includes(peran || 'petugas')) {
    return res.status(400).json({ pesan: 'Peran tidak valid' });
  }
  try {
    const hash = await bcrypt.hash(password, 10);
    const [r] = await db.query(
      'INSERT INTO pengguna (nama, username, password_hash, peran) VALUES (?, ?, ?, ?)',
      [nama, username, hash, peran || 'petugas']
    );
    res.status(201).json({ pesan: 'Pengguna dibuat', id: r.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: 'Username sudah dipakai' });
    }
    throw err;
  }
});