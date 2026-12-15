exports.waktuWit = (utc) => {
  if (!utc) return null;
  const d = new Date(String(utc).replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return null;
  const teks = d.toLocaleString('en-GB', {
    timeZone: 'Asia/Jayapura',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return `${teks.replace(',', '')} WIT`;
};