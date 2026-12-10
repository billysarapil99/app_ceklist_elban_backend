const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

exports.login = asyncHandler(async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ pesan: 'Username dan kata sandi wajib diisi' });
  }
  const [rows] = await db.query(
    'SELECT * FROM pengguna WHERE username = ? AND aktif = 1',
    [username]
  );
  const u = rows[0];
  const cocok = u && (await bcrypt.compare(password, u.password_hash));
  if (!cocok) {
    return res.status(401).json({ pesan: 'Username atau kata sandi salah' });
  }
  const token = jwt.sign(
    { id: u.id, nama: u.nama, peran: u.peran },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
  res.json({ token, pengguna: { id: u.id, nama: u.nama, peran: u.peran } });
});