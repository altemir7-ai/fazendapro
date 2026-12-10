const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

// Sempre usar o disco persistente do Render — nunca perder dados
const dbDir = process.env.RENDER ? '/opt/render/project/src/data' : path.join(__dirname);
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const dbPath = path.join(dbDir, 'fazenda.db');
console.log('Banco de dados em:', dbPath);
const db = new Database(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS config (
    chave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS owners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario TEXT UNIQUE NOT NULL,
    senha_hash TEXT NOT NULL,
    email TEXT DEFAULT '',
    whatsapp TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS vaqueiros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo TEXT UNIQUE NOT NULL,
    nome TEXT NOT NULL,
    telefone TEXT DEFAULT '',
    senha_hash TEXT NOT NULL,
    ativo INTEGER DEFAULT 1,
    criado_em TEXT DEFAULT (date('now'))
  );

  CREATE TABLE IF NOT EXISTS animais (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brinco TEXT UNIQUE NOT NULL,
    nome TEXT DEFAULT '',
    raca TEXT DEFAULT 'Nelore',
    categoria TEXT DEFAULT 'Vaca',
    sexo TEXT DEFAULT 'Femea',
    nascimento TEXT,
    peso REAL,
    pai_brinco TEXT DEFAULT '',
    mae_brinco TEXT DEFAULT '',
    origem TEXT DEFAULT 'Comprado',
    foto TEXT DEFAULT '',
    observacoes TEXT DEFAULT '',
    ativo INTEGER DEFAULT 1,
    registrado_por INTEGER,
    criado_em TEXT DEFAULT (date('now')),
    sync_id TEXT UNIQUE,
    FOREIGN KEY (registrado_por) REFERENCES vaqueiros(id)
  );

  CREATE TABLE IF NOT EXISTS nascimentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brinco_bezerro TEXT NOT NULL,
    nome_bezerro TEXT DEFAULT '',
    sexo TEXT DEFAULT 'Femea',
    mae_brinco TEXT NOT NULL,
    pai_brinco TEXT DEFAULT '',
    data_nascimento TEXT NOT NULL,
    peso_nascimento REAL,
    condicao TEXT DEFAULT 'Normal',
    observacoes TEXT DEFAULT '',
    registrado_por INTEGER,
    criado_em TEXT DEFAULT (date('now')),
    sync_id TEXT UNIQUE,
    FOREIGN KEY (registrado_por) REFERENCES vaqueiros(id)
  );

  CREATE TABLE IF NOT EXISTS reproducao (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    femea_brinco TEXT NOT NULL,
    tipo TEXT DEFAULT 'Cobertura natural',
    touro_brinco TEXT DEFAULT '',
    semen TEXT DEFAULT '',
    data_evento TEXT NOT NULL,
    resultado TEXT DEFAULT 'Aguardando',
    data_parto_previsto TEXT,
    observacoes TEXT DEFAULT '',
    registrado_por INTEGER,
    criado_em TEXT DEFAULT (date('now')),
    sync_id TEXT UNIQUE,
    FOREIGN KEY (registrado_por) REFERENCES vaqueiros(id)
  );

  CREATE TABLE IF NOT EXISTS pesagens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animal_brinco TEXT NOT NULL,
    peso REAL NOT NULL,
    data TEXT NOT NULL,
    condicao_corporal TEXT DEFAULT '3 (ideal)',
    observacoes TEXT DEFAULT '',
    registrado_por INTEGER,
    criado_em TEXT DEFAULT (date('now')),
    sync_id TEXT UNIQUE,
    FOREIGN KEY (registrado_por) REFERENCES vaqueiros(id)
  );

  CREATE TABLE IF NOT EXISTS saude (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animal_brinco TEXT NOT NULL,
    tipo TEXT DEFAULT 'Vacinacao',
    produto TEXT DEFAULT '',
    dose TEXT DEFAULT '',
    data TEXT NOT NULL,
    proxima_dose TEXT,
    custo REAL DEFAULT 0,
    observacoes TEXT DEFAULT '',
    registrado_por INTEGER,
    criado_em TEXT DEFAULT (date('now')),
    sync_id TEXT UNIQUE,
    FOREIGN KEY (registrado_por) REFERENCES vaqueiros(id)
  );

  CREATE TABLE IF NOT EXISTS financeiro (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tipo TEXT NOT NULL,
    categoria TEXT NOT NULL,
    valor REAL NOT NULL,
    data TEXT NOT NULL,
    animal_brinco TEXT DEFAULT '',
    observacao TEXT DEFAULT '',
    registrado_por INTEGER,
    criado_em TEXT DEFAULT (date('now')),
    FOREIGN KEY (registrado_por) REFERENCES vaqueiros(id)
  );

  CREATE TABLE IF NOT EXISTS produtos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    tipo TEXT DEFAULT 'Vacina',
    dose TEXT DEFAULT '',
    intervalo_dias INTEGER DEFAULT 180,
    custo_unitario REAL DEFAULT 0,
    estoque_atual INTEGER DEFAULT 0,
    estoque_minimo INTEGER DEFAULT 5,
    fabricante TEXT DEFAULT '',
    observacoes TEXT DEFAULT '',
    ativo INTEGER DEFAULT 1,
    criado_em TEXT DEFAULT (date('now'))
  );

  CREATE TABLE IF NOT EXISTS feed (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vaqueiro_id INTEGER,
    tipo TEXT,
    descricao TEXT,
    cor TEXT DEFAULT 'green',
    hora TEXT,
    data TEXT,
    FOREIGN KEY (vaqueiro_id) REFERENCES vaqueiros(id)
  );

  CREATE TABLE IF NOT EXISTS conferencias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    data TEXT NOT NULL,
    lote TEXT DEFAULT 'Geral',
    total_esperado INTEGER DEFAULT 0,
    total_presentes INTEGER DEFAULT 0,
    total_ausentes INTEGER DEFAULT 0,
    status TEXT DEFAULT 'em_andamento',
    observacoes TEXT DEFAULT '',
    registrado_por INTEGER,
    criado_em TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (registrado_por) REFERENCES vaqueiros(id)
  );

  CREATE TABLE IF NOT EXISTS conferencia_animais (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conferencia_id INTEGER NOT NULL,
    animal_brinco TEXT NOT NULL,
    animal_nome TEXT DEFAULT '',
    status TEXT DEFAULT 'presente',
    observacao TEXT DEFAULT '',
    FOREIGN KEY (conferencia_id) REFERENCES conferencias(id)
  );

  CREATE TABLE IF NOT EXISTS mortalidade (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animal_brinco TEXT NOT NULL,
    animal_nome TEXT DEFAULT '',
    data_obito TEXT NOT NULL,
    causa TEXT DEFAULT 'Não identificada',
    descricao TEXT DEFAULT '',
    localizacao TEXT DEFAULT '',
    peso_estimado REAL,
    foto TEXT DEFAULT '',
    registrado_por INTEGER,
    criado_em TEXT DEFAULT (datetime('now')),
    sync_id TEXT UNIQUE,
    FOREIGN KEY (registrado_por) REFERENCES vaqueiros(id)
  );
