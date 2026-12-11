const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const XLSX = require('xlsx');

const app = require('../server');
const { DB_FILE, TREATMENTS_FILE, REWARDS_FILE } = require('../lib/store');

let server;
let baseUrl;
let backupData = null;
let backupTreatments = null;
let backupRewards = null;

function request(method, urlPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(baseUrl + urlPath, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const ct = res.headers['content-type'] || '';
        const parsed = ct.includes('application/json')
          ? JSON.parse(buf.toString('utf8'))
          : buf;
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test.before(async () => {
  if (fs.existsSync(DB_FILE)) {
    backupData = fs.readFileSync(DB_FILE, 'utf8');
  }
  if (fs.existsSync(TREATMENTS_FILE)) {
    backupTreatments = fs.readFileSync(TREATMENTS_FILE, 'utf8');
  }
  if (fs.existsSync(REWARDS_FILE)) {
    backupRewards = fs.readFileSync(REWARDS_FILE, 'utf8');
  }
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, '{}', 'utf8');

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (backupData !== null) {
    fs.writeFileSync(DB_FILE, backupData, 'utf8');
  } else if (fs.existsSync(DB_FILE)) {
    fs.unlinkSync(DB_FILE);
  }
  if (backupTreatments !== null) {
    fs.writeFileSync(TREATMENTS_FILE, backupTreatments, 'utf8');
  } else if (fs.existsSync(TREATMENTS_FILE)) {
    fs.unlinkSync(TREATMENTS_FILE);
  }
  if (backupRewards !== null) {
    fs.writeFileSync(REWARDS_FILE, backupRewards, 'utf8');
  } else if (fs.existsSync(REWARDS_FILE)) {
    fs.unlinkSync(REWARDS_FILE);
  }
});

test('Full flow: no-login member, stamp history, and Excel import/export', async () => {
  const health = await request('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.auth, 'none');

  // 1. Create member
  const created = await request(
    'POST',
    '/api/members',
    JSON.stringify({ name: 'Rina', hp: '08123456789', addr: 'Bandung' }),
    { 'Content-Type': 'application/json' }
  );
  assert.equal(created.status, 201);
  const memberId = created.body.member.id;
  assert.match(memberId, /^PG\d{4}$/);

  // 2. Add transaction -> 2 stamps -> unlocks FREE FACIAL
  const txRes = await request(
    'POST',
    `/api/members/${memberId}/transactions`,
    JSON.stringify({ amount: 2500000, date: '2026-12-10', note: 'Facial Glow' }),
    { 'Content-Type': 'application/json' }
  );
  assert.equal(txRes.status, 201);
  assert.equal(txRes.body.transaction.stamps, 2);
  assert.equal(txRes.body.unlockedRewards[0].reward, 'FREE FACIAL');

  // 3. Check per-user stamp history
  const mHist = await request('GET', `/api/members/${memberId}/history`);
  assert.equal(mHist.status, 200);
  assert.equal(mHist.body.history.length, 1);
  assert.equal(mHist.body.history[0].afterTotal, 2);

  // 4. Download template
  const tpl = await request('GET', '/api/excel/template');
  assert.equal(tpl.status, 200);
  const tplWb = XLSX.read(tpl.body, { type: 'buffer' });
  assert.ok(tplWb.SheetNames.includes('Input Transaksi & Stamp'));

  // 5. Upload Excel import (multipart/form-data)
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    {
      'ID Member': memberId,
      Nama: 'Rina',
      Tanggal: '2026-12-11',
      Nominal: 2000000,
      'Treatment / Catatan': 'PDT Treatment',
    },
    {
      Nama: 'Sari Baru',
      'No HP': '081122334455',
      Tanggal: '2026-12-11',
      Nominal: 1000000,
      'Treatment / Catatan': 'Peeling',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const boundary = '----PanglingTestBoundary';
  const partHeader = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="import.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`
  );
  const partFooter = Buffer.from(`\r\n--${boundary}--\r\n`);
  const multipartBody = Buffer.concat([partHeader, xlsxBuf, partFooter]);

  const imp = await request('POST', '/api/excel/import', multipartBody, {
    'Content-Type': `multipart/form-data; boundary=${boundary}`,
    'Content-Length': multipartBody.length,
  });
  assert.equal(imp.status, 200);
  assert.equal(imp.body.summary.totalRows, 2);
  assert.equal(imp.body.summary.createdMembers, 1);
  assert.equal(imp.body.summary.totalStampsAdded, 3);

  // 6. Global history should have 3 stamp events total
  const gHist = await request('GET', '/api/history?onlyStamped=1');
  assert.equal(gHist.status, 200);
  assert.equal(gHist.body.history.length, 3);

  // 7. Export Excel should have 3 sheets and reflect imported data
  const exp = await request('GET', '/api/excel/export');
  assert.equal(exp.status, 200);
  const expWb = XLSX.read(exp.body, { type: 'buffer' });
  assert.deepEqual(expWb.SheetNames, [
    'Ringkasan Member',
    'Riwayat Stamp & Transaksi',
    'Riwayat Klaim Reward',
  ]);

  // 8. Export Excel with date range filter
  const expFiltered = await request('GET', '/api/excel/export?from=2026-12-11&to=2026-12-11');
  assert.equal(expFiltered.status, 200);
  const expFilteredWb = XLSX.read(expFiltered.body, { type: 'buffer' });
  const filteredTx = XLSX.utils.sheet_to_json(expFilteredWb.Sheets['Riwayat Stamp & Transaksi']);
  assert.equal(filteredTx.length, 2);
  assert.ok(filteredTx.every((r) => r.Tanggal === '2026-12-11'));

  // 9. Delete transaction and delete member
  const delTx = await request(
    'DELETE',
    `/api/members/${memberId}/transactions/${txRes.body.transaction.id}`
  );
  assert.equal(delTx.status, 200);
  assert.equal(delTx.body.member.tx.length, 1);

  const delMember = await request('DELETE', `/api/members/${memberId}`);
  assert.equal(delMember.status, 200);
  assert.equal(delMember.body.ok, true);

  // 10. Master treatments CRUD
  const listTr = await request('GET', '/api/treatments');
  assert.equal(listTr.status, 200);
  assert.ok(Array.isArray(listTr.body.treatments) && listTr.body.treatments.length > 0);

  const addTr = await request(
    'POST',
    '/api/treatments',
    JSON.stringify({ name: 'Laser Carbon', price: 1500000 }),
    { 'Content-Type': 'application/json' }
  );
  assert.equal(addTr.status, 201);
  assert.equal(addTr.body.treatment.name, 'Laser Carbon');
  assert.equal(addTr.body.treatment.price, 1500000);

  const dupTr = await request(
    'POST',
    '/api/treatments',
    JSON.stringify({ name: 'laser carbon' }),
    { 'Content-Type': 'application/json' }
  );
  assert.equal(dupTr.status, 400);

  const delTr = await request('DELETE', `/api/treatments/${addTr.body.treatment.id}`);
  assert.equal(delTr.status, 200);
  assert.equal(delTr.body.ok, true);

  // 11. Card rewards config GET/PUT
  const getRw = await request('GET', '/api/rewards');
  assert.equal(getRw.status, 200);
  assert.equal(getRw.body.rewards['2'], 'FREE FACIAL');

  const putRw = await request(
    'PUT',
    '/api/rewards',
    JSON.stringify({ rewards: { ...getRw.body.rewards, 2: 'FACIAL GLOW' } }),
    { 'Content-Type': 'application/json' }
  );
  assert.equal(putRw.status, 200);
  assert.equal(putRw.body.rewards['2'], 'FACIAL GLOW');
});
