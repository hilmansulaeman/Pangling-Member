const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { REWARD: DEFAULT_REWARD, SLOTS } = require('./loyalty');

const DEFAULT_DATA_DIR = path.join(__dirname, '..', 'data');
const FALLBACK_DATA_DIR = path.join(os.tmpdir(), 'pangling-member-data');
const KV_URL = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const USE_KV = Boolean(KV_URL && KV_TOKEN);
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  '';
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);
const SUPABASE_TABLE = process.env.SUPABASE_TABLE || 'pangling_store';
const KV_MEMBERS_KEY = 'pangling:members';
const KV_TREATMENTS_KEY = 'pangling:treatments';
const KV_REWARDS_KEY = 'pangling:rewards';
const STORE_KEYS = {
  members: 'members',
  treatments: 'treatments',
  rewards: 'rewards',
};

function isDirWritable(dir) {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.accessSync(dir, fs.constants.W_OK);
    const probe = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, '', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveDataDir() {
  const preferred = process.env.DATA_DIR || DEFAULT_DATA_DIR;
  if (isDirWritable(preferred)) {
    return { dir: preferred, ephemeral: false };
  }
  if (!fs.existsSync(FALLBACK_DATA_DIR)) {
    fs.mkdirSync(FALLBACK_DATA_DIR, { recursive: true });
  }
  return { dir: FALLBACK_DATA_DIR, ephemeral: true };
}

const resolved = resolveDataDir();
const DATA_DIR = resolved.dir;
const STORAGE_MODE = USE_SUPABASE
  ? 'supabase'
  : USE_KV
    ? 'kv'
    : resolved.ephemeral
      ? 'tmp-ephemeral'
      : 'local-file';
const DB_FILE = path.join(DATA_DIR, 'members.json');
const TREATMENTS_FILE = path.join(DATA_DIR, 'treatments.json');
const REWARDS_FILE = path.join(DATA_DIR, 'rewards.json');

const DEFAULT_TREATMENTS = [
  { id: 'tr-facial', name: 'Facial Glow', price: 0 },
  { id: 'tr-peeling', name: 'Peeling', price: 0 },
  { id: 'tr-pdt', name: 'PDT', price: 0 },
  { id: 'tr-messobright', name: 'Messo Bright', price: 0 },
  { id: 'tr-microneedling', name: 'Microneedling', price: 0 },
  { id: 'tr-messo', name: 'Messo', price: 0 },
  { id: 'tr-babysoftskin', name: 'Baby Softskin', price: 0 },
];

async function supabaseGet(key) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/${encodeURIComponent(SUPABASE_TABLE)}?select=value&key=eq.${encodeURIComponent(key)}`,
    {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
      },
    }
  );
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    throw new Error(`Supabase get failed (${res.status}): ${msg || res.statusText}`);
  }
  const rows = await res.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  return rows[0].value ?? null;
}

async function supabaseSet(key, value) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/${encodeURIComponent(SUPABASE_TABLE)}?on_conflict=key`,
    {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        key,
        value,
        updated_at: new Date().toISOString(),
      }),
    }
  );
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    throw new Error(`Supabase set failed (${res.status}): ${msg || res.statusText}`);
  }
}

async function kvGet(key) {
  const res = await fetch(`${KV_URL}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${KV_TOKEN}` },
  });
  if (!res.ok) {
    throw new Error(`KV get failed (${res.status})`);
  }
  const data = await res.json();
  if (data.result === null || data.result === undefined) return null;
  if (typeof data.result === 'string') {
    return JSON.parse(data.result);
  }
  return data.result;
}

