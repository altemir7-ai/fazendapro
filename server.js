const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const db = require('./db/database');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'fazendapro-v5-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

const authOwner = (req,res,next) => req.session.user?.role==='owner' ? next() : res.status(401).json({error:'Acesso negado.'});
const authAny   = (req,res,next) => req.session.user ? next() : res.status(401).json({error:'Faça login.'});

function addFeed(vaq_id, tipo, desc, cor) {
  const n = new Date();
  db.prepare('INSERT INTO feed (vaqueiro_id,tipo,descricao,cor,hora,data) VALUES (?,?,?,?,?,?)').run(
    vaq_id, tipo, desc, cor,
    n.toTimeString().slice(0,5),
    n.toISOString().slice(0,10)
  );
}

// ── AUTH ──────────────────────────────────────────
app.get('/api/me', (req,res) => res.json(req.session.user ? {loggedIn:true,...req.session.user} : {loggedIn:false}));

app.post('/api/login', (req,res) => {
  const {role,usuario,senha,codigo} = req.body;
  if (role==='owner') {
    const o = db.prepare('SELECT * FROM owners WHERE usuario=?').get(usuario);
    if (!o || !bcrypt.compareSync(senha,o.senha_hash)) return res.status(401).json({error:'Usuário ou senha incorretos.'});
    req.session.user = {role:'owner',nome:'Proprietário'};
    return res.json({ok:true,role:'owner'});
  }
  if (role==='worker') {
    const w = db.prepare('SELECT * FROM vaqueiros WHERE codigo=? AND ativo=1').get(codigo);
    if (!w || !bcrypt.compareSync(senha,w.senha_hash)) return res.status(401).json({error:'Código ou senha incorretos, ou acesso removido.'});
    req.session.user = {role:'worker',id:w.id,codigo:w.codigo,nome:w.nome};
    return res.json({ok:true,role:'worker',id:w.id,nome:w.nome,codigo:w.codigo});
  }
  res.status(400).json({error:'Tipo inválido.'});
});

app.post('/api/logout', (req,res) => { req.session.destroy(); res.json({ok:true}); });

// ── CONFIG ────────────────────────────────────────
// Rota pública — nome da fazenda para vaqueiro
app.get('/api/config/publica', authAny, (req,res) => {
  const nome = db.prepare("SELECT valor FROM config WHERE chave='fazenda_nome'").get();
  const raca = db.prepare("SELECT valor FROM config WHERE chave='fazenda_raca'").get();
  const foco = db.prepare("SELECT valor FROM config WHERE chave='fazenda_foco'").get();
  res.json({fazenda_nome:nome?.valor||'FazendaPro', fazenda_raca:raca?.valor||'Nelore', fazenda_foco:foco?.valor||'Corte'});
});

app.get('/api/config', authOwner, (req,res) => {
  const rows = db.prepare('SELECT chave,valor FROM config').all();
  const cfg = {};
  rows.forEach(r => cfg[r.chave]=r.valor);
  res.json(cfg);
});

app.patch('/api/config', authOwner, (req,res) => {
  const upd = db.prepare('INSERT OR REPLACE INTO config (chave,valor) VALUES (?,?)');
  const tx = db.transaction(() => Object.entries(req.body).forEach(([k,v]) => upd.run(k,v)));
  tx();
  res.json({ok:true});
});

app.patch('/api/owner/senha', authOwner, (req,res) => {
  const {senha_atual, senha_nova} = req.body;
  const o = db.prepare('SELECT * FROM owners LIMIT 1').get();
  if (!bcrypt.compareSync(senha_atual, o.senha_hash)) return res.status(401).json({error:'Senha atual incorreta.'});
  if (!senha_nova || senha_nova.length < 4) return res.status(400).json({error:'Nova senha muito curta.'});
  db.prepare('UPDATE owners SET senha_hash=? WHERE id=?').run(bcrypt.hashSync(senha_nova,10), o.id);
  res.json({ok:true});
});

// ── RECUPERAÇÃO DE SENHA ──────────────────────────
const normResp = t => String(t||'').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
let recTent = [];
function recLimitado() {
  const agora = Date.now();
  recTent = recTent.filter(t => agora - t < 15*60*1000);
  return recTent.length >= 5;
}

app.get('/api/owner/seguranca', authOwner, (req,res) => {
  const o = db.prepare('SELECT pergunta_seguranca,resposta_hash FROM owners LIMIT 1').get();
  res.json({configurada: !!(o.resposta_hash), pergunta: o.pergunta_seguranca||''});
});

app.patch('/api/owner/seguranca', authOwner, (req,res) => {
  const {senha_atual, pergunta, resposta} = req.body;
  const o = db.prepare('SELECT * FROM owners LIMIT 1').get();
  if (!bcrypt.compareSync(senha_atual||'', o.senha_hash)) return res.status(401).json({error:'Senha atual incorreta.'});
  if (!pergunta?.trim()) return res.status(400).json({error:'Escolha ou escreva uma pergunta.'});
  if (normResp(resposta).length < 3) return res.status(400).json({error:'A resposta precisa ter pelo menos 3 letras.'});
  db.prepare('UPDATE owners SET pergunta_seguranca=?, resposta_hash=? WHERE id=?').run(pergunta.trim(), bcrypt.hashSync(normResp(resposta),10), o.id);
  res.json({ok:true});
});

app.post('/api/recuperar/pergunta', (req,res) => {
  const o = db.prepare('SELECT pergunta_seguranca,resposta_hash FROM owners LIMIT 1').get();
  const codigo = !!process.env.CODIGO_RECUPERACAO;
  if (!o?.resposta_hash && !codigo) return res.status(404).json({error:'Nenhuma pergunta de segurança foi cadastrada ainda. Entre por outro meio ou peça ajuda para redefinir a senha pelo Render.'});
  res.json({pergunta: o.resposta_hash ? o.pergunta_seguranca : '', temPergunta: !!o.resposta_hash, temCodigo: codigo});
});

app.post('/api/recuperar/redefinir', (req,res) => {
  if (recLimitado()) return res.status(429).json({error:'Muitas tentativas. Aguarde 15 minutos e tente de novo.'});
  const {resposta, codigo, senha_nova} = req.body;
  if (!senha_nova || senha_nova.length < 4) return res.status(400).json({error:'A nova senha precisa ter pelo menos 4 caracteres.'});
  const o = db.prepare('SELECT * FROM owners LIMIT 1').get();
  let ok = false;
  if (resposta && o.resposta_hash) ok = bcrypt.compareSync(normResp(resposta), o.resposta_hash);
  if (!ok && codigo && process.env.CODIGO_RECUPERACAO) ok = String(codigo).trim() === process.env.CODIGO_RECUPERACAO;
  if (!ok) { recTent.push(Date.now()); return res.status(401).json({error:'Resposta incorreta.'}); }
  db.prepare('UPDATE owners SET senha_hash=? WHERE id=?').run(bcrypt.hashSync(senha_nova,10), o.id);
  recTent = [];
  res.json({ok:true});
});

