const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

// Load local .env if present (without overriding existing env vars)
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}
const multer = require('multer');
const {
  PER,
  cardInfo,
  computeStampHistory,
  getUnlockedRewardsRange,
  todayStr,
} = require('./lib/loyalty');
const {
  STORAGE_MODE,
  loadAll,
  saveAll,
  getMember,
  saveMember,
  deleteMember,
  generateId,
  loadTreatments,
  addTreatment,
  deleteTreatment,
  loadRewards,
  saveRewards,
} = require('./lib/store');
const {
  buildTemplateBuffer,
  buildExportBuffer,
  parseImportBuffer,
} = require('./lib/excel');

const app = express();
const PORT = Number(process.env.PORT) || 3456;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'pangling-member', auth: 'none', storage: STORAGE_MODE });
});

app.get('/api/treatments', async (_req, res) => {
  res.json({ treatments: await loadTreatments() });
});

app.post('/api/treatments', async (req, res) => {
  const result = await addTreatment(req.body?.name, req.body?.price);
  if (result.error) return res.status(400).json({ error: result.error });
  res.status(201).json(result);
});

app.delete('/api/treatments/:id', async (req, res) => {
  const next = await deleteTreatment(req.params.id);
  if (!next) return res.status(404).json({ error: 'Treatment tidak ditemukan' });
  res.json({ ok: true, treatments: next });
});

app.get('/api/rewards', async (_req, res) => {
  res.json({ rewards: await loadRewards() });
});

app.put('/api/rewards', async (req, res) => {
  const rewards = await saveRewards(req.body?.rewards);
  res.json({ ok: true, rewards });
});

app.get('/api/members', async (_req, res) => {
  const members = await loadAll();
  res.json({ members });
});

app.get('/api/members/:id', async (req, res) => {
  const m = await getMember(req.params.id);
  if (!m) return res.status(404).json({ error: 'Member tidak ditemukan' });
  const rewards = await loadRewards();
  res.json({
    member: m,
    cardInfo: cardInfo(m),
    history: computeStampHistory(m, rewards),
    rewards,
  });
});

app.post('/api/members', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nama wajib diisi' });

  const members = await loadAll();
  const id = generateId(members);
  const member = {
    id,
    name,
    hp: String(req.body?.hp || '').trim(),
    addr: String(req.body?.addr || '').trim(),
    tx: [],
    claimed: {},
    created: todayStr(),
    updated: new Date().toISOString(),
  };
  await saveMember(member);
  res.status(201).json({ member });
});

