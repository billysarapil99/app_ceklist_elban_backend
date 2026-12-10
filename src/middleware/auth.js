const jwt = require('jsonwebtoken');

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ pesan: 'Token tidak ada' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ pesan: 'Token tidak valid atau kedaluwarsa' });
  }
}

function peran(...diizinkan) {
  return (req, res, next) =>
    diizinkan.includes(req.user.peran)
      ? next()
      : res.status(403).json({ pesan: 'Akses ditolak' });
}

module.exports = { auth, peran };