const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

function periksa(b) {
  const nama = String(b.nama || '').trim();
  const id_alat = String(b.id_alat || '').trim();
  const lokasi = String(b.lokasi || '').trim();
  const jenis_id = parseInt(b.jenis_id, 10);
  if (!nama) return { galat: 'Nama peralatan wajib diisi' };
  if (nama.length > 120) return { galat: 'Nama peralatan maksimal 120 huruf' };
  if (!id_alat) return { galat: 'ID peralatan wajib diisi' };
  if (id_alat.length > 80) return { galat: 'ID peralatan maksimal 80 huruf' };
  if (lokasi.length > 100) return { galat: 'Lokasi maksimal 100 huruf' };
  if (!Number.isInteger(jenis_id)) return { galat: 'Pilih jenis peralatan' };
  return { nama, id_alat, lokasi, jenis_id };
}

exports.jenis = asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT id, kode, nama FROM fk_jenis ORDER BY id');
  res.json(rows);
});

exports.daftar = asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT a.id, a.nama, a.id_alat, a.lokasi, a.aktif, a.jenis_id, j.nama AS jenis,
            (SELECT COUNT(*) FROM fk_ceklist c WHERE c.alat_id = a.id) AS dipakai
     FROM fk_alat a
     JOIN fk_jenis j ON j.id = a.jenis_id
     ORDER BY a.id`
  );
  res.json(rows);
});

exports.buat = asyncHandler(async (req, res) => {
  const d = periksa(req.body || {});
  if (d.galat) return res.status(400).json({ pesan: d.galat });

  const [[ada]] = await db.query('SELECT id FROM fk_jenis WHERE id = ?', [d.jenis_id]);
  if (!ada) return res.status(400).json({ pesan: 'Jenis peralatan tidak ditemukan' });

  const [r] = await db.query(
    'INSERT INTO fk_alat (jenis_id, nama, id_alat, lokasi, aktif) VALUES (?, ?, ?, ?, 1)',
    [d.jenis_id, d.nama, d.id_alat, d.lokasi]
  );
  res.status(201).json({ pesan: 'Peralatan Faskampen ditambahkan', id: r.insertId });
});

exports.ubah = asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });
  const d = periksa(req.body || {});
  if (d.galat) return res.status(400).json({ pesan: d.galat });

  const [[lama]] = await db.query('SELECT id, jenis_id FROM fk_alat WHERE id = ?', [id]);
  if (!lama) return res.status(404).json({ pesan: 'Peralatan tidak ditemukan' });

  const [[ada]] = await db.query('SELECT id FROM fk_jenis WHERE id = ?', [d.jenis_id]);
  if (!ada) return res.status(400).json({ pesan: 'Jenis peralatan tidak ditemukan' });

  if (lama.jenis_id !== d.jenis_id) {
    const [[pakai]] = await db.query('SELECT COUNT(*) AS n FROM fk_ceklist WHERE alat_id = ?', [id]);
    if (pakai.n > 0) {
      return res.status(409).json({
        pesan: 'Jenis tidak bisa diubah karena peralatan ini sudah punya riwayat ceklist',
      });
    }
  }

  const aktif = req.body.aktif === false || req.body.aktif === 0 ? 0 : 1;
  await db.query(
    'UPDATE fk_alat SET jenis_id = ?, nama = ?, id_alat = ?, lokasi = ?, aktif = ? WHERE id = ?',
    [d.jenis_id, d.nama, d.id_alat, d.lokasi, aktif, id]
  );
  res.json({ pesan: 'Data peralatan Faskampen diperbarui' });
});

exports.hapus = asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });
  const [[a]] = await db.query('SELECT id FROM fk_alat WHERE id = ?', [id]);
  if (!a) return res.status(404).json({ pesan: 'Peralatan tidak ditemukan' });

  const [[pakai]] = await db.query('SELECT COUNT(*) AS n FROM fk_ceklist WHERE alat_id = ?', [id]);
  if (pakai.n > 0) {
    await db.query('UPDATE fk_alat SET aktif = 0 WHERE id = ?', [id]);
    return res.json({
      pesan: 'Peralatan sudah punya riwayat ceklist, jadi dinonaktifkan (riwayat tetap aman)',
      nonaktif: true,
    });
  }
  await db.query('DELETE FROM fk_alat WHERE id = ?', [id]);
  res.json({ pesan: 'Peralatan dihapus' });
});