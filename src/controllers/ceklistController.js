const bcrypt = require('bcrypt');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { waktuWit } = require('../util/waktu');

const POLA_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const POLA_JAM = /^([01]\d|2[0-3]):[0-5]\d$/;
const STATUS = ['menunggu', 'disetujui'];

function tanggalValid(t) {
  if (!POLA_TANGGAL.test(t || '')) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}

exports.buat = asyncHandler(async (req, res) => {
  const { tanggal, waktu_mulai, waktu_selesai, pemberi_id, petugas_ids, detail } = req.body;

  if (!tanggalValid(tanggal)) {
    return res.status(400).json({ pesan: 'Tanggal pelaksanaan wajib diisi dengan benar' });
  }
  if (!POLA_JAM.test(waktu_mulai || '') || !POLA_JAM.test(waktu_selesai || '')) {
    return res.status(400).json({ pesan: 'Waktu mulai dan waktu selesai wajib diisi (format JJ:MM)' });
  }

  const idPemberi = Number(pemberi_id);
  if (!Number.isInteger(idPemberi)) {
    return res.status(400).json({ pesan: 'Pilih pemberi perintah kerja' });
  }
  const [[pemberi]] = await db.query(
    "SELECT id, nama FROM pengguna WHERE id = ? AND peran = 'pembimbing' AND aktif = 1",
    [idPemberi]
  );
  if (!pemberi) {
    return res.status(400).json({ pesan: 'Pemberi perintah kerja tidak valid' });
  }

  const idPetugas = Array.isArray(petugas_ids) ? petugas_ids.map(Number) : [];
  if (
    idPetugas.length < 1 ||
    idPetugas.length > 4 ||
    idPetugas.some((n) => !Number.isInteger(n)) ||
    new Set(idPetugas).size !== idPetugas.length
  ) {
    return res.status(400).json({ pesan: 'Pilih 1 sampai 4 petugas pelaksana yang berbeda' });
  }
  const [dataPetugas] = await db.query(
    'SELECT id, nama, tanda_tangan FROM petugas WHERE aktif = 1 AND id IN (?)',
    [idPetugas]
  );
  if (dataPetugas.length !== idPetugas.length) {
    return res.status(400).json({ pesan: 'Ada petugas yang tidak valid atau sudah nonaktif' });
  }
  const petugasUrut = idPetugas.map((id) => dataPetugas.find((p) => p.id === id));

  if (!Array.isArray(detail) || detail.length === 0) {
    return res.status(400).json({ pesan: 'Detail ceklist kosong' });
  }

  const sudah = new Set();
  for (const d of detail) {
    if (!['normal', 'tidak_normal'].includes(d.kondisi)) {
      return res.status(400).json({ pesan: `Kondisi peralatan ${d.peralatan_id} tidak valid` });
    }
    if (d.kondisi === 'tidak_normal' && !(d.keterangan || '').trim()) {
      return res.status(400).json({
        pesan: `Keterangan wajib diisi untuk peralatan ${d.peralatan_id} yang tidak normal`,
      });
    }
    if (sudah.has(d.peralatan_id)) {
      return res.status(400).json({ pesan: `Peralatan ${d.peralatan_id} terisi ganda` });
    }
    sudah.add(d.peralatan_id);
  }

  const [[{ total }]] = await db.query(
    'SELECT COUNT(*) AS total FROM peralatan WHERE aktif = 1'
  );
  if (sudah.size !== total) {
    return res.status(400).json({ pesan: `Semua ${total} peralatan harus diisi` });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query(
      `INSERT INTO ceklist
         (tanggal, waktu_mulai, waktu_selesai, pemberi_perintah, pemberi_id, dibuat_oleh)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tanggal, waktu_mulai, waktu_selesai, pemberi.nama, pemberi.id, req.user.id]
    );
    const id = r.insertId;
    await conn.query(
      'INSERT INTO petugas_ceklist (ceklist_id, petugas_id, nama, tanda_tangan) VALUES ?',
      [petugasUrut.map((p) => [id, p.id, p.nama, p.tanda_tangan])]
    );
    await conn.query(
      'INSERT INTO detail_ceklist (ceklist_id, peralatan_id, kondisi, keterangan) VALUES ?',
      [detail.map((d) => [id, d.peralatan_id, d.kondisi, (d.keterangan || '').trim() || null])]
    );
    await conn.commit();
    res.status(201).json({ pesan: 'Ceklist tersimpan', id });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: 'Ceklist untuk tanggal itu sudah ada' });
    }
    throw err;
  } finally {
    conn.release();
  }
});

exports.daftar = asyncHandler(async (req, res) => {
  const { dari, sampai, status, pemberi_id } = req.query;
  const syarat = [];
  const nilai = [];

  if (dari) {
    if (!POLA_TANGGAL.test(dari)) {
      return res.status(400).json({ pesan: 'Format tanggal "dari" harus YYYY-MM-DD' });
    }
    syarat.push('c.tanggal >= ?');
    nilai.push(dari);
  }
  if (sampai) {
    if (!POLA_TANGGAL.test(sampai)) {
      return res.status(400).json({ pesan: 'Format tanggal "sampai" harus YYYY-MM-DD' });
    }
    syarat.push('c.tanggal <= ?');
    nilai.push(sampai);
  }
  if (status) {
    if (!STATUS.includes(status)) {
      return res.status(400).json({ pesan: 'Status harus menunggu atau disetujui' });
    }
    syarat.push('c.status = ?');
    nilai.push(status);
  }
  if (pemberi_id) {
    const p = Number(pemberi_id);
    if (!Number.isInteger(p)) {
      return res.status(400).json({ pesan: 'pemberi_id tidak valid' });
    }
    syarat.push('c.pemberi_id = ?');
    nilai.push(p);
  }
  const where = syarat.length ? 'WHERE ' + syarat.join(' AND ') : '';

  const [rows] = await db.query(
    `SELECT c.id, c.tanggal, c.waktu_mulai, c.waktu_selesai, c.pemberi_perintah,
            c.pemberi_id, c.status, c.disetujui_pada,
            CAST(SUM(d.kondisi = 'normal') AS UNSIGNED) AS jumlah_normal,
            CAST(SUM(d.kondisi = 'tidak_normal') AS UNSIGNED) AS jumlah_tidak_normal
     FROM ceklist c
     JOIN detail_ceklist d ON d.ceklist_id = c.id
     ${where}
     GROUP BY c.id
     ORDER BY c.tanggal DESC
     LIMIT 200`,
    nilai
  );
  res.json(rows.map((r) => ({ ...r, disetujui_pada_teks: waktuWit(r.disetujui_pada) })));
});

exports.ringkasan = asyncHandler(async (req, res) => {
  const [[r]] = await db.query(
    `SELECT CAST(COALESCE(SUM(status = 'menunggu'), 0) AS UNSIGNED) AS menunggu,
            CAST(COALESCE(SUM(status = 'disetujui'), 0) AS UNSIGNED) AS disetujui
     FROM ceklist`
  );
  let menungguSaya = 0;
  if (req.user.peran === 'pembimbing') {
    const [[s]] = await db.query(
      "SELECT COUNT(*) AS n FROM ceklist WHERE status = 'menunggu' AND pemberi_id = ?",
      [req.user.id]
    );
    menungguSaya = s.n;
  }
  res.json({ ...r, menunggu_saya: menungguSaya });
});

exports.detail = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [[ceklist]] = await db.query(
    `SELECT c.id, c.tanggal, c.waktu_mulai, c.waktu_selesai, c.pemberi_perintah,
            c.pemberi_id, c.status, c.disetujui_pada, c.tanda_tangan,
            u.nama AS dibuat_oleh_nama
     FROM ceklist c JOIN pengguna u ON u.id = c.dibuat_oleh
     WHERE c.id = ?`,
    [id]
  );
  if (!ceklist) return res.status(404).json({ pesan: 'Ceklist tidak ditemukan' });

  const [petugas] = await db.query(
    'SELECT id, petugas_id, nama, tanda_tangan FROM petugas_ceklist WHERE ceklist_id = ? ORDER BY id',
    [id]
  );
  const [detail] = await db.query(
    `SELECT p.no_urut, p.nama, p.lokasi, d.peralatan_id, d.kondisi, d.keterangan
     FROM detail_ceklist d
     JOIN peralatan p ON p.id = d.peralatan_id
     WHERE d.ceklist_id = ?
     ORDER BY p.no_urut`,
    [id]
  );

  const disetujui = ceklist.status === 'disetujui';
  res.json({
    ...ceklist,
    tanda_tangan: disetujui ? ceklist.tanda_tangan : null,
    disetujui_pada_teks: waktuWit(ceklist.disetujui_pada),
    bisa_disetujui:
      req.user.peran === 'pembimbing' && ceklist.pemberi_id === req.user.id && !disetujui,
    petugas,
    detail,
  });
});

exports.setujui = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const { password } = req.body;
  if (!password) {
    return res.status(400).json({ pesan: 'Kata sandi wajib diisi untuk menyetujui' });
  }

  const [[ck]] = await db.query('SELECT id, status, pemberi_id FROM ceklist WHERE id = ?', [id]);
  if (!ck) return res.status(404).json({ pesan: 'Ceklist tidak ditemukan' });
  if (ck.pemberi_id !== req.user.id) {
    return res
      .status(403)
      .json({ pesan: 'Hanya pemberi perintah kerja yang tercantum yang dapat menyetujui ceklist ini' });
  }
  if (ck.status === 'disetujui') {
    return res.status(409).json({ pesan: 'Ceklist ini sudah disetujui' });
  }

  const [[u]] = await db.query(
    'SELECT password_hash, tanda_tangan FROM pengguna WHERE id = ? AND aktif = 1',
    [req.user.id]
  );
  if (!u || !(await bcrypt.compare(password, u.password_hash))) {
    return res.status(403).json({ pesan: 'Kata sandi salah' });
  }
  if (!u.tanda_tangan) {
    return res
      .status(400)
      .json({ pesan: 'Tanda tangan Anda belum ada. Buat di menu Tanda tangan, atau minta admin mengisinya.' });
  }

  const [r] = await db.query(
    `UPDATE ceklist
     SET status = 'disetujui', disetujui_pada = UTC_TIMESTAMP(), tanda_tangan = ?
     WHERE id = ? AND status = 'menunggu'`,
    [u.tanda_tangan, id]
  );
  if (r.affectedRows === 0) {
    return res.status(409).json({ pesan: 'Ceklist ini sudah disetujui' });
  }
  res.json({ pesan: 'Ceklist disetujui' });
});

exports.rekap = asyncHandler(async (req, res) => {
  const { bulan } = req.query;
  if (!/^\d{4}-\d{2}$/.test(bulan || '')) {
    return res.status(400).json({ pesan: 'Format bulan harus YYYY-MM' });
  }
  const awal = `${bulan}-01`;
  const [rows] = await db.query(
    `SELECT p.id, p.no_urut, p.nama, p.lokasi,
            COUNT(c.id) AS jumlah_dicek,
            CAST(COALESCE(SUM(c.id IS NOT NULL AND d.kondisi = 'tidak_normal'), 0) AS UNSIGNED)
              AS jumlah_tidak_normal
     FROM peralatan p
     LEFT JOIN detail_ceklist d ON d.peralatan_id = p.id
     LEFT JOIN ceklist c ON c.id = d.ceklist_id AND c.tanggal BETWEEN ? AND LAST_DAY(?)
     WHERE p.aktif = 1
     GROUP BY p.id
     ORDER BY p.no_urut`,
    [awal, awal]
  );
  res.json(rows);
});