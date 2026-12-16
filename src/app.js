require('dotenv').config();
const express = require('express');
const cors = require('cors');
const catatLog = require('./middleware/catatLog');
const bersihFoto = require('./util/bersihFoto');

const app = express();

const asal = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(cors({ origin: asal }));
app.use(express.json({ limit: '400kb' }));

// Pencatat log aktivitas (harus sebelum rute)
app.use('/api', catatLog);

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api', require('./routes'));

app.use((req, res) => res.status(404).json({ pesan: 'Endpoint tidak ditemukan' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ pesan: 'Terjadi kesalahan pada server' });
});

const port = process.env.PORT || 5000;
app.listen(port, () => {
  console.log(`Server berjalan di http://localhost:${port}`);
  // Hapus foto yang umurnya lebih dari 10 hari (dicek saat hidup, lalu tiap 6 jam)
  bersihFoto.mulai();
});