app.put('/api/members/:id', async (req, res) => {
  const existing = await getMember(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Member tidak ditemukan' });

  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nama wajib diisi' });

  const updated = {
    ...existing,
    name,
    hp: String(req.body?.hp || '').trim(),
    addr: String(req.body?.addr || '').trim(),
    updated: new Date().toISOString(),
  };
  await saveMember(updated);
  res.json({ member: updated });
});

app.delete('/api/members/:id', async (req, res) => {
  const ok = await deleteMember(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Member tidak ditemukan' });
  res.json({ ok: true });
});

app.post('/api/members/:id/transactions', async (req, res) => {
  const existing = await getMember(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Member tidak ditemukan' });

  const amount = Math.max(0, Math.round(Number(req.body?.amount) || 0));
  if (!amount) return res.status(400).json({ error: 'Nominal transaksi harus lebih dari 0' });

  const stamps = Math.floor(amount / PER);
  const before = cardInfo(existing).total;
  const after = before + stamps;
  const rewards = await loadRewards();
  const unlocked = getUnlockedRewardsRange(before, after, rewards);

  const txItem = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    date: String(req.body?.date || '').trim() || todayStr(),
    createdAt: new Date().toISOString(),
    amount,
    stamps,
    note: String(req.body?.note || '').trim(),
    source: 'manual',
  };

  const updated = {
    ...existing,
    tx: [...(existing.tx || []), txItem],
    updated: new Date().toISOString(),
  };
  await saveMember(updated);
  res.status(201).json({
    member: updated,
    transaction: txItem,
    unlockedRewards: unlocked,
  });
});

app.delete('/api/members/:id/transactions/:txId', async (req, res) => {
  const existing = await getMember(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Member tidak ditemukan' });

  const updated = {
    ...existing,
    tx: (existing.tx || []).filter((t) => t.id !== req.params.txId),
    updated: new Date().toISOString(),
  };
  await saveMember(updated);
  res.json({ member: updated });
});

app.post('/api/members/:id/rewards/claim', async (req, res) => {
  const existing = await getMember(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Member tidak ditemukan' });

  const key = String(req.body?.key || '').trim();
  if (!key) return res.status(400).json({ error: 'Key reward wajib diisi' });

  const updated = {
    ...existing,
    claimed: { ...(existing.claimed || {}), [key]: todayStr() },
    updated: new Date().toISOString(),
  };
  await saveMember(updated);
  res.json({ member: updated });
});

app.post('/api/members/:id/rewards/unclaim', async (req, res) => {
  const existing = await getMember(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Member tidak ditemukan' });

  const key = String(req.body?.key || '').trim();
  const claimed = { ...(existing.claimed || {}) };
  delete claimed[key];

  const updated = {
    ...existing,
    claimed,
    updated: new Date().toISOString(),
  };
  await saveMember(updated);
  res.json({ member: updated });
});

app.get('/api/members/:id/history', async (req, res) => {
  const existing = await getMember(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Member tidak ditemukan' });
  const rewards = await loadRewards();
  res.json({
    memberId: existing.id,
    memberName: existing.name,
    cardInfo: cardInfo(existing),
    history: computeStampHistory(existing, rewards),
  });
});

app.get('/api/history', async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const onlyStamped = req.query.onlyStamped === '1';
  const [allMembers, rewards] = await Promise.all([loadAll(), loadRewards()]);
  const members = Object.values(allMembers);

  let events = [];
  for (const m of members) {
    events = events.concat(computeStampHistory(m, rewards));
  }

  if (onlyStamped) {
    events = events.filter((e) => e.stamps > 0);
  }
  if (q) {
    events = events.filter((e) =>
      [e.memberName, e.memberId, e.memberHp, e.note].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    );
  }

  events.sort((a, b) => {
    const ka = `${a.date}|${a.createdAt || ''}`;
    const kb = `${b.date}|${b.createdAt || ''}`;
    return kb.localeCompare(ka);
  });

  res.json({ history: events });
});

app.get('/api/excel/template', (_req, res) => {
  const buf = buildTemplateBuffer();
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="template-pangling-member.xlsx"'
  );
  res.send(buf);
});

app.get('/api/excel/export', async (req, res) => {
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  const [members, rewards] = await Promise.all([loadAll(), loadRewards()]);
  const buf = buildExportBuffer(members, { from, to, rewards });
  const suffix = from || to ? `${from || 'awal'}-sd-${to || 'akhir'}` : todayStr();
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="laporan-pangling-member-${suffix}.xlsx"`
  );
  res.send(buf);
});

app.post('/api/excel/import', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'File Excel belum dipilih.' });
  }
  const previewOnly = req.query.preview === '1';
  const current = await loadAll();
  const result = parseImportBuffer(req.file.buffer, current);

  if (result.errors.length && !result.rows.length) {
    return res.status(400).json({ error: result.errors[0], errors: result.errors });
  }

  if (!previewOnly && result.nextMembers) {
    await saveAll(result.nextMembers);
  }

  const totalStamps = result.rows.reduce((acc, r) => acc + r.stamps, 0);
  const createdCount = result.rows.filter((r) => r.action === 'create').length;

  res.json({
    ok: true,
    preview: previewOnly,
    summary: {
      totalRows: result.rows.length,
      createdMembers: createdCount,
      totalStampsAdded: totalStamps,
      errorCount: result.errors.length,
    },
    rows: result.rows,
    errors: result.errors,
  });
});

// Public member view route (no login needed)
app.get('/member/:id', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, _next) => {
  console.error(err);
  if (req.path.startsWith('/api/')) {
    return res.status(err.status || 500).json({
      error: err.message || 'Terjadi kesalahan pada server',
    });
  }
  res.status(err.status || 500).send('Terjadi kesalahan pada server');
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Pangling Member website running at http://localhost:${PORT}`);
  });
}

module.exports = app;
