const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { waktuWit } = require('../util/waktu');

const MAKS_BYTE = 1024 * 1024;
const MAKS_FOTO = 10;

function adalahJpeg(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length > 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  );
}

exports.daftar = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [rows] = await db.query(
    `SELECT id, peralatan_id, sumber, ukuran, dibuat_pada
     FROM foto_alat WHERE ceklist_id = ? ORDER BY peralatan_id`,
    [id]
  );
  res.json(
    rows.map((r) => ({
      id: r.id,
      peralatan_id: r.peralatan_id,
      sumber: r.sumber,
      ukuran: r.ukuran,
      dibuat_pada_teks: waktuWit(r.dibuat_pada),
    }))
  );
});

exports.simpan = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const alatId = Number(req.params.alatId);
  if (!Number.isInteger(id) || !Number.isInteger(alatId)) {
    return res.status(400).json({ pesan: 'ID tidak valid' });
  }

  const sumber = req.query.sumber === 'galeri' ? 'galeri' : 'kamera';
  const buf = req.body;
  if (!adalahJpeg(buf)) {
    return res.status(400).json({ pesan: 'Berkas harus berupa gambar JPEG' });
  }
  if (buf.length > MAKS_BYTE) {
    return res.status(413).json({ pesan: 'Ukuran foto terlalu besar (maksimal 1 MB)' });
  }

  const [[ck]] = await db.query('SELECT id, status, dibuat_oleh FROM ceklist WHERE id = ?', [id]);
  if (!ck) return res.status(404).json({ pesan: 'Ceklist tidak ditemukan' });
  if (ck.dibuat_oleh !== req.user.id) {
    return res.status(403).json({ pesan: 'Hanya pembuat ceklist yang dapat menambah foto' });
  }
  if (ck.status === 'disetujui') {
    return res.status(409).json({ pesan: 'Ceklist sudah disetujui, foto tidak bisa diubah' });
  }

  const [[ada]] = await db.query(
    'SELECT 1 AS ada FROM detail_ceklist WHERE ceklist_id = ? AND peralatan_id = ?',
    [id, alatId]
  );
  if (!ada) return res.status(404).json({ pesan: 'Peralatan tidak ada di ceklist ini' });

  // Foto alat yang sama boleh diganti; yang dihitung hanya foto alat lain
  const [[{ n }]] = await db.query(
    'SELECT COUNT(*) AS n FROM foto_alat WHERE ceklist_id = ? AND peralatan_id <> ?',
    [id, alatId]
  );
  if (n >= MAKS_FOTO) {
    return res.status(400).json({ pesan: `Maksimal ${MAKS_FOTO} foto peralatan per ceklist` });
  }

  await db.query(
    `INSERT INTO foto_alat (ceklist_id, peralatan_id, sumber, gambar, ukuran, dibuat_oleh, dibuat_pada)
     VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE
       sumber = VALUES(sumber),
       gambar = VALUES(gambar),
       ukuran = VALUES(ukuran),
       dibuat_oleh = VALUES(dibuat_oleh),
       dibuat_pada = UTC_TIMESTAMP()`,
    [id, alatId, sumber, buf, buf.length, req.user.id]
  );
  res.json({ pesan: 'Foto tersimpan' });
});

exports.lihat = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [[f]] = await db.query('SELECT gambar FROM foto_alat WHERE id = ?', [id]);
  if (!f) return res.status(404).json({ pesan: 'Foto tidak ditemukan' });

  res.set('Content-Type', 'image/jpeg');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, no-cache');
  res.send(f.gambar);
});

exports.hapus = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [[f]] = await db.query(
    `SELECT f.id, f.dibuat_oleh, c.status, c.dibuat_oleh AS pembuat
     FROM foto_alat f JOIN ceklist c ON c.id = f.ceklist_id
     WHERE f.id = ?`,
    [id]
  );
  if (!f) return res.status(404).json({ pesan: 'Foto tidak ditemukan' });

  const admin = req.user.peran === 'admin';
  if (!admin && !(req.user.peran === 'operator' && f.pembuat === req.user.id)) {
    return res.status(403).json({ pesan: 'Anda tidak berhak menghapus foto ini' });
  }
  if (!admin && f.status === 'disetujui') {
    return res.status(409).json({ pesan: 'Ceklist sudah disetujui, foto tidak bisa dihapus' });
  }

  await db.query('DELETE FROM foto_alat WHERE id = ?', [id]);
  res.json({ pesan: 'Foto dihapus' });
});