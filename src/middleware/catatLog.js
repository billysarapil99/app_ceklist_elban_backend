const { tentukan, catat } = require('../util/log');

module.exports = function catatLog(req, res, next) {
  res.on('finish', () => {
    try {
      const path = req.originalUrl.split('?')[0].replace(/^\/api/, '');
      const hasil = tentukan(req.method, path, res.statusCode);
      if (!hasil) return;

      const u = req.user || req.pengguna || {};
      const namaLogin = req.body && (req.body.username || req.body.nama_pengguna);

      catat({
        pengguna_id: u.id,
        nama_pengguna: u.username || u.nama || namaLogin,
        peran: u.peran,
        aksi: hasil.aksi,
        keterangan: hasil.ket,
        ip: req.ip,
      });
    } catch (e) {
      console.error('Gagal memproses log:', e.message);
    }
  });
  next();
};