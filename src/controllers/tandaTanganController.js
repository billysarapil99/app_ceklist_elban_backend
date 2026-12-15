const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

const AWAL = 'data:image/png;base64,';
const POLA = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

exports.lihat = asyncHandler(async (req, res) => {
  const [[u]] = await db.query('SELECT tanda_tangan FROM pengguna WHERE id = ?', [req.user.id]);
  res.json({ ada: !!(u && u.tanda_tangan), gambar: (u && u.tanda_tangan) || null });
});

exports.simpan = asyncHandler(async (req, res) => {
  const { gambar } = req.body;
  if (typeof gambar !== 'string' || gambar.length > 300000 || !POLA.test(gambar)) {
    return res.status(400).json({ pesan: 'Gambar tanda tangan tidak valid (harus PNG dan tidak terlalu besar)' });
  }
  const kepala = Buffer.from(gambar.slice(AWAL.length, AWAL.length + 16), 'base64');
  if (kepala.subarray(0, 4).toString('hex') !== '89504e47') {
    return res.status(400).json({ pesan: 'Berkas bukan gambar PNG yang sah' });
  }
  await db.query('UPDATE pengguna SET tanda_tangan = ? WHERE id = ?', [gambar, req.user.id]);
  res.json({ pesan: 'Tanda tangan tersimpan' });
});