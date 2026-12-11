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

function saveAll(members) {
  ensureDir();
  const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(members, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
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

module.exports = {
  DB_FILE,
  loadAll,
  saveAll,
  getMember,
  saveMember,
  deleteMember,
  generateId,
};