async function kvSet(key, value) {
  const res = await fetch(`${KV_URL}/set/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KV_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(value),
  });
  if (!res.ok) {
    throw new Error(`KV set failed (${res.status})`);
  }
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

async function loadAll() {
  if (USE_SUPABASE) {
    const parsed = await supabaseGet(STORE_KEYS.members);
    return parsed && typeof parsed === 'object' ? parsed : {};
  }
  if (USE_KV) {
    const parsed = await kvGet(KV_MEMBERS_KEY);
    return parsed && typeof parsed === 'object' ? parsed : {};
  }
  ensureDir();
  if (!fs.existsSync(DB_FILE)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    console.error('Failed to read members.json:', err);
    return {};
  }
}

function writeJsonAtomic(filePath, data) {
  ensureDir();
  const tmpFile = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpFile, filePath);
}

async function saveAll(members) {
  if (USE_SUPABASE) {
    await supabaseSet(STORE_KEYS.members, members);
    return;
  }
  if (USE_KV) {
    await kvSet(KV_MEMBERS_KEY, members);
    return;
  }
  writeJsonAtomic(DB_FILE, members);
}

async function getMember(id) {
  const members = await loadAll();
  return members[id] || null;
}

async function saveMember(member) {
  const members = await loadAll();
  members[member.id] = member;
  await saveAll(members);
  return member;
}

async function deleteMember(id) {
  const members = await loadAll();
  if (!members[id]) return false;
  delete members[id];
  await saveAll(members);
  return true;
}

function generateId(members) {
  let id;
  do {
    id = 'PG' + String(Math.floor(1000 + Math.random() * 9000));
  } while (members[id]);
  return id;
}

async function loadTreatments() {
  if (USE_SUPABASE) {
    const parsed = await supabaseGet(STORE_KEYS.treatments);
    return Array.isArray(parsed) ? parsed : [...DEFAULT_TREATMENTS];
  }
  if (USE_KV) {
    const parsed = await kvGet(KV_TREATMENTS_KEY);
    return Array.isArray(parsed) ? parsed : [...DEFAULT_TREATMENTS];
  }
  ensureDir();
  if (!fs.existsSync(TREATMENTS_FILE)) {
    return [...DEFAULT_TREATMENTS];
  }
  try {
    const raw = fs.readFileSync(TREATMENTS_FILE, 'utf8');
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [...DEFAULT_TREATMENTS];
  } catch (err) {
    console.error('Failed to read treatments.json:', err);
    return [...DEFAULT_TREATMENTS];
  }
}

async function saveTreatments(list) {
  if (USE_SUPABASE) {
    await supabaseSet(STORE_KEYS.treatments, list);
    return;
  }
  if (USE_KV) {
    await kvSet(KV_TREATMENTS_KEY, list);
    return;
  }
  writeJsonAtomic(TREATMENTS_FILE, list);
}

async function addTreatment(name, price = 0) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return { error: 'Nama treatment wajib diisi' };
  const list = await loadTreatments();
  if (list.some((t) => t.name.toLowerCase() === cleanName.toLowerCase())) {
    return { error: 'Treatment sudah ada di master' };
  }
  const item = {
    id: 'tr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    name: cleanName,
    price: Math.max(0, Math.round(Number(price) || 0)),
  };
  list.push(item);
  await saveTreatments(list);
  return { treatment: item, treatments: list };
}

async function deleteTreatment(id) {
  const list = await loadTreatments();
  const next = list.filter((t) => t.id !== id);
  if (next.length === list.length) return null;
  await saveTreatments(next);
  return next;
}

function normalizeRewardsMap(input) {
  const out = {};
  if (!input || typeof input !== 'object') return { ...DEFAULT_REWARD };
  for (let s = 1; s <= SLOTS; s++) {
    const val = String(input[s] ?? input[String(s)] ?? '').trim();
    if (val) out[s] = val;
  }
  return out;
}

async function loadRewards() {
  if (USE_SUPABASE) {
    const parsed = await supabaseGet(STORE_KEYS.rewards);
    return parsed && typeof parsed === 'object' ? normalizeRewardsMap(parsed) : { ...DEFAULT_REWARD };
  }
  if (USE_KV) {
    const parsed = await kvGet(KV_REWARDS_KEY);
    return parsed && typeof parsed === 'object' ? normalizeRewardsMap(parsed) : { ...DEFAULT_REWARD };
  }
  ensureDir();
  if (!fs.existsSync(REWARDS_FILE)) {
    return { ...DEFAULT_REWARD };
  }
  try {
    const raw = fs.readFileSync(REWARDS_FILE, 'utf8');
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? normalizeRewardsMap(parsed) : { ...DEFAULT_REWARD };
  } catch (err) {
    console.error('Failed to read rewards.json:', err);
    return { ...DEFAULT_REWARD };
  }
}

async function saveRewards(input) {
  const clean = normalizeRewardsMap(input);
  if (USE_SUPABASE) {
    await supabaseSet(STORE_KEYS.rewards, clean);
    return clean;
  }
  if (USE_KV) {
    await kvSet(KV_REWARDS_KEY, clean);
    return clean;
  }
  writeJsonAtomic(REWARDS_FILE, clean);
  return clean;
}

module.exports = {
  DB_FILE,
  TREATMENTS_FILE,
  REWARDS_FILE,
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
};
