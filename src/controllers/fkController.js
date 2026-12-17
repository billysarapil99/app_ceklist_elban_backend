const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { waktuWit } = require('../util/waktu');

const POLA_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const POLA_JAM = /^([01]\d|2[0-3]):[0-5]\d$/;
const STATUS = ['menunggu', 'disetujui'];
const HASIL = ['ya', 'tidak_dipakai'];

function tanggalValid(t) {
  if (!POLA_TANGGAL.test(t || '')) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}

// Daftar peralatan Faskampen yang aktif
exports.alat = asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT a.id, a.nama, a.id_alat, a.lokasi, a.jenis_id, j.kode AS jenis_kode, j.nama AS jenis_nama
     FROM fk_alat a JOIN fk_jenis j ON j.id = a.jenis_id
     WHERE a.aktif = 1
     ORDER BY a.id`
  );
  res.json(rows);
});

// Daftar kegiatan untuk satu peralatan (sesuai jenisnya)
exports.kegiatan = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const [[alat]] = await db.query(
    `SELECT a.id, a.nama, a.id_alat, a.lokasi, a.jenis_id, j.nama AS jenis_nama
     FROM fk_alat a JOIN fk_jenis j ON j.id = a.jenis_id
     WHERE a.id = ? AND a.aktif = 1`,
    [id]
  );
  if (!alat) return res.status(404).json({ pesan: 'Peralatan tidak ditemukan' });

  const [kegiatan] = await db.query(
    'SELECT id, no_urut, nama, judul, tingkat FROM fk_kegiatan WHERE jenis_id = ? ORDER BY no_urut',
    [alat.jenis_id]
  );
  res.json({ alat, kegiatan });
});

exports.buat = asyncHandler(async (req, res) => {
  const {
    alat_id, tanggal, waktu_mulai, waktu_selesai, petugas_id, pemberi_id, normal, catatan, detail,
  } = req.body;

  const idAlat = Number(alat_id);
  if (!Number.isInteger(idAlat)) return res.status(400).json({ pesan: 'Pilih peralatan' });
  const [[alat]] = await db.query(
    'SELECT id, jenis_id FROM fk_alat WHERE id = ? AND aktif = 1',
    [idAlat]
  );
  if (!alat) return res.status(400).json({ pesan: 'Peralatan tidak valid' });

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
  if (!pemberi) return res.status(400).json({ pesan: 'Pemberi perintah kerja tidak valid' });

  const idPetugas = Number(petugas_id);
  if (!Number.isInteger(idPetugas)) {
    return res.status(400).json({ pesan: 'Pilih petugas pelaksana' });
  }
  const [[petugas]] = await db.query(
    'SELECT id, nama, tanda_tangan FROM petugas WHERE id = ? AND aktif = 1',
    [idPetugas]
  );
  if (!petugas) return res.status(400).json({ pesan: 'Petugas tidak valid atau sudah nonaktif' });

  if (normal !== true && normal !== false) {
    return res.status(400).json({ pesan: 'Pilih kondisi peralatan: normal Ya atau Tidak' });
  }
  const teksCatatan = String(catatan || '').trim();
  if (!normal && !teksCatatan) {
    return res.status(400).json({ pesan: 'Catatan wajib diisi jika peralatan tidak normal' });
  }
  if (teksCatatan.length > 2000) {
    return res.status(400).json({ pesan: 'Catatan terlalu panjang (maksimal 2000 huruf)' });
  }

  // Kegiatan yang sah untuk jenis alat ini (baris judul tidak punya hasil)
  const [sah] = await db.query(
    'SELECT id FROM fk_kegiatan WHERE jenis_id = ? AND judul = 0',
    [alat.jenis_id]
  );
  const idSah = new Set(sah.map((k) => k.id));

  const baris = [];
  const sudah = new Set();
  for (const d of Array.isArray(detail) ? detail : []) {
    const kid = Number(d.kegiatan_id);
    if (!idSah.has(kid)) {
      return res.status(400).json({ pesan: `Kegiatan ${d.kegiatan_id} tidak sesuai dengan peralatan ini` });
    }
    if (sudah.has(kid)) {
      return res.status(400).json({ pesan: `Kegiatan ${kid} terisi ganda` });
    }
    sudah.add(kid);
    const hasil = d.hasil ? String(d.hasil) : null;
    if (hasil !== null && !HASIL.includes(hasil)) {
      return res.status(400).json({ pesan: `Hasil kegiatan ${kid} tidak valid` });
    }
    const ket = String(d.keterangan || '').trim();
    if (ket.length > 300) {
      return res.status(400).json({ pesan: `Keterangan kegiatan ${kid} terlalu panjang (maksimal 300 huruf)` });
    }
    // Kegiatan yang dikosongkan tidak disimpan
    if (hasil === null && !ket) continue;
    baris.push([kid, hasil, ket || null]);
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query(
      `INSERT INTO fk_ceklist
         (alat_id, tanggal, waktu_mulai, waktu_selesai, petugas_id, petugas_nama,
          petugas_tanda_tangan, pemberi_perintah, pemberi_id, normal, catatan, dibuat_oleh)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        idAlat, tanggal, waktu_mulai, waktu_selesai, petugas.id, petugas.nama,
        petugas.tanda_tangan, pemberi.nama, pemberi.id, normal ? 1 : 0,
        teksCatatan || null, req.user.id,
      ]
    );
    const id = r.insertId;
    if (baris.length > 0) {
      await conn.query(
        'INSERT INTO fk_detail (ceklist_id, kegiatan_id, hasil, keterangan) VALUES ?',
        [baris.map((b) => [id, ...b])]
      );
    }
    await conn.commit();
    res.status(201).json({ pesan: 'Ceklist tersimpan', id });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: 'Ceklist untuk peralatan ini pada tanggal itu sudah ada' });
    }
    throw err;
  } finally {
    conn.release();
  }
});

