const ExcelJS = require('exceljs');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { waktuWit } = require('../util/waktu');

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

function bacaRentang(req, res, maksHari) {
  const { dari, sampai } = req.query;
  if (!TANGGAL.test(dari || '') || !TANGGAL.test(sampai || '')) {
    res.status(400).json({ pesan: 'Format tanggal harus YYYY-MM-DD' });
    return null;
  }
  const hari = (new Date(sampai) - new Date(dari)) / 86400000;
  if (Number.isNaN(hari)) {
    res.status(400).json({ pesan: 'Tanggal tidak valid' });
    return null;
  }
  if (hari < 0) {
    res.status(400).json({ pesan: 'Tanggal "dari" tidak boleh setelah "sampai"' });
    return null;
  }
  if (hari > maksHari) {
    res.status(400).json({ pesan: `Rentang tanggal maksimal ${maksHari} hari` });
    return null;
  }
  return { dari, sampai };
}

function bacaStatus(req, res) {
  const { status } = req.query;
  if (!status || status === 'semua') return { nilai: null };
  if (status === 'menunggu' || status === 'disetujui') return { nilai: status };
  res.status(400).json({ pesan: 'Status harus semua, menunggu, atau disetujui' });
  return null;
}

const labelStatus = (s) => (s === 'disetujui' ? 'Disetujui' : 'Menunggu persetujuan');

/* ---------- CSV (data mentah) ---------- */

// Mencegah teks yang diawali = + - @ dibaca sebagai rumus oleh spreadsheet
function aman(nilai) {
  let s = nilai === null || nilai === undefined ? '' : String(nilai);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return s;
}

