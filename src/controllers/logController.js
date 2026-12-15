const db = require('../config/db');
const { waktuWit } = require('../util/waktu');

const TGL = /^\d{4}-\d{2}-\d{2}$/;

exports.daftar = async (req, res) => {
  try {
    const batas = 50;
    const halaman = Math.max(1, parseInt(req.query.halaman, 10) || 1);
    const offset = (halaman - 1) * batas;

    const where = [];
    const p = [];

    if (req.query.aksi) {
      where.push('aksi = ?');
      p.push(String(req.query.aksi));
    }
    if (req.query.pengguna) {
      where.push('nama_pengguna LIKE ?');
      p.push('%' + String(req.query.pengguna) + '%');
    }
    // Tanggal dari layar adalah WIT (UTC+9), data di database UTC
    if (TGL.test(req.query.dari || '')) {
      where.push('DATE_ADD(waktu, INTERVAL 9 HOUR) >= ?');
      p.push(req.query.dari + ' 00:00:00');
    }
    if (TGL.test(req.query.sampai || '')) {
      where.push('DATE_ADD(waktu, INTERVAL 9 HOUR) < DATE_ADD(?, INTERVAL 1 DAY)');
      p.push(req.query.sampai + ' 00:00:00');
    }

    const sql = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const [[hitung]] = await db.query(
      `SELECT COUNT(*) AS total FROM log_aktivitas ${sql}`, p
    );
    const [baris] = await db.query(
      `SELECT id, waktu, nama_pengguna, peran, aksi, keterangan, ip
       FROM log_aktivitas ${sql}
       ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...p, batas, offset]
    );

    res.json({
      total: hitung.total,
      halaman,
      batas,
      data: baris.map((b) => ({ ...b, waktu: waktuWit(b.waktu) })),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ pesan: 'Gagal membaca log aktivitas' });
  }
};