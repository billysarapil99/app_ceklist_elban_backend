const PDFDocument = require('pdfkit');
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

// Tata letak A4 (satuan poin)
const KIRI = 40;
const LEBAR = 515;
const KOLOM = { no: 28, nama: 160, lokasi: 112, normal: 45, tidak: 70, ket: 100 };
const X = {};
let posisi = KIRI;
for (const k of Object.keys(KOLOM)) {
  X[k] = posisi;
  posisi += KOLOM[k];
}
const BATAS_BAWAH = 60;
const TINGGI_BLOK_TTD = 190;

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

function kepalaFormulir(doc, c) {
  doc.fillColor('#000000').font('Times-Bold').fontSize(13);
  doc.text('DAFTAR CHECKLIST HARIAN', KIRI, 40, { width: LEBAR, align: 'center' });
  doc.text('PERALATAN NON KEAMANAN PENERBANGAN', KIRI, 57, { width: LEBAR, align: 'center' });
  doc.font('Times-Roman').fontSize(11);
  doc.text(`Tanggal Pelaksanaan : ${tampilTanggal(c.tanggal)}`, KIRI, 86, { width: 300 });
  doc.text(
    `Waktu : ${tampilJam(c.waktu_mulai)} s/d ${tampilJam(c.waktu_selesai)}`,
    KIRI + 300,
    86,
    { width: LEBAR - 300, align: 'right' }
  );
  return 108;
}

function kepalaTabel(doc, y) {
  const t = 16;
  const abu = '#EDEDED';
  kotak(doc, X.no, y, KOLOM.no, t * 2, abu);
  kotak(doc, X.nama, y, KOLOM.nama, t * 2, abu);
  kotak(doc, X.lokasi, y, KOLOM.lokasi, t * 2, abu);
  kotak(doc, X.normal, y, KOLOM.normal + KOLOM.tidak, t, abu);
  kotak(doc, X.normal, y + t, KOLOM.normal, t, abu);
  kotak(doc, X.tidak, y + t, KOLOM.tidak, t, abu);
  kotak(doc, X.ket, y, KOLOM.ket, t * 2, abu);

  doc.fillColor('#000000').font('Times-Bold').fontSize(8.5);
  teksTengah(doc, 'No.', X.no, y, KOLOM.no, t * 2);
  teksTengah(doc, 'NAMA PERALATAN', X.nama, y, KOLOM.nama, t * 2);
  teksTengah(doc, 'LOKASI PERALATAN', X.lokasi, y, KOLOM.lokasi, t * 2);
  teksTengah(doc, 'KONDISI PERALATAN', X.normal, y, KOLOM.normal + KOLOM.tidak, t);
  doc.fontSize(7.5);
  teksTengah(doc, 'NORMAL', X.normal, y + t, KOLOM.normal, t);
  teksTengah(doc, 'TIDAK NORMAL', X.tidak, y + t, KOLOM.tidak, t);
  doc.fontSize(8.5);
  teksTengah(doc, 'KETERANGAN', X.ket, y, KOLOM.ket, t * 2);
  return y + t * 2;
}

function tinggiBaris(doc, d) {
  doc.font('Times-Roman').fontSize(9.5);
  const a = doc.heightOfString(String(d.nama), { width: KOLOM.nama - 8 });
  const b = doc.heightOfString(String(d.lokasi), { width: KOLOM.lokasi - 8 });
  const k = d.keterangan ? doc.heightOfString(String(d.keterangan), { width: KOLOM.ket - 8 }) : 0;
  return Math.max(18, Math.max(a, b, k) + 8);
}

function gambarBaris(doc, y, h, d) {
  const normal = d.kondisi === 'normal';
  const warna = normal ? null : '#FFF2CC';
  for (const k of Object.keys(KOLOM)) kotak(doc, X[k], y, KOLOM[k], h, warna);

  doc.fillColor('#000000').font('Times-Roman').fontSize(9.5);
  teksTengah(doc, String(d.no_urut), X.no, y, KOLOM.no, h);
  doc.text(String(d.nama), X.nama + 4, y + 4, { width: KOLOM.nama - 8 });
  doc.text(String(d.lokasi), X.lokasi + 4, y + 4, { width: KOLOM.lokasi - 8 });
  if (d.keterangan) doc.text(String(d.keterangan), X.ket + 4, y + 4, { width: KOLOM.ket - 8 });
  centang(doc, normal ? X.normal + KOLOM.normal / 2 : X.tidak + KOLOM.tidak / 2, y + h / 2);
}

