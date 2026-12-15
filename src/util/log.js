const db = require('../config/db');

// Menentukan aksi dari jenis request. Mengembalikan null kalau tidak perlu dicatat.
function tentukan(method, path, status) {
  const ok = status < 400;
  let m;

  if (method === 'POST' && /^\/login$/.test(path)) {
    return { aksi: ok ? 'LOGIN_BERHASIL' : 'LOGIN_GAGAL', ket: ok ? 'Masuk ke aplikasi' : 'Username atau kata sandi salah' };
  }
  if (method === 'POST' && /^\/ceklist$/.test(path)) {
    return ok ? { aksi: 'CEKLIST_DIBUAT', ket: 'Checklist baru disimpan' } : null;
  }
  if (method === 'POST' && (m = path.match(/^\/ceklist\/(\d+)\/setujui$/))) {
    return ok
      ? { aksi: 'CEKLIST_DISETUJUI', ket: `Checklist #${m[1]} disetujui` }
      : { aksi: 'SETUJU_GAGAL', ket: `Gagal menyetujui checklist #${m[1]} (status ${status})` };
  }
  if (method === 'GET' && (m = path.match(/^\/export\/(csv|formulir|pdf)$/))) {
    const nama = { csv: 'CSV', formulir: 'Excel', pdf: 'PDF' }[m[1]];
    return ok ? { aksi: 'UNDUH_' + nama.toUpperCase(), ket: 'Unduh file ' + nama } : null;
  }
    if ((m = path.match(/^\/kelola\/(petugas|pemberi|peralatan)(?:\/(\d+))?$/))) {
    const jenis = m[1].toUpperCase();;
    const target = m[2] ? ` #${m[2]}` : '';
    if (!ok) return null;
    if (method === 'POST') return { aksi: jenis + '_TAMBAH', ket: `Tambah data ${m[1]}` };
    if (method === 'PUT' || method === 'PATCH') return { aksi: jenis + '_UBAH', ket: `Ubah data ${m[1]}${target}` };
    if (method === 'DELETE') return { aksi: jenis + '_HAPUS', ket: `Hapus data ${m[1]}${target}` };
  }
  if (method === 'POST' && /^\/pengguna$/.test(path)) {
    return ok ? { aksi: 'AKUN_DIBUAT', ket: 'Akun pengguna baru dibuat' } : null;
  }
  if (method === 'PUT' && /^\/tanda-tangan\/saya$/.test(path)) {
    return ok ? { aksi: 'TTD_DIPERBARUI', ket: 'Tanda tangan diperbarui' } : null;
  }
  return null;
}

// Tulis ke database. Tidak pernah melempar error supaya aplikasi tidak terganggu.
async function catat({ pengguna_id, nama_pengguna, peran, aksi, keterangan, ip }) {
  try {
    await db.query(
      `INSERT INTO log_aktivitas
       (waktu, pengguna_id, nama_pengguna, peran, aksi, keterangan, ip)
       VALUES (UTC_TIMESTAMP(), ?, ?, ?, ?, ?, ?)`,
      [
        pengguna_id || null,
        nama_pengguna ? String(nama_pengguna).slice(0, 100) : null,
        peran || null,
        aksi,
        keterangan ? String(keterangan).slice(0, 255) : null,
        ip ? String(ip).slice(0, 64) : null,
      ]
    );
  } catch (e) {
    console.error('Gagal mencatat log:', e.message);
  }
}

module.exports = { tentukan, catat };