// ── VENDAS ────────────────────────────────────────
app.get('/api/vendas', authOwner, (req,res) => {
  res.json(db.prepare('SELECT * FROM vendas ORDER BY data DESC, id DESC').all());
});

app.post('/api/vendas', authOwner, (req,res) => {
  const {animal_brinco,comprador,data,peso_venda,valor,forma_pagamento,observacao} = req.body;
  if (!animal_brinco?.trim()) return res.status(400).json({error:'Informe o brinco do animal.'});
  const v = Number(valor);
  if (!(v >= 0) || valor === '' || valor == null) return res.status(400).json({error:'Informe o valor da venda.'});
  const a = db.prepare('SELECT * FROM animais WHERE brinco=? AND ativo=1').get(animal_brinco.trim());
  if (!a) return res.status(404).json({error:'Animal não encontrado no rebanho ativo.'});
  const dt = data || new Date().toISOString().slice(0,10);
  try {
    db.transaction(() => {
      const fin = db.prepare("INSERT INTO financeiro (tipo,categoria,valor,data,animal_brinco,observacao,registrado_por) VALUES ('entrada','Venda de animal',?,?,?,?,NULL)")
        .run(v, dt, a.brinco, `Venda ${a.brinco}${a.nome?' ('+a.nome+')':''}${comprador?' para '+comprador:''}`);
      db.prepare('INSERT INTO vendas (animal_brinco,animal_nome,categoria,comprador,data,peso_venda,valor,forma_pagamento,observacao,financeiro_id) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(a.brinco, a.nome||'', a.categoria, comprador||'', dt, peso_venda||null, v, forma_pagamento||'', observacao||'', fin.lastInsertRowid);
      db.prepare('UPDATE animais SET ativo=0 WHERE id=?').run(a.id);
      addFeed(null,'Venda',`Venda registrada — animal ${a.brinco}${comprador?' para '+comprador:''}`,'amber');
    })();
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// Desfazer venda: animal volta ao rebanho e o lançamento financeiro é removido
app.delete('/api/vendas/:id', authOwner, (req,res) => {
  const v = db.prepare('SELECT * FROM vendas WHERE id=?').get(req.params.id);
  if (!v) return res.status(404).json({error:'Venda não encontrada.'});
  db.transaction(() => {
    if (v.financeiro_id) db.prepare('DELETE FROM financeiro WHERE id=?').run(v.financeiro_id);
    db.prepare('UPDATE animais SET ativo=1 WHERE brinco=?').run(v.animal_brinco);
    db.prepare('DELETE FROM vendas WHERE id=?').run(v.id);
  })();
  res.json({ok:true});
});

// ── NUTRIÇÃO (sal, ração, suplementos) ────────────
app.get('/api/nutricao', authAny, (req,res) => {
  res.json(db.prepare(`SELECT n.*,v.nome as vaqueiro_nome FROM nutricao n LEFT JOIN vaqueiros v ON n.registrado_por=v.id ORDER BY n.data DESC, n.id DESC LIMIT 500`).all());
});

app.post('/api/nutricao', authAny, (req,res) => {
  const {data,tipo,produto,lote,quantidade_kg,num_animais,custo_total,observacoes,sync_id} = req.body;
  const q = Number(quantidade_kg);
  if (!(q > 0)) return res.status(400).json({error:'Informe a quantidade em kg.'});
  const wId = req.session.user.role==='worker' ? req.session.user.id : null;
  const sid = sync_id || (Date.now().toString(36)+Math.random().toString(36).slice(2));
  const dt = data || new Date().toISOString().slice(0,10);
  const custo = Number(custo_total) > 0 ? Number(custo_total) : 0;
  try {
    db.transaction(() => {
      const i = db.prepare('INSERT OR IGNORE INTO nutricao (data,tipo,produto,lote,quantidade_kg,num_animais,custo_total,observacoes,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(dt, tipo||'Sal mineral', produto||'', lote||'', q, num_animais?parseInt(num_animais):null, custo, observacoes||'', wId, sid);
      if (i.changes > 0) {
        if (custo > 0) {
          const f = db.prepare("INSERT INTO financeiro (tipo,categoria,valor,data,observacao,registrado_por) VALUES ('saida','Ração / suplemento',?,?,?,?)")
            .run(custo, dt, `Nutrição: ${tipo||'Sal mineral'}${produto?' '+produto:''}`, wId);
          db.prepare('UPDATE nutricao SET financeiro_id=? WHERE id=?').run(f.lastInsertRowid, i.lastInsertRowid);
        }
        if (wId) addFeed(wId,'Nutrição',`${tipo||'Sal mineral'} — ${q} kg${lote?' ('+lote+')':''}`,'teal');
      }
    })();
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

app.delete('/api/nutricao/:id', authOwner, (req,res) => {
  const n = db.prepare('SELECT * FROM nutricao WHERE id=?').get(req.params.id);
  if (!n) return res.status(404).json({error:'Registro não encontrado.'});
  db.transaction(() => {
    if (n.financeiro_id) db.prepare('DELETE FROM financeiro WHERE id=?').run(n.financeiro_id);
    db.prepare('DELETE FROM nutricao WHERE id=?').run(n.id);
  })();
  res.json({ok:true});
});

// ── EDIÇÃO (corrigir informações) ─────────────────
const EDITAVEL = {
  animais:     {cols:['brinco','nome','raca','categoria','sexo','nascimento','peso','pai_brinco','mae_brinco','origem','observacoes'], num:['peso']},
  vendas:      {cols:['comprador','data','peso_venda','valor','forma_pagamento','observacao'], num:['peso_venda','valor']},
  financeiro:  {cols:['tipo','categoria','valor','data','animal_brinco','observacao'], num:['valor']},
  saude:       {cols:['tipo','produto','dose','data','proxima_dose','custo','observacoes'], num:['custo']},
  pesagens:    {cols:['peso','data','condicao_corporal','observacoes'], num:['peso']},
  reproducao:  {cols:['tipo','touro_brinco','semen','data_evento','resultado','data_parto_previsto','observacoes'], num:[]},
  nascimentos: {cols:['nome_bezerro','sexo','mae_brinco','pai_brinco','data_nascimento','peso_nascimento','condicao','observacoes'], num:['peso_nascimento']},
  mortalidade: {cols:['data_obito','causa','descricao','localizacao','peso_estimado'], num:['peso_estimado']},
  nutricao:    {cols:['data','tipo','produto','lote','quantidade_kg','num_animais','custo_total','observacoes'], num:['quantidade_kg','num_animais','custo_total']}
};
const SO_DONO = ['vendas','financeiro'];  // vaqueiro não edita
function podeEditar(req, t, reg) {
  const u = req.session.user;
  if (u.role==='owner') return true;
  return !SO_DONO.includes(t) && reg.registrado_por === u.id;
}
const OBRIGATORIO = {animais:['brinco'], vendas:['valor','data'], financeiro:['valor','data'], saude:['data'], pesagens:['peso','data'], reproducao:['data_evento'], nascimentos:['data_nascimento','mae_brinco'], mortalidade:['data_obito'], nutricao:['data','quantidade_kg']};

app.get('/api/editar/:tabela/:id', authAny, (req,res) => {
  const t = req.params.tabela;
  if (!EDITAVEL[t]) return res.status(400).json({error:'Tabela inválida.'});
  const reg = db.prepare(`SELECT * FROM ${t} WHERE id=?`).get(req.params.id);
  if (!reg) return res.status(404).json({error:'Registro não encontrado.'});
  if (!podeEditar(req,t,reg)) return res.status(403).json({error:'Você só pode editar o que você mesmo registrou.'});
  res.json(reg);
});

app.patch('/api/editar/:tabela/:id', authAny, (req,res) => {
  const t = req.params.tabela, def = EDITAVEL[t];
  if (!def) return res.status(400).json({error:'Tabela inválida.'});
  const atual = db.prepare(`SELECT * FROM ${t} WHERE id=?`).get(req.params.id);
  if (!atual) return res.status(404).json({error:'Registro não encontrado.'});
  if (!podeEditar(req,t,atual)) return res.status(403).json({error:'Você só pode editar o que você mesmo registrou.'});
  const dados = {};
  for (const c of def.cols) {
    if (!(c in req.body)) continue;
    let v = req.body[c];
    if (def.num.includes(c)) { v = (v===''||v==null) ? null : Number(v); if (v!==null && isNaN(v)) return res.status(400).json({error:`Valor inválido em ${c}.`}); }
    else v = (v==null) ? '' : String(v).trim();
    dados[c] = v;
  }
  for (const c of (OBRIGATORIO[t]||[])) if (c in dados && (dados[c]===''||dados[c]===null)) return res.status(400).json({error:'Preencha os campos obrigatórios (*).'});
  const chaves = Object.keys(dados);
  if (!chaves.length) return res.json({ok:true});
  try {
    db.transaction(() => {
      // Mudança de brinco: confere duplicidade e acompanha todo o histórico
      if (t==='animais' && dados.brinco && dados.brinco!==atual.brinco) {
        if (db.prepare('SELECT id FROM animais WHERE brinco=? AND id!=?').get(dados.brinco, atual.id)) throw new Error('Já existe outro animal com esse brinco.');
        const o = atual.brinco, n = dados.brinco;
        [['pesagens','animal_brinco'],['saude','animal_brinco'],['reproducao','femea_brinco'],['reproducao','touro_brinco'],
         ['mortalidade','animal_brinco'],['vendas','animal_brinco'],['financeiro','animal_brinco'],['conferencia_animais','animal_brinco'],
         ['nascimentos','brinco_bezerro'],['nascimentos','mae_brinco'],['nascimentos','pai_brinco'],['animais','mae_brinco'],['animais','pai_brinco']
        ].forEach(([tb,col]) => db.prepare(`UPDATE ${tb} SET ${col}=? WHERE ${col}=?`).run(n,o));
      }
      db.prepare(`UPDATE ${t} SET ${chaves.map(c=>c+'=?').join(',')} WHERE id=?`).run(...chaves.map(c=>dados[c]), atual.id);
      if (t==='animais' && 'nome' in dados) {
        db.prepare('UPDATE vendas SET animal_nome=? WHERE animal_brinco=?').run(dados.nome, dados.brinco||atual.brinco);
        db.prepare('UPDATE mortalidade SET animal_nome=? WHERE animal_brinco=?').run(dados.nome, dados.brinco||atual.brinco);
      }
      if (t==='vendas' && atual.financeiro_id) {
        const v = db.prepare('SELECT * FROM vendas WHERE id=?').get(atual.id);
        db.prepare('UPDATE financeiro SET valor=?,data=?,observacao=? WHERE id=?').run(v.valor, v.data,
          `Venda ${v.animal_brinco}${v.animal_nome?' ('+v.animal_nome+')':''}${v.comprador?' para '+v.comprador:''}`, atual.financeiro_id);
      }
      if (t==='financeiro') {
        const f = db.prepare('SELECT * FROM financeiro WHERE id=?').get(atual.id);
        db.prepare('UPDATE vendas SET valor=?,data=? WHERE financeiro_id=?').run(f.valor, f.data, atual.id);
      }
      if (t==='nutricao') {
        const n = db.prepare('SELECT * FROM nutricao WHERE id=?').get(atual.id);
        const obs = `Nutrição: ${n.tipo}${n.produto?' '+n.produto:''}`;
        if (n.custo_total>0 && n.financeiro_id) db.prepare('UPDATE financeiro SET valor=?,data=?,observacao=? WHERE id=?').run(n.custo_total,n.data,obs,n.financeiro_id);
        else if (n.custo_total>0) {
          const f = db.prepare("INSERT INTO financeiro (tipo,categoria,valor,data,observacao) VALUES ('saida','Ração / suplemento',?,?,?)").run(n.custo_total,n.data,obs);
          db.prepare('UPDATE nutricao SET financeiro_id=? WHERE id=?').run(f.lastInsertRowid,n.id);
        } else if (n.financeiro_id) {
          db.prepare('DELETE FROM financeiro WHERE id=?').run(n.financeiro_id);
          db.prepare('UPDATE nutricao SET financeiro_id=NULL WHERE id=?').run(n.id);
        }
      }
      if (t==='nascimentos') {
        const n = db.prepare('SELECT * FROM nascimentos WHERE id=?').get(atual.id);
        db.prepare('UPDATE animais SET nome=?,sexo=?,nascimento=?,peso=?,mae_brinco=?,pai_brinco=? WHERE brinco=?')
          .run(n.nome_bezerro, n.sexo, n.data_nascimento, n.peso_nascimento, n.mae_brinco, n.pai_brinco, n.brinco_bezerro);
      }
    })();
    db.recalcularCategorias();
    res.json({ok:true});
  } catch(e) { res.status(400).json({error:e.message}); }
});

// ── VAQUEIROS ─────────────────────────────────────
app.get('/api/vaqueiros', authOwner, (req,res) => {
  res.json(db.prepare(`
    SELECT v.*,
      (SELECT COUNT(*) FROM animais WHERE registrado_por=v.id) as tot_animais,
      (SELECT COUNT(*) FROM pesagens WHERE registrado_por=v.id) as tot_pesagens,
      (SELECT COUNT(*) FROM saude WHERE registrado_por=v.id) as tot_saude,
      (SELECT COUNT(*) FROM nascimentos WHERE registrado_por=v.id) as tot_nascimentos
    FROM vaqueiros v ORDER BY v.ativo DESC, v.nome
  `).all());
});

app.post('/api/vaqueiros', authOwner, (req,res) => {
  const {nome,telefone,senha} = req.body;
  if (!nome?.trim()) return res.status(400).json({error:'Informe o nome.'});
  if (!senha || senha.length<4) return res.status(400).json({error:'Senha mínimo 4 caracteres.'});
  const max = db.prepare("SELECT MAX(CAST(SUBSTR(codigo,5) AS INTEGER)) as m FROM vaqueiros").get();
  const codigo = 'VAQ-'+String((max.m||0)+1).padStart(3,'0');
  const info = db.prepare('INSERT INTO vaqueiros (codigo,nome,telefone,senha_hash) VALUES (?,?,?,?)').run(codigo,nome.trim(),telefone||'',bcrypt.hashSync(senha,10));
  res.json({id:info.lastInsertRowid,codigo,nome:nome.trim()});
});

app.patch('/api/vaqueiros/:id/editar', authOwner, (req,res) => {
  const {nome,telefone} = req.body;
  if (!nome?.trim()) return res.status(400).json({error:'Informe o nome.'});
  db.prepare('UPDATE vaqueiros SET nome=?,telefone=? WHERE id=?').run(nome.trim(),telefone||'',req.params.id);
  res.json({ok:true});
});

app.patch('/api/vaqueiros/:id/senha', authOwner, (req,res) => {
  const {senha} = req.body;
  if (!senha||senha.length<4) return res.status(400).json({error:'Senha mínimo 4 caracteres.'});
  db.prepare('UPDATE vaqueiros SET senha_hash=? WHERE id=?').run(bcrypt.hashSync(senha,10),req.params.id);
  res.json({ok:true});
});

app.patch('/api/vaqueiros/:id/desativar', authOwner, (req,res) => {
  db.prepare('UPDATE vaqueiros SET ativo=0 WHERE id=?').run(req.params.id);
  res.json({ok:true});
});

app.patch('/api/vaqueiros/:id/reativar', authOwner, (req,res) => {
  db.prepare('UPDATE vaqueiros SET ativo=1 WHERE id=?').run(req.params.id);
  res.json({ok:true});
});

app.delete('/api/vaqueiros/:id', authOwner, (req,res) => {
  const v = db.prepare('SELECT * FROM vaqueiros WHERE id=?').get(req.params.id);
  if (!v) return res.status(404).json({error:'Não encontrado.'});
  db.transaction(() => {
    ['animais','pesagens','saude','nascimentos','reproducao','financeiro'].forEach(t =>
      db.prepare(`UPDATE ${t} SET registrado_por=NULL WHERE registrado_por=?`).run(v.id)
    );
    db.prepare('UPDATE feed SET vaqueiro_id=NULL WHERE vaqueiro_id=?').run(v.id);
    db.prepare('DELETE FROM vaqueiros WHERE id=?').run(v.id);
  })();
  res.json({ok:true});
});

// ── SYNC OFFLINE ──────────────────────────────────
app.post('/api/sync', authAny, (req,res) => {
  const {animais=[],pesagens=[],saude=[],nascimentos=[],reproducao=[]} = req.body;
  const wId = req.session.user.role==='worker' ? req.session.user.id : null;
  const r = {animais:0,pesagens:0,saude:0,nascimentos:0,reproducao:0,errors:[]};

  const insAnimal = db.prepare('INSERT OR IGNORE INTO animais (brinco,nome,raca,categoria,sexo,nascimento,peso,pai_brinco,mae_brinco,origem,foto,observacoes,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const insPesagem = db.prepare('INSERT OR IGNORE INTO pesagens (animal_brinco,peso,data,condicao_corporal,observacoes,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?)');
  const insSaude = db.prepare('INSERT OR IGNORE INTO saude (animal_brinco,tipo,produto,dose,data,proxima_dose,custo,observacoes,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const insNasc = db.prepare('INSERT OR IGNORE INTO nascimentos (brinco_bezerro,nome_bezerro,sexo,mae_brinco,pai_brinco,data_nascimento,peso_nascimento,condicao,observacoes,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  const insRepro = db.prepare('INSERT OR IGNORE INTO reproducao (femea_brinco,tipo,touro_brinco,semen,data_evento,resultado,data_parto_previsto,observacoes,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?,?,?,?)');

  db.transaction(() => {
    for (const a of animais) {
      try {
        const i = insAnimal.run(a.brinco,a.nome||'',a.raca||'Nelore',a.categoria||'Vaca',a.sexo||'Femea',a.nascimento||null,a.peso||null,a.pai_brinco||'',a.mae_brinco||'',a.origem||'Nascido na fazenda',a.foto||'',a.observacoes||'',wId,a.sync_id);
        if (i.changes>0) { r.animais++; wId&&addFeed(wId,'Animal',`Cadastrou animal ${a.brinco}${a.nome?' ('+a.nome+')':''}`, 'green'); }
      } catch(e) { r.errors.push(e.message); }
    }
    for (const p of pesagens) {
      try {
        const i = insPesagem.run(p.animal_brinco,p.peso,p.data,p.condicao||'3 (ideal)',p.observacoes||'',wId,p.sync_id);
        if (i.changes>0) { r.pesagens++; wId&&addFeed(wId,'Pesagem',`Pesou ${p.animal_brinco} — ${p.peso} kg`,'blue'); }
      } catch(e) { r.errors.push(e.message); }
    }
    for (const s of saude) {
      try {
        const i = insSaude.run(s.animal_brinco,s.tipo||'Vacinacao',s.produto||'',s.dose||'',s.data,s.proxima_dose||null,s.custo||0,s.observacoes||'',wId,s.sync_id);
        if (i.changes>0) { r.saude++; wId&&addFeed(wId,'Saúde',`${s.tipo} em ${s.animal_brinco}`,'amber'); }
      } catch(e) { r.errors.push(e.message); }
    }
    for (const n of nascimentos) {
      try {
        const i = insNasc.run(n.brinco_bezerro,n.nome_bezerro||'',n.sexo||'Femea',n.mae_brinco,n.pai_brinco||'',n.data_nascimento,n.peso_nascimento||null,n.condicao||'Normal',n.observacoes||'',wId,n.sync_id);
        if (i.changes>0) {
          r.nascimentos++;
          // Criar animal automaticamente
          db.prepare('INSERT OR IGNORE INTO animais (brinco,nome,raca,categoria,sexo,nascimento,peso,mae_brinco,pai_brinco,origem,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(
            n.brinco_bezerro,n.nome_bezerro||'',n.raca||'Nelore',
            n.sexo==='Macho'?'Bezerro':'Bezerra',
            n.sexo||'Femea',n.data_nascimento,n.peso_nascimento||null,
            n.mae_brinco,n.pai_brinco||'','Nascido na fazenda',wId,n.sync_id+'_a'
          );
          wId&&addFeed(wId,'Nascimento',`Nascimento registrado — bezerro ${n.brinco_bezerro}`,'green');
        }
      } catch(e) { r.errors.push(e.message); }
    }
    for (const rp of reproducao) {
      try {
        const i = insRepro.run(rp.femea_brinco,rp.tipo||'Cobertura natural',rp.touro_brinco||'',rp.semen||'',rp.data_evento,rp.resultado||'Aguardando',rp.data_parto_previsto||null,rp.observacoes||'',wId,rp.sync_id);
        if (i.changes>0) { r.reproducao++; wId&&addFeed(wId,'Reprodução',`${rp.tipo} — fêmea ${rp.femea_brinco}`,'teal'); }
      } catch(e) { r.errors.push(e.message); }
    }
  })();

  db.recalcularCategorias();
  res.json({ok:true,synced:r});
});

// ── ANIMAIS ───────────────────────────────────────
app.get('/api/animais', authOwner, (req,res) => {
  db.recalcularCategorias();
  res.json(db.prepare(`SELECT a.*,v.nome as vaqueiro_nome FROM animais a LEFT JOIN vaqueiros v ON a.registrado_por=v.id WHERE a.ativo=1 ORDER BY a.brinco`).all());
});

// Rota para o vaqueiro listar animais (somente campos necessários para conferência)
app.get('/api/animais/lista', authAny, (req,res) => {
  db.recalcularCategorias();
  res.json(db.prepare(`SELECT id,brinco,nome,categoria,raca,registrado_por FROM animais WHERE ativo=1 ORDER BY brinco`).all());
});

app.delete('/api/animais/:id', authOwner, (req,res) => {
  db.prepare('UPDATE animais SET ativo=0 WHERE id=?').run(req.params.id);
  res.json({ok:true});
});

// ── NASCIMENTOS ───────────────────────────────────
app.get('/api/nascimentos', authAny, (req,res) => {
  res.json(db.prepare(`SELECT n.*,v.nome as vaqueiro_nome FROM nascimentos n LEFT JOIN vaqueiros v ON n.registrado_por=v.id ORDER BY n.data_nascimento DESC`).all());
});

// ── REPRODUÇÃO ────────────────────────────────────
app.get('/api/reproducao', authOwner, (req,res) => {
  res.json(db.prepare(`SELECT r.*,v.nome as vaqueiro_nome FROM reproducao r LEFT JOIN vaqueiros v ON r.registrado_por=v.id ORDER BY r.data_evento DESC`).all());
});

// ── PESAGENS ──────────────────────────────────────
app.get('/api/pesagens', authOwner, (req,res) => {
  res.json(db.prepare(`SELECT p.*,v.nome as vaqueiro_nome FROM pesagens p LEFT JOIN vaqueiros v ON p.registrado_por=v.id ORDER BY p.data DESC`).all());
});

// ── SAÚDE ─────────────────────────────────────────
app.get('/api/saude', authOwner, (req,res) => {
  res.json(db.prepare(`SELECT s.*,v.nome as vaqueiro_nome FROM saude s LEFT JOIN vaqueiros v ON s.registrado_por=v.id ORDER BY s.data DESC`).all());
});

app.post('/api/saude', authAny, (req,res) => {
  const {animal_brinco,tipo,produto,produto_id,dose,data,proxima_dose,custo,observacoes} = req.body;
  if(!animal_brinco) return res.status(400).json({error:'Informe o brinco do animal.'});
  const wId = req.session.user.role==='worker' ? req.session.user.id : null;
  const sid = Date.now().toString(36)+Math.random().toString(36).slice(2);
  db.transaction(()=>{
    db.prepare('INSERT OR IGNORE INTO saude (animal_brinco,tipo,produto,dose,data,proxima_dose,custo,observacoes,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?,?,?,?)').run(
      animal_brinco,tipo||'Vacinação',produto||'',dose||'',
      data||new Date().toISOString().slice(0,10),proxima_dose||null,
      custo||0,observacoes||'',wId,sid
    );
    if(produto_id) db.prepare('UPDATE produtos SET estoque_atual=MAX(0,estoque_atual-1) WHERE id=?').run(produto_id);
    if(custo>0){
      db.prepare('INSERT INTO financeiro (tipo,categoria,valor,data,observacao,registrado_por) VALUES (?,?,?,?,?,?)').run(
        'saida','Medicamento',custo,data||new Date().toISOString().slice(0,10),
        `${tipo||'Vacinação'}: ${produto||''} — animal ${animal_brinco}`,wId
      );
    }
    if(wId) addFeed(wId,'Saúde',`${tipo||'Vacinação'} em ${animal_brinco}${produto?' ('+produto+')':''}`, 'amber');
  })();
  res.json({ok:true});
});

// ── PRODUTOS / VACINAS ────────────────────────────
app.get('/api/produtos', authAny, (req,res) => {
  res.json(db.prepare('SELECT * FROM produtos WHERE ativo=1 ORDER BY tipo,nome').all());
});

app.post('/api/produtos', authOwner, (req,res) => {
  const {nome,tipo,dose,intervalo_dias,custo_unitario,estoque_atual,estoque_minimo,fabricante,observacoes} = req.body;
  if(!nome?.trim()) return res.status(400).json({error:'Informe o nome do produto.'});
  const info = db.prepare('INSERT INTO produtos (nome,tipo,dose,intervalo_dias,custo_unitario,estoque_atual,estoque_minimo,fabricante,observacoes) VALUES (?,?,?,?,?,?,?,?,?)').run(
    nome.trim(), tipo||'Vacina', dose||'', intervalo_dias||180, custo_unitario||0,
    estoque_atual||0, estoque_minimo||5, fabricante||'', observacoes||''
  );
  res.json({id:info.lastInsertRowid, nome:nome.trim()});
});

app.patch('/api/produtos/:id', authOwner, (req,res) => {
  const {nome,tipo,dose,intervalo_dias,custo_unitario,estoque_atual,estoque_minimo,fabricante,observacoes} = req.body;
  db.prepare('UPDATE produtos SET nome=?,tipo=?,dose=?,intervalo_dias=?,custo_unitario=?,estoque_atual=?,estoque_minimo=?,fabricante=?,observacoes=? WHERE id=?').run(
    nome, tipo, dose||'', intervalo_dias||180, custo_unitario||0,
    estoque_atual||0, estoque_minimo||5, fabricante||'', observacoes||'', req.params.id
  );
  res.json({ok:true});
});

app.delete('/api/produtos/:id', authOwner, (req,res) => {
  db.prepare('UPDATE produtos SET ativo=0 WHERE id=?').run(req.params.id);
  res.json({ok:true});
});

// ── LIMPAR FEED ───────────────────────────────────
app.delete('/api/feed/limpar', authOwner, (req,res) => {
  db.prepare('DELETE FROM feed').run();
  res.json({ok:true});
});

// ── HISTÓRICO DO ANIMAL ───────────────────────────
app.get('/api/animais/:brinco/historico', authAny, (req,res) => {
  const brinco = req.params.brinco;
  const animal = db.prepare('SELECT * FROM animais WHERE brinco=?').get(brinco);
  if(!animal) return res.status(404).json({error:'Animal não encontrado.'});
  const pesagens   = db.prepare('SELECT * FROM pesagens WHERE animal_brinco=? ORDER BY data DESC').all(brinco);
  const saude      = db.prepare('SELECT * FROM saude WHERE animal_brinco=? ORDER BY data DESC').all(brinco);
  const nascimento = db.prepare('SELECT * FROM nascimentos WHERE mae_brinco=? OR brinco_bezerro=? ORDER BY data_nascimento DESC').all(brinco, brinco);
  const repro      = db.prepare('SELECT * FROM reproducao WHERE femea_brinco=? ORDER BY data_evento DESC').all(brinco);
  res.json({animal, pesagens, saude, nascimento, repro});
});

// ── LOTE DE VACINAÇÃO ─────────────────────────────
app.post('/api/saude/lote', authAny, (req,res) => {
  const {brincos, tipo, produto_id, produto_nome, dose, data, proxima_dose, custo_por_animal, observacoes} = req.body;
  if(!brincos?.length) return res.status(400).json({error:'Informe ao menos um animal.'});
  const wId = req.session.user.role==='worker' ? req.session.user.id : null;
  const ins = db.prepare('INSERT OR IGNORE INTO saude (animal_brinco,tipo,produto,dose,data,proxima_dose,custo,observacoes,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?,?,?,?)');
  let inseridos = 0;
  const uuid = () => Date.now().toString(36)+Math.random().toString(36).slice(2);

  db.transaction(() => {
    for(const brinco of brincos){
      const i = ins.run(brinco, tipo||'Vacinação', produto_nome||'', dose||'', data||new Date().toISOString().slice(0,10), proxima_dose||null, custo_por_animal||0, observacoes||'', wId, uuid());
      if(i.changes>0) inseridos++;
    }
    // Baixar estoque do produto
    if(produto_id && inseridos>0){
      db.prepare('UPDATE produtos SET estoque_atual=MAX(0,estoque_atual-?) WHERE id=?').run(inseridos, produto_id);
    }
    // Lançar custo no financeiro
    const custoTotal = (custo_por_animal||0) * inseridos;
    if(custoTotal>0){
      db.prepare('INSERT INTO financeiro (tipo,categoria,valor,data,observacao,registrado_por) VALUES (?,?,?,?,?,?)').run(
        'saida','Medicamento', custoTotal, data||new Date().toISOString().slice(0,10),
        `Vacinação em lote: ${produto_nome||tipo} — ${inseridos} animais`, wId
      );
    }
    if(wId) addFeed(wId,'Saúde',`Vacinação em lote: ${produto_nome||tipo} em ${inseridos} animais`,'amber');
  })();
  res.json({ok:true, inseridos});
});

// ── FINANCEIRO ────────────────────────────────────
app.get('/api/financeiro', authOwner, (req,res) => {
  res.json(db.prepare(`SELECT f.*,v.nome as vaqueiro_nome FROM financeiro f LEFT JOIN vaqueiros v ON f.registrado_por=v.id ORDER BY f.data DESC`).all());
});

app.post('/api/financeiro', authAny, (req,res) => {
  const {tipo,categoria,valor,data,animal_brinco,observacao} = req.body;
  if (!valor||valor<=0) return res.status(400).json({error:'Valor inválido.'});
  const wId = req.session.user.role==='worker' ? req.session.user.id : null;
  db.prepare('INSERT INTO financeiro (tipo,categoria,valor,data,animal_brinco,observacao,registrado_por) VALUES (?,?,?,?,?,?,?)').run(tipo||'entrada',categoria||'Outro',valor,data||new Date().toISOString().slice(0,10),animal_brinco||'',observacao||'',wId);
  if (wId) addFeed(wId,'Financeiro',`${tipo==='saida'?'Saída':'Entrada'}: ${categoria} R$${Number(valor).toFixed(2)}`,'red');
  res.json({ok:true});
});

// ── DASHBOARD ─────────────────────────────────────
app.get('/api/dashboard', authOwner, (req,res) => {
  const animais  = db.prepare("SELECT COUNT(*) as n FROM animais WHERE ativo=1").get().n;
  const vaqueiros= db.prepare("SELECT COUNT(*) as n FROM vaqueiros WHERE ativo=1").get().n;
  const nasc_mes = db.prepare("SELECT COUNT(*) as n FROM nascimentos WHERE strftime('%Y-%m',data_nascimento)=strftime('%Y-%m','now')").get().n;
  const saude_venc= db.prepare("SELECT COUNT(*) as n FROM saude WHERE proxima_dose<date('now') AND proxima_dose!=''").get().n;
  const gestantes= db.prepare("SELECT COUNT(*) as n FROM reproducao WHERE resultado='Positivo' AND (data_parto_previsto IS NULL OR data_parto_previsto>=date('now'))").get().n;
  const ent = db.prepare("SELECT COALESCE(SUM(valor),0) as s FROM financeiro WHERE tipo='entrada'").get().s;
  const sai = db.prepare("SELECT COALESCE(SUM(valor),0) as s FROM financeiro WHERE tipo='saida'").get().s;
  const feed = db.prepare("SELECT f.*,v.nome as vaqueiro_nome FROM feed f LEFT JOIN vaqueiros v ON f.vaqueiro_id=v.id ORDER BY f.id DESC LIMIT 15").all();
  const alertas_saude = db.prepare("SELECT s.*,a.nome as animal_nome FROM saude s LEFT JOIN animais a ON s.animal_brinco=a.brinco WHERE s.proxima_dose!='' AND s.proxima_dose<=date('now','+30 days') ORDER BY s.proxima_dose LIMIT 10").all();
  const partos_prox = db.prepare("SELECT r.*,a.nome as animal_nome FROM reproducao r LEFT JOIN animais a ON r.femea_brinco=a.brinco WHERE r.resultado='Positivo' AND r.data_parto_previsto>=date('now') ORDER BY r.data_parto_previsto LIMIT 5").all();
  const cfg = {};
  db.prepare('SELECT chave,valor FROM config').all().forEach(r => cfg[r.chave]=r.valor);
  res.json({animais,vaqueiros,nasc_mes,saude_venc,gestantes,saldo:ent-sai,feed,alertas_saude,partos_prox,config:cfg});
});

// ── FEED ──────────────────────────────────────────
app.get('/api/feed', authOwner, (req,res) => {
  res.json(db.prepare("SELECT f.*,v.nome as vaqueiro_nome FROM feed f LEFT JOIN vaqueiros v ON f.vaqueiro_id=v.id ORDER BY f.id DESC LIMIT 100").all());
});

// ── RELATÓRIO PDF ─────────────────────────────────
app.get('/api/relatorio/pdf', authOwner, (req,res) => {
  try {
    const PDFDocument = require('pdfkit');
    const doc = new PDFDocument({margin:50});
    const cfg = {};
    db.prepare('SELECT chave,valor FROM config').all().forEach(r => cfg[r.chave]=r.valor);
    const animais = db.prepare("SELECT * FROM animais WHERE ativo=1").all();
    const nascimentos = db.prepare("SELECT * FROM nascimentos ORDER BY data_nascimento DESC LIMIT 20").all();
    const saude = db.prepare("SELECT * FROM saude ORDER BY data DESC LIMIT 20").all();
    const ent = db.prepare("SELECT COALESCE(SUM(valor),0) as s FROM financeiro WHERE tipo='entrada'").get().s;
    const sai = db.prepare("SELECT COALESCE(SUM(valor),0) as s FROM financeiro WHERE tipo='saida'").get().s;

    res.setHeader('Content-Type','application/pdf');
    res.setHeader('Content-Disposition',`attachment; filename=fazendapro-relatorio-${new Date().toISOString().slice(0,10)}.pdf`);
    doc.pipe(res);

    // Cabeçalho
    doc.fontSize(22).fillColor('#0F6E56').text(cfg.fazenda_nome||'FazendaPro', {align:'center'});
    doc.fontSize(12).fillColor('#666').text(`Relatório gerado em ${new Date().toLocaleDateString('pt-BR')}`, {align:'center'});
    doc.moveDown(2);

    // Resumo
    doc.fontSize(16).fillColor('#1a1a1a').text('Resumo do rebanho');
    doc.moveTo(50,doc.y).lineTo(545,doc.y).strokeColor('#0F6E56').stroke();
    doc.moveDown(0.5);
    doc.fontSize(12).fillColor('#333');
    doc.text(`Total de animais ativos: ${animais.length}`);
    doc.text(`Nascimentos este mês: ${nascimentos.filter(n=>n.data_nascimento>=new Date().toISOString().slice(0,7)).length}`);
    doc.text(`Saldo financeiro: R$ ${(ent-sai).toLocaleString('pt-BR',{minimumFractionDigits:2})}`);
    doc.moveDown(1.5);

    // Animais
    doc.fontSize(16).fillColor('#1a1a1a').text('Rebanho');
    doc.moveTo(50,doc.y).lineTo(545,doc.y).strokeColor('#0F6E56').stroke();
    doc.moveDown(0.5);
    animais.slice(0,30).forEach(a => {
      doc.fontSize(11).fillColor('#333').text(`${a.brinco}  ${a.nome||''}  ${a.categoria}  ${a.raca}  ${a.peso?a.peso+' kg':''}`);
    });
    doc.moveDown(1.5);

    // Nascimentos
    if (nascimentos.length) {
      doc.fontSize(16).fillColor('#1a1a1a').text('Últimos nascimentos');
      doc.moveTo(50,doc.y).lineTo(545,doc.y).strokeColor('#0F6E56').stroke();
      doc.moveDown(0.5);
      nascimentos.slice(0,15).forEach(n => {
        doc.fontSize(11).fillColor('#333').text(`${n.data_nascimento}  Bezerro: ${n.brinco_bezerro}  Mãe: ${n.mae_brinco}  ${n.sexo}  ${n.peso_nascimento?n.peso_nascimento+' kg':''}`);
      });
      doc.moveDown(1.5);
    }

    // Saúde
    if (saude.length) {
      doc.fontSize(16).fillColor('#1a1a1a').text('Últimos procedimentos de saúde');
      doc.moveTo(50,doc.y).lineTo(545,doc.y).strokeColor('#0F6E56').stroke();
      doc.moveDown(0.5);
      saude.slice(0,15).forEach(s => {
        doc.fontSize(11).fillColor('#333').text(`${s.data}  ${s.animal_brinco}  ${s.tipo}  ${s.produto}${s.proxima_dose?'  Próx: '+s.proxima_dose:''}`);
      });
    }

    doc.end();
  } catch(e) {
    res.status(500).json({error:'Erro ao gerar PDF: '+e.message});
  }
});

// ── RELATÓRIO EXCEL (CSV) ─────────────────────────
app.get('/api/relatorio/csv/:tabela', authOwner, (req,res) => {
  const tabelas = {
    animais: 'SELECT brinco,nome,raca,categoria,sexo,nascimento,peso,origem,mae_brinco,pai_brinco,observacoes,criado_em FROM animais WHERE ativo=1',
    nascimentos: 'SELECT brinco_bezerro,nome_bezerro,sexo,mae_brinco,pai_brinco,data_nascimento,peso_nascimento,condicao,observacoes FROM nascimentos',
    saude: 'SELECT animal_brinco,tipo,produto,dose,data,proxima_dose,custo,observacoes FROM saude ORDER BY data DESC',
    pesagens: 'SELECT animal_brinco,peso,data,condicao_corporal,observacoes FROM pesagens ORDER BY data DESC',
    vendas: 'SELECT animal_brinco,animal_nome,categoria,comprador,data,peso_venda,valor,forma_pagamento,observacao FROM vendas ORDER BY data DESC',
    nutricao: 'SELECT data,tipo,produto,lote,quantidade_kg,num_animais,custo_total,observacoes FROM nutricao ORDER BY data DESC',
    financeiro: 'SELECT tipo,categoria,valor,data,animal_brinco,observacao FROM financeiro ORDER BY data DESC'
  };
  const query = tabelas[req.params.tabela];
  if (!query) return res.status(400).json({error:'Tabela inválida.'});
  const rows = db.prepare(query).all();
  if (!rows.length) return res.status(404).json({error:'Sem dados.'});
  const headers = Object.keys(rows[0]).join(';');
  const lines = rows.map(r => Object.values(r).map(v => `"${String(v||'').replace(/"/g,'""')}"`).join(';'));
  res.setHeader('Content-Type','text/csv; charset=utf-8');
  res.setHeader('Content-Disposition',`attachment; filename=fazendapro-${req.params.tabela}-${new Date().toISOString().slice(0,10)}.csv`);
  res.send('\uFEFF'+headers+'\n'+lines.join('\n'));
});

app.delete('/api/financeiro/:id', authOwner, (req,res) => {
  db.prepare('DELETE FROM financeiro WHERE id = ?').run(req.params.id);
  res.json({ok:true});
});

// ── CONFERÊNCIA DO GADO ───────────────────────────
app.get('/api/conferencias', authAny, (req,res) => {
  res.json(db.prepare(`
    SELECT c.*, v.nome as vaqueiro_nome,
      (SELECT COUNT(*) FROM conferencia_animais WHERE conferencia_id=c.id AND status='presente') as confirmados,
      (SELECT COUNT(*) FROM conferencia_animais WHERE conferencia_id=c.id AND status='ausente') as ausentes
    FROM conferencias c LEFT JOIN vaqueiros v ON c.registrado_por=v.id
    ORDER BY c.id DESC LIMIT 50
  `).all());
});

app.post('/api/conferencias', authAny, (req,res) => {
  const {lote, total_esperado, observacoes} = req.body;
  const wId = req.session.user.role==='worker' ? req.session.user.id : null;
  const info = db.prepare('INSERT INTO conferencias (data,lote,total_esperado,status,observacoes,registrado_por) VALUES (?,?,?,?,?,?)').run(
    new Date().toISOString().slice(0,10), lote||'Geral', total_esperado||0, 'em_andamento', observacoes||'', wId
  );
  if(wId) addFeed(wId,'Conferência',`Iniciou conferência — Lote: ${lote||'Geral'}`,'teal');
  res.json({id:info.lastInsertRowid});
});

app.get('/api/conferencias/:id', authAny, (req,res) => {
  const conf = db.prepare('SELECT * FROM conferencias WHERE id=?').get(req.params.id);
  if(!conf) return res.status(404).json({error:'Conferência não encontrada.'});
  const animais = db.prepare('SELECT * FROM conferencia_animais WHERE conferencia_id=? ORDER BY id').all(req.params.id);
  res.json({...conf, animais});
});

app.post('/api/conferencias/:id/registrar', authAny, (req,res) => {
  const {brinco, status, observacao} = req.body;
  if(!brinco) return res.status(400).json({error:'Informe o brinco.'});
  const conf = db.prepare('SELECT * FROM conferencias WHERE id=?').get(req.params.id);
  if(!conf) return res.status(404).json({error:'Conferência não encontrada.'});
  if(conf.status==='finalizada') return res.status(400).json({error:'Conferência já finalizada.'});

  const animal = db.prepare('SELECT nome FROM animais WHERE brinco=?').get(brinco);
  const jaReg = db.prepare('SELECT id FROM conferencia_animais WHERE conferencia_id=? AND animal_brinco=?').get(req.params.id, brinco);

  if(jaReg) {
    db.prepare('UPDATE conferencia_animais SET status=?,observacao=? WHERE id=?').run(status||'presente', observacao||'', jaReg.id);
  } else {
    db.prepare('INSERT INTO conferencia_animais (conferencia_id,animal_brinco,animal_nome,status,observacao) VALUES (?,?,?,?,?)').run(
      req.params.id, brinco, animal?.nome||'', status||'presente', observacao||''
    );
  }

  // Atualizar totais
  const presentes = db.prepare("SELECT COUNT(*) as n FROM conferencia_animais WHERE conferencia_id=? AND status='presente'").get(req.params.id).n;
  const ausentes  = db.prepare("SELECT COUNT(*) as n FROM conferencia_animais WHERE conferencia_id=? AND status='ausente'").get(req.params.id).n;
  db.prepare('UPDATE conferencias SET total_presentes=?,total_ausentes=? WHERE id=?').run(presentes, ausentes, req.params.id);

  res.json({ok:true, animal_nome:animal?.nome||'', presentes, ausentes});
});

app.patch('/api/conferencias/:id/finalizar', authAny, (req,res) => {
  const conf = db.prepare('SELECT * FROM conferencias WHERE id=?').get(req.params.id);
  if(!conf) return res.status(404).json({error:'Não encontrada.'});
  db.prepare('UPDATE conferencias SET status=? WHERE id=?').run('finalizada', req.params.id);
  const wId = req.session.user.role==='worker' ? req.session.user.id : null;
  if(wId) addFeed(wId,'Conferência',`Finalizou conferência — ${conf.total_presentes} presentes, ${conf.total_ausentes} ausentes`,'teal');
  res.json({ok:true});
});

app.delete('/api/conferencias/todas', authOwner, (req,res) => {
  db.transaction(() => {
    const ids = db.prepare("SELECT id FROM conferencias WHERE status='finalizada'").all().map(r=>r.id);
    ids.forEach(id => {
      db.prepare('DELETE FROM conferencia_animais WHERE conferencia_id=?').run(id);
      db.prepare('DELETE FROM conferencias WHERE id=?').run(id);
    });
  })();
  res.json({ok:true});
});

app.delete('/api/conferencias/:id', authOwner, (req,res) => {
  db.prepare('DELETE FROM conferencia_animais WHERE conferencia_id=?').run(req.params.id);
  db.prepare('DELETE FROM conferencias WHERE id=?').run(req.params.id);
  res.json({ok:true});
});

// ── MORTALIDADE ───────────────────────────────────
app.get('/api/mortalidade', authAny, (req,res) => {
  res.json(db.prepare(`
    SELECT m.*, v.nome as vaqueiro_nome FROM mortalidade m
    LEFT JOIN vaqueiros v ON m.registrado_por=v.id
    ORDER BY m.data_obito DESC
  `).all());
});

app.post('/api/mortalidade', authAny, (req,res) => {
  const {animal_brinco,animal_nome,data_obito,causa,descricao,localizacao,peso_estimado,foto,sync_id} = req.body;
  if(!animal_brinco) return res.status(400).json({error:'Informe o brinco do animal.'});
  const wId = req.session.user.role==='worker' ? req.session.user.id : null;
  const sid = sync_id || (Date.now().toString(36)+Math.random().toString(36).slice(2));
  try {
    db.prepare('INSERT OR IGNORE INTO mortalidade (animal_brinco,animal_nome,data_obito,causa,descricao,localizacao,peso_estimado,foto,registrado_por,sync_id) VALUES (?,?,?,?,?,?,?,?,?,?)').run(
      animal_brinco, animal_nome||'', data_obito||new Date().toISOString().slice(0,10),
      causa||'Não identificada', descricao||'', localizacao||'',
      peso_estimado||null, foto||'', wId, sid
    );
    // Desativar animal no rebanho
    db.prepare('UPDATE animais SET ativo=0 WHERE brinco=?').run(animal_brinco);
    if(wId) addFeed(wId,'Mortalidade',`Óbito registrado — animal ${animal_brinco}${animal_nome?' ('+animal_nome+')':''}`,'red');
    res.json({ok:true});
  } catch(e) {
    res.status(500).json({error:e.message});
  }
});

app.delete('/api/mortalidade/:id', authOwner, (req,res) => {
  db.prepare('DELETE FROM mortalidade WHERE id=?').run(req.params.id);
  res.json({ok:true});
});

// ── ALERTA WHATSAPP (via wa.me link) ─────────────
app.get('/api/alertas/whatsapp', authOwner, (req,res) => {
  const vencidos = db.prepare("SELECT s.*,a.nome as animal_nome FROM saude s LEFT JOIN animais a ON s.animal_brinco=a.brinco WHERE s.proxima_dose<date('now') AND s.proxima_dose!=''").all();
  const cfg = {};
  db.prepare('SELECT chave,valor FROM config').all().forEach(r=>cfg[r.chave]=r.valor);
  if (!vencidos.length) return res.json({ok:true,msg:'Nenhum procedimento vencido.'});
  const linhas = vencidos.map(v=>`• Animal ${v.animal_brinco}${v.animal_nome?' ('+v.animal_nome+')':''}: ${v.tipo} — ${v.produto} (venceu ${v.proxima_dose})`).join('\n');
  const texto = encodeURIComponent(`🐄 *FazendaPro — Alertas de saúde*\n\nOs seguintes procedimentos estão vencidos:\n\n${linhas}\n\nAcesse o sistema para registrar os procedimentos.`);
  const numero = (cfg.whatsapp_alertas||'').replace(/\D/g,'');
  res.json({ok:true,url:`https://wa.me/${numero}?text=${texto}`,count:vencidos.length});
});

app.listen(PORT, () => console.log(`FazendaPro v12 rodando na porta ${PORT}`));