`);

const configs = [
  ['fazenda_nome','Minha Fazenda'],['fazenda_foco','Corte'],
  ['fazenda_raca','Nelore'],['whatsapp_alertas',''],['email_alertas','']
];
const insConf = db.prepare('INSERT OR IGNORE INTO config (chave,valor) VALUES (?,?)');
configs.forEach(([k,v]) => insConf.run(k,v));

if (!db.prepare('SELECT id FROM owners WHERE usuario=?').get('fazenda')) {
  db.prepare('INSERT INTO owners (usuario,senha_hash) VALUES (?,?)').run('fazenda', bcrypt.hashSync('1234',10));
  console.log('Owner criado: fazenda / 1234');
}
if (!db.prepare('SELECT id FROM vaqueiros WHERE codigo=?').get('VAQ-001')) {
  db.prepare('INSERT INTO vaqueiros (codigo,nome,telefone,senha_hash) VALUES (?,?,?,?)').run('VAQ-001','João da Silva','(85) 98765-4321', bcrypt.hashSync('1234',10));
  console.log('Vaqueiro exemplo: VAQ-001 / 1234');
}

// ── MIGRAÇÕES v10 (aditivas — nunca apagam dados) ──
function addColumnIfMissing(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addColumnIfMissing('owners', 'pergunta_seguranca', "TEXT DEFAULT ''");
addColumnIfMissing('owners', 'resposta_hash', "TEXT DEFAULT ''");

db.exec(`
  CREATE TABLE IF NOT EXISTS vendas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animal_brinco TEXT NOT NULL,
    animal_nome TEXT DEFAULT '',
    categoria TEXT DEFAULT '',
    comprador TEXT DEFAULT '',
    data TEXT NOT NULL,
    peso_venda REAL,
    valor REAL NOT NULL DEFAULT 0,
    forma_pagamento TEXT DEFAULT '',
    observacao TEXT DEFAULT '',
    financeiro_id INTEGER,
    criado_em TEXT DEFAULT (datetime('now'))
  );
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS nutricao (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    data TEXT NOT NULL,
    tipo TEXT DEFAULT 'Sal mineral',
    produto TEXT DEFAULT '',
    lote TEXT DEFAULT '',
    quantidade_kg REAL NOT NULL DEFAULT 0,
    num_animais INTEGER,
    custo_total REAL DEFAULT 0,
    observacoes TEXT DEFAULT '',
    financeiro_id INTEGER,
    registrado_por INTEGER,
    criado_em TEXT DEFAULT (datetime('now')),
    sync_id TEXT UNIQUE
  );
`);
db.prepare('INSERT OR IGNORE INTO config (chave,valor) VALUES (?,?)').run('meses_desmama','8');

// Categoria automática: bezerro/bezerra -> garrote/novilha (pela idade);
// novilha -> vaca (quando tem filho registrado). Só mexe nessas categorias.
function recalcularCategorias() {
  const meses = parseInt(db.prepare("SELECT valor FROM config WHERE chave='meses_desmama'").get()?.valor) || 8;
  let mudou = 0;
  db.transaction(() => {
    const corte = new Date(); corte.setMonth(corte.getMonth() - meses);
    const lim = corte.toISOString().slice(0,10);
    mudou += db.prepare("UPDATE animais SET categoria='Garrote', sexo='Macho' WHERE ativo=1 AND categoria='Bezerro' AND nascimento IS NOT NULL AND nascimento!='' AND nascimento<=?").run(lim).changes;
    mudou += db.prepare("UPDATE animais SET categoria='Novilha' WHERE ativo=1 AND categoria='Bezerra' AND nascimento IS NOT NULL AND nascimento!='' AND nascimento<=?").run(lim).changes;
    mudou += db.prepare(`UPDATE animais SET categoria='Vaca' WHERE ativo=1 AND categoria='Novilha' AND brinco IN (
      SELECT mae_brinco FROM nascimentos WHERE mae_brinco!=''
      UNION SELECT mae_brinco FROM animais WHERE mae_brinco!='' AND mae_brinco IS NOT NULL)`).run().changes;
  })();
  return mudou;
}
db.recalcularCategorias = recalcularCategorias;
recalcularCategorias();

module.exports = db;
