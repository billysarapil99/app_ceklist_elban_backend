const PDFDocument = require('pdfkit');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { waktuWit } = require('../util/waktu');

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const MAKS_HARI = 31;

// Tata letak A4 (satuan poin)
const KIRI = 40;
const LEBAR = 515;
const KOLOM = { no: 30, kegiatan: 270, hasil: 55, ket: 160 };
const X = {};
let posisi = KIRI;
for (const k of Object.keys(KOLOM)) {
  X[k] = posisi;
  posisi += KOLOM[k];
}
const BATAS_BAWAH = 60;
const TINGGI_TTD = 150;

const tampilTanggal = (t) => String(t).split('-').reverse().join('-');
const tampilJam = (j) => (j ? String(j).slice(0, 5) : '..:..');

function kotak(doc, x, y, w, h, isi) {
  if (isi) doc.save().rect(x, y, w, h).fill(isi).restore();
  doc.lineWidth(0.5).strokeColor('#000000').rect(x, y, w, h).stroke();
}

function teksTengah(doc, teks, x, y, w, h) {
  const tinggiTeks = doc.currentLineHeight();
  doc.text(teks, x, y + (h - tinggiTeks) / 2, { width: w, align: 'center', lineBreak: false });
}

function centang(doc, cx, cy) {
  doc
    .save()
    .lineWidth(1.4)
    .strokeColor('#000000')
    .moveTo(cx - 4, cy)
    .lineTo(cx - 1, cy + 3.5)
    .lineTo(cx + 5, cy - 4)
    .stroke()
    .restore();
}

function judulPeralatan(c) {
  const nama = String(c.alat_nama).toUpperCase();
  return c.jenis_kode === 'XRAY' ? `MESIN ${nama}` : nama;
}

function kepalaFormulir(doc, c) {
  doc.fillColor('#000000').font('Times-Bold').fontSize(13);
  doc.text('DAFTAR RINCIAN PERINTAH KERJA', KIRI, 40, { width: LEBAR, align: 'center' });
  doc.fontSize(12);
  doc.text('KEGIATAN PEMELIHARAAN PENCEGAHAN HARIAN', KIRI, 57, { width: LEBAR, align: 'center' });
  doc.fontSize(11);
  doc.text(`PERALATAN : ${judulPeralatan(c)}`, KIRI, 76, { width: LEBAR, align: 'center' });

  // Kotak keterangan alat (3 baris, 2 kolom)
  const y0 = 100;
  const t = 18;
  const separuh = LEBAR / 2;
  const baris = [
    [`ID Peralatan : ${c.id_alat}`, `Lokasi Penempatan : ${c.lokasi || ''}`],
    [`Waktu mulai kerja : ${tampilJam(c.waktu_mulai)}`, `Waktu selesai kegiatan : ${tampilJam(c.waktu_selesai)}`],
  ];
  doc.font('Times-Roman').fontSize(10);
  baris.forEach((b, i) => {
    kotak(doc, KIRI, y0 + i * t, separuh, t);
    kotak(doc, KIRI + separuh, y0 + i * t, separuh, t);
    doc.fillColor('#000000');
    doc.text(b[0], KIRI + 5, y0 + i * t + 5, { width: separuh - 10, lineBreak: false });
    doc.text(b[1], KIRI + separuh + 5, y0 + i * t + 5, { width: separuh - 10, lineBreak: false });
  });
  kotak(doc, KIRI, y0 + 2 * t, LEBAR, t);
  doc.text(`Tanggal Pelaksanaan : ${tampilTanggal(c.tanggal)}`, KIRI + 5, y0 + 2 * t + 5, {
    width: LEBAR - 10,
    lineBreak: false,
  });
  return y0 + 3 * t + 6;
}

function kepalaTabel(doc, y) {
  const t = 20;
  const abu = '#EDEDED';
  kotak(doc, X.no, y, KOLOM.no, t, abu);
  kotak(doc, X.kegiatan, y, KOLOM.kegiatan, t, abu);
  kotak(doc, X.hasil, y, KOLOM.hasil, t, abu);
  kotak(doc, X.ket, y, KOLOM.ket, t, abu);
  doc.fillColor('#000000').font('Times-Bold').fontSize(9);
  teksTengah(doc, 'No', X.no, y, KOLOM.no, t);
  teksTengah(doc, 'KEGIATAN YANG DILAKSANAKAN', X.kegiatan, y, KOLOM.kegiatan, t);
  teksTengah(doc, 'HASIL', X.hasil, y, KOLOM.hasil, t);
  teksTengah(doc, 'KETERANGAN', X.ket, y, KOLOM.ket, t);
  return y + t;
}

