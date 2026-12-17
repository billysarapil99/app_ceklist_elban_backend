const bcrypt = require('bcrypt');
const db = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');

const POLA_PIN = /^\d{6}$/;
const MAKS_SALAH = 5;
const KUNCI_MS = 15 * 60 * 1000;
const percobaan = new Map();

function terkunci(id) {
  const p = percobaan.get(id);
  return Boolean(p && p.sampai > Date.now());
}

function catatSalah(id) {
  const p = percobaan.get(id) || { salah: 0, sampai: 0 };
  if (p.sampai && p.sampai <= Date.now()) {
    p.salah = 0;
    p.sampai = 0;
  }
  p.salah += 1;
  if (p.salah >= MAKS_SALAH) p.sampai = Date.now() + KUNCI_MS;
  percobaan.set(id, p);
}

function bersihkan(id) {
  percobaan.delete(id);
}

const PESAN_KUNCI = 'Terlalu banyak percobaan salah. Coba lagi 15 menit lagi.';

exports.statusPin = asyncHandler(async (req, res) => {
  const [[u]] = await db.query(
    'SELECT pin_hash FROM pengguna WHERE id = ? AND aktif = 1',
    [req.user.id]
  );
  res.json({ ada_pin: Boolean(u && u.pin_hash) });
});

exports.aturPin = asyncHandler(async (req, res) => {
  const password = String(req.body.password || '');
  const pinLama = String(req.body.pin_lama || '');
  const pinBaru = String(req.body.pin_baru || '');

  if (!POLA_PIN.test(pinBaru)) {
    return res.status(400).json({ pesan: 'PIN harus 6 angka' });
  }
  if (terkunci(req.user.id)) {
    return res.status(429).json({ pesan: PESAN_KUNCI });
  }

  const [[u]] = await db.query(
    'SELECT password_hash, pin_hash FROM pengguna WHERE id = ? AND aktif = 1',
    [req.user.id]
  );
  if (!u) return res.status(404).json({ pesan: 'Akun tidak ditemukan' });

  if (!password || !(await bcrypt.compare(password, u.password_hash))) {
    catatSalah(req.user.id);
    return res.status(403).json({ pesan: 'Password akun salah' });
  }
  if (pinBaru === password || (await bcrypt.compare(pinBaru, u.password_hash))) {
    return res.status(400).json({ pesan: 'PIN tidak boleh sama dengan password akun' });
  }
  if (u.pin_hash) {
    if (!pinLama || !(await bcrypt.compare(pinLama, u.pin_hash))) {
      catatSalah(req.user.id);
      return res.status(403).json({ pesan: 'PIN lama salah' });
    }
    if (pinLama === pinBaru) {
      return res.status(400).json({ pesan: 'PIN baru harus berbeda dari PIN lama' });
    }
  }

  bersihkan(req.user.id);
  const hash = await bcrypt.hash(pinBaru, 10);
  await db.query('UPDATE pengguna SET pin_hash = ? WHERE id = ?', [hash, req.user.id]);
  res.json({ pesan: u.pin_hash ? 'PIN berhasil diganti' : 'PIN berhasil dibuat' });
});

exports.setujui = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ pesan: 'ID tidak valid' });

  const pin = String(req.body.pin || '');
  if (!POLA_PIN.test(pin)) {
    return res.status(400).json({ pesan: 'PIN persetujuan harus 6 angka' });
  }

  const [[ck]] = await db.query('SELECT id, status, pemberi_id FROM ceklist WHERE id = ?', [id]);
  if (!ck) return res.status(404).json({ pesan: 'Ceklist tidak ditemukan' });
  if (ck.pemberi_id !== req.user.id) {
    return res
      .status(403)
      .json({ pesan: 'Hanya pemberi perintah kerja yang tercantum yang dapat menyetujui ceklist ini' });
  }
  if (ck.status === 'disetujui') {
    return res.status(409).json({ pesan: 'Ceklist ini sudah disetujui' });
  }
  if (terkunci(req.user.id)) {
    return res.status(429).json({ pesan: PESAN_KUNCI });
  }

  const [[u]] = await db.query(
    'SELECT pin_hash, tanda_tangan FROM pengguna WHERE id = ? AND aktif = 1',
    [req.user.id]
  );
  if (!u) return res.status(403).json({ pesan: 'Akun tidak aktif' });
  if (!u.pin_hash) {
    return res
      .status(400)
      .json({ pesan: 'PIN persetujuan belum dibuat. Buat di menu PIN persetujuan.' });
  }
  if (!(await bcrypt.compare(pin, u.pin_hash))) {
    catatSalah(req.user.id);
    return res.status(403).json({ pesan: 'PIN salah' });
  }
  bersihkan(req.user.id);

  if (!u.tanda_tangan) {
    return res
      .status(400)
      .json({ pesan: 'Tanda tangan Anda belum ada. Buat di menu Tanda tangan, atau minta admin mengisinya.' });
  }

  const [r] = await db.query(
    `UPDATE ceklist
     SET status = 'disetujui', disetujui_pada = UTC_TIMESTAMP(), tanda_tangan = ?
     WHERE id = ? AND status = 'menunggu'`,
    [u.tanda_tangan, id]
  );
  if (r.affectedRows === 0) {
    return res.status(409).json({ pesan: 'Ceklist ini sudah disetujui' });
  }
  res.json({ pesan: 'Ceklist disetujui' });
});
exports.pinBantu = { terkunci, catatSalah, bersihkan, PESAN_KUNCI, POLA_PIN };