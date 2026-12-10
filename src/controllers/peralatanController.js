const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

exports.daftar = asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT p.id, p.no_urut, p.nama, p.lokasi, j.nama AS jenis
     FROM peralatan p
     JOIN jenis_peralatan j ON j.id = p.jenis_id
     WHERE p.aktif = 1
     ORDER BY p.no_urut`
  );
  res.json(rows);
});