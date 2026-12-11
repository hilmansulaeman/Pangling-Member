const XLSX = require('xlsx');
const {
  REWARD,
  PER,
  SLOTS,
  cardInfo,
  normalizePhone,
  computeStampHistory,
  todayStr,
} = require('./loyalty');
const { generateId } = require('./store');

function parseAmount(val) {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.round(val));
  }
  const digits = String(val ?? '').replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

function parseExcelDate(val) {
  if (!val) return todayStr();
  if (typeof val === 'number' && val > 20000 && val < 90000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
  return todayStr();
}

function normalizeHeader(h) {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[._\-\/]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function pickField(row, candidates) {
  for (const key of Object.keys(row)) {
    const norm = normalizeHeader(key);
    if (candidates.includes(norm)) {
      return row[key];
    }
  }
  return '';
}

function buildTemplateBuffer() {
  const wb = XLSX.utils.book_new();
  const sampleRows = [
    {
      'ID Member': 'PG1001',
      Nama: 'Siti Rahmawati',
      'No HP': '081234567890',
      Alamat: 'Jl. Melati No. 12',
      Tanggal: todayStr(),
      Nominal: 2000000,
      'Treatment / Catatan': 'Facial + Peeling',
    },
    {
      'ID Member': '',
      Nama: 'Dewi Lestari',
      'No HP': '081987654321',
      Alamat: 'Jl. Kenanga No. 5',
      Tanggal: todayStr(),
      Nominal: 1500000,
      'Treatment / Catatan': 'Messo Bright',
    },
  ];

  const wsData = XLSX.utils.json_to_sheet(sampleRows);
  wsData['!cols'] = [
    { wch: 12 },
    { wch: 22 },
    { wch: 16 },
    { wch: 24 },
    { wch: 14 },
    { wch: 14 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, wsData, 'Input Transaksi & Stamp');

  const guideRows = [
    { Kolom: 'ID Member', Keterangan: 'Opsional. Jika diisi dan cocok, transaksi ditambahkan ke member tersebut. Jika kosong, sistem mencocokkan No HP atau membuat member baru.' },
    { Kolom: 'Nama', Keterangan: 'Wajib untuk member baru. Nama lengkap pelanggan.' },
    { Kolom: 'No HP', Keterangan: 'Opsional tapi disarankan (untuk WhatsApp dan pencocokan member otomatis).' },
    { Kolom: 'Alamat', Keterangan: 'Opsional. Alamat pelanggan.' },
    { Kolom: 'Tanggal', Keterangan: 'Format YYYY-MM-DD (misal 2026-12-10) atau DD/MM/YYYY. Jika kosong, diisi tanggal hari ini.' },
    { Kolom: 'Nominal', Keterangan: 'Nominal transaksi dalam Rupiah (misal 2000000). Setiap kelipatan Rp1.000.000 otomatis mendapat 1 stamp.' },
    { Kolom: 'Treatment / Catatan', Keterangan: 'Opsional. Nama treatment atau catatan kasir.' },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 22 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function inDateRange(dateStr, from, to) {
  const d = String(dateStr || '').slice(0, 10);
  if (!d) return !from && !to;
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

function buildExportBuffer(membersMap, options = {}) {
  const from = String(options.from || '').trim();
  const to = String(options.to || '').trim();
  const rewardMap = options.rewards && typeof options.rewards === 'object' ? options.rewards : REWARD;
  const members = Object.values(membersMap).sort((a, b) =>
    (b.updated || '').localeCompare(a.updated || '')
  );

  const summaryRows = members.map((m) => {
    const { total, card, filled } = cardInfo(m);
    const spend = (m.tx || []).reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
    const claimed = m.claimed || {};
    const ready = [];
    for (let c = 1; c <= card; c++) {
      for (const n in rewardMap) {
        if ((c < card || Number(n) <= filled) && !claimed[`${c}-${n}`]) {
          ready.push(rewardMap[n]);
        }
      }
    }
    return {
      'ID Member': m.id,
      Nama: m.name,
      'No HP': m.hp || '',
      Alamat: m.addr || '',
      'Kartu Aktif': card,
      'Stamp Kartu Ini': `${filled}/${SLOTS}`,
      'Total Stamp': total,
      'Total Belanja': spend,
      'Reward Siap Klaim': ready.join(', '),
      'Terakhir Update': m.updated ? m.updated.slice(0, 10) : m.created || '',
    };
  });

  const historyRows = [];
  const claimRows = [];

  for (const m of members) {
    const events = computeStampHistory(m, rewardMap).slice().reverse();
    for (const ev of events) {
      if (!inDateRange(ev.date, from, to)) continue;
      historyRows.push({
        Tanggal: ev.date,
        'Waktu Input': ev.createdAt ? ev.createdAt.replace('T', ' ').slice(0, 19) : '',
        'ID Member': m.id,
        'Nama Member': m.name,
        'No HP': m.hp || '',
        Nominal: ev.amount,
        'Stamp Didapat': ev.stamps,
        'Stamp Sebelum': ev.beforeTotal,
        'Stamp Sesudah': ev.afterTotal,
        'Kartu Ke': ev.card,
        'Reward Terbuka': ev.unlockedRewards.map((r) => r.reward).join(', '),
        'Treatment / Catatan': ev.note,
        Sumber: ev.source === 'excel' ? 'Import Excel' : 'Input Kasir',
      });
    }

    const claimed = m.claimed || {};
    for (const key of Object.keys(claimed)) {
      if (!inDateRange(claimed[key], from, to)) continue;
      const [cStr, nStr] = key.split('-');
      claimRows.push({
        'Tanggal Klaim': claimed[key],
        'ID Member': m.id,
        'Nama Member': m.name,
        'Kartu Ke': Number(cStr),
        'Stamp Ke': Number(nStr),
        'Nama Reward': rewardMap[nStr] || key,
      });
    }
  }

  historyRows.sort((a, b) => (b.Tanggal + b['Waktu Input']).localeCompare(a.Tanggal + a['Waktu Input']));
  claimRows.sort((a, b) => String(b['Tanggal Klaim']).localeCompare(String(a['Tanggal Klaim'])));

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(
    summaryRows.length
      ? summaryRows
      : [{ 'ID Member': '', Nama: '', 'No HP': '', Alamat: '', 'Kartu Aktif': '', 'Stamp Kartu Ini': '', 'Total Stamp': '', 'Total Belanja': '', 'Reward Siap Klaim': '', 'Terakhir Update': '' }]
  );
  wsSummary['!cols'] = [
    { wch: 12 }, { wch: 22 }, { wch: 16 }, { wch: 24 },
    { wch: 12 }, { wch: 16 }, { wch: 12 }, { wch: 16 }, { wch: 28 }, { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan Member');

  const wsHistory = XLSX.utils.json_to_sheet(
    historyRows.length
      ? historyRows
      : [{ Tanggal: '', 'Waktu Input': '', 'ID Member': '', 'Nama Member': '', 'No HP': '', Nominal: '', 'Stamp Didapat': '', 'Stamp Sebelum': '', 'Stamp Sesudah': '', 'Kartu Ke': '', 'Reward Terbuka': '', 'Treatment / Catatan': '', Sumber: '' }]
  );
  wsHistory['!cols'] = [
    { wch: 12 }, { wch: 20 }, { wch: 12 }, { wch: 22 }, { wch: 16 },
    { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 24 }, { wch: 24 }, { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsHistory, 'Riwayat Stamp & Transaksi');

  const wsClaims = XLSX.utils.json_to_sheet(
    claimRows.length
      ? claimRows
      : [{ 'Tanggal Klaim': '', 'ID Member': '', 'Nama Member': '', 'Kartu Ke': '', 'Stamp Ke': '', 'Nama Reward': '' }]
  );
  wsClaims['!cols'] = [
    { wch: 14 }, { wch: 12 }, { wch: 22 }, { wch: 10 }, { wch: 10 }, { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsClaims, 'Riwayat Klaim Reward');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function parseImportBuffer(buffer, currentMembers) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return { rows: [], errors: ['File Excel kosong atau tidak memiliki sheet.'] };
  }
  const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });
  if (!rawRows.length) {
    return { rows: [], errors: ['Sheet pertama kosong (tidak ada baris data).'] };
  }

  // Clone working map so preview & matching are accurate across multiple rows for the same new/existing member
  const working = JSON.parse(JSON.stringify(currentMembers));
  const phoneIndex = {};
  for (const m of Object.values(working)) {
    const p = normalizePhone(m.hp);
    if (p) phoneIndex[p] = m.id;
  }

  const parsedRows = [];
  const errors = [];

  rawRows.forEach((raw, idx) => {
    const rowNum = idx + 2;
    const rawId = String(pickField(raw, ['id', 'id member', 'member id', 'kode', 'kode member']) || '').trim().toUpperCase();
    const name = String(pickField(raw, ['nama', 'name', 'nama member', 'pelanggan', 'customer']) || '').trim();
    const hp = String(pickField(raw, ['no hp', 'hp', 'wa', 'whatsapp', 'telepon', 'telp', 'phone', 'no wa']) || '').trim();
    const addr = String(pickField(raw, ['alamat', 'address']) || '').trim();
    const dateVal = pickField(raw, ['tanggal', 'tgl', 'date', 'tanggal transaksi']);
    const amountVal = pickField(raw, ['nominal', 'amount', 'jumlah', 'total', 'harga', 'transaksi', 'nilai']);
    const note = String(pickField(raw, ['treatment catatan', 'catatan', 'treatment', 'keterangan', 'note', 'notes']) || '').trim();
    const explicitStamps = pickField(raw, ['stamp', 'stamps', 'jumlah stamp']);

    if (!rawId && !name && !hp && !amountVal) {
      return; // skip completely blank rows
    }

    const amount = parseAmount(amountVal);
    const stamps = explicitStamps !== '' && explicitStamps !== null && explicitStamps !== undefined
      ? Math.max(0, Math.floor(Number(explicitStamps) || 0))
      : Math.floor(amount / PER);
    const date = parseExcelDate(dateVal);

    let targetMember = rawId && working[rawId] ? working[rawId] : null;
    if (!targetMember && hp) {
      const normP = normalizePhone(hp);
      if (normP && phoneIndex[normP]) {
        targetMember = working[phoneIndex[normP]];
      }
    }
    if (!targetMember && name) {
      targetMember = Object.values(working).find(
        (m) => m.name.trim().toLowerCase() === name.toLowerCase()
      ) || null;
    }

    if (!targetMember && !name) {
      errors.push(`Baris ${rowNum}: Nama atau ID Member yang valid wajib diisi.`);
      return;
    }

    let action = 'update';
    if (!targetMember) {
      action = 'create';
      const newId = rawId && !working[rawId] ? rawId : generateId(working);
      targetMember = {
        id: newId,
        name,
        hp,
        addr,
        tx: [],
        claimed: {},
        created: date,
        updated: new Date().toISOString(),
      };
      working[newId] = targetMember;
      const normP = normalizePhone(hp);
      if (normP) phoneIndex[normP] = newId;
    } else {
      if (hp && !targetMember.hp) targetMember.hp = hp;
      if (addr && !targetMember.addr) targetMember.addr = addr;
    }

    const hasTx = amount > 0 || stamps > 0 || note !== '';
    if (hasTx) {
      targetMember.tx = targetMember.tx || [];
      targetMember.tx.push({
        id: `${Date.now().toString(36)}-${idx}`,
        date,
        createdAt: new Date().toISOString(),
        amount,
        stamps,
        note: note || 'Import Excel',
        source: 'excel',
      });
      targetMember.updated = new Date().toISOString();
    }

    parsedRows.push({
      rowNum,
      action,
      memberId: targetMember.id,
      memberName: targetMember.name,
      hp: targetMember.hp || '',
      date,
      amount,
      stamps,
      note: note || (hasTx ? 'Import Excel' : 'Daftar member saja'),
      hasTx,
    });
  });

  return {
    rows: parsedRows,
    errors,
    nextMembers: working,
  };
}

module.exports = {
  buildTemplateBuffer,
  buildExportBuffer,
  parseImportBuffer,
};