exports.daftar = asyncHandler(async (req, res) => {
  const { dari, sampai, status, pemberi_id, alat_id } = req.query;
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
    if (!Number.isInteger(p)) return res.status(400).json({ pesan: 'pemberi_id tidak valid' });
    syarat.push('c.pemberi_id = ?');
    nilai.push(p);
  }
  if (alat_id) {
    const a = Number(alat_id);
    if (!Number.isInteger(a)) return res.status(400).json({ pesan: 'alat_id tidak valid' });
    syarat.push('c.alat_id = ?');
    nilai.push(a);
  }
  const where = syarat.length ? 'WHERE ' + syarat.join(' AND ') : '';

  const [rows] = await db.query(
    `SELECT c.id, c.tanggal, c.waktu_mulai, c.waktu_selesai, c.pemberi_perintah, c.pemberi_id,
            c.petugas_nama, c.normal, c.status, c.disetujui_pada,
            a.nama AS alat_nama, a.id_alat, a.lokasi, j.nama AS jenis_nama
     FROM fk_ceklist c
     JOIN fk_alat a ON a.id = c.alat_id
     JOIN fk_jenis j ON j.id = a.jenis_id
     ${where}
     ORDER BY c.tanggal DESC, c.id DESC
     LIMIT 200`,
    nilai
  );
  res.json(
    rows.map((r) => ({
      ...r,
      normal: Boolean(r.normal),
      disetujui_pada_teks: waktuWit(r.disetujui_pada),
    }))
  );
});

exports.ringkasan = asyncHandler(async (req, res) => {
  const [[r]] = await db.query(
    `SELECT CAST(COALESCE(SUM(status = 'menunggu'), 0) AS UNSIGNED) AS menunggu,
            CAST(COALESCE(SUM(status = 'disetujui'), 0) AS UNSIGNED) AS disetujui
     FROM fk_ceklist`
  );
  let menungguSaya = 0;
  if (req.user.peran === 'pembimbing') {
    const [[s]] = await db.query(
      "SELECT COUNT(*) AS n FROM fk_ceklist WHERE status = 'menunggu' AND pemberi_id = ?",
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
    `SELECT c.id, c.alat_id, c.tanggal, c.waktu_mulai, c.waktu_selesai, c.petugas_id,
            c.petugas_nama, c.petugas_tanda_tangan, c.pemberi_perintah, c.pemberi_id,
            c.normal, c.catatan, c.status, c.disetujui_pada, c.tanda_tangan,
            a.nama AS alat_nama, a.id_alat, a.lokasi, a.jenis_id, j.nama AS jenis_nama,
            u.nama AS dibuat_oleh_nama
     FROM fk_ceklist c
     JOIN fk_alat a ON a.id = c.alat_id
     JOIN fk_jenis j ON j.id = a.jenis_id
     JOIN pengguna u ON u.id = c.dibuat_oleh
     WHERE c.id = ?`,
    [id]
  );
  if (!ceklist) return res.status(404).json({ pesan: 'Ceklist tidak ditemukan' });

  const [kegiatan] = await db.query(
    `SELECT k.id AS kegiatan_id, k.no_urut, k.nama, k.judul, k.tingkat, d.hasil, d.keterangan
     FROM fk_kegiatan k
     LEFT JOIN fk_detail d ON d.kegiatan_id = k.id AND d.ceklist_id = ?
     WHERE k.jenis_id = ?
     ORDER BY k.no_urut`,
    [id, ceklist.jenis_id]
  );

  let adaPin = false;
  if (req.user.peran === 'pembimbing') {
    const [[pn]] = await db.query('SELECT pin_hash FROM pengguna WHERE id = ?', [req.user.id]);
    adaPin = Boolean(pn && pn.pin_hash);
  }

  const disetujui = ceklist.status === 'disetujui';
  res.json({
    ...ceklist,
    normal: Boolean(ceklist.normal),
    tanda_tangan: disetujui ? ceklist.tanda_tangan : null,
    disetujui_pada_teks: waktuWit(ceklist.disetujui_pada),
    bisa_disetujui:
      req.user.peran === 'pembimbing' && ceklist.pemberi_id === req.user.id && !disetujui,
    ada_pin: adaPin,
    kegiatan,
  });
});