require('dotenv').config();
const bcrypt = require('bcrypt');
const db = require('./config/db');

const F = ['Flight Information Display System', 'FIDS'];
const T = ['TV Media', 'TV Media'];
const M = ['Masterclock', 'Masterclock'];
const P = ['PABX', 'PABX'];

const baris = [
  [F, 'Area Keberangkatan'],
  ...Array.from({ length: 18 }, (_, i) => [F, `Counter Check-In ${i + 1}`]),
  [F, 'Area Kedatangan'],
  [F, 'Informasi Luar (Kedatangan)'],
  [F, 'Informasi Luar (Keberangkatan)'],
  [F, 'Ruangan Informasi (Kedatangan)'],
  [F, 'Ruangan Informasi (Keberangkatan)'],
  [F, 'Ruangan Informasi (Gate)'],
  [F, 'Depan Kopi Soe'],
  [T, 'Depan Kopi Soe'],
  [F, 'Depan Roti Boy'],
  [T, 'Depan Roti Boy'],
  [F, 'Samping Bumida'],
  [F, 'Boarding Gate 1'],
  [F, 'Boarding Gate 2'],
  [F, 'Boarding Gate 3'],
  [F, 'Area Gate 1'],
  [T, 'Area Gate 1'],
  [F, 'Area Gate 2'],
  [T, 'Area Gate 2'],
  [F, 'Area Gate 3'],
  [T, 'Area Gate 3'],
  [F, 'Ruangan AMC (Kedatangan)'],
  [F, 'Ruangan AMC (Keberangkatan)'],
  [F, 'Bagasi Claim 1'],
  [F, 'Bagasi Claim 2'],
  [F, 'Bagasi Claim 3'],
  [F, 'Samping gate pegawai (Kedatangan)'],
  [M, 'Area Keberangkatan'],
  [M, 'Area Counter Check-In'],
  [M, 'Depan Informasi'],
  [M, 'Bagasi Claim'],
  [M, 'AMC'],
  [M, 'Gate 1'],
  [M, 'Gate 3'],
  [P, 'SCP 1 Line 1'],
  [P, 'SCP 1 Line 2'],
  [P, 'SCP 2 Line 1'],
  [P, 'Ruangan Informasi'],
  [P, 'Gate 1'],
  [P, 'Gate 2'],
  [P, 'Gate 3'],
  [['Jaringan Hotspot Terminal', 'Jaringan'], 'Ruangan Kontrol'],
  [['Barrier Transit (cek nama di formulir)', 'Akses dan Parkir'], 'Area Kedatangan'],
  [['Pintu Parkir Cashless', 'Akses dan Parkir'], 'Area Parkiran'],
  [['Pintu Palang Otomatis', 'Akses dan Parkir'], 'Gerbang DEO'],
  [['PAS', 'PAS'], 'Ruangan Informasi'],
];

(async () => {
  try {
    const namaJenis = [...new Set(baris.map((b) => b[0][1]))];
    await db.query('INSERT IGNORE INTO jenis_peralatan (nama) VALUES ?', [
      namaJenis.map((n) => [n]),
    ]);
    const [jenis] = await db.query('SELECT id, nama FROM jenis_peralatan');
    const idJenis = Object.fromEntries(jenis.map((j) => [j.nama, j.id]));

    const nilai = baris.map(([[nama, jn], lokasi], i) => [i + 1, nama, idJenis[jn], lokasi]);
    await db.query(
      `INSERT INTO peralatan (no_urut, nama, jenis_id, lokasi) VALUES ?
       ON DUPLICATE KEY UPDATE nama = VALUES(nama), jenis_id = VALUES(jenis_id), lokasi = VALUES(lokasi)`,
      [nilai]
    );

    if (!process.env.ADMIN_PASSWORD) throw new Error('Isi ADMIN_PASSWORD di .env dulu');
    const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
    await db.query(
      'INSERT IGNORE INTO pengguna (nama, username, password_hash, peran) VALUES (?, ?, ?, ?)',
      ['Administrator', 'admin', hash, 'admin']
    );
    console.log(`Seed selesai: ${nilai.length} peralatan`);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
})();