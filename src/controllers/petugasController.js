const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { ttdValid } = require('../util/ttd');

const PESAN_TTD = 'Gambar tanda tangan tidak valid (harus PNG dan tidak terlalu besar)';

function idDari(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ pesan: 'ID tidak valid' });
    return null;
  }
  return id;
}

// Daftar petugas aktif untuk pilihan di form ceklist (tanpa gambar)
exports.pilihan = asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT id, nama FROM petugas WHERE aktif = 1 ORDER BY nama');
  res.json(rows);
});

// Daftar lengkap untuk halaman kelola
exports.daftar = asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT p.id, p.nama, p.aktif, (p.tanda_tangan IS NOT NULL) AS ada_ttd,
            (SELECT COUNT(*) FROM petugas_ceklist pc WHERE pc.petugas_id = p.id) AS dipakai
     FROM petugas p
     ORDER BY p.aktif DESC, p.nama`
  );
  res.json(rows.map((r) => ({ ...r, aktif: !!r.aktif, ada_ttd: !!r.ada_ttd })));
});

exports.detail = asyncHandler(async (req, res) => {
  const id = idDari(req, res);
  if (id === null) return;
  const [[p]] = await db.query(
    'SELECT id, nama, aktif, tanda_tangan FROM petugas WHERE id = ?',
    [id]
  );
  if (!p) return res.status(404).json({ pesan: 'Petugas tidak ditemukan' });
  res.json({ ...p, aktif: !!p.aktif });
});

exports.buat = asyncHandler(async (req, res) => {
  const nama = String(req.body.nama || '').trim();
  const { tanda_tangan } = req.body;
  if (!nama) return res.status(400).json({ pesan: 'Nama petugas wajib diisi' });
  if (nama.length > 100) return res.status(400).json({ pesan: 'Nama petugas maksimal 100 karakter' });
  if (tanda_tangan && !ttdValid(tanda_tangan)) {
    return res.status(400).json({ pesan: PESAN_TTD });
  }
  try {
    const [r] = await db.query('INSERT INTO petugas (nama, tanda_tangan) VALUES (?, ?)', [
      nama,
      tanda_tangan || null,
    ]);
    res.status(201).json({ pesan: 'Petugas ditambahkan', id: r.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: 'Nama petugas itu sudah ada' });
    }
    throw err;
  }
});

exports.ubah = asyncHandler(async (req, res) => {
  const id = idDari(req, res);
  if (id === null) return;
  const [[ada]] = await db.query('SELECT id FROM petugas WHERE id = ?', [id]);
  if (!ada) return res.status(404).json({ pesan: 'Petugas tidak ditemukan' });

  const { nama, aktif, tanda_tangan } = req.body;
  const set = [];
  const nilai = [];

  if (nama !== undefined) {
    const n = String(nama).trim();
    if (!n || n.length > 100) {
      return res.status(400).json({ pesan: 'Nama petugas wajib diisi (maksimal 100 karakter)' });
    }
    set.push('nama = ?');
    nilai.push(n);
  }
  if (aktif !== undefined) {
    set.push('aktif = ?');
    nilai.push(aktif ? 1 : 0);
  }
  if (tanda_tangan !== undefined) {
    if (tanda_tangan === null) {
      set.push('tanda_tangan = NULL');
    } else if (ttdValid(tanda_tangan)) {
      set.push('tanda_tangan = ?');
      nilai.push(tanda_tangan);
    } else {
      return res.status(400).json({ pesan: PESAN_TTD });
    }
  }
  if (set.length === 0) return res.status(400).json({ pesan: 'Tidak ada perubahan' });

  try {
    await db.query(`UPDATE petugas SET ${set.join(', ')} WHERE id = ?`, [...nilai, id]);
    res.json({ pesan: 'Data petugas diperbarui' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: 'Nama petugas itu sudah ada' });
    }
    throw err;
  }
});

exports.hapus = asyncHandler(async (req, res) => {
  const id = idDari(req, res);
  if (id === null) return;
  const [[ada]] = await db.query('SELECT id FROM petugas WHERE id = ?', [id]);
  if (!ada) return res.status(404).json({ pesan: 'Petugas tidak ditemukan' });
  await db.query('DELETE FROM petugas WHERE id = ?', [id]);
  res.json({ pesan: 'Petugas dihapus. Ceklist lama tetap menyimpan nama dan tanda tangannya.' });
});