function indentasi(k) {
  return 4 + (Number(k.tingkat) || 0) * 12;
}

function tinggiBaris(doc, k) {
  doc.font(k.judul ? 'Times-Bold' : 'Times-Roman').fontSize(9.5);
  const a = doc.heightOfString(String(k.nama), { width: KOLOM.kegiatan - indentasi(k) - 4 });
  doc.font('Times-Roman').fontSize(9.5);
  const b = k.keterangan ? doc.heightOfString(String(k.keterangan), { width: KOLOM.ket - 8 }) : 0;
  return Math.max(17, Math.max(a, b) + 7);
}

function gambarBaris(doc, y, h, k, nomor) {
  const abu = k.judul ? '#F5F5F5' : null;
  for (const kol of Object.keys(KOLOM)) kotak(doc, X[kol], y, KOLOM[kol], h, abu);

  doc.fillColor('#000000').font('Times-Roman').fontSize(9.5);
  if (nomor) teksTengah(doc, String(nomor), X.no, y, KOLOM.no, h);

  doc.font(k.judul ? 'Times-Bold' : 'Times-Roman').fontSize(9.5);
  const ind = indentasi(k);
  doc.text(String(k.nama), X.kegiatan + ind, y + 3.5, { width: KOLOM.kegiatan - ind - 4 });

  doc.font('Times-Roman').fontSize(9.5);
  if (k.keterangan) doc.text(String(k.keterangan), X.ket + 4, y + 3.5, { width: KOLOM.ket - 8 });

  if (!k.judul) {
    if (k.hasil === 'ya') centang(doc, X.hasil + KOLOM.hasil / 2, y + h / 2);
    else if (k.hasil === 'tidak_dipakai') {
      doc.font('Times-Bold').fontSize(12);
      teksTengah(doc, '-', X.hasil, y, KOLOM.hasil, h);
    }
  }
}

function blokBawah(doc, y, c, ambilGambar) {
  // Kondisi normal Ya / Tidak
  doc.fillColor('#000000').font('Times-Roman').fontSize(10);
  doc.text('Peralatan dalam kondisi normal *', KIRI, y + 3, { lineBreak: false });
  doc.text(':', KIRI + 190, y + 3, { lineBreak: false });
  kotak(doc, KIRI + 205, y, 16, 16);
  doc.text('Ya', KIRI + 226, y + 3, { lineBreak: false });
  kotak(doc, KIRI + 260, y, 16, 16);
  doc.text('Tidak', KIRI + 281, y + 3, { lineBreak: false });
  if (c.normal) centang(doc, KIRI + 213, y + 8);
  else centang(doc, KIRI + 268, y + 8);

  // Catatan
  const yCatatan = y + 26;
  const teksCatatan = c.catatan ? String(c.catatan) : '';
  doc.font('Times-Roman').fontSize(10);
  const tinggiIsi = teksCatatan ? doc.heightOfString(teksCatatan, { width: LEBAR - 16 }) : 0;
  const hCatatan = Math.max(44, tinggiIsi + 26);
  kotak(doc, KIRI, yCatatan, LEBAR, hCatatan);
  doc.text('Catatan :', KIRI + 6, yCatatan + 5, { lineBreak: false });
  if (teksCatatan) doc.text(teksCatatan, KIRI + 8, yCatatan + 20, { width: LEBAR - 16 });
  return yCatatan + hCatatan + 14;
}

