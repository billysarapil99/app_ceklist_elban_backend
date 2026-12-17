const bcrypt = require('bcrypt');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { waktuWit } = require('../util/waktu');
const { pinBantu } = require('./persetujuanController');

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

// ---------- Persetujuan dengan PIN ----------

exports.setujui = asyncHandler(async (req, res) => {
  const { terkunci, catatSalah, bersihkan, PESAN_KUNCI, POLA_PIN } = pinBantu;

  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const pin = String(req.body.pin || '');
  if (!POLA_PIN.test(pin)) {
    return res.status(400).json({ pesan: 'PIN persetujuan harus 6 angka' });
  }

  const [[ck]] = await db.query('SELECT id, status, pemberi_id FROM fk_ceklist WHERE id = ?', [id]);
  if (!ck) return res.status(404).json({ pesan: 'Ceklist tidak ditemukan' });
  if (ck.pemberi_id !== req.user.id) {
    return res
      .status(403)
      .json({ pesan: 'Hanya pemberi perintah kerja yang tercantum yang dapat menyetujui ceklist ini' });
  }
  if (ck.status === 'disetujui') {
    return res.status(409).json({ pesan: 'Ceklist ini sudah disetujui' });
  }
  if (terkunci(req.user.id)) {
    return res.status(429).json({ pesan: PESAN_KUNCI });
  }

  const [[u]] = await db.query(
    'SELECT pin_hash, tanda_tangan FROM pengguna WHERE id = ? AND aktif = 1',
    [req.user.id]
  );
  if (!u) return res.status(403).json({ pesan: 'Akun tidak aktif' });
  if (!u.pin_hash) {
    return res
      .status(400)
      .json({ pesan: 'PIN persetujuan belum dibuat. Buat di menu PIN persetujuan.' });
  }
  if (!(await bcrypt.compare(pin, u.pin_hash))) {
    catatSalah(req.user.id);
    return res.status(403).json({ pesan: 'PIN salah' });
  }
  bersihkan(req.user.id);

  if (!u.tanda_tangan) {
    return res
      .status(400)
      .json({ pesan: 'Tanda tangan Anda belum ada. Buat di menu Tanda tangan, atau minta admin mengisinya.' });
  }

  const [r] = await db.query(
    `UPDATE fk_ceklist
     SET status = 'disetujui', disetujui_pada = UTC_TIMESTAMP(), tanda_tangan = ?
     WHERE id = ? AND status = 'menunggu'`,
    [u.tanda_tangan, id]
  );
  if (r.affectedRows === 0) {
    return res.status(409).json({ pesan: 'Ceklist ini sudah disetujui' });
  }
  res.json({ pesan: 'Ceklist disetujui' });
});

// ---------- Foto ceklist Faskampen (maksimal 10 per ceklist) ----------

exports.fotoDaftar = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [rows] = await db.query(
    'SELECT id, sumber, ukuran, dibuat_pada FROM fk_foto WHERE ceklist_id = ? ORDER BY id',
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

exports.fotoTambah = asyncHandler(async (req, res) => {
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

  const [[ck]] = await db.query('SELECT id, status, dibuat_oleh FROM fk_ceklist WHERE id = ?', [id]);
  if (!ck) return res.status(404).json({ pesan: 'Ceklist tidak ditemukan' });
  if (ck.dibuat_oleh !== req.user.id) {
    return res.status(403).json({ pesan: 'Hanya pembuat ceklist yang dapat menambah foto' });
  }
  if (ck.status === 'disetujui') {
    return res.status(409).json({ pesan: 'Ceklist sudah disetujui, foto tidak bisa diubah' });
  }

  const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM fk_foto WHERE ceklist_id = ?', [id]);
  if (n >= MAKS_FOTO) {
    return res.status(400).json({ pesan: `Maksimal ${MAKS_FOTO} foto per ceklist` });
  }

  const [r] = await db.query(
    `INSERT INTO fk_foto (ceklist_id, sumber, gambar, ukuran, dibuat_oleh, dibuat_pada)
     VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
    [id, sumber, buf, buf.length, req.user.id]
  );
  res.status(201).json({ pesan: 'Foto tersimpan', id: r.insertId });
});

exports.fotoLihat = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [[f]] = await db.query('SELECT gambar FROM fk_foto WHERE id = ?', [id]);
  if (!f) return res.status(404).json({ pesan: 'Foto tidak ditemukan' });

  res.set('Content-Type', 'image/jpeg');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, no-cache');
  res.send(f.gambar);
});

exports.fotoHapus = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [[f]] = await db.query(
    `SELECT f.id, c.status, c.dibuat_oleh AS pembuat
     FROM fk_foto f JOIN fk_ceklist c ON c.id = f.ceklist_id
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

  await db.query('DELETE FROM fk_foto WHERE id = ?', [id]);
  res.json({ pesan: 'Foto dihapus' });
});