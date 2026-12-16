const bcrypt = require('bcrypt');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

exports.gantiPassword = asyncHandler(async (req, res) => {
  const lama = String(req.body.password_lama || '');
  const baru = String(req.body.password_baru || '');

  if (!lama || !baru) {
    return res.status(400).json({ pesan: 'Password lama dan baru wajib diisi' });
  }
  if (baru.length < 8) {
    return res.status(400).json({ pesan: 'Password baru minimal 8 karakter' });
  }
  if (baru === lama) {
    return res.status(400).json({ pesan: 'Password baru harus berbeda dari yang lama' });
  }

  const [[u]] = await db.query(
    'SELECT id, password_hash FROM pengguna WHERE id = ? AND aktif = 1',
    [req.user.id]
  );
  if (!u) return res.status(404).json({ pesan: 'Akun tidak ditemukan' });

  const cocok = await bcrypt.compare(lama, u.password_hash);
  if (!cocok) {
    return res.status(400).json({ pesan: 'Password lama salah' });
  }

  const hash = await bcrypt.hash(baru, 10);
  await db.query('UPDATE pengguna SET password_hash = ? WHERE id = ?', [hash, u.id]);
  res.json({ pesan: 'Password berhasil diganti' });
});