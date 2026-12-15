const bcrypt = require('bcrypt');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { ttdValid } = require('../util/ttd');

const PESAN_TTD = 'Gambar tanda tangan tidak valid (harus PNG dan tidak terlalu besar)';
const POLA_USERNAME = /^[a-zA-Z0-9._-]{3,50}$/;

function idDari(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ pesan: 'ID tidak valid' });
    return null;
  }
  return id;
}

exports.daftar = asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT u.id, u.nama, u.username, u.aktif, (u.tanda_tangan IS NOT NULL) AS ada_ttd,
            (SELECT COUNT(*) FROM ceklist c WHERE c.pemberi_id = u.id) AS jumlah_ceklist,
            (SELECT COUNT(*) FROM ceklist c WHERE c.pemberi_id = u.id AND c.status = 'menunggu') AS menunggu
     FROM pengguna u
     WHERE u.peran = 'pembimbing'
     ORDER BY u.aktif DESC, u.nama`
  );
  res.json(rows.map((r) => ({ ...r, aktif: !!r.aktif, ada_ttd: !!r.ada_ttd })));
});

exports.detail = asyncHandler(async (req, res) => {
  const id = idDari(req, res);
  if (id === null) return;
  const [[u]] = await db.query(
    "SELECT id, nama, username, aktif, tanda_tangan FROM pengguna WHERE id = ? AND peran = 'pembimbing'",
    [id]
  );
  if (!u) return res.status(404).json({ pesan: 'Pemberi perintah tidak ditemukan' });
  res.json({ ...u, aktif: !!u.aktif });
});

exports.buat = asyncHandler(async (req, res) => {
  const nama = String(req.body.nama || '').trim();
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const { tanda_tangan } = req.body;

  if (!nama) return res.status(400).json({ pesan: 'Nama wajib diisi' });
  if (nama.length > 100) return res.status(400).json({ pesan: 'Nama maksimal 100 karakter' });
  if (!POLA_USERNAME.test(username)) {
    return res
      .status(400)
      .json({ pesan: 'Username 3 sampai 50 karakter: huruf, angka, titik, strip, atau garis bawah' });
  }
  if (password.length < 8) {
    return res.status(400).json({ pesan: 'Kata sandi minimal 8 karakter' });
  }
  if (tanda_tangan && !ttdValid(tanda_tangan)) {
    return res.status(400).json({ pesan: PESAN_TTD });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    const [r] = await db.query(
      `INSERT INTO pengguna (nama, username, password_hash, peran, tanda_tangan)
       VALUES (?, ?, ?, 'pembimbing', ?)`,
      [nama, username, hash, tanda_tangan || null]
    );
    res.status(201).json({ pesan: 'Pemberi perintah ditambahkan', id: r.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: 'Username itu sudah dipakai' });
    }
    throw err;
  }
});

exports.ubah = asyncHandler(async (req, res) => {
  const id = idDari(req, res);
  if (id === null) return;
  const [[ada]] = await db.query(
    "SELECT id FROM pengguna WHERE id = ? AND peran = 'pembimbing'",
    [id]
  );
  if (!ada) return res.status(404).json({ pesan: 'Pemberi perintah tidak ditemukan' });

  const { nama, username, password, aktif, tanda_tangan } = req.body;
  const set = [];
  const nilai = [];

  if (nama !== undefined) {
    const n = String(nama).trim();
    if (!n || n.length > 100) {
      return res.status(400).json({ pesan: 'Nama wajib diisi (maksimal 100 karakter)' });
    }
    set.push('nama = ?');
    nilai.push(n);
  }
  if (username !== undefined) {
    const u = String(username).trim();
    if (!POLA_USERNAME.test(u)) {
      return res.status(400).json({ pesan: 'Username tidak valid' });
    }
    set.push('username = ?');
    nilai.push(u);
  }
  if (password !== undefined && password !== '') {
    if (String(password).length < 8) {
      return res.status(400).json({ pesan: 'Kata sandi minimal 8 karakter' });
    }
    set.push('password_hash = ?');
    nilai.push(await bcrypt.hash(String(password), 10));
  }
  if (aktif !== undefined) {
    set.push('aktif = ?');
    nilai.push(aktif ? 1 : 0);
  }
  if (tanda_tangan !== undefined) {
    if (tanda_tangan === null) {
      set.push('tanda_tangan = NULL');
    } else if (ttdValid(tanda_tangan)) {
      set.push('tanda_tangan = ?');
      nilai.push(tanda_tangan);
    } else {
      return res.status(400).json({ pesan: PESAN_TTD });
    }
  }
  if (set.length === 0) return res.status(400).json({ pesan: 'Tidak ada perubahan' });

  try {
    await db.query(
      `UPDATE pengguna SET ${set.join(', ')} WHERE id = ? AND peran = 'pembimbing'`,
      [...nilai, id]
    );
    res.json({ pesan: 'Data pemberi perintah diperbarui' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ pesan: 'Username itu sudah dipakai' });
    }
    throw err;
  }
});

exports.hapus = asyncHandler(async (req, res) => {
  const id = idDari(req, res);
  if (id === null) return;
  const [[ada]] = await db.query(
    "SELECT id FROM pengguna WHERE id = ? AND peran = 'pembimbing'",
    [id]
  );
  if (!ada) return res.status(404).json({ pesan: 'Pemberi perintah tidak ditemukan' });

  const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM ceklist WHERE pemberi_id = ?', [id]);
  if (n > 0) {
    return res.status(409).json({
      pesan: `Pemberi ini tercatat pada ${n} ceklist, jadi tidak bisa dihapus. Nonaktifkan saja.`,
    });
  }
  try {
    await db.query("DELETE FROM pengguna WHERE id = ? AND peran = 'pembimbing'", [id]);
    res.json({ pesan: 'Pemberi perintah dihapus' });
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(409).json({ pesan: 'Data ini masih dipakai di tempat lain. Nonaktifkan saja.' });
    }
    throw err;
  }
});