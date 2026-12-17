const express = require('express');
const router = express.Router();
const { auth, peran } = require('../middleware/auth');
const authC = require('../controllers/authController');
const penggunaC = require('../controllers/penggunaController');
const peralatanC = require('../controllers/peralatanController');
const ceklistC = require('../controllers/ceklistController');
const exportC = require('../controllers/exportController');
const pdfC = require('../controllers/pdfController');
const ttdC = require('../controllers/tandaTanganController');
const petugasC = require('../controllers/petugasController');
const pemberiC = require('../controllers/pemberiController');
const logC = require('../controllers/logController');
const kelolaAlatC = require('../controllers/kelolaPeralatanController');
const kelolaOpC = require('../controllers/kelolaOperatorController');
const akunC = require('../controllers/akunController');
const setujuC = require('../controllers/persetujuanController');
const fotoC = require('../controllers/fotoController');
const fotoAlatC = require('../controllers/fotoAlatController');
const fotoUnduhC = require('../controllers/fotoUnduhController');
const fkC = require('../controllers/fkController');
const fkLanjutC = require('../controllers/fkLanjutController');
const fkPdfC = require('../controllers/fkPdfController');
const fkExcelC = require('../controllers/fkExcelController');
const fkDashC = require('../controllers/fkDashboardController');
const fkKelolaC = require('../controllers/fkKelolaController');
const hrDashC = require('../controllers/hrDashboardController');

const badanFoto = express.raw({ type: 'image/jpeg', limit: '1mb' });

router.post('/login', authC.login);

router.put('/akun/password', auth, akunC.gantiPassword);
router.get('/akun/pin', auth, peran('pembimbing'), setujuC.statusPin);
router.put('/akun/pin', auth, peran('pembimbing'), setujuC.aturPin);

router.get('/peralatan', auth, peralatanC.daftar);

router.get('/pengguna', auth, penggunaC.daftar);
router.post('/pengguna', auth, peran('admin'), penggunaC.buat);
router.get('/pemberi', auth, penggunaC.pemberi);
router.get('/petugas', auth, petugasC.pilihan);

router.get('/kelola/petugas', auth, peran('admin'), petugasC.daftar);
router.post('/kelola/petugas', auth, peran('admin'), petugasC.buat);
router.get('/kelola/petugas/:id', auth, peran('admin'), petugasC.detail);
router.put('/kelola/petugas/:id', auth, peran('admin'), petugasC.ubah);
router.delete('/kelola/petugas/:id', auth, peran('admin'), petugasC.hapus);

router.get('/kelola/pemberi', auth, peran('admin'), pemberiC.daftar);
router.post('/kelola/pemberi', auth, peran('admin'), pemberiC.buat);
router.get('/kelola/pemberi/:id', auth, peran('admin'), pemberiC.detail);
router.put('/kelola/pemberi/:id', auth, peran('admin'), pemberiC.ubah);
router.delete('/kelola/pemberi/:id', auth, peran('admin'), pemberiC.hapus);

router.get('/kelola/jenis', auth, peran('admin'), kelolaAlatC.jenis);
router.get('/kelola/peralatan', auth, peran('admin'), kelolaAlatC.daftar);
router.post('/kelola/peralatan', auth, peran('admin'), kelolaAlatC.buat);
router.put('/kelola/peralatan/:id', auth, peran('admin'), kelolaAlatC.ubah);
router.delete('/kelola/peralatan/:id', auth, peran('admin'), kelolaAlatC.hapus);

router.get('/kelola/operator', auth, peran('admin'), kelolaOpC.daftar);
router.post('/kelola/operator', auth, peran('admin'), kelolaOpC.buat);
router.put('/kelola/operator/:id', auth, peran('admin'), kelolaOpC.ubah);

router.get('/ceklist', auth, ceklistC.daftar);
router.get('/ceklist-ringkasan', auth, ceklistC.ringkasan);
router.get('/ceklist/:id', auth, ceklistC.detail);
router.post('/ceklist', auth, peran('operator'), ceklistC.buat);
router.post('/ceklist/:id/setujui', auth, peran('pembimbing'), setujuC.setujui);