function blokTandaTangan(doc, y, c, ambilGambar) {
  const kananX = KIRI + 300;
  const kananW = LEBAR - 300;
  const awalY = y + 18;

  doc.fillColor('#000000').font('Times-Roman').fontSize(11);
  doc.text('Petugas Pelaksana :', KIRI, y, { lineBreak: false });
  doc.text('Pemberi Perintah Kerja :', kananX, y, { width: kananW, align: 'center', lineBreak: false });

  // Petugas: tanda tangan lalu nama di bawahnya
  const gt = ambilGambar(c.petugas_tanda_tangan);
  if (gt) {
    doc.image(gt, KIRI + 10, awalY + 2, { fit: [200, 70], align: 'left', valign: 'bottom' });
  }
  const namaPetugas = String(c.petugas_nama || '');
  doc.font('Times-Bold').fontSize(11);
  doc.text(namaPetugas, KIRI + 10, awalY + 78, { width: 250, underline: true });

  // Pemberi perintah kerja
  const disetujui = c.status === 'disetujui';
  const gp = disetujui ? ambilGambar(c.tanda_tangan) : null;
  if (gp) {
    doc.image(gp, kananX + (kananW - 160) / 2, awalY + 2, {
      fit: [160, 70],
      align: 'center',
      valign: 'bottom',
    });
  }
  const namaPemberi = String(c.pemberi_perintah || '').toUpperCase();
  doc.fillColor('#000000').font('Times-Bold').fontSize(11);
  const tinggiNama = doc.heightOfString(namaPemberi, { width: kananW });
  doc.text(namaPemberi, kananX, awalY + 78, { width: kananW, align: 'center', underline: true });
  doc.font('Times-Italic').fontSize(8.5);
  doc.text(
    disetujui
      ? `Disetujui secara digital pada ${waktuWit(c.disetujui_pada) || ''}`.trim()
      : 'Menunggu persetujuan',
    kananX,
    awalY + 78 + tinggiNama + 4,
    { width: kananW, align: 'center' }
  );
  doc.font('Times-Italic').fontSize(8.5).fillColor('#000000');
  doc.text('* : Pilih salah satu sesuai kondisi peralatan', KIRI, awalY + 118, {
    width: 300,
    lineBreak: false,
  });
}

exports.pdf = asyncHandler(async (req, res) => {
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
            c.petugas_tanda_tangan, c.pemberi_perintah, c.normal, c.catatan,
            c.status, c.disetujui_pada, c.tanda_tangan,
            a.nama AS alat_nama, a.id_alat, a.lokasi, a.jenis_id, j.kode AS jenis_kode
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

  const doc = new PDFDocument({
    size: 'A4',
    margin: 40,
    bufferPages: true,
    info: {
      Title: `Ceklist Faskampen ${dari} sampai ${sampai}`,
      Author: 'SIPERA - Sistem Pemeriksaan Peralatan Elban',
      Creator: 'SIPERA',
    },
  });
  const potongan = [];
  doc.on('data', (p) => potongan.push(p));
  const selesaiMenulis = new Promise((resolve, reject) => {
    doc.on('end', resolve);
    doc.on('error', reject);
  });

  const cacheGambar = new Map();
  function ambilGambar(dataUrl) {
    if (!dataUrl) return null;
    if (cacheGambar.has(dataUrl)) return cacheGambar.get(dataUrl);
    let hasil = null;
    try {
      const buf = Buffer.from(String(dataUrl).split(',')[1] || '', 'base64');
      if (buf.length > 24) hasil = doc.openImage(buf);
    } catch {
      hasil = null;
    }
    cacheGambar.set(dataUrl, hasil);
    return hasil;
  }

  daftar.forEach((c, urutan) => {
    if (urutan > 0) doc.addPage();
    const batas = doc.page.height - BATAS_BAWAH;

    let y = kepalaFormulir(doc, c);
    y = kepalaTabel(doc, y);

    let nomor = 0;
    for (const k of per.get(c.id) || []) {
      const h = tinggiBaris(doc, k);
      if (y + h > batas) {
        doc.addPage();
        y = kepalaTabel(doc, 40);
      }
      const tampilNomor = Number(k.tingkat) === 0 ? (nomor += 1) : null;
      gambarBaris(doc, y, h, k, tampilNomor);
      y += h;
    }

    y += 14;
    if (y + 100 > batas) {
      doc.addPage();
      y = 40;
    }
    y = blokBawah(doc, y, c, ambilGambar);
    if (y + TINGGI_TTD > batas) {
      doc.addPage();
      y = 40;
    }
    blokTandaTangan(doc, y, c, ambilGambar);
  });

  // Catatan kaki dan nomor halaman
  const rentangHalaman = doc.bufferedPageRange();
  for (let i = 0; i < rentangHalaman.count; i++) {
    doc.switchToPage(rentangHalaman.start + i);
    const bawah = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Times-Italic').fontSize(8).fillColor('#555555');
    doc.text('SIPERA - Sistem Pemeriksaan Peralatan Elban', KIRI, doc.page.height - 30, {
      width: 300,
      align: 'left',
      lineBreak: false,
    });
    doc.text(`Halaman ${i + 1} dari ${rentangHalaman.count}`, KIRI + 300, doc.page.height - 30, {
      width: LEBAR - 300,
      align: 'right',
      lineBreak: false,
    });
    doc.page.margins.bottom = bawah;
  }

  doc.end();
  await selesaiMenulis;

  const isi = Buffer.concat(potongan);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', isi.length);
  res.setHeader('Content-Disposition', `attachment; filename="ceklist_faskampen_${dari}_sd_${sampai}.pdf"`);
  res.send(isi);
});