const ExcelJS = require('exceljs');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { waktuWit } = require('../util/waktu');

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const MAKS_HARI = 366;

const tampilTanggal = (t) => String(t).split('-').reverse().join('-');
const tampilJam = (j) => (j ? String(j).slice(0, 5) : '');
const labelStatus = (s) => (s === 'disetujui' ? 'Disetujui' : 'Menunggu persetujuan');
const labelHasil = (h) => (h === 'ya' ? '\u2713' : h === 'tidak_dipakai' ? '-' : '');

function gayaKepala(ws) {
  const baris = ws.getRow(1);
  baris.font = { bold: true };
  baris.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  baris.height = 28;
  baris.eachCell((sel) => {
    sel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
    sel.border = {
      top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' },
    };
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

exports.excel = asyncHandler(async (req, res) => {
  const { dari, sampai, status, alat_id } = req.query;
  if (!TANGGAL.test(dari || '') || !TANGGAL.test(sampai || '')) {
    return res.status(400).json({ pesan: 'Format tanggal harus YYYY-MM-DD' });
  }
  const hari = (new Date(sampai) - new Date(dari)) / 86400000;
  if (Number.isNaN(hari)) return res.status(400).json({ pesan: 'Tanggal tidak valid' });
  if (hari < 0) {
    return res.status(400).json({ pesan: 'Tanggal "dari" tidak boleh setelah "sampai"' });
  }
  if (hari > MAKS_HARI) {
    return res.status(400).json({ pesan: `Rentang tanggal maksimal ${MAKS_HARI} hari` });
  }

  const syarat = ['c.tanggal BETWEEN ? AND ?'];
  const nilai = [dari, sampai];
  if (status && status !== 'semua') {
    if (status !== 'menunggu' && status !== 'disetujui') {
      return res.status(400).json({ pesan: 'Status harus semua, menunggu, atau disetujui' });
    }
    syarat.push('c.status = ?');
    nilai.push(status);
  }
  if (alat_id) {
    const a = Number(alat_id);
    if (!Number.isInteger(a)) return res.status(400).json({ pesan: 'alat_id tidak valid' });
    syarat.push('c.alat_id = ?');
    nilai.push(a);
  }

  const [daftar] = await db.query(
    `SELECT c.id, c.tanggal, c.waktu_mulai, c.waktu_selesai, c.petugas_nama,
            c.pemberi_perintah, c.normal, c.catatan, c.status, c.disetujui_pada,
            a.nama AS alat_nama, a.id_alat, a.lokasi, j.nama AS jenis_nama
     FROM fk_ceklist c
     JOIN fk_alat a ON a.id = c.alat_id
     JOIN fk_jenis j ON j.id = a.jenis_id
     WHERE ${syarat.join(' AND ')}
     ORDER BY c.tanggal, a.id`,
    nilai
  );
  if (daftar.length === 0) {
    return res.status(404).json({ pesan: 'Tidak ada ceklist Faskampen pada rentang tanggal dan status itu' });
  }

  const ids = daftar.map((c) => c.id);
  const [rows] = await db.query(
    `SELECT c.id AS ceklist_id, k.no_urut, k.nama, k.judul, k.tingkat, d.hasil, d.keterangan
     FROM fk_ceklist c
     JOIN fk_alat a ON a.id = c.alat_id
     JOIN fk_kegiatan k ON k.jenis_id = a.jenis_id
     LEFT JOIN fk_detail d ON d.ceklist_id = c.id AND d.kegiatan_id = k.id
     WHERE c.id IN (?)
     ORDER BY c.id, k.no_urut`,
    [ids]
  );
  const per = new Map();
  for (const r of rows) {
    if (!per.has(r.ceklist_id)) per.set(r.ceklist_id, []);
    per.get(r.ceklist_id).push(r);
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'SIPERA - Sistem Pemeriksaan Peralatan Elban';
  wb.created = new Date();

  // ----- Lembar 1: ringkasan, satu baris per ceklist -----
  const ring = wb.addWorksheet('Ringkasan');
  ring.columns = [
    { header: 'Tanggal', key: 'tanggal', width: 12 },
    { header: 'Jenis', key: 'jenis', width: 22 },
    { header: 'Peralatan', key: 'alat', width: 26 },
    { header: 'ID Peralatan', key: 'id_alat', width: 30 },
    { header: 'Lokasi', key: 'lokasi', width: 18 },
    { header: 'Mulai', key: 'mulai', width: 8 },
    { header: 'Selesai', key: 'selesai', width: 8 },
    { header: 'Petugas pelaksana', key: 'petugas', width: 24 },
    { header: 'Pemberi perintah kerja', key: 'pemberi', width: 26 },
    { header: 'Kondisi normal', key: 'normal', width: 10 },
    { header: 'Kegiatan dicentang', key: 'ya', width: 11 },
    { header: 'Kegiatan tidak dipakai (-)', key: 'tdk', width: 13 },
    { header: 'Kegiatan kosong', key: 'kosong', width: 10 },
    { header: 'Catatan', key: 'catatan', width: 40 },
    { header: 'Status', key: 'status', width: 20 },
    { header: 'Disetujui pada', key: 'setuju', width: 18 },
  ];
  gayaKepala(ring);

  for (const c of daftar) {
    const kegiatan = (per.get(c.id) || []).filter((k) => !k.judul);
    ring.addRow({
      tanggal: tampilTanggal(c.tanggal),
      jenis: c.jenis_nama,
      alat: c.alat_nama,
      id_alat: c.id_alat,
      lokasi: c.lokasi || '',
      mulai: tampilJam(c.waktu_mulai),
      selesai: tampilJam(c.waktu_selesai),
      petugas: c.petugas_nama,
      pemberi: c.pemberi_perintah,
      normal: c.normal ? 'Ya' : 'Tidak',
      ya: kegiatan.filter((k) => k.hasil === 'ya').length,
      tdk: kegiatan.filter((k) => k.hasil === 'tidak_dipakai').length,
      kosong: kegiatan.filter((k) => !k.hasil).length,
      catatan: c.catatan || '',
      status: labelStatus(c.status),
      setuju: waktuWit(c.disetujui_pada) || '',
    });
  }
  ring.autoFilter = { from: 'A1', to: 'P1' };
  ring.eachRow((baris, n) => {
    if (n === 1) return;
    baris.alignment = { vertical: 'top', wrapText: true };
    baris.eachCell((sel) => {
      sel.border = {
        top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' },
      };
    });
    if (baris.getCell('normal').value === 'Tidak') {
      baris.getCell('normal').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
    }
  });

  // ----- Lembar 2: rincian, satu baris per kegiatan -----
  const rin = wb.addWorksheet('Rincian');
  rin.columns = [
    { header: 'Tanggal', key: 'tanggal', width: 12 },
    { header: 'Peralatan', key: 'alat', width: 26 },
    { header: 'ID Peralatan', key: 'id_alat', width: 30 },
    { header: 'Kelompok', key: 'kelompok', width: 34 },
    { header: 'Kegiatan', key: 'kegiatan', width: 50 },
    { header: 'Hasil', key: 'hasil', width: 8 },
    { header: 'Keterangan', key: 'ket', width: 40 },
  ];
  gayaKepala(rin);

  for (const c of daftar) {
    let kelompok = '';
    for (const k of per.get(c.id) || []) {
      if (k.judul) {
        if (Number(k.tingkat) === 0) kelompok = String(k.nama).replace(/\s*:\s*$/, '');
        continue;
      }
      rin.addRow({
        tanggal: tampilTanggal(c.tanggal),
        alat: c.alat_nama,
        id_alat: c.id_alat,
        kelompok,
        kegiatan: k.nama,
        hasil: labelHasil(k.hasil),
        ket: k.keterangan || '',
      });
    }
  }
  rin.autoFilter = { from: 'A1', to: 'G1' };
  rin.eachRow((baris, n) => {
    if (n === 1) return;
    baris.alignment = { vertical: 'top', wrapText: true };
    baris.getCell('hasil').alignment = { vertical: 'top', horizontal: 'center' };
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="ceklist_faskampen_${dari}_sd_${sampai}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});