const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_DATA_DIR = path.join(__dirname, '..', 'data');
const FALLBACK_DATA_DIR = path.join(os.tmpdir(), 'pangling-member-data');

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
    return preferred;
  }
  if (!fs.existsSync(FALLBACK_DATA_DIR)) {
    fs.mkdirSync(FALLBACK_DATA_DIR, { recursive: true });
  }
  const seedFile = path.join(DEFAULT_DATA_DIR, 'members.json');
  const fallbackFile = path.join(FALLBACK_DATA_DIR, 'members.json');
  if (fs.existsSync(seedFile) && !fs.existsSync(fallbackFile)) {
    try {
      fs.copyFileSync(seedFile, fallbackFile);
    } catch {
      // ignore seed copy error
    }
  }
  return FALLBACK_DATA_DIR;
}

const DATA_DIR = resolveDataDir();
const DB_FILE = path.join(DATA_DIR, 'members.json');
const TREATMENTS_FILE = path.join(DATA_DIR, 'treatments.json');

const DEFAULT_TREATMENTS = [
  { id: 'tr-facial', name: 'Facial Glow', price: 0 },
  { id: 'tr-peeling', name: 'Peeling', price: 0 },
  { id: 'tr-pdt', name: 'PDT', price: 0 },
  { id: 'tr-messobright', name: 'Messo Bright', price: 0 },
  { id: 'tr-microneedling', name: 'Microneedling', price: 0 },
  { id: 'tr-messo', name: 'Messo', price: 0 },
  { id: 'tr-babysoftskin', name: 'Baby Softskin', price: 0 },
];

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadAll() {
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

function saveAll(members) {
  writeJsonAtomic(DB_FILE, members);
}

function getMember(id) {
  const members = loadAll();
  return members[id] || null;
}

function saveMember(member) {
  const members = loadAll();
  members[member.id] = member;
  saveAll(members);
  return member;
}

function deleteMember(id) {
  const members = loadAll();
  if (!members[id]) return false;
  delete members[id];
  saveAll(members);
  return true;
}

function generateId(members) {
  let id;
  do {
    id = 'PG' + String(Math.floor(1000 + Math.random() * 9000));
  } while (members[id]);
  return id;
}

function loadTreatments() {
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

function saveTreatments(list) {
  writeJsonAtomic(TREATMENTS_FILE, list);
}

function addTreatment(name, price = 0) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return { error: 'Nama treatment wajib diisi' };
  const list = loadTreatments();
  if (list.some((t) => t.name.toLowerCase() === cleanName.toLowerCase())) {
    return { error: 'Treatment sudah ada di master' };
  }
  const item = {
    id: 'tr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    name: cleanName,
    price: Math.max(0, Math.round(Number(price) || 0)),
  };
  list.push(item);
  saveTreatments(list);
  return { treatment: item, treatments: list };
}

function deleteTreatment(id) {
  const list = loadTreatments();
  const next = list.filter((t) => t.id !== id);
  if (next.length === list.length) return null;
  saveTreatments(next);
  return next;
}

module.exports = {
  DB_FILE,
  TREATMENTS_FILE,
  loadAll,
  saveAll,
  getMember,
  saveMember,
  deleteMember,
  generateId,
  loadTreatments,
  addTreatment,
  deleteTreatment,
};
