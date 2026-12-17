const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { waktuWit } = require('../util/waktu');

const POLA_BULAN = /^\d{4}-(0[1-9]|1[0-2])$/;
const STATUS = ['belum', 'dikerjakan', 'selesai'];

// Tanggal hari ini menurut WIT (Asia/Jayapura), bentuk YYYY-MM-DD
function hariIniWit() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jayapura',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

exports.ringkasan = asyncHandler(async (req, res) => {
  const hariIni = hariIniWit();
  const bulan = req.query.bulan || hariIni.slice(0, 7);
  if (!POLA_BULAN.test(bulan)) {
    return res.status(400).json({ pesan: 'Format bulan harus YYYY-MM' });
  }
  const [thn, bln] = bulan.split('-').map(Number);
  const hariTerakhir = new Date(Date.UTC(thn, bln, 0)).getUTCDate();
  const awal = `${bulan}-01`;
  const akhir = `${bulan}-${String(hariTerakhir).padStart(2, '0')}`;

  const [[{ total }]] = await db.query('SELECT COUNT(*) AS total FROM peralatan WHERE aktif = 1');

  const [[bulanIni]] = await db.query(
    `SELECT COUNT(*) AS tersimpan,
            CAST(COALESCE(SUM(status = 'disetujui'), 0) AS UNSIGNED) AS disetujui,
            CAST(COALESCE(SUM(status = 'menunggu'), 0) AS UNSIGNED) AS menunggu
     FROM ceklist WHERE tanggal BETWEEN ? AND ?`,
    [awal, akhir]
  );

  // Ceklist hari ini (satu ceklist per hari)
  const [hariIniRows] = await db.query(
    `SELECT c.id, c.status, c.waktu_mulai, c.waktu_selesai, c.pemberi_perintah,
            CAST(COALESCE(SUM(d.kondisi = 'normal'), 0) AS UNSIGNED) AS jumlah_normal,
            CAST(COALESCE(SUM(d.kondisi = 'tidak_normal'), 0) AS UNSIGNED) AS jumlah_tidak_normal
     FROM ceklist c
     LEFT JOIN detail_ceklist d ON d.ceklist_id = c.id
     WHERE c.tanggal = ?
     GROUP BY c.id`,
    [hariIni]
  );
  const hariIniRow = hariIniRows[0] || null;

  // Alat tidak normal pada ceklist hari ini
  let tidakNormalHariIni = [];
  if (hariIniRow) {
    const [rows] = await db.query(
      `SELECT p.id AS peralatan_id, p.no_urut, p.nama, p.lokasi, d.keterangan,
              COALESCE(t.status, 'belum') AS status_tindak
       FROM detail_ceklist d
       JOIN peralatan p ON p.id = d.peralatan_id
       LEFT JOIN hr_tindak t ON t.ceklist_id = d.ceklist_id AND t.peralatan_id = d.peralatan_id
       WHERE d.ceklist_id = ? AND d.kondisi = 'tidak_normal'
       ORDER BY p.no_urut`,
      [hariIniRow.id]
    );
    tidakNormalHariIni = rows;
  }

  // Kalender
  const [hari] = await db.query(
    `SELECT c.tanggal, c.status,
            CAST(COALESCE(SUM(d.kondisi = 'tidak_normal'), 0) AS UNSIGNED) AS tidak_normal
     FROM ceklist c
     LEFT JOIN detail_ceklist d ON d.ceklist_id = c.id
     WHERE c.tanggal BETWEEN ? AND ?
     GROUP BY c.id`,
    [awal, akhir]
  );

  // Temuan terbuka (semua waktu)
  const [[terbuka]] = await db.query(
    `SELECT COUNT(*) AS n
     FROM detail_ceklist d
     LEFT JOIN hr_tindak t ON t.ceklist_id = d.ceklist_id AND t.peralatan_id = d.peralatan_id
     WHERE d.kondisi = 'tidak_normal' AND COALESCE(t.status, 'belum') <> 'selesai'`
  );

  res.json({
    hari_ini: hariIni,
    bulan,
    total_alat: total,
    bulan_ini: {
      tersimpan: bulanIni.tersimpan,
      disetujui: bulanIni.disetujui,
      menunggu: bulanIni.menunggu,
    },
    ceklist_hari_ini: hariIniRow
      ? {
          id: hariIniRow.id,
          status: hariIniRow.status,
          waktu_mulai: hariIniRow.waktu_mulai,
          waktu_selesai: hariIniRow.waktu_selesai,
          pemberi_perintah: hariIniRow.pemberi_perintah,
          jumlah_normal: hariIniRow.jumlah_normal,
          jumlah_tidak_normal: hariIniRow.jumlah_tidak_normal,
        }
      : null,
    tidak_normal_hari_ini: tidakNormalHariIni,
    temuan_terbuka: terbuka.n,
    kalender: hari.map((h) => ({
      tanggal: String(h.tanggal).slice(0, 10),
      status: h.status,
      tidak_normal: h.tidak_normal,
    })),
  });
});

