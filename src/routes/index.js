const router = require('express').Router();
const { auth, peran } = require('../middleware/auth');
const authC = require('../controllers/authController');
const penggunaC = require('../controllers/penggunaController');
const peralatanC = require('../controllers/peralatanController');
const ceklistC = require('../controllers/ceklistController');
const exportC = require('../controllers/exportController');

router.post('/login', authC.login);

router.get('/peralatan', auth, peralatanC.daftar);

router.get('/pengguna', auth, penggunaC.daftar);
router.post('/pengguna', auth, peran('admin'), penggunaC.buat);

router.get('/ceklist', auth, ceklistC.daftar);
router.get('/ceklist/:id', auth, ceklistC.detail);
router.post('/ceklist', auth, peran('admin', 'petugas'), ceklistC.buat);

router.get('/rekap', auth, ceklistC.rekap);

router.get('/export/csv', auth, exportC.csv);
router.get('/export/formulir', auth, exportC.formulir);

module.exports = router;