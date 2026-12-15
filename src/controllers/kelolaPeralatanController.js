const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

function periksa(b) {
  const nama = String(b.nama || '').trim();
  const lokasi = String(b.lokasi || '').trim();
  const jenis_id = parseInt(b.jenis_id, 10);
  let no_urut = null;
  if (b.no_urut !== '' && b.no_urut !== null && b.no_urut !== undefined) {
    no_urut = parseInt(b.no_urut, 10);
    if (!Number.isInteger(no_urut) || no_urut < 1) {
      return { galat: 'Nomor urut harus angka 1 atau lebih' };
    }
  }
  if (!nama) return { galat: 'Nama peralatan wajib diisi' };
  if (nama.length > 150) return { galat: 'Nama peralatan maksimal 150 huruf' };
  if (!lokasi) return { galat: 'Lokasi wajib diisi' };
  if (lokasi.length > 150) return { galat: 'Lokasi maksimal 150 huruf' };
  if (!Number.isInteger(jenis_id)) return { galat: 'Pilih jenis peralatan' };
  return { nama, lokasi, jenis_id, no_urut };
}

exports.jenis = asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT id, nama FROM jenis_peralatan ORDER BY nama');
  res.json(rows);
});

exports.daftar = asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT p.id, p.no_urut, p.nama, p.lokasi, p.aktif, p.jenis_id, j.nama AS jenis,
            (SELECT COUNT(*) FROM detail_ceklist d WHERE d.peralatan_id = p.id) AS dipakai
     FROM peralatan p
     JOIN jenis_peralatan j ON j.id = p.jenis_id
     ORDER BY p.no_urut`
  );
  res.json(rows);
});

exports.buat = asyncHandler(async (req, res) => {
  const d = periksa(req.body || {});
  if (d.galat) return res.status(400).json({ pesan: d.galat });

  const [[ada]] = await db.query('SELECT id FROM jenis_peralatan WHERE id = ?', [d.jenis_id]);
  if (!ada) return res.status(400).json({ pesan: 'Jenis peralatan tidak ditemukan' });

  let urut = d.no_urut;
  if (urut === null) {
    const [[m]] = await db.query('SELECT COALESCE(MAX(no_urut), 0) + 1 AS berikut FROM peralatan');
    urut = m.berikut;
  }
  try {
    const [r] = await db.query(
      'INSERT INTO peralatan (no_urut, nama, jenis_id, lokasi, aktif) VALUES (?, ?, ?, ?, 1)',
      [urut, d.nama, d.jenis_id, d.lokasi]
    );
    res.status(201).json({ pesan: `Peralatan ditambahkan di nomor ${urut}`, id: r.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: `Nomor urut ${urut} sudah dipakai peralatan lain` });
    }
    throw err;
  }
});

exports.ubah = asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const d = periksa(req.body || {});
  if (d.galat) return res.status(400).json({ pesan: d.galat });
  if (d.no_urut === null) return res.status(400).json({ pesan: 'Nomor urut wajib diisi' });

  const [[lama]] = await db.query('SELECT id FROM peralatan WHERE id = ?', [id]);
  if (!lama) return res.status(404).json({ pesan: 'Peralatan tidak ditemukan' });

  const [[ada]] = await db.query('SELECT id FROM jenis_peralatan WHERE id = ?', [d.jenis_id]);
  if (!ada) return res.status(400).json({ pesan: 'Jenis peralatan tidak ditemukan' });

  const aktif = req.body.aktif === false || req.body.aktif === 0 ? 0 : 1;
  try {
    await db.query(
      'UPDATE peralatan SET no_urut = ?, nama = ?, jenis_id = ?, lokasi = ?, aktif = ? WHERE id = ?',
      [d.no_urut, d.nama, d.jenis_id, d.lokasi, aktif, id]
    );
    res.json({ pesan: 'Data peralatan diperbarui' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: `Nomor urut ${d.no_urut} sudah dipakai peralatan lain` });
    }
    throw err;
  }
});

exports.hapus = asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const [[p]] = await db.query('SELECT id FROM peralatan WHERE id = ?', [id]);
  if (!p) return res.status(404).json({ pesan: 'Peralatan tidak ditemukan' });

  const [[pakai]] = await db.query(
    'SELECT COUNT(*) AS jumlah FROM detail_ceklist WHERE peralatan_id = ?',
    [id]
  );
  if (pakai.jumlah > 0) {
    await db.query('UPDATE peralatan SET aktif = 0 WHERE id = ?', [id]);
    return res.json({
      pesan: 'Peralatan sudah pernah dicek, jadi dinonaktifkan (data ceklist lama tetap aman)',
      nonaktif: true,
    });
  }
  await db.query('DELETE FROM peralatan WHERE id = ?', [id]);
  res.json({ pesan: 'Peralatan dihapus' });
});