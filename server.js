const express = require('express');
const path = require('path');
const fs = require('fs');

// Загрузка переменных из файла .env (если есть) — без внешних зависимостей
const envFile = path.join(__dirname, '.env');
if(fs.existsSync(envFile)){
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for(const line of lines){
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if(m){
      let val = m[2].trim();
      if((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      if(!process.env[m[1]]) process.env[m[1]] = val;
    }
  }
}

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_FILE = path.join(__dirname, 'data', 'applications.json');
const ADMIN_KEY = process.env.ADMIN_KEY || 'cerno-admin-2026';

// Supabase (облачная БД) — включается, когда заданы оба ключа
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || '';
const useSupabase = Boolean(SUPABASE_URL && SUPABASE_KEY);

const SUPABASE_TABLE = 'applications';

/* ---------- Слой хранилища: локальный файл или Supabase ---------- */

function fileEnsure(){
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  if(!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, '[]', 'utf8');
}
function fileRead(){
  fileEnsure();
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch(e){ return []; }
}
function fileWrite(list){
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2), 'utf8');
}

function sbHeaders(admin){
  const h = {
    'apikey': SUPABASE_KEY,
    'Authorization': 'Bearer ' + SUPABASE_KEY,
    'Content-Type': 'application/json'
  };
  if(admin) h['Prefer'] = 'return=representation';
  return h;
}

async function sbSelect(){
  const url = SUPABASE_URL + '/rest/v1/' + SUPABASE_TABLE + '?select=*&order=created_at.desc';
  const r = await fetch(url, { headers: sbHeaders() });
  if(!r.ok) throw new Error('Supabase select ' + r.status);
  return r.json();
}
async function sbInsert(row){
  const url = SUPABASE_URL + '/rest/v1/' + SUPABASE_TABLE;
  const r = await fetch(url, {
    method: 'POST',
    headers: sbHeaders(true),
    body: JSON.stringify(row)
  });
  if(!r.ok) throw new Error('Supabase insert ' + r.status);
  return r.json();
}
async function sbUpdate(id, patch){
  const url = SUPABASE_URL + '/rest/v1/' + SUPABASE_TABLE + '?id=eq.' + encodeURIComponent(id);
  const r = await fetch(url, {
    method: 'PATCH',
    headers: sbHeaders(true),
    body: JSON.stringify(patch)
  });
  if(!r.ok) throw new Error('Supabase update ' + r.status);
  return r.json();
}

async function getAll(){
  if(useSupabase) return await sbSelect();
  return fileRead().reverse();
}
async function addApplication(appObj){
  if(useSupabase) return await sbInsert(appObj);
  const list = fileRead();
  list.push(appObj);
  fileWrite(list);
  return [appObj];
}
async function updateApplication(id, patch){
  if(useSupabase) return await sbUpdate(id, patch);
  const list = fileRead();
  const found = list.find(a => a.id === id);
  if(!found) throw new Error('notfound');
  Object.assign(found, patch);
  fileWrite(list);
  return [found];
}

// для локального поиска по email в файловом режиме
function findByEmail(email){
  return fileRead().find(a => String(a.email || '').toLowerCase() === email);
}

/* ---------- Приложение ---------- */

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/api/status', async (req, res) => {
  try {
    const email = String(req.query.email || '').toLowerCase().trim();
    if(!email) return res.json({ status: 'unknown' });
    if(useSupabase){
      const url = SUPABASE_URL + '/rest/v1/' + SUPABASE_TABLE +
        '?select=status,role,name,email,note,updated_at&email=eq.' + encodeURIComponent(email) + '&limit=1';
      const r = await fetch(url, { headers: sbHeaders() });
      if(!r.ok) throw new Error('status ' + r.status);
      const rows = await r.json();
      const found = rows[0];
      if(!found) return res.json({ status: 'unknown', email });
      return res.json({
        status: found.status,
        role: found.role,
        name: found.name,
        email: found.email,
        updatedAt: found.updated_at || null,
        message: found.note || null
      });
    }
    const found = findByEmail(email);
    if(!found) return res.json({ status: 'unknown', email });
    res.json({
      status: found.status, role: found.role, name: found.name, email: found.email,
      updatedAt: found.updatedAt || null, message: found.note || null
    });
  } catch(e){
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/applications', async (req, res) => {
  try {
    const { name, last_name, age, email, pc, experience, role } = req.body || {};
    if(!name || !last_name || !email || !age){
      return res.status(400).json({ success: false, error: 'Заполни все обязательные поля.' });
    }
    if(!String(email).includes('@')){
      return res.status(400).json({ success: false, error: 'Некорректный e-mail.' });
    }
    const appObj = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: String(name),
      last_name: String(last_name),
      age: String(age),
      email: String(email).toLowerCase(),
      pc: String(pc || 'Не указано'),
      experience: String(experience || ''),
      role: String(role || 'Студия Cerno'),
      status: 'pending',
      note: null,
      created_at: new Date().toISOString(),
      updated_at: null
    };
    await addApplication(appObj);
    res.json({ success: true, id: appObj.id, status: 'pending' });
  } catch(e){
    res.status(500).json({ success: false, error: 'Не удалось сохранить заявку: ' + e.message });
  }
});

function requireAdmin(req, res, next){
  const key = req.headers['x-admin-key'] || req.query.key;
  if(key !== ADMIN_KEY) return res.status(401).json({ success: false, error: 'Неверный ключ администратора.' });
  next();
}

app.get('/api/admin/applications', requireAdmin, async (req, res) => {
  try {
    const list = await getAll();
    res.json({ success: true, applications: list });
  } catch(e){
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post('/api/admin/applications/:id', requireAdmin, async (req, res) => {
  try {
    const { status, note } = req.body || {};
    const allowed = ['accepted', 'rejected', 'question', 'pending'];
    if(status !== undefined && !allowed.includes(status)){
      return res.status(400).json({ success: false, error: 'Недопустимый статус.' });
    }
    const patch = {};
    if(status !== undefined) patch.status = status;
    if(note !== undefined) patch.note = String(note).slice(0, 500);
    patch.updated_at = new Date().toISOString();
    let rows;
    try {
      rows = await updateApplication(req.params.id, patch);
    } catch(err){
      if(err.message === 'notfound') return res.status(404).json({ success: false, error: 'Заявка не найдена.' });
      throw err;
    }
    res.json({ success: true, application: rows[0] || null });
  } catch(e){
    res.status(500).json({ success: false, error: e.message });
  }
});

app.listen(PORT, () => {
  console.log('Cerno-сервер запущен: http://localhost:' + PORT);
  console.log('Панель админа: http://localhost:' + PORT + '/admin');
  console.log('Ключ админа: ' + ADMIN_KEY);
  console.log('Хранилище: ' + (useSupabase ? 'Supabase (облачная БД)' : 'локальный файл data/applications.json'));
});