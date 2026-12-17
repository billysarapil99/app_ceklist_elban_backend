const PDFDocument = require('pdfkit');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const MAKS_HARI = 31;

// Tata letak A4 (satuan poin): 2 kolom x 4 baris gambar per halaman
const MARGIN = 40;
const KOLOM = 2;
const BARIS = 4;
const JARAK = 10;
const LEBAR_SEL = (515 - JARAK * (KOLOM - 1)) / KOLOM;
const TINGGI_SEL = (762 - JARAK * (BARIS - 1)) / BARIS;
const PER_HALAMAN = KOLOM * BARIS;

exports.pdf = asyncHandler(async (req, res) => {
  const { dari, sampai } = req.query;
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

  const [daftar] = await db.query(
    `SELECT c.id, c.tanggal
     FROM ceklist c
     WHERE c.tanggal BETWEEN ? AND ?
       AND EXISTS (SELECT 1 FROM foto_alat f WHERE f.ceklist_id = c.id)
     ORDER BY c.tanggal`,
    [dari, sampai]
  );
  if (daftar.length === 0) {
    return res.status(404).json({
      pesan: 'Tidak ada foto peralatan pada rentang tanggal itu. Foto dihapus otomatis setelah 10 hari.',
    });
  }

  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    autoFirstPage: false,
    info: {
      Title: `Foto peralatan ${dari} sampai ${sampai}`,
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

  for (const c of daftar) {
    // Foto diambil per tanggal agar memori tidak penuh
    const [baris] = await db.query(
      `SELECT f.gambar
       FROM foto_alat f
       JOIN peralatan p ON p.id = f.peralatan_id
       WHERE f.ceklist_id = ?
       ORDER BY p.no_urut, f.id`,
      [c.id]
    );

    // Satu tanggal mulai di halaman baru
    baris.forEach((r, i) => {
      if (i % PER_HALAMAN === 0) doc.addPage();
      const urut = i % PER_HALAMAN;
      const x = MARGIN + (urut % KOLOM) * (LEBAR_SEL + JARAK);
      const y = MARGIN + Math.floor(urut / KOLOM) * (TINGGI_SEL + JARAK);
      try {
        doc.image(r.gambar, x, y, {
          fit: [LEBAR_SEL, TINGGI_SEL],
          align: 'center',
          valign: 'center',
        });
      } catch {
        // foto rusak dilewati
      }
    });
  }

  doc.end();
  await selesaiMenulis;

  const isi = Buffer.concat(potongan);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', isi.length);
  res.setHeader('Content-Disposition', `attachment; filename="foto_peralatan_${dari}_sd_${sampai}.pdf"`);
  res.send(isi);
});