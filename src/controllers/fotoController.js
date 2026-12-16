const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { waktuWit } = require('../util/waktu');

const MAKS_FOTO = 6;
const MAKS_BYTE = 1024 * 1024;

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
    'SELECT id, sumber, ukuran, dibuat_pada FROM foto_ceklist WHERE ceklist_id = ? ORDER BY id',
    [id]
  );
  res.json(
    rows.map((r) => ({
      id: r.id,
      sumber: r.sumber,
      ukuran: r.ukuran,
      dibuat_pada_teks: waktuWit(r.dibuat_pada),
    }))
  );
});

exports.tambah = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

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
    return res.status(409).json({ pesan: 'Ceklist sudah disetujui, foto tidak bisa ditambah' });
  }

  const [[{ n }]] = await db.query(
    'SELECT COUNT(*) AS n FROM foto_ceklist WHERE ceklist_id = ?',
    [id]
  );
  if (n >= MAKS_FOTO) {
    return res.status(400).json({ pesan: `Maksimal ${MAKS_FOTO} foto per ceklist` });
  }

  const [r] = await db.query(
    `INSERT INTO foto_ceklist (ceklist_id, sumber, gambar, ukuran, dibuat_oleh, dibuat_pada)
     VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
    [id, sumber, buf, buf.length, req.user.id]
  );
  res.status(201).json({ pesan: 'Foto tersimpan', id: r.insertId });
});

exports.lihat = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [[f]] = await db.query('SELECT gambar FROM foto_ceklist WHERE id = ?', [id]);
  if (!f) return res.status(404).json({ pesan: 'Foto tidak ditemukan' });

  res.set('Content-Type', 'image/jpeg');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, max-age=3600');
  res.send(f.gambar);
});

exports.hapus = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [[f]] = await db.query(
    `SELECT f.id, f.dibuat_oleh, c.status
     FROM foto_ceklist f JOIN ceklist c ON c.id = f.ceklist_id
     WHERE f.id = ?`,
    [id]
  );
  if (!f) return res.status(404).json({ pesan: 'Foto tidak ditemukan' });

  const admin = req.user.peran === 'admin';
  if (!admin && !(req.user.peran === 'operator' && f.dibuat_oleh === req.user.id)) {
    return res.status(403).json({ pesan: 'Anda tidak berhak menghapus foto ini' });
  }
  if (!admin && f.status === 'disetujui') {
    return res.status(409).json({ pesan: 'Ceklist sudah disetujui, foto tidak bisa dihapus' });
  }

  await db.query('DELETE FROM foto_ceklist WHERE id = ?', [id]);
  res.json({ pesan: 'Foto dihapus' });
});