router.get('/ceklist/:id/foto', auth, fotoC.daftar);
router.post('/ceklist/:id/foto', auth, peran('operator'), badanFoto, fotoC.tambah);
router.get('/foto/:id', auth, fotoC.lihat);
router.delete('/foto/:id', auth, fotoC.hapus);

router.get('/ceklist/:id/foto-alat', auth, fotoAlatC.daftar);
router.put('/ceklist/:id/foto-alat/:alatId', auth, peran('operator'), badanFoto, fotoAlatC.simpan);
router.get('/foto-alat/:id', auth, fotoAlatC.lihat);
router.delete('/foto-alat/:id', auth, fotoAlatC.hapus);

router.get('/tanda-tangan/saya', auth, peran('pembimbing'), ttdC.lihat);
router.put('/tanda-tangan/saya', auth, peran('pembimbing'), ttdC.simpan);

router.get('/rekap', auth, ceklistC.rekap);

router.get('/export/csv', auth, exportC.csv);
router.get('/export/formulir', auth, exportC.formulir);
router.get('/export/pdf', auth, pdfC.formulir);
router.get('/export/foto', auth, fotoUnduhC.pdf);

router.get('/fk/alat', auth, fkC.alat);
router.get('/fk/alat/:id/kegiatan', auth, fkC.kegiatan);
router.get('/fk/ringkasan', auth, fkC.ringkasan);
router.get('/fk/ceklist', auth, fkC.daftar);
router.get('/fk/ceklist/:id', auth, fkC.detail);
router.post('/fk/ceklist', auth, peran('operator'), fkC.buat);
router.post('/fk/ceklist/:id/setujui', auth, peran('pembimbing'), fkLanjutC.setujui);
router.get('/fk/ceklist/:id/foto', auth, fkLanjutC.fotoDaftar);
router.post('/fk/ceklist/:id/foto', auth, peran('operator'), badanFoto, fkLanjutC.fotoTambah);
router.get('/fk/foto/:id', auth, fkLanjutC.fotoLihat);
router.delete('/fk/foto/:id', auth, fkLanjutC.fotoHapus);
router.get('/fk/export/pdf', auth, fkPdfC.pdf);
router.get('/fk/export/excel', auth, fkExcelC.excel);
router.get('/fk/dashboard', auth, peran('operator', 'pembimbing'), fkDashC.ringkasan);
router.get('/fk/temuan', auth, peran('operator', 'pembimbing'), fkDashC.temuan);
router.get('/fk/temuan/:id/riwayat', auth, peran('operator', 'pembimbing'), fkDashC.riwayatTemuan);
router.put('/fk/temuan/:id', auth, peran('pembimbing'), fkDashC.ubahTemuan);
router.get('/kelola/fk-jenis', auth, peran('admin'), fkKelolaC.jenis);
router.get('/kelola/fk-peralatan', auth, peran('admin'), fkKelolaC.daftar);
router.post('/kelola/fk-peralatan', auth, peran('admin'), fkKelolaC.buat);
router.put('/kelola/fk-peralatan/:id', auth, peran('admin'), fkKelolaC.ubah);
router.delete('/kelola/fk-peralatan/:id', auth, peran('admin'), fkKelolaC.hapus);
router.get('/hr/dashboard', auth, peran('operator', 'pembimbing'), hrDashC.ringkasan);
router.get('/hr/temuan', auth, peran('operator', 'pembimbing'), hrDashC.temuan);
router.get('/hr/temuan/:ceklistId/:alatId/riwayat', auth, peran('operator', 'pembimbing'), hrDashC.riwayatTemuan);
router.put('/hr/temuan/:ceklistId/:alatId', auth, peran('pembimbing'), hrDashC.ubahTemuan);

router.get('/log', auth, peran('admin'), logC.daftar);

module.exports = router;