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

  const [[{ total }]] = await db.query('SELECT COUNT(*) AS total FROM fk_alat WHERE aktif = 1');

  const [[bulanIni]] = await db.query(
    `SELECT COUNT(*) AS tersimpan,
            CAST(COALESCE(SUM(status = 'disetujui'), 0) AS UNSIGNED) AS disetujui,
            CAST(COALESCE(SUM(status = 'menunggu'), 0) AS UNSIGNED) AS menunggu
     FROM fk_ceklist WHERE tanggal BETWEEN ? AND ?`,
    [awal, akhir]
  );

  // Status tiap alat pada hari ini
  const [alatHariIni] = await db.query(
    `SELECT a.id AS alat_id, a.nama, a.id_alat, a.lokasi,
            c.id AS ceklist_id, c.status, c.normal
     FROM fk_alat a
     LEFT JOIN fk_ceklist c ON c.alat_id = a.id AND c.tanggal = ?
     WHERE a.aktif = 1
     ORDER BY a.id`,
    [hariIni]
  );
  const sudah = alatHariIni.filter((a) => a.ceklist_id).length;

  // Kalender: jumlah alat terceklist dan tidak normal per tanggal
  const [hari] = await db.query(
    `SELECT c.tanggal, COUNT(*) AS jumlah,
            CAST(COALESCE(SUM(c.normal = 0), 0) AS UNSIGNED) AS tidak_normal
     FROM fk_ceklist c
     WHERE c.tanggal BETWEEN ? AND ?
     GROUP BY c.tanggal`,
    [awal, akhir]
  );

  // Temuan yang masih terbuka (belum selesai), semua waktu
  const [[terbuka]] = await db.query(
    `SELECT COUNT(*) AS n
     FROM fk_ceklist c
     LEFT JOIN fk_tindak t ON t.ceklist_id = c.id
     WHERE c.normal = 0 AND COALESCE(t.status, 'belum') <> 'selesai'`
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
    sudah_hari_ini: sudah,
    belum_hari_ini: total - sudah,
    progres_persen: total ? Math.round((sudah / total) * 100) : 0,
    temuan_terbuka: terbuka.n,
    alat_hari_ini: alatHariIni.map((a) => ({
      ...a,
      normal: a.ceklist_id ? Boolean(a.normal) : null,
    })),
    kalender: hari.map((h) => ({
      tanggal: String(h.tanggal).slice(0, 10),
      jumlah: h.jumlah,
      tidak_normal: h.tidak_normal,
    })),
  });
});

// Daftar temuan = ceklist Faskampen yang kondisinya Tidak normal
exports.temuan = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const syarat = ['c.normal = 0'];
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
    `SELECT c.id AS ceklist_id, c.tanggal, c.catatan, c.petugas_nama, c.pemberi_perintah,
            a.id AS alat_id, a.nama AS alat_nama, a.id_alat, a.lokasi,
            COALESCE(t.status, 'belum') AS status_tindak,
            t.catatan AS catatan_tindak, t.selesai_pada, t.diubah_pada
     FROM fk_ceklist c
     JOIN fk_alat a ON a.id = c.alat_id
     LEFT JOIN fk_tindak t ON t.ceklist_id = c.id
     WHERE ${syarat.join(' AND ')}
     ORDER BY (COALESCE(t.status, 'belum') = 'selesai'), c.tanggal DESC, c.id DESC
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
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });
  const [rows] = await db.query(
    `SELECT id, status, catatan, oleh_nama, dibuat_pada
     FROM fk_tindak_log WHERE ceklist_id = ? ORDER BY id DESC`,
    [id]
  );
  res.json(rows.map((r) => ({ ...r, dibuat_pada_teks: waktuWit(r.dibuat_pada) })));
});

// Pembimbing mengubah status penanganan temuan
exports.ubahTemuan = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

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

  const [[ceklist]] = await db.query('SELECT id, normal FROM fk_ceklist WHERE id = ?', [id]);
  if (!ceklist) return res.status(404).json({ pesan: 'Ceklist tidak ditemukan' });
  if (ceklist.normal) {
    return res.status(400).json({ pesan: 'Ceklist ini kondisinya normal, jadi bukan temuan' });
  }

  const [[pengguna]] = await db.query('SELECT nama FROM pengguna WHERE id = ?', [req.user.id]);
  const nama = pengguna ? pengguna.nama : null;

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO fk_tindak (ceklist_id, status, catatan, selesai_pada, diubah_oleh, diubah_pada)
       VALUES (?, ?, ?, IF(? = 'selesai', UTC_TIMESTAMP(), NULL), ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE status = VALUES(status), catatan = VALUES(catatan),
         selesai_pada = VALUES(selesai_pada), diubah_oleh = VALUES(diubah_oleh),
         diubah_pada = VALUES(diubah_pada)`,
      [id, status, catatan || null, status, req.user.id]
    );
    await conn.query(
      `INSERT INTO fk_tindak_log (ceklist_id, status, catatan, oleh, oleh_nama, dibuat_pada)
       VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [id, status, catatan || null, req.user.id, nama]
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