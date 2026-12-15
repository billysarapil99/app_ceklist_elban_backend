const AWAL = 'data:image/png;base64,';
const POLA = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

exports.ttdValid = (gambar) => {
  if (typeof gambar !== 'string' || gambar.length > 300000 || !POLA.test(gambar)) return false;
  const kepala = Buffer.from(gambar.slice(AWAL.length, AWAL.length + 16), 'base64');
  return kepala.subarray(0, 4).toString('hex') === '89504e47';
};