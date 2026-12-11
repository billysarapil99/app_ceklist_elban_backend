const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

const dua = (n) => String(n).padStart(2, '0');

exports.buat = asyncHandler(async (req, res) => {
  const { tanggal: tanggalInput, waktu_mulai, pemberi_perintah, petugas, detail } = req.body;

  // Waktu selesai diambil dari jam server; tanggal memakai input manual (YYYY-MM-DD) jika ada
  const sekarang = new Date();
  const tanggalServer = `${sekarang.getFullYear()}-${dua(sekarang.getMonth() + 1)}-${dua(sekarang.getDate())}`;
  let tanggal = tanggalServer;
  if (tanggalInput !== undefined && tanggalInput !== null && String(tanggalInput).trim() !== "") {
    const tglStr = String(tanggalInput).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tglStr)) {
      return res.status(400).json({ pesan: "Format tanggal harus YYYY-MM-DD" });
    }
    const [y, m, d] = tglStr.split("-").map(Number);
    const cekTgl = new Date(Date.UTC(y, m - 1, d));
    if (
      cekTgl.getUTCFullYear() !== y ||
      cekTgl.getUTCMonth() !== m - 1 ||
      cekTgl.getUTCDate() !== d
    ) {
      return res.status(400).json({ pesan: "Tanggal tidak valid" });
    }
    tanggal = tglStr;
  }
  const waktuSelesai = `${dua(sekarang.getHours())}:${dua(sekarang.getMinutes())}`;
  const waktuMulai = /^\d{2}:\d{2}$/.test(waktu_mulai || '') ? waktu_mulai : waktuSelesai;

  if (!(pemberi_perintah || '').trim()) {
    return res.status(400).json({ pesan: 'Pemberi perintah kerja wajib diisi' });
  }
  if (pemberi_perintah.trim().length > 100) {
    return res.status(400).json({ pesan: 'Nama pemberi perintah maksimal 100 karakter' });
  }

  const namaPetugas = Array.isArray(petugas)
    ? petugas.map((n) => String(n || '').trim()).filter(Boolean)
    : [];
  if (namaPetugas.length < 1 || namaPetugas.length > 4) {
    return res.status(400).json({ pesan: 'Petugas pelaksana harus 1 sampai 4 nama' });
  }
  if (namaPetugas.some((n) => n.length > 100)) {
    return res.status(400).json({ pesan: 'Nama petugas maksimal 100 karakter' });
  }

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
      `INSERT INTO ceklist (tanggal, waktu_mulai, waktu_selesai, pemberi_perintah, dibuat_oleh)
       VALUES (?, ?, ?, ?, ?)`,
      [tanggal, waktuMulai, waktuSelesai, pemberi_perintah.trim(), req.user.id]
    );
    const id = r.insertId;
    await conn.query(
      'INSERT INTO petugas_ceklist (ceklist_id, nama) VALUES ?',
      [namaPetugas.map((n) => [id, n])]
    );
    await conn.query(
      'INSERT INTO detail_ceklist (ceklist_id, peralatan_id, kondisi, keterangan) VALUES ?',
      [detail.map((d) => [id, d.peralatan_id, d.kondisi, (d.keterangan || '').trim() || null])]
    );
    await conn.commit();
    res.status(201).json({
      pesan: 'Ceklist tersimpan',
      id,
      tanggal,
      waktu_mulai: waktuMulai,
      waktu_selesai: waktuSelesai,
    });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: `Ceklist tanggal ${tanggal} sudah tersimpan. Satu hari hanya bisa satu ceklist.` });
    }
    throw err;
  } finally {
    conn.release();
  }
});

exports.daftar = asyncHandler(async (req, res) => {
  const { dari, sampai } = req.query;
  const syarat = [];
  const nilai = [];
  if (dari) { syarat.push('c.tanggal >= ?'); nilai.push(dari); }
  if (sampai) { syarat.push('c.tanggal <= ?'); nilai.push(sampai); }
  const where = syarat.length ? 'WHERE ' + syarat.join(' AND ') : '';

  const [rows] = await db.query(
    `SELECT c.id, c.tanggal, c.waktu_mulai, c.waktu_selesai, c.pemberi_perintah,
            CAST(SUM(d.kondisi = 'normal') AS UNSIGNED) AS jumlah_normal,
            CAST(SUM(d.kondisi = 'tidak_normal') AS UNSIGNED) AS jumlah_tidak_normal
     FROM ceklist c
     JOIN detail_ceklist d ON d.ceklist_id = c.id
     ${where}
     GROUP BY c.id
     ORDER BY c.tanggal DESC
     LIMIT 100`,
    nilai
  );
  res.json(rows);
});

exports.detail = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [[ceklist]] = await db.query(
    `SELECT c.*, u.nama AS dibuat_oleh_nama
     FROM ceklist c JOIN pengguna u ON u.id = c.dibuat_oleh
     WHERE c.id = ?`,
    [id]
  );
  if (!ceklist) return res.status(404).json({ pesan: 'Ceklist tidak ditemukan' });

  const [petugas] = await db.query(
    'SELECT id, nama FROM petugas_ceklist WHERE ceklist_id = ? ORDER BY id',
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
  res.json({ ...ceklist, petugas, detail });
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