function sel(nilai, pemisah) {
  const s = aman(nilai);
  if (s.includes(pemisah) || /["\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

exports.csv = asyncHandler(async (req, res) => {
  const rentang = bacaRentang(req, res, 366);
  if (!rentang) return;
  const st = bacaStatus(req, res);
  if (!st) return;
  const { dari, sampai } = rentang;

  const pemisah = req.query.pemisah === 'titikkoma' ? ';' : ',';

  const [rows] = await db.query(
    `SELECT c.tanggal, c.waktu_mulai, c.waktu_selesai, c.pemberi_perintah,
            c.status, c.disetujui_pada,
            (SELECT GROUP_CONCAT(pc.nama ORDER BY pc.id SEPARATOR ' / ')
               FROM petugas_ceklist pc WHERE pc.ceklist_id = c.id) AS petugas,
            p.no_urut, p.nama AS peralatan, j.nama AS jenis, p.lokasi,
            d.kondisi, d.keterangan
     FROM ceklist c
     JOIN detail_ceklist d ON d.ceklist_id = c.id
     JOIN peralatan p ON p.id = d.peralatan_id
     JOIN jenis_peralatan j ON j.id = p.jenis_id
     WHERE c.tanggal BETWEEN ? AND ?${st.nilai ? ' AND c.status = ?' : ''}
     ORDER BY c.tanggal, p.no_urut`,
    st.nilai ? [dari, sampai, st.nilai] : [dari, sampai]
  );

  if (rows.length === 0) {
    return res.status(404).json({ pesan: 'Tidak ada ceklist pada rentang tanggal dan status itu' });
  }

  const judul = [
    'Tanggal', 'Waktu Mulai', 'Waktu Selesai', 'Pemberi Perintah',
    'Status', 'Waktu Persetujuan', 'Petugas Pelaksana',
    'No', 'Nama Peralatan', 'Jenis', 'Lokasi', 'Kondisi', 'Keterangan',
  ];

  const baris = rows.map((r) => [
    r.tanggal,
    r.waktu_mulai ? String(r.waktu_mulai).slice(0, 5) : '',
    r.waktu_selesai ? String(r.waktu_selesai).slice(0, 5) : '',
    r.pemberi_perintah,
    labelStatus(r.status),
    waktuWit(r.disetujui_pada) || '',
    r.petugas,
    r.no_urut,
    r.peralatan,
    r.jenis,
    r.lokasi,
    r.kondisi === 'normal' ? 'Normal' : 'Tidak Normal',
    r.keterangan,
  ]);

  const isi = [judul, ...baris]
    .map((b) => b.map((n) => sel(n, pemisah)).join(pemisah))
    .join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="ceklist_${dari}_sd_${sampai}.csv"`);
  res.send('\uFEFF' + isi);
});

/* ---------- Formulir Excel (meniru formulir kertas) ---------- */

const HURUF = 'Times New Roman';
const TIPIS = { style: 'thin' };
const KOTAK = { top: TIPIS, left: TIPIS, bottom: TIPIS, right: TIPIS };

// Ukuran perkiraan dalam piksel, untuk menempatkan gambar tanda tangan
const LEBAR_E = 110;
const LEBAR_F = 243;
const TINGGI_BARIS_PETUGAS = 42; // poin
const TINGGI_BARIS_PX = 56; // 42 poin dalam piksel

const tampilTanggal = (t) => String(t).split('-').reverse().join('/');
const tampilJam = (j) => (j ? String(j).slice(0, 5) : '--:--');

function kelompok(baris) {
  const peta = new Map();
  for (const b of baris) {
    if (!peta.has(b.ceklist_id)) peta.set(b.ceklist_id, []);
    peta.get(b.ceklist_id).push(b);
  }
  return peta;
}

function ukuranPng(buf) {
  if (buf.length < 24) return null;
  const lebar = buf.readUInt32BE(16);
  const tinggi = buf.readUInt32BE(20);
  return lebar > 0 && tinggi > 0 ? { lebar, tinggi } : null;
}

exports.formulir = asyncHandler(async (req, res) => {
  const rentang = bacaRentang(req, res, 31);
  if (!rentang) return;
  const st = bacaStatus(req, res);
  if (!st) return;
  const { dari, sampai } = rentang;

  const [daftar] = await db.query(
    `SELECT id, tanggal, waktu_mulai, waktu_selesai, pemberi_perintah,
            status, disetujui_pada, tanda_tangan
     FROM ceklist
     WHERE tanggal BETWEEN ? AND ?${st.nilai ? ' AND status = ?' : ''}
     ORDER BY tanggal`,
    st.nilai ? [dari, sampai, st.nilai] : [dari, sampai]
  );
  if (daftar.length === 0) {
    return res.status(404).json({ pesan: 'Tidak ada ceklist pada rentang tanggal dan status itu' });
  }

  const ids = daftar.map((c) => c.id);
  const [petugasRows] = await db.query(
    'SELECT ceklist_id, nama, tanda_tangan FROM petugas_ceklist WHERE ceklist_id IN (?) ORDER BY id',
    [ids]
  );
  const [detailRows] = await db.query(
    `SELECT d.ceklist_id, p.no_urut, p.nama, p.lokasi, d.kondisi, d.keterangan
     FROM detail_ceklist d
     JOIN peralatan p ON p.id = d.peralatan_id
     WHERE d.ceklist_id IN (?)
     ORDER BY d.ceklist_id, p.no_urut`,
    [ids]
  );
  const petugasPer = kelompok(petugasRows);
  const detailPer = kelompok(detailRows);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'SIPERA - Sistem Pemeriksaan Peralatan Elban';
  wb.created = new Date();

  // Gambar yang sama dipasang sekali di berkas, lalu dipakai ulang di tiap lembar
  const cacheGambar = new Map();
  function siapkanGambar(dataUrl) {
    if (!dataUrl) return null;
    if (cacheGambar.has(dataUrl)) return cacheGambar.get(dataUrl);
    const bagian = String(dataUrl).split(',')[1] || '';
    const buf = Buffer.from(bagian, 'base64');
    const ukuran = ukuranPng(buf);
    const hasil = ukuran
      ? { id: wb.addImage({ buffer: buf, extension: 'png' }), ...ukuran }
      : null;
    cacheGambar.set(dataUrl, hasil);
    return hasil;
  }
  const terpakai = new Set();
  const namaSheetUnik = (raw) => {
    const dasar = (raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw || 'Sheet').slice(0, 10)).slice(0, 31);
    if (!terpakai.has(dasar)) {
      terpakai.add(dasar);
      return dasar;
    }
    let no = 2;
    while (true) {
      const akhiran = ` (${no})`;
      const nama = `${dasar.slice(0, 31 - akhiran.length)}${akhiran}`;
      if (!terpakai.has(nama)) {
        terpakai.add(nama);
        return nama;
      }
      no += 1;
    }
  };

  for (const c of daftar) {
        const ws = wb.addWorksheet(namaSheetUnik(c.tanggal), {
      pageSetup: {
        paperSize: 9,
        orientation: 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        horizontalCentered: true,
        printTitlesRow: '6:7',
        margins: { left: 0.6, right: 0.6, top: 0.7, bottom: 0.7, header: 0.3, footer: 0.3 },
      },
    });
    ws.columns = [{ width: 6 }, { width: 40 }, { width: 30 }, { width: 12 }, { width: 15 }, { width: 34 }];

    const tulis = (alamat, nilai, opsi = {}) => {
      const s = ws.getCell(alamat);
      s.value = nilai;
      s.font = {
        name: HURUF,
        size: opsi.ukuran || 11,
        bold: !!opsi.tebal,
        italic: !!opsi.miring,
        underline: !!opsi.garisBawah,
      };
      s.alignment = {
        horizontal: opsi.rata || 'left',
        vertical: opsi.vertikal || 'middle',
        wrapText: true,
      };
      return s;
    };

    // Judul dan kepala formulir
    ws.mergeCells('A1:F1');
    tulis('A1', 'DAFTAR CHECKLIST HARIAN', { tebal: true, ukuran: 13, rata: 'center' });
    ws.mergeCells('A2:F2');
    tulis('A2', 'PERALATAN NON KEAMANAN PENERBANGAN', { tebal: true, ukuran: 13, rata: 'center' });
    ws.mergeCells('A4:C4');
    tulis('A4', `Tanggal Pelaksanaan : ${tampilTanggal(c.tanggal)}`);
    ws.mergeCells('D4:F4');
    tulis('D4', `Waktu : ${tampilJam(c.waktu_mulai)} s/d ${tampilJam(c.waktu_selesai)}`, { rata: 'right' });

    // Judul tabel (dua baris)
    ws.mergeCells('A6:A7');
    ws.mergeCells('B6:B7');
    ws.mergeCells('C6:C7');
    ws.mergeCells('D6:E6');
    ws.mergeCells('F6:F7');
    const judulTabel = { tebal: true, rata: 'center' };
    tulis('A6', 'No.', judulTabel);
    tulis('B6', 'NAMA PERALATAN', judulTabel);
    tulis('C6', 'LOKASI PERALATAN', judulTabel);
    tulis('D6', 'KONDISI PERALATAN', judulTabel);
    tulis('D7', 'NORMAL', judulTabel);
    tulis('E7', 'TIDAK NORMAL', judulTabel);
    tulis('F6', 'KETERANGAN', judulTabel);
    for (let r = 6; r <= 7; r++) {
      for (let k = 1; k <= 6; k++) {
        const s = ws.getCell(r, k);
        s.border = KOTAK;
        s.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
      }
    }

    // Isi tabel
    let baris = 8;
    for (const d of detailPer.get(c.id) || []) {
      const normal = d.kondisi === 'normal';
      const nilai = [d.no_urut, d.nama, d.lokasi, normal ? '✓' : '', normal ? '' : '✓', d.keterangan || ''];
      const rata = ['center', 'left', 'left', 'center', 'center', 'left'];
      nilai.forEach((v, i) => {
        const s = ws.getCell(baris, i + 1);
        s.value = v;
        s.font = { name: HURUF, size: 11 };
        s.alignment = { horizontal: rata[i], vertical: 'middle', wrapText: true };
        s.border = KOTAK;
        if (!normal) s.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
      });
      baris += 1;
    }

    // Blok tanda tangan
    const b = baris + 1;
    ws.mergeCells(`A${b}:C${b}`);
    tulis(`A${b}`, 'Petugas Pelaksana :');
    ws.mergeCells(`E${b}:F${b}`);
    tulis(`E${b}`, 'Pemberi Perintah Kerja :', { rata: 'center' });

    // Petugas pelaksana: nomor, nama, lalu tanda tangan di sebelah kanan nama
    const petugas = petugasPer.get(c.id) || [];
    const garis = { bottom: { style: 'dotted' } };
    for (let i = 0; i < 4; i++) {
      const r = b + 1 + i;
      const p = petugas[i];
      ws.getRow(r).height = TINGGI_BARIS_PETUGAS;
      tulis(`A${r}`, i + 1, { rata: 'center', vertikal: 'bottom' });
      tulis(`B${r}`, p ? p.nama : '', { vertikal: 'bottom' });
      ws.getCell(`B${r}`).border = garis;
      ws.getCell(`C${r}`).border = garis;

      const g = p ? siapkanGambar(p.tanda_tangan) : null;
      if (g) {
        const rasio = Math.min(170 / g.lebar, 38 / g.tinggi, 1);
        const w = Math.round(g.lebar * rasio);
        const h = Math.round(g.tinggi * rasio);
        const turun = Math.max(0, (TINGGI_BARIS_PX - h - 4) / TINGGI_BARIS_PX);
        ws.addImage(g.id, {
          tl: { col: 2.05, row: r - 1 + turun },
          ext: { width: w, height: h },
          editAs: 'oneCell',
        });
      }
    }

    // Pemberi perintah kerja
    ws.mergeCells(`E${b + 1}:F${b + 4}`);
    tulis(`E${b + 1}`, String(c.pemberi_perintah || '').toUpperCase(), {
      rata: 'center',
      vertikal: 'bottom',
      garisBawah: true,
      tebal: true,
    });

    const disetujui = c.status === 'disetujui';
    ws.mergeCells(`E${b + 5}:F${b + 5}`);
    tulis(
      `E${b + 5}`,
      disetujui
        ? `Disetujui secara digital pada ${waktuWit(c.disetujui_pada) || ''}`.trim()
        : 'Menunggu persetujuan',
      { rata: 'center', ukuran: 9, miring: true }
    );

    // Gambar tanda tangan pemberi (hanya jika sudah disetujui), tepat di atas namanya
    const gp = disetujui ? siapkanGambar(c.tanda_tangan) : null;
    if (gp) {
      const rasio = Math.min(170 / gp.lebar, 100 / gp.tinggi, 1);
      const w = Math.round(gp.lebar * rasio);
      const h = Math.round(gp.tinggi * rasio);
      const x = Math.max(0, (LEBAR_E + LEBAR_F - w) / 2);
      const kolom = x < LEBAR_E ? 4 + x / LEBAR_E : 5 + (x - LEBAR_E) / LEBAR_F;
      const y = Math.max(4, 4 * TINGGI_BARIS_PX - 34 - h);
      ws.addImage(gp.id, {
        tl: { col: kolom, row: b + y / TINGGI_BARIS_PX },
        ext: { width: w, height: h },
        editAs: 'oneCell',
      });
    }

    ws.pageSetup.printArea = `A1:F${b + 5}`;
  }

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="formulir_ceklist_${dari}_sd_${sampai}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});