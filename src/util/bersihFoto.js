const db = require('../config/db');

// Foto yang umurnya lebih dari batas ini dihapus otomatis.
const BATAS_HARI = 10;
const SELANG_JAM = 6;

async function bersihkan() {
  try {
    const [alat] = await db.query(
      `DELETE FROM foto_alat WHERE dibuat_pada < UTC_TIMESTAMP() - INTERVAL ${BATAS_HARI} DAY`
    );
    const [umum] = await db.query(
      `DELETE FROM foto_ceklist WHERE dibuat_pada < UTC_TIMESTAMP() - INTERVAL ${BATAS_HARI} DAY`
    );
    const [fk] = await db.query(
      `DELETE FROM fk_foto WHERE dibuat_pada < UTC_TIMESTAMP() - INTERVAL ${BATAS_HARI} DAY`
    );
    if (alat.affectedRows > 0 || umum.affectedRows > 0 || fk.affectedRows > 0) {
      console.log(
        `Pembersihan foto: ${alat.affectedRows} foto peralatan, ${umum.affectedRows} foto dokumentasi, dan ${fk.affectedRows} foto Faskampen dihapus (lebih dari ${BATAS_HARI} hari)`
      );
    }
  } catch (err) {
    console.error('Gagal membersihkan foto lama:', err.message);
  }
}

// Dijalankan saat server hidup, lalu diulang tiap beberapa jam.
function mulai() {
  bersihkan();
  const pewaktu = setInterval(bersihkan, SELANG_JAM * 60 * 60 * 1000);
  pewaktu.unref();
}

module.exports = { mulai, bersihkan };