// Daftar temuan = alat berkondisi tidak normal pada ceklist harian
exports.temuan = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const syarat = ["d.kondisi = 'tidak_normal'"];
  const nilai = [];
  if (status === 'terbuka') {
    syarat.push("COALESCE(t.status, 'belum') <> 'selesai'");
  } else if (status) {
    if (!STATUS.includes(status)) {
      return res.status(400).json({ pesan: 'Status harus belum, dikerjakan, selesai, atau terbuka' });
    }
    syarat.push("COALESCE(t.status, 'belum') = ?");
    nilai.push(status);
  }

  const [rows] = await db.query(
    `SELECT c.id AS ceklist_id, c.tanggal, p.id AS peralatan_id, p.no_urut, p.nama AS alat_nama,
            p.lokasi, d.keterangan AS catatan,
            COALESCE(t.status, 'belum') AS status_tindak,
            t.catatan AS catatan_tindak, t.selesai_pada, t.diubah_pada
     FROM detail_ceklist d
     JOIN ceklist c ON c.id = d.ceklist_id
     JOIN peralatan p ON p.id = d.peralatan_id
     LEFT JOIN hr_tindak t ON t.ceklist_id = d.ceklist_id AND t.peralatan_id = d.peralatan_id
     WHERE ${syarat.join(' AND ')}
     ORDER BY (COALESCE(t.status, 'belum') = 'selesai'), c.tanggal DESC, p.no_urut
     LIMIT 200`,
    nilai
  );
  res.json(
    rows.map((r) => ({
      ...r,
      tanggal: String(r.tanggal).slice(0, 10),
      selesai_pada_teks: waktuWit(r.selesai_pada),
      diubah_pada_teks: waktuWit(r.diubah_pada),
    }))
  );
});

// Riwayat perubahan status satu temuan
exports.riwayatTemuan = asyncHandler(async (req, res) => {
  const ceklistId = Number(req.params.ceklistId);
  const alatId = Number(req.params.alatId);
  if (!Number.isInteger(ceklistId) || !Number.isInteger(alatId)) {
    return res.status(400).json({ pesan: 'ID tidak valid' });
  }
  const [rows] = await db.query(
    `SELECT id, status, catatan, oleh_nama, dibuat_pada
     FROM hr_tindak_log WHERE ceklist_id = ? AND peralatan_id = ? ORDER BY id DESC`,
    [ceklistId, alatId]
  );
  res.json(rows.map((r) => ({ ...r, dibuat_pada_teks: waktuWit(r.dibuat_pada) })));
});

// Pembimbing mengubah status penanganan temuan
exports.ubahTemuan = asyncHandler(async (req, res) => {
  const ceklistId = Number(req.params.ceklistId);
  const alatId = Number(req.params.alatId);
  if (!Number.isInteger(ceklistId) || !Number.isInteger(alatId)) {
    return res.status(400).json({ pesan: 'ID tidak valid' });
  }

  const status = String(req.body.status || '');
  const catatan = String(req.body.catatan || '').trim();
  if (!STATUS.includes(status)) {
    return res.status(400).json({ pesan: 'Status harus belum, dikerjakan, atau selesai' });
  }
  if (catatan.length > 1000) {
    return res.status(400).json({ pesan: 'Catatan terlalu panjang (maksimal 1000 huruf)' });
  }
  if (status === 'selesai' && !catatan) {
    return res.status(400).json({ pesan: 'Catatan penanganan wajib diisi saat status Selesai' });
  }

  const [[detail]] = await db.query(
    'SELECT kondisi FROM detail_ceklist WHERE ceklist_id = ? AND peralatan_id = ?',
    [ceklistId, alatId]
  );
  if (!detail) return res.status(404).json({ pesan: 'Data tidak ditemukan' });
  if (detail.kondisi !== 'tidak_normal') {
    return res.status(400).json({ pesan: 'Alat ini kondisinya normal, jadi bukan temuan' });
  }

  const [[pengguna]] = await db.query('SELECT nama FROM pengguna WHERE id = ?', [req.user.id]);
  const nama = pengguna ? pengguna.nama : null;

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO hr_tindak (ceklist_id, peralatan_id, status, catatan, selesai_pada, diubah_oleh, diubah_pada)
       VALUES (?, ?, ?, ?, IF(? = 'selesai', UTC_TIMESTAMP(), NULL), ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE status = VALUES(status), catatan = VALUES(catatan),
         selesai_pada = VALUES(selesai_pada), diubah_oleh = VALUES(diubah_oleh),
         diubah_pada = VALUES(diubah_pada)`,
      [ceklistId, alatId, status, catatan || null, status, req.user.id]
    );
    await conn.query(
      `INSERT INTO hr_tindak_log (ceklist_id, peralatan_id, status, catatan, oleh, oleh_nama, dibuat_pada)
       VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [ceklistId, alatId, status, catatan || null, req.user.id, nama]
    );
    await conn.commit();
    res.json({ pesan: 'Status penanganan tersimpan' });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
});