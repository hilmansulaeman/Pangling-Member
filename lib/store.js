const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', 'data');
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