function blokTandaTangan(doc, y, c, petugas, ambilGambar) {
  const kananX = KIRI + 330;
  const kananW = LEBAR - 330;
  const awalY = y + 18;

  doc.fillColor('#000000').font('Times-Roman').fontSize(11);
  doc.text('Petugas Pelaksana :', KIRI, y);
  doc.text('Pemberi Perintah Kerja :', kananX, y, { width: kananW, align: 'center' });

  // Petugas pelaksana: nomor, nama, lalu tanda tangan di kanan nama
  for (let i = 0; i < 4; i++) {
    const p = petugas[i];
    const dasar = awalY + i * 40 + 34;
    const namaX = KIRI + 22;

    doc.fillColor('#000000').font('Times-Roman').fontSize(11);
    doc.text(String(i + 1), KIRI, dasar - 13, { width: 16, align: 'center' });

    let lebarNama = 0;
    if (p) {
      const asli = doc.widthOfString(p.nama);
      const ukuran = asli > 150 ? Math.max(8, (11 * 150) / asli) : 11;
      lebarNama = (asli * ukuran) / 11;
      doc.fontSize(ukuran).text(p.nama, namaX, dasar - 13, { lineBreak: false });
    }

    doc
      .save()
      .lineWidth(0.8)
      .strokeColor('#000000')
      .dash(1, { space: 2 })
      .moveTo(namaX, dasar)
      .lineTo(KIRI + 310, dasar)
      .stroke()
      .restore();

    const g = p ? ambilGambar(p.tanda_tangan) : null;
    if (g) {
      const sigX = namaX + Math.max(lebarNama + 14, 110);
      const maksW = KIRI + 310 - sigX;
      if (maksW >= 40) {
        doc.image(g, sigX, dasar - 38, { fit: [maksW, 36], align: 'left', valign: 'bottom' });
      }
    }
  }

  // Pemberi perintah kerja
  const disetujui = c.status === 'disetujui';
  const gp = disetujui ? ambilGambar(c.tanda_tangan) : null;
  if (gp) {
    doc.image(gp, kananX + (kananW - 160) / 2, awalY + 4, {
      fit: [160, 84],
      align: 'center',
      valign: 'bottom',
    });
  }
  const namaPemberi = String(c.pemberi_perintah || '').toUpperCase();
  doc.fillColor('#000000').font('Times-Bold').fontSize(11);
  const tinggiNama = doc.heightOfString(namaPemberi, { width: kananW });
  doc.text(namaPemberi, kananX, awalY + 94, { width: kananW, align: 'center', underline: true });
  doc.font('Times-Italic').fontSize(8.5);
  doc.text(
    disetujui
      ? `Disetujui secara digital pada ${waktuWit(c.disetujui_pada) || ''}`.trim()
      : 'Menunggu persetujuan',
    kananX,
    awalY + 94 + tinggiNama + 4,
    { width: kananW, align: 'center' }
  );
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

  const doc = new PDFDocument({
    size: 'A4',
    margin: 40,
    bufferPages: true,
    info: {
      Title: `Formulir ceklist ${dari} sampai ${sampai}`,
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

  // Gambar yang sama dibuka sekali lalu dipakai ulang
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

    for (const d of detailPer.get(c.id) || []) {
      const h = tinggiBaris(doc, d);
      if (y + h > batas) {
        doc.addPage();
        y = kepalaTabel(doc, 40);
      }
      gambarBaris(doc, y, h, d);
      y += h;
    }

    y += 18;
    if (y + TINGGI_BLOK_TTD > batas) {
      doc.addPage();
      y = 40;
    }
    blokTandaTangan(doc, y, c, petugasPer.get(c.id) || [], ambilGambar);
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
    });
    doc.text(`Halaman ${i + 1} dari ${rentangHalaman.count}`, KIRI + 300, doc.page.height - 30, {
      width: LEBAR - 300,
      align: 'right',
    });
    doc.page.margins.bottom = bawah;
  }

  doc.end();
  await selesaiMenulis;

  const isi = Buffer.concat(potongan);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', isi.length);
  res.setHeader('Content-Disposition', `attachment; filename="formulir_ceklist_${dari}_sd_${sampai}.pdf"`);
  res.send(isi);
});