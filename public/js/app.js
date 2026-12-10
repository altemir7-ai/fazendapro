const App = (() => {
  let me = null;
  const hoje = () => new Date().toISOString().slice(0,10);
  const fmtData = d => { if(!d)return'—'; const[y,m,dd]=d.split('-'); return`${dd}/${m}/${y}`; };
  const fmtBR = v => Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const diasAte = d => Math.round((new Date(d)-new Date())/86400000);
  const catBadge = {Vaca:'b-teal',Touro:'b-blue',Novilha:'b-amber',Bezerro:'b-green',Bezerra:'b-pink',Boi:'b-gray',Garrote:'b-blue'};

  // ── SISTEMA DE CONFIRMAÇÃO CENTRALIZADO ──────────
  const Confirm = (() => {
    let _callback = null;

    function mostrar({icone='⚠️', titulo, corpo, labelConfirmar='Confirmar', tipo='danger', callback}){
      document.getElementById('cm-icon').textContent = icone;
      document.getElementById('cm-title').textContent = titulo;
      document.getElementById('cm-body').innerHTML = corpo;
      const btn = document.getElementById('cm-btn');
      btn.textContent = labelConfirmar;
      btn.className = `confirm-modal-confirm ${tipo}`;
      _callback = callback;
      document.getElementById('confirm-modal-bg').classList.add('show');
    }

    function cancelar(){
      _callback = null;
      document.getElementById('confirm-modal-bg').classList.remove('show');
    }

    async function executar(){
      document.getElementById('confirm-modal-bg').classList.remove('show');
      if(_callback) await _callback();
      _callback = null;
    }

    return { mostrar, cancelar, executar };
  })();

  window.Confirm = Confirm;

  async function api(method,path,body){
    const opts={method,headers:{'Content-Type':'application/json'}};
    if(body)opts.body=JSON.stringify(body);
    const r=await fetch(path,opts);
    const data=await r.json();
    if(!r.ok)throw new Error(data.error||'Erro desconhecido');
    return data;
  }

  // Sexo automático por categoria
  const sexoPorCategoria = {
    'Vaca':'Femea','Novilha':'Femea','Bezerra':'Femea',
    'Touro':'Macho','Boi':'Macho','Bezerro':'Macho','Garrote':'Macho'
  };
  window.autoSexoCategoria = (cat)=>{
    const sexo = sexoPorCategoria[cat];
    if(sexo) document.getElementById('w-r-sexo').value = sexo;
  };

  // ── TOAST ──
  function toast(msg,dur=2800){
    const el=document.getElementById('toast');
    el.textContent=msg; el.classList.add('show');
    setTimeout(()=>el.classList.remove('show'),dur);
  }

  // ── STATUS BAR ──
  Sync.setCallback((status,pending=0)=>{
    ['status-bar','status-bar-w'].forEach(id=>{
      const bar=document.getElementById(id); if(!bar)return;
      bar.className='status-bar '+status;
      bar.querySelector('.status-dot').className='status-dot '+(status==='online'?'dot-green':status==='syncing'?'dot-blue':'dot-amber');
      bar.querySelector('.status-txt').textContent=status==='syncing'?'Enviando dados...':status==='online'?(pending>0?'Sincronizando...':'Online — dados sincronizados'):'Offline — dados salvos no celular';
      const pb=bar.querySelector('.pending-badge');
      pb.textContent=pending>0?pending+' pendente(s)':'';
      pb.style.display=pending>0?'inline':'none';
    });
    if(me?.role==='worker')updatePendingIndicator();
  });

  async function updatePendingIndicator(){
    const n=await LocalDB.countPending();
    const el=document.getElementById('pending-indicator'); if(!el)return;
    el.style.display=n>0?'flex':'none';
    if(n>0){document.getElementById('pending-num').textContent=n; document.getElementById('pending-msg').textContent=n===1?'registro aguardando envio':'registros aguardando envio';}
  }

  // ── LOGIN ──
  let loginRole='owner';
  window.setLoginRole=(role,btn)=>{
    loginRole=role;
    document.querySelectorAll('.role-btn').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('f-owner').classList.toggle('hidden',role!=='owner');
    document.getElementById('f-worker').classList.toggle('hidden',role!=='worker');
    document.getElementById('login-err').textContent='';
    document.getElementById('esqueci-wrap').classList.toggle('hidden',role!=='owner');
  };

  window.doLogin=async()=>{
    const errEl=document.getElementById('login-err'); errEl.textContent='';
    try{
      let body;
      if(loginRole==='owner') body={role:'owner',usuario:document.getElementById('l-usuario').value.trim(),senha:document.getElementById('l-senha').value};
      else body={role:'worker',codigo:document.getElementById('l-codigo').value.trim().toUpperCase(),senha:document.getElementById('l-senha-w').value};
      const data=await api('POST','/api/login',body);
      me=data; initApp();
    }catch(e){errEl.textContent=e.message;}
  };

  window.logout=async()=>{
    await api('POST','/api/logout').catch(()=>{});
    me=null; showScreen('login');
  };

  function initApp(){
    if(me.role==='owner'){
      showScreen('owner');
      document.getElementById('owner-user-chip').textContent='Proprietário';
      loadConfig().then(()=>loadOwnerPage('painel'));
      setInterval(()=>{if(document.getElementById('op-feed')?.classList.contains('active'))loadFeed();},10000);
    } else {
      showScreen('worker');
      document.getElementById('worker-user-chip').textContent=me.nome.split(' ')[0];
      document.getElementById('wk-page-home').classList.add('active');
      setTodayDates();
      updatePendingIndicator();
      Sync.updateStatusBar();
      Sync.run();
      // Carregar nome da fazenda para o vaqueiro
      api('GET','/api/config/publica').then(c=>{
        if(c.fazenda_nome) document.getElementById('worker-fazenda-nome').textContent=c.fazenda_nome;
      }).catch(()=>{});
      // Carregar datalists para o vaqueiro
      api('GET','/api/animais/lista').then(animais=>{
        animaisCache = animais;
        preencherDatalistsAnimais();
      }).catch(()=>{});
      api('GET','/api/produtos').then(prods=>{
        produtosCache = prods;
        preencherDatalistsProdutos();
      }).catch(()=>{});
    }
  }

  function showScreen(s){
    ['login','owner','worker'].forEach(x=>document.getElementById('screen-'+x).classList.toggle('hidden',x!==s));
  }

  // ── CONFIG ──
  let cfg={};
  async function loadConfig(){
    try{
      cfg=await api('GET','/api/config');
      document.getElementById('owner-fazenda-nome').textContent=cfg.fazenda_nome||'FazendaPro';
      document.getElementById('topbar-fazenda-nome').textContent=cfg.fazenda_nome||'FazendaPro';
    }catch(e){}
  }

  // ── OWNER NAV ──
  window.ownerNav=(page,btn)=>{
    document.querySelectorAll('.owner-page').forEach(p=>p.classList.remove('active'));
    document.querySelectorAll('.owner-nav-item').forEach(b=>b.classList.remove('active'));
    document.getElementById('op-'+page).classList.add('active');
    btn.classList.add('active');
    loadOwnerPage(page);
  };

  function loadOwnerPage(page){
    if(page==='painel')loadDash();
    if(page==='feed')loadFeed();
    if(page==='rebanho')loadRebanho();
    if(page==='saude')loadSaude();
    if(page==='financeiro')loadFinanceiro();
    if(page==='vaqueiros')loadVaqueiros();
    if(page==='produtos')loadProdutos();
    if(page==='relatorios')renderRelatorios();
    if(page==='config'){renderConfig();carregarSeguranca();}
    if(page==='conferencia')loadConferencias();
    if(page==='mortalidade')loadMortalidade();
    if(page==='vendas')loadVendas();
    if(page==='nutricao')loadNutricao();
  }

  // ── DASHBOARD ──
  async function loadDash(){
    try{
      const d=await api('GET','/api/dashboard');
      cfg=d.config||cfg;
      document.getElementById('owner-fazenda-nome').textContent=cfg.fazenda_nome||'FazendaPro';
      document.getElementById('topbar-fazenda-nome').textContent=cfg.fazenda_nome||'FazendaPro';
      document.getElementById('dash-animais').textContent=d.animais;
      document.getElementById('dash-vaqueiros').textContent=d.vaqueiros;
      document.getElementById('dash-nascimentos').textContent=d.nasc_mes;
      document.getElementById('dash-gestantes').textContent=d.gestantes;
      document.getElementById('dash-saude').textContent=d.saude_venc;
      document.getElementById('dash-saude').style.color=d.saude_venc>0?'#dc2626':'#0F6E56';
      document.getElementById('dash-saldo').textContent='R$ '+fmtBR(d.saldo);
      document.getElementById('dash-saldo').style.color=d.saldo>=0?'#0F6E56':'#dc2626';
      document.getElementById('dash-feed').innerHTML=renderFeedHtml(d.feed.slice(0,8));
      // Alertas
      let alertsHtml='';
      if(d.saude_venc>0) alertsHtml+=`<div class="alert al-red">⚠️ ${d.saude_venc} procedimento(s) de saúde vencido(s). <button class="btn btn-sm" style="margin-left:8px" onclick="enviarAlertaWhatsApp()">Alertar via WhatsApp</button></div>`;
      d.alertas_saude.filter(s=>diasAte(s.proxima_dose)>=0&&diasAte(s.proxima_dose)<=30).forEach(s=>{
        const d_=diasAte(s.proxima_dose);
        alertsHtml+=`<div class="alert al-amber">💉 ${s.animal_brinco}${s.animal_nome?' ('+s.animal_nome+')':''} — ${s.produto} em ${d_===0?'hoje':d_+'d'}</div>`;
      });
      d.partos_prox.forEach(p=>{
        const d_=diasAte(p.data_parto_previsto);
        alertsHtml+=`<div class="alert al-blue">🐄 Parto previsto: ${p.femea_brinco}${p.animal_nome?' ('+p.animal_nome+')':''} em ${d_<=0?'em breve':d_+'d'}</div>`;
      });
      if(!alertsHtml)alertsHtml='<div class="alert al-green">✅ Nenhum alerta no momento. Tudo em dia!</div>';
      document.getElementById('dash-alerts').innerHTML=alertsHtml;
    }catch(e){console.error(e);}
  }

  window.enviarAlertaWhatsApp=async()=>{
    try{
      const d=await api('GET','/api/alertas/whatsapp');
      if(d.url){window.open(d.url,'_blank');} else toast(d.msg||'Nenhum alerta.');
    }catch(e){toast('Configure o WhatsApp nas configurações.');}
  };

  async function loadFeed(){
    try{
      const feed=await api('GET','/api/feed');
      document.getElementById('feed-list').innerHTML=renderFeedHtml(feed);
    }catch(e){}
  }

  function renderFeedHtml(feed){
    if(!feed?.length)return'<div class="empty"><div class="empty-icon">📭</div><div class="empty-text">Nenhuma atividade ainda.</div></div>';
    return feed.map(f=>`<div class="feed-item"><div class="feed-dot fd-${f.cor}"></div><div><div class="feed-title">${f.vaqueiro_nome||'Sistema'} — ${f.descricao}</div><div class="feed-meta">${f.tipo} · ${fmtData(f.data)} às ${f.hora}</div></div></div>`).join('');
  }

  // ── REBANHO ──
  let animaisCache=[], filtroRebanho='todos', buscaRebanho='';
  async function loadRebanho(){
    try{
      animaisCache=await api('GET','/api/animais');
      document.getElementById('rebanho-count').textContent=animaisCache.length+' animal(is)';
      atualizarContsFiltros();
      renderRebanho();
    }catch(e){}
  }

  function atualizarContsFiltros(){
    const cats = ['Vaca','Touro','Boi','Novilha','Garrote','Bezerro','Bezerra'];
    const total = animaisCache.length;
    // Atualizar botão Todos
    document.querySelectorAll('.filter-btn-rebanho').forEach(btn => {
      const txt = btn.textContent.replace(/\s*\(\d+\)/,'').trim();
      if(txt==='Todos') { btn.textContent=`Todos (${total})`; return; }
      const cat = cats.find(c=>c===txt||c+'s'===txt||c+'as'===txt||
        (txt==='Vacas'&&c==='Vaca')||(txt==='Touros'&&c==='Touro')||
        (txt==='Bois'&&c==='Boi')||(txt==='Novilhas'&&c==='Novilha')||
        (txt==='Garrotes'&&c==='Garrote')||(txt==='Bezerros'&&c==='Bezerro')||(txt==='Bezerras'&&c==='Bezerra'));
      if(cat){
        const n = animaisCache.filter(a=>a.categoria===cat).length;
        btn.textContent=`${txt} (${n})`;
      }
    });
  }

  function renderRebanho(){
    const busca=buscaRebanho.toLowerCase();
    let lista=animaisCache.filter(a=>{
      const mb=!busca||(a.brinco+a.nome+a.raca+a.categoria).toLowerCase().includes(busca);
      const mf=filtroRebanho==='todos'||a.categoria===filtroRebanho;
      return mb&&mf;
    });
    document.getElementById('animais-list').innerHTML=lista.length?lista.map(a=>`
      <div class="list-item">
        <div class="list-icon" style="background:#f0fdf9">${a.categoria==='Touro'?'🐂':a.categoria==='Bezerro'||a.categoria==='Bezerra'?'🐄':'🐄'}</div>
        <div class="list-body">
          <div class="list-title">${a.brinco}${a.nome?' — '+a.nome:''}</div>
          <div class="list-sub"><span class="badge ${catBadge[a.categoria]||'b-gray'}">${a.categoria}</span> ${a.raca}${a.peso?' · '+a.peso+' kg':''}</div>
          ${a.mae_brinco?`<div class="list-sub">Mãe: ${a.mae_brinco}${a.pai_brinco?' · Pai: '+a.pai_brinco:''}</div>`:''}
          <div class="list-sub">Por: ${a.vaqueiro_nome||'Proprietário'} · ${fmtData(a.criado_em)}</div>
        </div>
        <button class="btn btn-sm" onclick="editarAnimal(${a.id})">Editar</button>
        <button class="btn btn-sm" onclick="abrirVenda('${a.brinco}')">Vender</button>
        <button class="btn btn-sm" onclick="verHistorico('${a.brinco}','${(a.nome||'').replace(/'/g,"\\'")}')">Histórico</button>
        <button class="btn btn-sm btn-danger" onclick="deleteAnimal(${a.id},'${a.brinco}','${(a.nome||'').replace(/'/g,"\\'")}')">×</button>
      </div>`).join(''):'<div class="empty"><div class="empty-icon">🐄</div><div class="empty-text">Nenhum animal encontrado.</div></div>';
  }

  window.editarAnimal=(id)=>{const a=animaisCache.find(x=>x.id===id);if(a)abrirEdicao('animais',a,loadRebanho);};
  window.filtrarRebanho=(f,btn)=>{filtroRebanho=f;document.querySelectorAll('.filter-btn-rebanho').forEach(b=>b.classList.remove('active'));btn.classList.add('active');renderRebanho();};
  window.buscarRebanho=(v)=>{buscaRebanho=v;renderRebanho();};
  window.deleteAnimal=async(id,brinco,nome)=>{
    Confirm.mostrar({
      icone:'🐄',
      titulo:'Remover animal',
      corpo:`Deseja remover o animal <strong>${brinco}${nome?' — '+nome:''}</strong> do rebanho ativo?<br><br>O registro será mantido no histórico.`,
      labelConfirmar:'Remover',
      tipo:'danger',
      callback: async()=>{ await api('DELETE',`/api/animais/${id}`); loadRebanho(); toast('Animal removido.'); }
    });
  };

  // ── SAÚDE ──
  let saudeCache=[];
  window.editarSaude=(id)=>{const r=saudeCache.find(x=>x.id===id);if(r)abrirEdicao('saude',r,loadSaude);};
  async function loadSaude(){
    try{
      const rows=await api('GET','/api/saude'); saudeCache=rows;
      document.getElementById('saude-list').innerHTML=rows.length?rows.map(s=>{
        const d=s.proxima_dose?diasAte(s.proxima_dose):null;
        const pb=s.proxima_dose?`<span class="badge ${d<0?'b-red':d<=30?'b-amber':'b-green'}">${fmtData(s.proxima_dose)}</span>`:'';
        return`<div class="list-item"><div class="list-icon" style="background:#fef3c7">💉</div><div class="list-body"><div class="list-title">${s.animal_brinco} — ${s.tipo}</div><div class="list-sub">${s.produto}${s.dose?' · '+s.dose:''} · ${fmtData(s.data)}</div>${pb?`<div style="margin-top:4px">Próxima: ${pb}</div>`:''}<div class="list-sub">Por: ${s.vaqueiro_nome||'Proprietário'}</div></div><button class="btn btn-sm" onclick="editarSaude(${s.id})">Editar</button></div>`;
      }).join(''):'<div class="empty"><div class="empty-icon">💉</div><div class="empty-text">Nenhum registro de saúde.</div></div>';
    }catch(e){}
  }

  // ── FINANCEIRO ──
  let finCache=[];
  async function loadFinanceiro(){
    try{
      finCache=await api('GET','/api/financeiro');
      const ent=finCache.filter(f=>f.tipo==='entrada').reduce((a,f)=>a+f.valor,0);
      const sai=finCache.filter(f=>f.tipo==='saida').reduce((a,f)=>a+f.valor,0);
      document.getElementById('fin-ent').textContent='R$ '+fmtBR(ent);
      document.getElementById('fin-sai').textContent='R$ '+fmtBR(sai);
      document.getElementById('fin-sal').textContent='R$ '+fmtBR(ent-sai);
      document.getElementById('fin-sal').style.color=ent-sai>=0?'#0F6E56':'#dc2626';
      renderFinanceiro();
    }catch(e){}
  }

  function renderFinanceiro(){
    document.getElementById('fin-list').innerHTML=finCache.length?finCache.map(f=>`
      <div class="list-item">
        <div class="list-icon" style="background:${f.tipo==='entrada'?'#d1fae5':'#fee2e2'}">${f.tipo==='entrada'?'📈':'📉'}</div>
        <div class="list-body">
          <div class="list-title">${f.categoria}</div>
          <div class="list-sub">${fmtData(f.data)}${f.observacao?' · '+f.observacao:''}</div>
          <div class="list-sub">Por: ${f.vaqueiro_nome||'Proprietário'}</div>
        </div>
        <div class="list-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
          <div style="font-weight:700;color:${f.tipo==='entrada'?'#0F6E56':'#dc2626'}">${f.tipo==='entrada'?'+':'-'} R$ ${fmtBR(f.valor)}</div>
          <button class="btn btn-sm" onclick="editarLanc(${f.id})">Editar</button>
          <button class="btn btn-sm btn-danger" onclick="excluirLancamento(${f.id},'${f.categoria}',${f.valor},'${f.tipo}')">Excluir</button>
        </div>
      </div>`).join(''):'<div class="empty"><div class="empty-icon">💵</div><div class="empty-text">Nenhum lançamento ainda.</div></div>';
  }

  window.editarLanc=(id)=>{const f=finCache.find(x=>x.id===id);if(f)abrirEdicao('financeiro',f,loadFinanceiro);};
  window.excluirLancamento = async(id, categoria, valor, tipo) => {
    Confirm.mostrar({
      icone: tipo==='entrada'?'📈':'📉',
      titulo: 'Excluir lançamento',
      corpo: `Deseja excluir este lançamento?<br><br>Categoria: <strong>${categoria}</strong><br>Valor: <strong>${tipo==='entrada'?'+':'-'} R$ ${fmtBR(valor)}</strong><br><br><span style="color:#dc2626">✗ Esta ação não pode ser desfeita.</span>`,
      labelConfirmar: 'Excluir',
      tipo: 'danger',
      callback: async() => {
        try {
          await api('DELETE', `/api/financeiro/${id}`);
          await loadFinanceiro();
          toast('Lançamento excluído.');
        } catch(e) { toast('Erro: '+e.message); }
      }
    });
  };

  window.addFin=async()=>{
    const valor=parseFloat(document.getElementById('fin-valor').value);
    if(!valor||valor<=0){toast('Informe um valor válido.');return;}
    const tipo=document.getElementById('fin-tipo').value;
    const cat=document.getElementById('fin-cat').value;
    const data=document.getElementById('fin-data').value||hoje();
    const obs=document.getElementById('fin-obs').value.trim();
    Confirm.mostrar({
      icone:tipo==='entrada'?'📈':'📉',
      titulo:'Confirmar lançamento',
      corpo:`Confirma o registro de <strong>${tipo==='entrada'?'entrada':'saída'}</strong>?<br><br>Categoria: <strong>${cat}</strong><br>Valor: <strong>R$ ${fmtBR(valor)}</strong>`,
      labelConfirmar:'Lançar',
      tipo:'primary',
      callback:async()=>{
        try{
          await api('POST','/api/financeiro',{tipo,categoria:cat,valor,data,observacao:obs});
          ['fin-valor','fin-obs'].forEach(x=>document.getElementById(x).value='');
          closeSheet('sheet-fin'); loadFinanceiro(); toast('Lançamento registrado!');
        }catch(e){toast(e.message);}
      }
    });
  };

  // ── NASCIMENTOS ──
  let nascCache=[];
  async function loadNascimentos(){
    try{
      nascCache=await api('GET','/api/nascimentos');
      document.getElementById('nasc-list').innerHTML=nascCache.length?nascCache.map(n=>`
        <div class="list-item">
          <div class="list-icon" style="background:#f0fdf9">🐄</div>
          <div class="list-body">
            <div class="list-title">Bezerro: ${n.brinco_bezerro}${n.nome_bezerro?' — '+n.nome_bezerro:''}</div>
            <div class="list-sub"><span class="badge ${n.sexo==='Macho'?'b-blue':'b-pink'}">${n.sexo}</span> · Mãe: ${n.mae_brinco}${n.pai_brinco?' · Pai: '+n.pai_brinco:''}</div>
            <div class="list-sub">${fmtData(n.data_nascimento)}${n.peso_nascimento?' · '+n.peso_nascimento+' kg':''} · <span class="badge ${n.condicao==='Normal'?'b-green':'b-amber'}">${n.condicao}</span></div>
            <div class="list-sub">Por: ${n.vaqueiro_nome||'Proprietário'}</div>
          </div>
        </div>`).join(''):'<div class="empty"><div class="empty-icon">🐄</div><div class="empty-text">Nenhum nascimento registrado.</div></div>';
    }catch(e){}
  }

  // ── VAQUEIROS ──
  let vaqueirosCache=[], filtroVaqueiros='todos', buscaVaqueiros='';

  async function loadVaqueiros(){
    try{ vaqueirosCache=await api('GET','/api/vaqueiros'); renderVaqueiros(); }catch(e){}
  }

  function renderVaqueiros(){
    const busca=buscaVaqueiros.toLowerCase();
    let lista=vaqueirosCache.filter(w=>{
      const mb=!busca||w.nome.toLowerCase().includes(busca)||w.codigo.toLowerCase().includes(busca)||(w.telefone||'').includes(busca);
      const mf=filtroVaqueiros==='todos'||(filtroVaqueiros==='ativos'&&w.ativo)||(filtroVaqueiros==='inativos'&&!w.ativo);
      return mb&&mf;
    });
    const ativos=lista.filter(w=>w.ativo), inativos=lista.filter(w=>!w.ativo);
    const totA=vaqueirosCache.filter(w=>w.ativo).length, totI=vaqueirosCache.filter(w=>!w.ativo).length;
    document.getElementById('vaq-counter').textContent=`${totA} ativo(s) · ${totI} inativo(s)`;
    let html='';
    if(ativos.length){ html+=`<div class="section-title">Ativos (${ativos.length})</div>`; html+=ativos.map(w=>workerCard(w)).join(''); }
    if(inativos.length){ html+=`<div class="section-title" style="margin-top:1rem">Desativados (${inativos.length})</div>`; html+=inativos.map(w=>workerCard(w,true)).join(''); }
    document.getElementById('vaqueiros-list').innerHTML=html||'<div class="empty"><div class="empty-icon">👤</div><div class="empty-text">Nenhum vaqueiro.</div></div>';
  }

  function workerCard(w,inativo=false){
    const ini=w.nome.trim().split(' ').map(p=>p[0]).slice(0,2).join('').toUpperCase();
    const regs=(w.tot_animais||0)+(w.tot_pesagens||0)+(w.tot_saude||0)+(w.tot_nascimentos||0);
    return`<div class="worker-item" style="${inativo?'opacity:.65':''}">
      <div class="wk-av ${inativo?'inactive':''}">${ini}</div>
      <div class="wk-info">
        <div class="wk-name">${w.nome}</div>
        <div class="wk-meta">${w.codigo}${w.telefone?' · '+w.telefone:''}</div>
        <div class="wk-meta">${regs} registro(s) · desde ${fmtData(w.criado_em)}</div>
        <div style="margin-top:5px"><span class="badge ${inativo?'b-red':'b-green'}">${inativo?'Desativado':'Ativo'}</span></div>
      </div>
      <div class="wk-actions">
        ${inativo?`
          <button class="btn btn-sm" onclick="reativar(${w.id})">Reativar</button>
          <button class="btn btn-sm btn-danger" onclick="confirmarApagar(${w.id},'${w.nome.replace(/'/g,"\\'")}','${w.codigo}',${regs})">Apagar</button>
        `:`
          <button class="btn btn-sm" onclick="editarVaqueiro(${w.id},'${w.nome.replace(/'/g,"\\'")}','${(w.telefone||'').replace(/'/g,"\\'")}')">Editar</button>
          <button class="btn btn-sm" onclick="editarSenha(${w.id},'${w.nome.replace(/'/g,"\\'")}')">Senha</button>
          <button class="btn btn-sm btn-danger" onclick="confirmarDesativar(${w.id},'${w.nome.replace(/'/g,"\\'")}','${w.codigo}')">Excluir</button>
        `}
      </div>
    </div>`;
  }

  window.filtrarVaqueiros=(f,btn)=>{ filtroVaqueiros=f; document.querySelectorAll('.vaq-filter-btn').forEach(b=>b.classList.remove('active')); btn.classList.add('active'); renderVaqueiros(); };
  window.buscarVaqueiros=v=>{ buscaVaqueiros=v; renderVaqueiros(); };

  let pendingAction=null;
  window.confirmarDesativar=(id,nome,codigo)=>{
    Confirm.mostrar({
      icone:'👤',
      titulo:'Desativar vaqueiro',
      corpo:`Deseja desativar o acesso de <strong>${nome}</strong> (${codigo})?<br><br><span style="color:#059669">✓ Histórico mantido</span><br><span style="color:#059669">✓ Pode ser reativado depois</span><br><span style="color:#dc2626">✗ Não conseguirá entrar no app</span>`,
      labelConfirmar:'Desativar',
      tipo:'danger',
      callback: async()=>{ await api('PATCH',`/api/vaqueiros/${id}/desativar`); toast(`${nome} desativado.`); await loadVaqueiros(); }
    });
  };

  window.confirmarApagar=(id,nome,codigo,regs)=>{
    Confirm.mostrar({
      icone:'🗑️',
      titulo:'Apagar permanentemente',
      corpo:`Apagar <strong>${nome}</strong> (${codigo}) permanentemente?<br><br><span style="color:#059669">✓ ${regs} registro(s) são mantidos</span><br><span style="color:#dc2626">✗ Esta ação não pode ser desfeita</span>`,
      labelConfirmar:'Apagar',
      tipo:'danger',
      callback: async()=>{ await api('DELETE',`/api/vaqueiros/${id}`); toast(`${nome} removido.`); await loadVaqueiros(); }
    });
  };
  window.executarConfirm=async()=>{
    if(!pendingAction)return;
    const{tipo,id,nome}=pendingAction; pendingAction=null;
    document.getElementById('ov-confirm').classList.remove('show');
    try{
      if(tipo==='senha'){const s=document.getElementById('nv-senha').value;await api('PATCH',`/api/vaqueiros/${id}/senha`,{senha:s});document.getElementById('ov-senha').classList.remove('show');toast(`Senha de ${nome} atualizada!`);}
      await loadVaqueiros();
    }catch(e){toast('Erro: '+e.message);}
  };
  window.cancelarConfirm=()=>{ pendingAction=null; document.getElementById('ov-confirm').classList.remove('show'); };
  window.reativar=async id=>{
    const w=vaqueirosCache.find(x=>x.id===id);
    Confirm.mostrar({
      icone:'✅',
      titulo:'Reativar vaqueiro',
      corpo:`Deseja reativar o acesso de <strong>${w?.nome||'este vaqueiro'}</strong>?<br><br>Ele poderá entrar no app novamente.`,
      labelConfirmar:'Reativar',
      tipo:'primary',
      callback: async()=>{ await api('PATCH',`/api/vaqueiros/${id}/reativar`); toast(`${w?.nome||'Vaqueiro'} reativado!`); await loadVaqueiros(); }
    });
  };
  window.editarVaqueiro=(id,nome,tel)=>{
    pendingAction=null;
    document.getElementById('ev-id').value=id;
    document.getElementById('ev-nome').value=nome;
    document.getElementById('ev-tel').value=tel||'';
    document.getElementById('ev-err').textContent='';
    document.getElementById('ov-editar').classList.add('show');
    setTimeout(()=>document.getElementById('ev-nome').focus(),300);
  };
  window.fecharEditar=()=>{ document.getElementById('ov-editar').classList.remove('show'); };
  const isOwner=()=>me&&me.role==='owner';
  const podeEd=(r)=>isOwner()||(me&&r&&r.registrado_por===me.id);
  window.loadRebanhoWorker=()=>loadRebanhoWorker();
  window.loadNascimentosWorker=()=>loadNascimentosWorker();
  window.editarRemoto=async(tabela,id,depois)=>{
    try{const r=await api('GET',`/api/editar/${tabela}/${id}`);abrirEdicao(tabela,r,depois);}catch(e){toast(e.message);}
  };
  window.salvarEdicao=async()=>{
    const id=document.getElementById('ev-id').value, nome=document.getElementById('ev-nome').value.trim(), tel=document.getElementById('ev-tel').value.trim();
    if(!nome){document.getElementById('ev-err').textContent='Informe o nome.';return;}
    try{await api('PATCH',`/api/vaqueiros/${id}/editar`,{nome,telefone:tel});fecharEditar();await loadVaqueiros();toast(`${nome} atualizado!`);}
    catch(e){document.getElementById('ev-err').textContent=e.message;}
  };
  window.editarSenha=(id,nome)=>{ pendingAction={tipo:'senha',id,nome}; document.getElementById('ov-senha-nome').textContent=nome; document.getElementById('nv-senha').value=''; document.getElementById('nv-senha-err').textContent=''; document.getElementById('ov-senha').classList.add('show'); };
  window.salvarSenha=async()=>{
    const s=document.getElementById('nv-senha').value;
    if(!s||s.length<4){document.getElementById('nv-senha-err').textContent='Mínimo 4 caracteres.';return;}
    await executarConfirm();
  };
  window.fecharSenha=()=>{ pendingAction=null; document.getElementById('ov-senha').classList.remove('show'); };
  window.showAddWorker=()=>{ ['nw-nome','nw-tel','nw-senha'].forEach(x=>document.getElementById(x).value=''); document.getElementById('nw-err').textContent=''; document.getElementById('ov-add-worker').classList.add('show'); setTimeout(()=>document.getElementById('nw-nome').focus(),300); };
  window.closeAddWorker=()=>document.getElementById('ov-add-worker').classList.remove('show');
  window.addWorker=async()=>{
    const nome=document.getElementById('nw-nome').value.trim(), tel=document.getElementById('nw-tel').value.trim(), senha=document.getElementById('nw-senha').value;
    const errEl=document.getElementById('nw-err'); errEl.textContent='';
    if(!nome){errEl.textContent='Informe o nome.';return;}
    if(!senha||senha.length<4){errEl.textContent='Senha mínimo 4 caracteres.';return;}
    try{
      const data=await api('POST','/api/vaqueiros',{nome,telefone:tel,senha});
      closeAddWorker(); await loadVaqueiros(); toast(`Vaqueiro criado! Código: ${data.codigo}`);
      setTimeout(()=>alert(`✅ Vaqueiro cadastrado!\n\nNome: ${data.nome}\nCódigo: ${data.codigo}\nSenha: (a que você definiu)\n\nEnvie estas informações para o vaqueiro acessar o app.`),400);
    }catch(e){errEl.textContent=e.message;}
  };

  // ── RELATÓRIOS ──
  function renderRelatorios(){
    // já renderizado estaticamente no HTML
  }

  window.baixarPDF=()=>{ window.open('/api/relatorio/pdf','_blank'); };
  window.baixarCSV=(tabela)=>{ window.open(`/api/relatorio/csv/${tabela}`,'_blank'); };

  // ── CONFIGURAÇÕES ──
  function renderConfig(){
    document.getElementById('cfg-fazenda-nome').value=cfg.fazenda_nome||'';
    document.getElementById('cfg-foco').value=cfg.fazenda_foco||'Corte';
    document.getElementById('cfg-raca').value=cfg.fazenda_raca||'Nelore';
    document.getElementById('cfg-whatsapp').value=cfg.whatsapp_alertas||'';
    document.getElementById('cfg-email').value=cfg.email_alertas||'';
  }

  window.salvarConfig=async()=>{
    try{
      await api('PATCH','/api/config',{
        fazenda_nome:document.getElementById('cfg-fazenda-nome').value.trim(),
        fazenda_foco:document.getElementById('cfg-foco').value,
        fazenda_raca:document.getElementById('cfg-raca').value,
        whatsapp_alertas:document.getElementById('cfg-whatsapp').value.trim(),
        email_alertas:document.getElementById('cfg-email').value.trim()
      });
      await loadConfig(); toast('Configurações salvas!');
    }catch(e){toast(e.message);}
  };

  window.alterarSenhaOwner=async()=>{
    const sa=document.getElementById('owner-sa').value, sn=document.getElementById('owner-sn').value, sc=document.getElementById('owner-sc').value;
    if(sn!==sc){toast('As novas senhas não coincidem.');return;}
    if(sn.length<4){toast('Nova senha mínimo 4 caracteres.');return;}
    try{ await api('PATCH','/api/owner/senha',{senha_atual:sa,senha_nova:sn}); ['owner-sa','owner-sn','owner-sc'].forEach(x=>document.getElementById(x).value=''); toast('Senha alterada com sucesso!'); }
    catch(e){toast(e.message);}
  };

  // ── VENDAS ──
  let vendasAnimais=[];
  let vendasCache=[];
  window.editarVenda=(id)=>{const v=vendasCache.find(x=>x.id===id);if(v)abrirEdicao('vendas',v,loadVendas);};
  async function loadVendas(){
    try{
      const rows=await api('GET','/api/vendas'); vendasCache=rows;
      document.getElementById('vend-qtd').textContent=rows.length;
      document.getElementById('vend-total').textContent='R$ '+fmtBR(rows.reduce((t,v)=>t+v.valor,0));
      document.getElementById('vendas-list').innerHTML=rows.length?rows.map(v=>`
        <div class="list-item">
          <div class="list-icon" style="background:#fef3c7">🏷️</div>
          <div class="list-body">
            <div class="list-title">${v.animal_brinco}${v.animal_nome?' — '+v.animal_nome:''}</div>
            <div class="list-sub"><span class="badge ${catBadge[v.categoria]||'b-gray'}">${v.categoria||'Animal'}</span> · ${fmtData(v.data)}${v.peso_venda?' · '+v.peso_venda+' kg':''}</div>
            <div class="list-sub"><strong>R$ ${fmtBR(v.valor)}</strong>${v.forma_pagamento?' · '+v.forma_pagamento:''}</div>
            ${v.comprador?`<div class="list-sub">Comprador: ${v.comprador}</div>`:''}
            ${v.observacao?`<div class="list-sub">${v.observacao}</div>`:''}
          </div>
          <button class="btn btn-sm" onclick="editarVenda(${v.id})">Editar</button>
          <button class="btn btn-sm btn-danger" onclick="desfazerVenda(${v.id},'${v.animal_brinco}')">Desfazer</button>
        </div>`).join(''):'<div class="empty"><div class="empty-icon">🏷️</div><div class="empty-text">Nenhuma venda registrada.</div></div>';
    }catch(e){}
  }

  window.abrirVenda=async(brinco)=>{
    try{
      vendasAnimais=await api('GET','/api/animais');
      document.getElementById('lista-animais-venda').innerHTML=vendasAnimais.map(a=>`<option value="${a.brinco}">${a.nome?a.nome+' · ':''}${a.categoria}</option>`).join('');
    }catch(e){}
    ['v-valor','v-peso','v-comprador','v-obs'].forEach(i=>document.getElementById(i).value='');
    document.getElementById('v-data').value=hoje();
    document.getElementById('v-err').textContent='';
    document.getElementById('v-brinco').value=brinco||'';
    vendaPreencher(brinco||'');
    openSheet('sheet-venda');
  };

  window.vendaPreencher=(b)=>{
    const a=vendasAnimais.find(x=>x.brinco===b.trim());
    document.getElementById('v-info').value=a?`${a.categoria}${a.nome?' · '+a.nome:''}${a.raca?' · '+a.raca:''}`:'';
    if(a&&a.peso&&!document.getElementById('v-peso').value)document.getElementById('v-peso').value=a.peso;
  };

  window.salvarVenda=async()=>{
    const err=document.getElementById('v-err'); err.textContent='';
    const body={
      animal_brinco:document.getElementById('v-brinco').value.trim(),
      data:document.getElementById('v-data').value,
      valor:document.getElementById('v-valor').value,
      peso_venda:document.getElementById('v-peso').value||null,
      forma_pagamento:document.getElementById('v-forma').value,
      comprador:document.getElementById('v-comprador').value.trim(),
      observacao:document.getElementById('v-obs').value.trim()
    };
    if(!body.animal_brinco){err.textContent='Informe o brinco do animal.';return;}
    if(body.valor===''){err.textContent='Informe o valor da venda.';return;}
    try{
      await api('POST','/api/vendas',body);
      closeSheet('sheet-venda');
      toast('Venda registrada! Valor lançado em Finanças.');
      if(document.getElementById('op-vendas').classList.contains('active'))loadVendas();
      if(document.getElementById('op-rebanho').classList.contains('active'))loadRebanho();
    }catch(e){err.textContent=e.message;}
  };

  window.desfazerVenda=(id,brinco)=>{
    Confirm.mostrar({
      icone:'↩️',
      titulo:'Desfazer venda',
      corpo:`O animal <strong>${brinco}</strong> volta ao rebanho e o lançamento de entrada no financeiro é removido.`,
      labelConfirmar:'Desfazer venda',
      tipo:'danger',
      callback:async()=>{await api('DELETE',`/api/vendas/${id}`);loadVendas();toast('Venda desfeita. Animal de volta ao rebanho.');}
    });
  };

  // ── RECUPERAÇÃO DE SENHA ──
  window.abrirRecuperar=async()=>{
    ['rec-resposta','rec-codigo','rec-nova','rec-conf'].forEach(i=>document.getElementById(i).value='');
    document.getElementById('rec-err').textContent='';
    document.getElementById('rec-msg').textContent='Carregando...';
    document.getElementById('rec-btn').classList.add('hidden');
    document.getElementById('rec-resp-wrap').classList.add('hidden');
    document.getElementById('rec-cod-wrap').classList.add('hidden');
    openSheet('sheet-recuperar');
    try{
      const d=await api('POST','/api/recuperar/pergunta',{});
      document.getElementById('rec-msg').textContent='Responda sua pergunta secreta e escolha uma nova senha.';
      if(d.temPergunta){document.getElementById('rec-pergunta').textContent=d.pergunta;document.getElementById('rec-resp-wrap').classList.remove('hidden');}
      else document.getElementById('rec-msg').textContent='Digite o código de recuperação e escolha uma nova senha.';
      if(d.temCodigo)document.getElementById('rec-cod-wrap').classList.remove('hidden');
      document.getElementById('rec-btn').classList.remove('hidden');
    }catch(e){document.getElementById('rec-msg').textContent=e.message;}
  };

  window.redefinirSenha=async()=>{
    const err=document.getElementById('rec-err'); err.textContent='';
    const n=document.getElementById('rec-nova').value, c=document.getElementById('rec-conf').value;
    if(n!==c){err.textContent='As senhas não coincidem.';return;}
    if(n.length<4){err.textContent='Mínimo 4 caracteres.';return;}
    try{
      await api('POST','/api/recuperar/redefinir',{resposta:document.getElementById('rec-resposta').value,codigo:document.getElementById('rec-codigo').value,senha_nova:n});
      closeSheet('sheet-recuperar');
      document.getElementById('l-senha').value='';
      document.getElementById('login-err').textContent='';
      toast('Senha redefinida! Entre com a nova senha.',4000);
    }catch(e){err.textContent=e.message;}
  };

  async function carregarSeguranca(){
    try{
      const d=await api('GET','/api/owner/seguranca');
      document.getElementById('seg-status').textContent=d.configurada?'✅ Configurada: '+d.pergunta+' (você pode trocar abaixo).':'⚠️ Ainda não configurada. Cadastre para poder recuperar a senha se esquecer.';
    }catch(e){}
  }

  window.salvarSeguranca=async()=>{
    const resposta=document.getElementById('seg-resposta').value, senha=document.getElementById('seg-senha').value;
    if(!resposta.trim()){toast('Digite a resposta.');return;}
    try{
      await api('PATCH','/api/owner/seguranca',{senha_atual:senha,pergunta:document.getElementById('seg-pergunta').value,resposta});
      ['seg-resposta','seg-senha'].forEach(i=>document.getElementById(i).value='');
      toast('Pergunta secreta salva!'); carregarSeguranca();
    }catch(e){toast(e.message);}
  };

  // ── EDIÇÃO GENÉRICA ──
  const esc = v => String(v==null?'':v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  const SEXOS=[['Femea','Fêmea'],['Macho','Macho']];
  const EDIT_DEF = {
    animais:{titulo:'Editar animal',campos:[
      {k:'brinco',l:'Brinco / ID *'},{k:'nome',l:'Nome'},{k:'raca',l:'Raça'},
      {k:'categoria',l:'Categoria',t:'select',o:['Vaca','Touro','Novilha','Garrote','Bezerro','Bezerra','Boi'],on:"edCat(this.value)"},
      {k:'sexo',l:'Sexo',t:'select',o:SEXOS},{k:'origem',l:'Origem',t:'select',o:['Nascido na fazenda','Comprado']},
      {k:'nascimento',l:'Nascimento',t:'date'},{k:'peso',l:'Peso (kg)',t:'number'},
      {k:'mae_brinco',l:'Brinco da mãe'},{k:'pai_brinco',l:'Brinco do pai'},
      {k:'observacoes',l:'Observações',t:'textarea'}]},
    vendas:{titulo:'Editar venda',campos:[
      {k:'data',l:'Data *',t:'date'},{k:'valor',l:'Valor (R$) *',t:'number'},{k:'peso_venda',l:'Peso (kg)',t:'number'},
      {k:'forma_pagamento',l:'Forma de pagamento',t:'select',o:['À vista','Parcelado','Transferência / PIX','Cheque','Outro']},
      {k:'comprador',l:'Comprador',full:1},{k:'observacao',l:'Observação',full:1}]},
    financeiro:{titulo:'Editar lançamento',campos:[
      {k:'tipo',l:'Tipo',t:'select',o:[['entrada','Entrada'],['saida','Saída']]},
      {k:'categoria',l:'Categoria',t:'select',o:['Venda de animal','Venda de leite','Ração / suplemento','Medicamento','Serviço veterinário','Compra de animal','Combustível','Mão de obra','Manutenção','Outro']},
      {k:'valor',l:'Valor (R$) *',t:'number'},{k:'data',l:'Data *',t:'date'},{k:'observacao',l:'Observação',full:1}]},
    saude:{titulo:'Editar registro de saúde',campos:[
      {k:'tipo',l:'Tipo'},{k:'produto',l:'Produto'},{k:'dose',l:'Dose'},{k:'custo',l:'Custo (R$)',t:'number'},
      {k:'data',l:'Data *',t:'date'},{k:'proxima_dose',l:'Próxima dose',t:'date'},{k:'observacoes',l:'Observações',t:'textarea'}]},
    pesagens:{titulo:'Editar pesagem',campos:[
      {k:'peso',l:'Peso (kg) *',t:'number'},{k:'data',l:'Data *',t:'date'},{k:'condicao_corporal',l:'Condição corporal'},{k:'observacoes',l:'Observações',t:'textarea'}]},
    reproducao:{titulo:'Editar reprodução',campos:[
      {k:'tipo',l:'Tipo'},{k:'touro_brinco',l:'Brinco do touro'},{k:'semen',l:'Sêmen'},{k:'data_evento',l:'Data *',t:'date'},
      {k:'resultado',l:'Resultado',t:'select',o:['Aguardando','Positivo','Negativo']},{k:'data_parto_previsto',l:'Parto previsto',t:'date'},{k:'observacoes',l:'Observações',t:'textarea'}]},
    nutricao:{titulo:'Editar trato',campos:[
      {k:'tipo',l:'Tipo',t:'select',o:['Sal mineral','Sal proteinado','Ração','Núcleo / suplemento','Silagem','Feno / capim','Outro']},
      {k:'data',l:'Data *',t:'date'},{k:'quantidade_kg',l:'Quantidade (kg) *',t:'number'},{k:'num_animais',l:'Nº de animais',t:'number'},
      {k:'lote',l:'Lote / Pasto'},{k:'produto',l:'Produto / marca'},{k:'custo_total',l:'Custo total (R$)',t:'number'},{k:'observacoes',l:'Observações',t:'textarea'}]},
    mortalidade:{titulo:'Editar óbito',campos:[
      {k:'data_obito',l:'Data *',t:'date'},{k:'causa',l:'Causa',t:'select',o:['Não identificada','Doença','Acidente','Predador','Parto','Desconhecida']},
      {k:'localizacao',l:'Localização'},{k:'peso_estimado',l:'Peso estimado (kg)',t:'number'},{k:'descricao',l:'Descrição',t:'textarea'}]}
  };
  let edCtx=null;
  window.edCat=(c)=>{const x=sexoPorCategoria[c];const el=document.getElementById('ed-sexo');if(x&&el)el.value=x;};
  window.abrirEdicao=(tabela,reg,depois)=>{
    const def=EDIT_DEF[tabela]; if(!def)return;
    edCtx={tabela,id:reg.id,depois,def};
    document.getElementById('ed-titulo').textContent=def.titulo;
    document.getElementById('ed-err').textContent='';
    document.getElementById('ed-campos').innerHTML=def.campos.map(c=>{
      const v=reg[c.k], full=(c.full||c.t==='textarea')?' full':'';
      let inp;
      if(c.t==='select'){
        const ops=c.o.map(o=>Array.isArray(o)?o:[o,o]);
        if(v&&!ops.some(o=>o[0]===v))ops.unshift([v,v]);
        inp=`<select id="ed-${c.k}"${c.on?` onchange="${c.on}"`:''}>${ops.map(o=>`<option value="${esc(o[0])}"${o[0]===v?' selected':''}>${esc(o[1])}</option>`).join('')}</select>`;
      } else if(c.t==='textarea') inp=`<textarea id="ed-${c.k}">${esc(v)}</textarea>`;
      else inp=`<input id="ed-${c.k}" type="${c.t||'text'}"${c.t==='number'?' step="any"':''} value="${esc(v)}"/>`;
      return `<div class="fg${full}"><label>${c.l}</label>${inp}</div>`;
    }).join('');
    openSheet('sheet-editar');
  };
  window.salvarEdicao=async()=>{
    if(!edCtx)return;
    const body={}; edCtx.def.campos.forEach(c=>body[c.k]=document.getElementById('ed-'+c.k).value);
    try{
      await api('PATCH',`/api/editar/${edCtx.tabela}/${edCtx.id}`,body);
      closeSheet('sheet-editar'); toast('Alterações salvas!');
      if(edCtx.depois)edCtx.depois();
    }catch(e){document.getElementById('ed-err').textContent=e.message;}
  };

  // ── NUTRIÇÃO (sal / suplementos) ──
  let nutCache=[];
  const nutIcon={'Sal mineral':'🧂','Sal proteinado':'🧂','Ração':'🌾','Núcleo / suplemento':'💊','Silagem':'🌽','Feno / capim':'🌿','Outro':'📦'};
  function nutItem(n,owner){
    const gcab=(n.num_animais>0)?Math.round(n.quantidade_kg*1000/n.num_animais):null;
    return `<div class="list-item">
      <div class="list-icon" style="background:#ecfdf5">${nutIcon[n.tipo]||'🌿'}</div>
      <div class="list-body">
        <div class="list-title">${n.tipo}${n.produto?' — '+n.produto:''}</div>
        <div class="list-sub">${fmtData(n.data)} · <strong>${fmtBR(n.quantidade_kg)} kg</strong>${n.lote?' · '+n.lote:''}</div>
        <div class="list-sub">${n.num_animais?n.num_animais+' animais':''}${gcab!==null?' · '+gcab+' g/cabeça':''}${n.custo_total>0?' · R$ '+fmtBR(n.custo_total):''}</div>
        ${n.observacoes?`<div class="list-sub">${esc(n.observacoes)}</div>`:''}
        ${owner?`<div class="list-sub">Por: ${n.vaqueiro_nome||'Proprietário'}</div>`:''}
      </div>
      ${podeEd(n)?`<button class="btn btn-sm" onclick="editarNutricao(${n.id})">Editar</button>`:''}
      ${owner?`<button class="btn btn-sm btn-danger" onclick="excluirNutricao(${n.id})">×</button>`:''}
    </div>`;
  }
  function nutAlerta(){
    const sal=nutCache.filter(n=>n.tipo==='Sal mineral'||n.tipo==='Sal proteinado').sort((a,b)=>b.data.localeCompare(a.data))[0];
    if(!sal) return '<div class="alert al-amber">🧂 Nenhum trato de sal registrado ainda.</div>';
    const dias=Math.max(0,Math.round((new Date(hoje())-new Date(sal.data))/86400000));
    const cls=dias>30?'al-red':dias>15?'al-amber':'al-green';
    return `<div class="alert ${cls}">🧂 Último trato de sal: ${fmtData(sal.data)} (${dias===0?'hoje':'há '+dias+' dia'+(dias>1?'s':'')})${dias>15?' — confira o cocho!':''}</div>`;
  }
  async function loadNutricao(){
    try{
      nutCache=await api('GET','/api/nutricao');
      const lim=new Date(); lim.setDate(lim.getDate()-30); const l=lim.toISOString().slice(0,10);
      const rec=nutCache.filter(n=>n.data>=l);
      document.getElementById('nut-kg').textContent=fmtBR(rec.reduce((t,n)=>t+n.quantidade_kg,0))+' kg';
      document.getElementById('nut-custo').textContent='R$ '+fmtBR(rec.reduce((t,n)=>t+(n.custo_total||0),0));
      document.getElementById('nut-alerta').innerHTML=nutAlerta();
      const por={}; rec.forEach(n=>{por[n.tipo]=por[n.tipo]||{kg:0,c:0};por[n.tipo].kg+=n.quantidade_kg;por[n.tipo].c+=(n.custo_total||0);});
      document.getElementById('nut-tipos').innerHTML=Object.keys(por).length?Object.entries(por).map(([t,v])=>`<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f0ede8"><span>${nutIcon[t]||''} ${t}</span><span><strong>${fmtBR(v.kg)} kg</strong>${v.c>0?' · R$ '+fmtBR(v.c):''}</span></div>`).join(''):'<div class="empty"><div class="empty-text">Nenhum trato nos últimos 30 dias.</div></div>';
      document.getElementById('nut-list').innerHTML=nutCache.length?nutCache.map(n=>nutItem(n,true)).join(''):'<div class="empty"><div class="empty-icon">🌿</div><div class="empty-text">Nenhum trato registrado.</div></div>';
    }catch(e){}
  }
  async function loadNutricaoWorker(){
    try{
      nutCache=await api('GET','/api/nutricao');
      document.getElementById('w-nut-alerta').innerHTML=nutAlerta();
      document.getElementById('w-nut-list').innerHTML=nutCache.length?nutCache.slice(0,30).map(n=>nutItem(n,false)).join(''):'<div class="empty"><div class="empty-icon">🌿</div><div class="empty-text">Nenhum trato registrado.</div></div>';
    }catch(e){}
  }
  const recarregarNutricao=()=>isOwner()?loadNutricao():loadNutricaoWorker();
  window.editarNutricao=(id)=>editarRemoto('nutricao',id,recarregarNutricao);
  window.excluirNutricao=(id)=>{
    Confirm.mostrar({icone:'🗑️',titulo:'Excluir trato',corpo:'Excluir este registro? Se tiver custo, o lançamento em Finanças também é removido.',labelConfirmar:'Excluir',tipo:'danger',
      callback:async()=>{await api('DELETE',`/api/nutricao/${id}`);loadNutricao();toast('Registro excluído.');}});
  };
  window.salvarNutricao=async()=>{
    const qtd=parseFloat(document.getElementById('n-qtd').value);
    if(!(qtd>0)){toast('Informe a quantidade em kg.');return;}
    const data={
      tipo:document.getElementById('n-tipo').value,
      data:document.getElementById('n-data').value||hoje(),
      quantidade_kg:qtd,
      num_animais:parseInt(document.getElementById('n-animais').value)||null,
      lote:document.getElementById('n-lote').value.trim(),
      produto:document.getElementById('n-produto').value.trim(),
      custo_total:parseFloat(document.getElementById('n-custo').value)||0,
      observacoes:document.getElementById('n-obs').value.trim()
    };
    const limpar=()=>{['n-qtd','n-animais','n-lote','n-produto','n-custo','n-obs'].forEach(i=>document.getElementById(i).value='');document.getElementById('n-data').value=hoje();closeSheet('sheet-nutricao');};
    if(Sync.isOnline()){
      try{await api('POST','/api/nutricao',data);limpar();toast('Trato registrado!');
        if(document.getElementById('op-nutricao')?.classList.contains('active'))loadNutricao();
        if(document.getElementById('wk-page-nutricao-page')?.classList.contains('active'))loadNutricaoWorker();
      }catch(e){toast('Erro: '+e.message);}
    } else {
      await LocalDB.add('nutricao',data);limpar();toast('Trato salvo — será enviado ao conectar.');updatePendingIndicator();
    }
  };

  // ── WORKER NAV ──
  window.workerNav=(page,btn)=>{
    document.querySelectorAll('.wk-page').forEach(p=>p.classList.remove('active'));
    document.querySelectorAll('.wk-nav-item').forEach(b=>b.classList.remove('active'));
    const pageEl = document.getElementById('wk-page-'+page);
    if(pageEl) pageEl.classList.add('active');
    if(btn) btn.classList.add('active');
    if(page==='home') updatePendingIndicator();
    if(page==='nasc-list-page') loadNascimentosWorker();
    if(page==='rebanho-page') loadRebanhoWorker();
    if(page==='nutricao-page') loadNutricaoWorker();
    if(page==='conferencia-page'){
      confAtiva=null;
      document.getElementById('conf-setup').classList.remove('hidden');
      document.getElementById('conf-chamada').classList.add('hidden');
    }
  };

  // ── REBANHO DO VAQUEIRO ──────────────────────────
  let wkAnimaisCache=[], wkFiltro='todos', wkBusca='';

  async function loadRebanhoWorker(){
    const el = document.getElementById('wk-rebanho-list');
    if(!el) return;
    el.innerHTML='<div class="empty"><div class="empty-icon">🐄</div><div class="empty-text">Carregando...</div></div>';
    try{
      wkAnimaisCache = await api('GET','/api/animais/lista');
      document.getElementById('wk-rebanho-count').textContent = wkAnimaisCache.length+' animal(is)';
      atualizarContsFiltrosWorker();
      renderRebanhoWorker();
    }catch(e){
      el.innerHTML='<div class="empty"><div class="empty-icon">⚠️</div><div class="empty-text">Erro ao carregar rebanho.</div></div>';
    }
  }

  function atualizarContsFiltrosWorker(){
    const total = wkAnimaisCache.length;
    document.querySelectorAll('.wk-rb-filter').forEach(btn=>{
      const txt = btn.textContent.replace(/\s*\(\d+\)/,'').trim();
      if(txt==='Todos'){btn.textContent=`Todos (${total})`;return;}
      const mapa = {'Vacas':'Vaca','Touros':'Touro','Bois':'Boi','Novilhas':'Novilha','Garrotes':'Garrote','Bezerros':'Bezerro','Bezerras':'Bezerra'};
      const cat = mapa[txt];
      if(cat){
        const n = wkAnimaisCache.filter(a=>a.categoria===cat).length;
        btn.textContent=`${txt} (${n})`;
      }
    });
  }

  function renderRebanhoWorker(){
    const el = document.getElementById('wk-rebanho-list');
    if(!el) return;
    const busca = wkBusca.toLowerCase();
    const lista = wkAnimaisCache.filter(a=>{
      const mb=!busca||(a.brinco+(a.nome||'')).toLowerCase().includes(busca);
      const mf=wkFiltro==='todos'||a.categoria===wkFiltro;
      return mb&&mf;
    });
    el.innerHTML = lista.length ? lista.map(a=>`
      <div class="list-item">
        <div class="list-icon" style="background:#f0fdf9;font-size:20px">${a.categoria==='Touro'||a.categoria==='Boi'?'🐂':'🐄'}</div>
        <div class="list-body">
          <div class="list-title">${a.brinco}${a.nome?' — '+a.nome:''}</div>
          <div class="list-sub"><span class="badge ${catBadge[a.categoria]||'b-gray'}">${a.categoria}</span>${a.raca?' · '+a.raca:''}</div>
        </div>
        <button class="btn btn-sm" data-b="${esc(a.brinco)}" data-n="${esc(a.nome||'')}" onclick="verHistorico(this.dataset.b,this.dataset.n)">Histórico</button>
        ${podeEd(a)?`<button class="btn btn-sm" onclick="editarRemoto('animais',${a.id},loadRebanhoWorker)">Editar</button>`:''}
      </div>`).join('') :
      '<div class="empty"><div class="empty-icon">🐄</div><div class="empty-text">Nenhum animal encontrado.</div></div>';
  }

  window.filtrarRebanhoWorker=(f,btn)=>{
    wkFiltro=f;
    document.querySelectorAll('.wk-rb-filter').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    renderRebanhoWorker();
  };
  window.buscarRebanhoWorker=v=>{wkBusca=v;renderRebanhoWorker();};

  async function loadNascimentosWorker(){
    try{
      const rows=await api('GET','/api/nascimentos').catch(()=>[]);
      document.getElementById('w-nasc-list').innerHTML=rows.length?rows.slice(0,20).map(n=>`
        <div class="list-item"><div class="list-icon" style="background:#f0fdf9">🐄</div><div class="list-body">
          <div class="list-title">Bezerro ${n.brinco_bezerro}${n.nome_bezerro?' — '+n.nome_bezerro:''}</div>
          <div class="list-sub">Mãe: ${n.mae_brinco} · ${fmtData(n.data_nascimento)}</div>
          <div class="list-sub"><span class="badge ${n.sexo==='Macho'?'b-blue':'b-pink'}">${n.sexo}</span>${n.peso_nascimento?' · '+n.peso_nascimento+' kg':''}</div>
        </div>${podeEd(n)?`<button class="btn btn-sm" onclick="editarRemoto('nascimentos',${n.id},loadNascimentosWorker)">Editar</button>`:''}</div>`).join(''):'<div class="empty"><div class="empty-icon">🐄</div><div class="empty-text">Nenhum nascimento registrado ainda.</div></div>';
    }catch(e){}
  }

  function setTodayDates(){
    const t=hoje();
    ['w-p-data','w-s-data','w-n-data','w-rep-data','fin-data','n-data'].forEach(id=>{const el=document.getElementById(id);if(el)el.value=t;});
  }

  window.openSheet=id=>{
    document.getElementById(id).classList.add('show');
    // Preencher última raça ao abrir cadastro de animal
    if(id==='sheet-animal'){
      try{
        const ultimaRaca = localStorage.getItem('ultima_raca');
        if(ultimaRaca) document.getElementById('w-r-raca').value = ultimaRaca;
        // Acionar sexo automático com categoria atual
        autoSexoCategoria(document.getElementById('w-r-cat').value);
      }catch(e){}
    }
  };
  window.closeSheet=id=>document.getElementById(id).classList.remove('show');

  // ── WORKER SUBMITS ──
  async function wSave(store, data, sucId, sheetId, feedMsg, clearIds){
    try{
      await LocalDB.add(store,data);
      clearIds.forEach(x=>{ const el=document.getElementById(x); if(el)el.value=''; });
      setTodayDates();
      closeSheet(sheetId);
      toast(feedMsg+(Sync.isOnline()?' — enviando...':`\nSem internet — será enviado ao conectar.`));
      await Sync.run();
      updatePendingIndicator();
    }catch(e){toast('Erro: '+e.message);}
  }

  window.wSaveAnimal=async()=>{
    const brinco=document.getElementById('w-r-id').value.trim();
    if(!brinco){toast('Informe o brinco do animal.');return;}
    const raca = document.getElementById('w-r-raca').value.trim()||'Nelore';
    // Salvar última raça usada
    try{ localStorage.setItem('ultima_raca', raca); }catch(e){}
    await wSave('animais',{
      brinco, nome:document.getElementById('w-r-nome').value.trim(),
      raca, categoria:document.getElementById('w-r-cat').value,
      sexo:document.getElementById('w-r-sexo').value,
      nascimento:document.getElementById('w-r-nasc').value||null,
      peso:parseFloat(document.getElementById('w-r-peso').value)||null,
      mae_brinco:document.getElementById('w-r-mae').value.trim(),
      pai_brinco:document.getElementById('w-r-pai').value.trim(),
      origem:document.getElementById('w-r-origem').value,
      observacoes:document.getElementById('w-r-obs').value.trim()
    },'','sheet-animal','Animal salvo!',['w-r-id','w-r-nome','w-r-nasc','w-r-peso','w-r-mae','w-r-pai','w-r-obs']);
    // Preencher raça novamente após limpar
    setTimeout(()=>{
      try{ document.getElementById('w-r-raca').value = localStorage.getItem('ultima_raca')||'Nelore'; }catch(e){}
    }, 100);
  };

  window.wSavePesagem=async()=>{
    const brinco=document.getElementById('w-p-id').value.trim(), peso=parseFloat(document.getElementById('w-p-peso').value);
    if(!brinco||!peso){toast('Informe o brinco e o peso.');return;}
    await wSave('pesagens',{animal_brinco:brinco,peso,data:document.getElementById('w-p-data').value||hoje(),condicao:document.getElementById('w-p-cc').value,observacoes:document.getElementById('w-p-obs').value.trim()},'','sheet-pesagem','Pesagem salva!',['w-p-id','w-p-peso','w-p-obs']);
  };

  window.wSaveSaude=async()=>{
    const brinco=document.getElementById('w-s-id').value.trim();
    if(!brinco){toast('Informe o brinco do animal.');return;}
    const produto=document.getElementById('w-s-desc').value.trim();
    const produto_id=document.getElementById('w-s-produto-id').value||null;
    const custo=parseFloat(document.getElementById('w-s-custo').value)||0;
    const data_val=document.getElementById('w-s-data').value||hoje();
    if(Sync.isOnline()){
      try{
        await api('POST','/api/saude',{
          animal_brinco:brinco,tipo:document.getElementById('w-s-tipo').value,
          produto,produto_id,dose:document.getElementById('w-s-dose').value.trim(),
          data:data_val,proxima_dose:document.getElementById('w-s-prox').value||null,
          custo,observacoes:document.getElementById('w-s-obs').value.trim()
        });
        ['w-s-id','w-s-desc','w-s-dose','w-s-prox','w-s-obs','w-s-custo','w-s-produto-id'].forEach(x=>document.getElementById(x).value='');
        document.getElementById('w-s-data').value=hoje();
        closeSheet('sheet-saude');
        toast('Procedimento salvo!'+(custo>0?' Custo lançado no financeiro.':''));
      }catch(e){toast('Erro: '+e.message);}
    } else {
      await wSave('saude',{
        animal_brinco:brinco,tipo:document.getElementById('w-s-tipo').value,
        produto,produto_id,dose:document.getElementById('w-s-dose').value.trim(),
        data:data_val,proxima_dose:document.getElementById('w-s-prox').value||null,
        custo,observacoes:document.getElementById('w-s-obs').value.trim()
      },'','sheet-saude','Procedimento salvo — será enviado ao conectar.',
      ['w-s-id','w-s-desc','w-s-dose','w-s-prox','w-s-obs','w-s-custo','w-s-produto-id']);
    }
  };

  window.wSaveNascimento=async()=>{
    const brinco=document.getElementById('w-n-brinco').value.trim(), mae=document.getElementById('w-n-mae').value.trim();
    if(!brinco||!mae){toast('Informe o brinco do bezerro e a mãe.');return;}
    await wSave('nascimentos',{brinco_bezerro:brinco,nome_bezerro:document.getElementById('w-n-nome').value.trim(),sexo:document.getElementById('w-n-sexo').value,mae_brinco:mae,pai_brinco:document.getElementById('w-n-pai').value.trim(),data_nascimento:document.getElementById('w-n-data').value||hoje(),peso_nascimento:parseFloat(document.getElementById('w-n-peso').value)||null,condicao:document.getElementById('w-n-cond').value,raca:document.getElementById('w-n-raca').value.trim()||'Nelore',observacoes:document.getElementById('w-n-obs').value.trim()},'','sheet-nascimento','Nascimento registrado!',['w-n-brinco','w-n-nome','w-n-mae','w-n-pai','w-n-peso','w-n-obs']);
  };

  window.wSaveRepro=async()=>{
    const femea=document.getElementById('w-rep-femea').value.trim();
    if(!femea){toast('Informe o brinco da fêmea.');return;}
    const dataEvento=document.getElementById('w-rep-data').value||hoje();
    const tipo=document.getElementById('w-rep-tipo').value;
    // Calcular parto previsto (283 dias)
    const dataParto=new Date(dataEvento); dataParto.setDate(dataParto.getDate()+283);
    await wSave('reproducao',{femea_brinco:femea,tipo,touro_brinco:document.getElementById('w-rep-touro').value.trim(),semen:document.getElementById('w-rep-semen').value.trim(),data_evento:dataEvento,resultado:document.getElementById('w-rep-resultado').value,data_parto_previsto:dataParto.toISOString().slice(0,10),observacoes:document.getElementById('w-rep-obs').value.trim()},'','sheet-repro','Evento reprodutivo salvo!',['w-rep-femea','w-rep-touro','w-rep-semen','w-rep-obs']);
  };

  // ── CONFERÊNCIA DO GADO ──────────────────────────
  let confAtiva = null;
  let confAnimaisRegistrados = [];

  async function loadConferencias(){
    try{
      const rows = await api('GET','/api/conferencias');
      const el = document.getElementById('conf-list-owner');
      if(!el) return;
      if(!rows.length){
        el.innerHTML='<div class="empty"><div class="empty-icon">📋</div><div class="empty-text">Nenhuma conferência realizada ainda.</div></div>';
        return;
      }
      el.innerHTML = rows.map(c=>`
        <div class="card" style="margin-bottom:.75rem;padding:1rem">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:.75rem;flex-wrap:wrap;gap:6px">
            <div>
              <div style="font-size:14px;font-weight:700">Lote: ${c.lote} — ${fmtData(c.data)}</div>
              <div style="font-size:12px;color:#888;margin-top:2px">Por: ${c.vaqueiro_nome||'Proprietário'}</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <span class="badge b-green">${c.confirmados||c.total_presentes} presentes</span>
              ${(c.ausentes||c.total_ausentes)>0?`<span class="badge b-red">${c.ausentes||c.total_ausentes} ausentes</span>`:''}
              <span class="badge ${c.status==='finalizada'?'b-teal':'b-amber'}">${c.status==='finalizada'?'Finalizada':'Em andamento'}</span>
              ${c.status!=='finalizada'?`<button class="btn btn-sm btn-danger" onclick="deletarConferencia(${c.id})">×</button>`:''}
            </div>
          </div>
          <button class="btn btn-sm btn-outline" style="border-color:#0F6E56;color:#0F6E56;margin-bottom:.75rem" onclick="toggleAnimaisConferencia(${c.id},this)">Ver lista de animais ▼</button>
          <div id="conf-animais-${c.id}" style="display:none"></div>
        </div>`).join('');
    }catch(e){}
  }

  window.toggleAnimaisConferencia = async(id, btn)=>{
    const el = document.getElementById(`conf-animais-${id}`);
    if(!el) return;
    if(el.style.display !== 'none'){
      el.style.display='none';
      btn.textContent='Ver lista de animais ▼';
      return;
    }
    btn.textContent='Fechar lista ▲';
    el.style.display='block';
    if(el.innerHTML) return; // já carregado
    el.innerHTML='<div style="color:#888;font-size:13px;padding:.5rem">Carregando...</div>';
    try{
      const data = await api('GET',`/api/conferencias/${id}`);
      if(!data.animais || !data.animais.length){
        el.innerHTML='<div style="color:#888;font-size:13px;padding:.5rem">Nenhum animal registrado nesta conferência.</div>';
        return;
      }
      const presentes = data.animais.filter(a=>a.status==='presente');
      const ausentes  = data.animais.filter(a=>a.status==='ausente');
      let html='';
      if(presentes.length){
        html+=`<div style="font-size:11px;font-weight:700;color:#065f46;text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px">✓ Presentes (${presentes.length})</div>`;
        html+=presentes.map(a=>`
          <div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #f0ede8">
            <div style="width:24px;height:24px;border-radius:50%;background:#d1fae5;display:flex;align-items:center;justify-content:center;font-size:12px;flex-shrink:0">✓</div>
            <div style="font-size:13px;font-weight:600">${a.animal_brinco}${a.animal_nome?' — '+a.animal_nome:''}</div>
          </div>`).join('');
      }
      if(ausentes.length){
        html+=`<div style="font-size:11px;font-weight:700;color:#991b1b;text-transform:uppercase;letter-spacing:.04em;margin:10px 0 6px">✗ Ausentes (${ausentes.length})</div>`;
        html+=ausentes.map(a=>`
          <div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #f0ede8">
            <div style="width:24px;height:24px;border-radius:50%;background:#fee2e2;display:flex;align-items:center;justify-content:center;font-size:12px;flex-shrink:0">✗</div>
            <div style="font-size:13px;font-weight:600">${a.animal_brinco}${a.animal_nome?' — '+a.animal_nome:''}</div>
          </div>`).join('');
      }
      el.innerHTML=html;
    }catch(e){el.innerHTML='<div style="color:#dc2626;font-size:13px">Erro ao carregar lista.</div>';}
  };

  window.limparConferencias = ()=>{
    Confirm.mostrar({
      icone:'🗑️',
      titulo:'Limpar histórico de conferências',
      corpo:'Deseja apagar <strong>todas</strong> as conferências finalizadas?<br><br><span style="color:#dc2626">✗ Esta ação não pode ser desfeita.</span>',
      labelConfirmar:'Limpar tudo',
      tipo:'danger',
      callback: async()=>{
        try{
          await api('DELETE','/api/conferencias/todas');
          loadConferencias();
          toast('Histórico de conferências limpo.');
        }catch(e){toast('Erro: '+e.message);}
      }
    });
  };

  window.deletarConferencia = async(id)=>{
    Confirm.mostrar({
      icone:'📋',
      titulo:'Excluir conferência',
      corpo:'Deseja excluir esta conferência permanentemente?<br><br><span style="color:#dc2626">✗ Esta ação não pode ser desfeita.</span>',
      labelConfirmar:'Excluir',
      tipo:'danger',
      callback: async()=>{ await api('DELETE',`/api/conferencias/${id}`); loadConferencias(); toast('Conferência excluída.'); }
    });
  };

  // Worker — iniciar conferência
  window.iniciarConferencia = async()=>{
    const lote = document.getElementById('conf-lote').value.trim()||'Geral';
    const total = parseInt(document.getElementById('conf-total').value)||0;
    try{
      const data = await api('POST','/api/conferencias',{lote, total_esperado:total});
      confAtiva = data.id;
      confAnimaisRegistrados = [];
      document.getElementById('conf-lote-display').textContent = lote;
      document.getElementById('conf-total-display').textContent = total||'—';
      document.getElementById('conf-presentes').textContent = '0';
      document.getElementById('conf-ausentes').textContent = '0';
      document.getElementById('conf-brinco-input').value = '';
      document.getElementById('conf-setup').classList.add('hidden');
      document.getElementById('conf-chamada').classList.remove('hidden');
      document.getElementById('conf-log').innerHTML = '';
      toast(`Conferência iniciada — Lote: ${lote}`);
      // Carregar lista do rebanho
      await carregarListaConferencia();
    }catch(e){toast('Erro: '+e.message);}
  };

  async function carregarListaConferencia(){
    const el = document.getElementById('conf-rebanho-lista');
    if(!el) return;
    el.innerHTML='<div style="text-align:center;padding:1rem;color:#888;font-size:13px">Carregando lista do rebanho...</div>';
    try{
      const animais = await api('GET','/api/animais/lista');
      if(!animais || !animais.length){
        el.innerHTML='<div class="empty" style="padding:1rem"><div class="empty-icon">🐄</div><div class="empty-text">Nenhum animal cadastrado ainda.<br>Cadastre animais primeiro.</div></div>';
        return;
      }
      el.innerHTML = animais.map(a=>`
        <div id="conf-item-${a.brinco}" onclick="registrarPelaLista('${a.brinco}','${(a.nome||'').replace(/'/g,"\\'")}',this)"
          style="display:flex;align-items:center;gap:12px;padding:12px 8px;border-bottom:1px solid #f0ede8;cursor:pointer;transition:all .15s;border-radius:8px;-webkit-tap-highlight-color:rgba(0,0,0,.05)">
          <div id="conf-status-${a.brinco}" style="width:38px;height:38px;border-radius:50%;background:#f5f4f0;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;transition:all .2s;border:2px solid #e8e6e0">○</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:15px;font-weight:700">${a.brinco}${a.nome?' — '+a.nome:''}</div>
            <div style="font-size:12px;color:#888">${a.categoria}${a.raca?' · '+a.raca:''}</div>
          </div>
          <div id="conf-badge-${a.brinco}" style="font-size:12px;color:#aaa;font-weight:500;flex-shrink:0">Pendente</div>
        </div>`).join('');
    }catch(e){
      el.innerHTML=`<div class="empty" style="padding:1rem"><div class="empty-icon">⚠️</div><div class="empty-text">Erro ao carregar lista: ${e.message}</div></div>`;
    }
  }

  window.registrarPelaLista = async(brinco, nome, el)=>{
    if(!confAtiva){toast('Inicie uma conferência primeiro.');return;}
    // Alternar entre presente e ausente
    const statusEl = document.getElementById(`conf-status-${brinco}`);
    const badgeEl = document.getElementById(`conf-badge-${brinco}`);
    const jaPresente = statusEl && statusEl.textContent === '✓';
    const status = jaPresente ? 'ausente' : 'presente';
    try{
      const data = await api('POST',`/api/conferencias/${confAtiva}/registrar`,{brinco, status});
      document.getElementById('conf-presentes').textContent = data.presentes;
      document.getElementById('conf-ausentes').textContent = data.ausentes;
      // Atualizar visual na lista
      if(statusEl){
        statusEl.textContent = status==='presente'?'✓':'✗';
        statusEl.style.background = status==='presente'?'#d1fae5':'#fee2e2';
        statusEl.style.color = status==='presente'?'#065f46':'#991b1b';
      }
      if(badgeEl){
        badgeEl.textContent = status==='presente'?'Presente':'Ausente';
        badgeEl.style.color = status==='presente'?'#065f46':'#991b1b';
        badgeEl.style.fontWeight = '600';
      }
      if(el) el.style.background = status==='presente'?'#f0fdf9':'#fef2f2';
      // Log
      const log = document.getElementById('conf-log');
      const item = document.createElement('div');
      item.style.cssText='display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #f0ede8';
      item.innerHTML=`<div style="width:28px;height:28px;border-radius:50%;background:${status==='presente'?'#d1fae5':'#fee2e2'};display:flex;align-items:center;justify-content:center;font-size:13px;flex-shrink:0">${status==='presente'?'✓':'✗'}</div><div><div style="font-size:13px;font-weight:600">${brinco}${nome?' — '+nome:''}</div><div style="font-size:11px;color:#888">${status==='presente'?'Presente':'Ausente'} · ${new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</div></div>`;
      log.insertBefore(item, log.firstChild);
      if(log.querySelector('.empty')) log.querySelector('.empty').remove();
      confAnimaisRegistrados.push({brinco, status});
      // Preencher campo de busca
      document.getElementById('conf-brinco-input').value = '';
    }catch(e){toast('Erro: '+e.message);}
  };

  window.registrarAnimal = async(statusForcar)=>{
    if(!confAtiva){toast('Inicie uma conferência primeiro.');return;}
    const input = document.getElementById('conf-brinco-input');
    const brinco = input.value.trim().toUpperCase();
    if(!brinco){toast('Digite o brinco do animal.');return;}
    const status = statusForcar || 'presente';
    try{
      const data = await api('POST',`/api/conferencias/${confAtiva}/registrar`,{brinco, status});
      input.value='';
      input.focus();
      document.getElementById('conf-presentes').textContent = data.presentes;
      document.getElementById('conf-ausentes').textContent = data.ausentes;
      // Log visual
      const log = document.getElementById('conf-log');
      const item = document.createElement('div');
      item.style.cssText=`display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #f0ede8;animation:fadein .2s ease`;
      item.innerHTML=`
        <div style="width:32px;height:32px;border-radius:50%;background:${status==='presente'?'#d1fae5':'#fee2e2'};display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0">${status==='presente'?'✓':'✗'}</div>
        <div>
          <div style="font-size:13px;font-weight:600">${brinco}${data.animal_nome?' — '+data.animal_nome:''}</div>
          <div style="font-size:11px;color:#888">${status==='presente'?'Presente':'Ausente'} · ${new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</div>
        </div>`;
      log.insertBefore(item, log.firstChild);
      confAnimaisRegistrados.push({brinco, status});
    }catch(e){toast('Erro: '+e.message);}
  };

  window.marcarAusente = ()=> registrarAnimal('ausente');

  window.finalizarConferencia = async()=>{
    if(!confAtiva)return;
    const pres = document.getElementById('conf-presentes').textContent;
    const aus  = document.getElementById('conf-ausentes').textContent;
    Confirm.mostrar({
      icone:'✅',
      titulo:'Finalizar conferência',
      corpo:`Confirma o encerramento da conferência?<br><br><strong>${pres} presente(s)</strong> · <strong>${aus} ausente(s)</strong><br><br>Após finalizar não será possível editar.`,
      labelConfirmar:'Finalizar',
      tipo:'primary',
      callback: async()=>{
        await api('PATCH',`/api/conferencias/${confAtiva}/finalizar`);
        toast(`Conferência finalizada! ${pres} presentes, ${aus} ausentes.`);
        confAtiva=null;
        document.getElementById('conf-setup').classList.remove('hidden');
        document.getElementById('conf-chamada').classList.add('hidden');
      }
    });
  };

  // Enter no campo de brinco
  document.addEventListener('DOMContentLoaded',()=>{
    const inp = document.getElementById('conf-brinco-input');
    if(inp) inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){e.preventDefault();registrarAnimal('presente');} });
  });

  // ── MORTALIDADE ──────────────────────────────────
  let mortCache=[];
  window.editarObito=(id)=>{const r=mortCache.find(x=>x.id===id);if(r)abrirEdicao('mortalidade',r,loadMortalidade);};
  async function loadMortalidade(){
    try{
      const rows = await api('GET','/api/mortalidade'); mortCache=rows;
      const el = document.getElementById('mort-list');
      if(!el) return;
      const causaBadge = {
        'Doença':'b-red','Acidente':'b-amber','Predador':'b-red',
        'Parto':'b-pink','Desconhecida':'b-gray','Não identificada':'b-gray'
      };
      el.innerHTML = rows.length ? rows.map(m=>`
        <div class="list-item">
          <div class="list-icon" style="background:#fee2e2">💀</div>
          <div class="list-body">
            <div class="list-title">${m.animal_brinco}${m.animal_nome?' — '+m.animal_nome:''}</div>
            <div class="list-sub">
              <span class="badge ${causaBadge[m.causa]||'b-gray'}">${m.causa}</span>
              · ${fmtData(m.data_obito)}
              ${m.peso_estimado?' · '+m.peso_estimado+' kg':''}
            </div>
            ${m.localizacao?`<div class="list-sub">📍 ${m.localizacao}</div>`:''}
            ${m.descricao?`<div class="list-sub">${m.descricao}</div>`:''}
            <div class="list-sub">Por: ${m.vaqueiro_nome||'Proprietário'}</div>
          </div>
          ${me&&me.role==='owner'?`<button class="btn btn-sm" onclick="editarObito(${m.id})">Editar</button>`:''}
          <button class="btn btn-sm btn-danger" onclick="deletarObito(${m.id})">×</button>
        </div>`).join('') :
        '<div class="empty"><div class="empty-icon">📊</div><div class="empty-text">Nenhum óbito registrado.</div></div>';
      // Estatísticas
      const statEl = document.getElementById('mort-stats');
      if(statEl && rows.length){
        const causas = {};
        rows.forEach(r=>causas[r.causa]=(causas[r.causa]||0)+1);
        statEl.innerHTML = Object.entries(causas).map(([k,v])=>
          `<div class="stat-row" style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #f0ede8"><span>${k}</span><span class="badge b-red">${v}</span></div>`
        ).join('');
      }
    }catch(e){}
  }

  window.deletarObito = async(id)=>{
    Confirm.mostrar({
      icone:'🗑️',
      titulo:'Excluir registro de óbito',
      corpo:'Deseja excluir este registro permanentemente?<br><br><span style="color:#dc2626">✗ Esta ação não pode ser desfeita.</span>',
      labelConfirmar:'Excluir',
      tipo:'danger',
      callback: async()=>{ await api('DELETE',`/api/mortalidade/${id}`); loadMortalidade(); toast('Registro excluído.'); }
    });
  };

  window.wSaveMortalidade = async()=>{
    const brinco = document.getElementById('w-m-brinco').value.trim();
    if(!brinco){toast('Informe o brinco do animal.');return;}
    const nome = document.getElementById('w-m-nome').value.trim();
    const causa = document.getElementById('w-m-causa').value;
    Confirm.mostrar({
      icone:'💀',
      titulo:'Registrar óbito',
      corpo:`Confirma o óbito do animal <strong>${brinco}${nome?' — '+nome:''}</strong>?<br><br>Causa: <strong>${causa}</strong><br><br><span style="color:#dc2626">⚠️ O animal será removido do rebanho ativo automaticamente.</span>`,
      labelConfirmar:'Confirmar óbito',
      tipo:'danger',
      callback: async()=>{
        const data={
          animal_brinco:brinco,animal_nome:nome,
          data_obito:document.getElementById('w-m-data').value||hoje(),
          causa,
          descricao:document.getElementById('w-m-desc').value.trim(),
          localizacao:document.getElementById('w-m-local').value.trim(),
          peso_estimado:parseFloat(document.getElementById('w-m-peso').value)||null
        };
        if(Sync.isOnline()){
          try{
            await api('POST','/api/mortalidade',data);
            ['w-m-brinco','w-m-nome','w-m-desc','w-m-local','w-m-peso'].forEach(x=>document.getElementById(x).value='');
            document.getElementById('w-m-data').value=hoje();
            closeSheet('sheet-mortalidade');
            toast('Óbito registrado com sucesso.');
          }catch(e){toast('Erro: '+e.message);}
        } else {
          await LocalDB.add('mortalidade',data);
          ['w-m-brinco','w-m-nome','w-m-desc','w-m-local','w-m-peso'].forEach(x=>document.getElementById(x).value='');
          document.getElementById('w-m-data').value=hoje();
          closeSheet('sheet-mortalidade');
          toast('Óbito salvo — será enviado ao conectar.');
          updatePendingIndicator();
        }
      }
    });
  };

  // ── PRODUTOS ──────────────────────────────────────
  let produtosCache = [];

  async function loadProdutos(){
    try{
      produtosCache = await api('GET','/api/produtos');
      renderProdutos();
      preencherDatalistsProdutos();
    }catch(e){}
  }

  function renderProdutos(){
    const el = document.getElementById('produtos-list');
    if(!el) return;
    const tipoBadge = {'Vacina':'b-blue','Vermífugo':'b-amber','Carrapaticida':'b-amber','Antibiótico':'b-red','Vitamina':'b-green','Outro':'b-gray'};
    el.innerHTML = produtosCache.length ? produtosCache.map(p=>`
      <div class="card" style="margin-bottom:.75rem">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
          <div style="flex:1">
            <div style="font-size:15px;font-weight:700">${p.nome}</div>
            <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap">
              <span class="badge ${tipoBadge[p.tipo]||'b-gray'}">${p.tipo}</span>
              ${p.dose?`<span class="badge b-gray">${p.dose}</span>`:''}
              ${p.intervalo_dias?`<span class="badge b-teal">A cada ${p.intervalo_dias}d</span>`:''}
            </div>
            <div style="font-size:12px;color:#888;margin-top:6px">
              ${p.custo_unitario>0?`Custo: R$ ${fmtBR(p.custo_unitario)} · `:''}
              Estoque: <strong style="color:${p.estoque_atual<=p.estoque_minimo?'#dc2626':'#0F6E56'}">${p.estoque_atual} doses</strong>
              ${p.estoque_atual<=p.estoque_minimo?'<span class="badge b-red" style="margin-left:4px">Estoque baixo!</span>':''}
            </div>
            ${p.fabricante?`<div style="font-size:12px;color:#888">Fabricante: ${p.fabricante}</div>`:''}
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;flex-shrink:0">
            <button class="btn btn-sm" onclick="editarProduto(${p.id})">Editar</button>
            <button class="btn btn-sm btn-danger" onclick="excluirProduto(${p.id},'${p.nome.replace(/'/g,"\\'")}')">Excluir</button>
          </div>
        </div>
      </div>`).join('') :
      '<div class="empty"><div class="empty-icon">💉</div><div class="empty-text">Nenhum produto cadastrado.<br>Cadastre vacinas e medicamentos para facilitar o registro.</div></div>';
  }

  function preencherDatalistsProdutos(){
    const ids = ['lista-produtos-saude','lista-produtos-lote'];
    ids.forEach(id=>{
      const dl = document.getElementById(id);
      if(!dl) return;
      dl.innerHTML = produtosCache.map(p=>`<option value="${p.nome}" data-id="${p.id}" data-dose="${p.dose||''}" data-custo="${p.custo_unitario||0}" data-intervalo="${p.intervalo_dias||180}">`).join('');
    });
  }

  function preencherDatalistsAnimais(){
    const ids = ['lista-animais-saude','lista-animais-pesagem'];
    ids.forEach(id=>{
      const dl = document.getElementById(id);
      if(!dl) return;
      dl.innerHTML = animaisCache.map(a=>`<option value="${a.brinco}">${a.nome?' — '+a.nome:''}</option>`).join('');
    });
  }

  window.preencherDadosProduto = (nome)=>{
    const p = produtosCache.find(x=>x.nome===nome);
    if(!p) return;
    document.getElementById('w-s-produto-id').value = p.id;
    if(p.dose) document.getElementById('w-s-dose').value = p.dose;
    if(p.custo_unitario) document.getElementById('w-s-custo').value = p.custo_unitario;
    if(p.intervalo_dias && document.getElementById('w-s-data').value){
      const d = new Date(document.getElementById('w-s-data').value);
      d.setDate(d.getDate()+p.intervalo_dias);
      document.getElementById('w-s-prox').value = d.toISOString().slice(0,10);
    }
  };

  window.preencherLoteProduto = (nome)=>{
    const p = produtosCache.find(x=>x.nome===nome);
    if(!p) return;
    document.getElementById('lote-produto-id').value = p.id;
    if(p.dose) document.getElementById('lote-dose').value = p.dose;
    if(p.custo_unitario) document.getElementById('lote-custo').value = p.custo_unitario;
    if(p.intervalo_dias && document.getElementById('lote-data').value){
      const d = new Date(document.getElementById('lote-data').value);
      d.setDate(d.getDate()+p.intervalo_dias);
      document.getElementById('lote-prox').value = d.toISOString().slice(0,10);
    }
  };

  window.showAddProduto = ()=>{
    document.getElementById('ov-produto-titulo').textContent = 'Cadastrar produto';
    document.getElementById('prod-id').value = '';
    ['prod-nome','prod-dose','prod-fabricante','prod-obs'].forEach(x=>document.getElementById(x).value='');
    ['prod-intervalo','prod-custo','prod-estoque','prod-estoque-min'].forEach(x=>document.getElementById(x).value='');
    document.getElementById('prod-err').textContent='';
    document.getElementById('ov-produto').classList.add('show');
    setTimeout(()=>document.getElementById('prod-nome').focus(),300);
  };

  window.editarProduto = (id)=>{
    const p = produtosCache.find(x=>x.id===id);
    if(!p) return;
    document.getElementById('ov-produto-titulo').textContent = 'Editar produto';
    document.getElementById('prod-id').value = p.id;
    document.getElementById('prod-nome').value = p.nome;
    document.getElementById('prod-tipo').value = p.tipo;
    document.getElementById('prod-dose').value = p.dose||'';
    document.getElementById('prod-intervalo').value = p.intervalo_dias||'';
    document.getElementById('prod-custo').value = p.custo_unitario||'';
    document.getElementById('prod-estoque').value = p.estoque_atual||'';
    document.getElementById('prod-estoque-min').value = p.estoque_minimo||'';
    document.getElementById('prod-fabricante').value = p.fabricante||'';
    document.getElementById('prod-obs').value = p.observacoes||'';
    document.getElementById('prod-err').textContent='';
    document.getElementById('ov-produto').classList.add('show');
  };

  window.fecharProduto = ()=>{
    document.getElementById('ov-produto').classList.remove('show');
    document.getElementById('prod-err').textContent='';
  };

  window.salvarProduto = async()=>{
    const nome = document.getElementById('prod-nome').value.trim();
    const id = document.getElementById('prod-id').value;
    if(!nome){document.getElementById('prod-err').textContent='Informe o nome do produto.';return;}
    const body = {
      nome, tipo:document.getElementById('prod-tipo').value,
      dose:document.getElementById('prod-dose').value.trim(),
      intervalo_dias:parseInt(document.getElementById('prod-intervalo').value)||180,
      custo_unitario:parseFloat(document.getElementById('prod-custo').value)||0,
      estoque_atual:parseInt(document.getElementById('prod-estoque').value)||0,
      estoque_minimo:parseInt(document.getElementById('prod-estoque-min').value)||5,
      fabricante:document.getElementById('prod-fabricante').value.trim(),
      observacoes:document.getElementById('prod-obs').value.trim()
    };
    try{
      if(id) await api('PATCH',`/api/produtos/${id}`,body);
      else await api('POST','/api/produtos',body);
      fecharProduto();
      await loadProdutos();
      toast(id?'Produto atualizado!':'Produto cadastrado!');
    }catch(e){document.getElementById('prod-err').textContent=e.message;}
  };

  window.excluirProduto = (id,nome)=>{
    Confirm.mostrar({
      icone:'🗑️',titulo:'Excluir produto',
      corpo:`Excluir <strong>${nome}</strong> do cadastro?`,
      labelConfirmar:'Excluir',tipo:'danger',
      callback:async()=>{ await api('DELETE',`/api/produtos/${id}`); await loadProdutos(); toast('Produto excluído.'); }
    });
  };

  // ── LIMPAR FEED ──────────────────────────────────
  window.limparFeed = ()=>{
    Confirm.mostrar({
      icone:'🗑️',titulo:'Limpar atividades',
      corpo:'Deseja apagar todo o histórico de atividades?<br><br><span style="color:#dc2626">✗ Esta ação não pode ser desfeita.</span>',
      labelConfirmar:'Limpar tudo',tipo:'danger',
      callback:async()=>{ await api('DELETE','/api/feed/limpar'); loadFeed(); toast('Atividades limpas.'); }
    });
  };

  // ── HISTÓRICO DO ANIMAL ──────────────────────────
  let histCtx=null, histData=null;
  window.editarHist=(tabela,id)=>{
    const lista=tabela==='animais'?[histData.animal]:histData[tabela==='reproducao'?'repro':tabela];
    const reg=lista.find(x=>x.id===id); if(!reg)return;
    abrirEdicao(tabela,reg,()=>{
      // brinco pode ter mudado
      const b=tabela==='animais'?document.getElementById('ed-brinco')?.value||reg.brinco:histCtx.brinco;
      verHistorico(b,tabela==='animais'?document.getElementById('ed-nome')?.value:histCtx.nome);
      if(document.getElementById('op-rebanho').classList.contains('active'))loadRebanho();
    });
  };
  window.verHistorico = async(brinco, nome)=>{
    histCtx={brinco,nome};
    document.getElementById('hist-titulo').textContent = `${brinco}${nome?' — '+nome:''}`;
    document.getElementById('hist-content').innerHTML = '<div style="text-align:center;padding:2rem;color:#888">Carregando...</div>';
    document.getElementById('ov-historico').classList.add('show');
    try{
      const d = await api('GET',`/api/animais/${brinco}/historico`); histData=d;
      const eb=(t,id,r)=>podeEd(r)?`<button class="btn btn-sm" onclick="editarHist('${t}',${id})">Editar</button>`:'';
      let html=podeEd(d.animal)?`<button class="btn btn-sm" style="margin-bottom:.75rem" onclick="editarHist('animais',${d.animal.id})">✏️ Editar dados do animal</button>`:'';
      // Dados do animal
      html+=`<div class="metric-row" style="margin-bottom:.75rem">
        <div class="metric-card"><div class="metric-lbl">Categoria</div><div style="font-size:16px;font-weight:700">${d.animal.categoria}</div></div>
        <div class="metric-card"><div class="metric-lbl">Peso atual</div><div style="font-size:16px;font-weight:700">${d.animal.peso?d.animal.peso+' kg':'—'}</div></div>
      </div>`;
      // Pesagens
      if(d.pesagens.length){
        html+=`<div class="section-title">Pesagens (${d.pesagens.length})</div><div class="card">`;
        html+=d.pesagens.map(p=>`<div class="list-item"><div class="list-icon" style="background:#dbeafe;font-size:14px">⚖️</div><div class="list-body"><div class="list-title">${p.peso} kg</div><div class="list-sub">${fmtData(p.data)} · CC: ${p.condicao_corporal}</div></div>${eb('pesagens',p.id,p)}</div>`).join('');
        html+='</div>';
      }
      // Saúde
      if(d.saude.length){
        html+=`<div class="section-title">Saúde (${d.saude.length})</div><div class="card">`;
        html+=d.saude.map(s=>`<div class="list-item"><div class="list-icon" style="background:#fef3c7;font-size:14px">💉</div><div class="list-body"><div class="list-title">${s.tipo} — ${s.produto}</div><div class="list-sub">${fmtData(s.data)}${s.proxima_dose?' · Próxima: '+fmtData(s.proxima_dose):''}</div></div>${eb('saude',s.id,s)}</div>`).join('');
        html+='</div>';
      }
      // Reprodução
      if(d.repro.length){
        html+=`<div class="section-title">Reprodução (${d.repro.length})</div><div class="card">`;
        html+=d.repro.map(r=>`<div class="list-item"><div class="list-icon" style="background:#fce7f3;font-size:14px">🔄</div><div class="list-body"><div class="list-title">${r.tipo}</div><div class="list-sub">${fmtData(r.data_evento)} · <span class="badge ${r.resultado==='Positivo'?'b-green':r.resultado==='Negativo'?'b-red':'b-amber'}">${r.resultado}</span></div></div>${eb('reproducao',r.id,r)}</div>`).join('');
        html+='</div>';
      }
      if(!d.pesagens.length && !d.saude.length && !d.repro.length){
        html+='<div class="empty"><div class="empty-icon">📋</div><div class="empty-text">Nenhum registro encontrado para este animal.</div></div>';
      }
      document.getElementById('hist-content').innerHTML = html;
    }catch(e){document.getElementById('hist-content').innerHTML=`<div class="empty"><div class="empty-text">Erro: ${e.message}</div></div>`;}
  };
  window.fecharHistorico = ()=>document.getElementById('ov-historico').classList.remove('show');

  // ── LOTE DE VACINAÇÃO ────────────────────────────
  window.abrirLote = async()=>{
    document.getElementById('lote-produto').value='';
    document.getElementById('lote-produto-id').value='';
    document.getElementById('lote-dose').value='';
    document.getElementById('lote-custo').value='';
    document.getElementById('lote-data').value=hoje();
    document.getElementById('lote-prox').value='';
    // Carregar animais na lista
    try{
      const animais = await api('GET','/api/animais/lista').catch(()=>[]);
      const el = document.getElementById('lote-animais-lista');
      el.innerHTML = animais.map(a=>`
        <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid #f0ede8;cursor:pointer">
          <input type="checkbox" class="lote-check" value="${a.brinco}" onchange="atualizarContLote()" style="width:18px;height:18px;accent-color:#0F6E56;flex-shrink:0"/>
          <div>
            <div style="font-size:14px;font-weight:600">${a.brinco}${a.nome?' — '+a.nome:''}</div>
            <div style="font-size:12px;color:#888">${a.categoria}${a.raca?' · '+a.raca:''}</div>
          </div>
        </label>`).join('');
    }catch(e){}
    atualizarContLote();
    openSheet('sheet-lote');
  };

  window.atualizarContLote = ()=>{
    const n = document.querySelectorAll('.lote-check:checked').length;
    document.getElementById('lote-count').textContent = `${n} selecionado(s)`;
  };

  window.selecionarTodosLote = (sel)=>{
    document.querySelectorAll('.lote-check').forEach(c=>c.checked=sel);
    atualizarContLote();
  };

  window.wSaveLote = async()=>{
    const brincos = [...document.querySelectorAll('.lote-check:checked')].map(c=>c.value);
    if(!brincos.length){toast('Selecione ao menos um animal.');return;}
    const produto = document.getElementById('lote-produto').value.trim();
    if(!produto){toast('Informe o produto.');return;}
    Confirm.mostrar({
      icone:'💉',titulo:'Confirmar vacinação em lote',
      corpo:`Aplicar <strong>${produto}</strong> em <strong>${brincos.length} animal(is)</strong>?${document.getElementById('lote-custo').value>0?`<br>Custo total: <strong>R$ ${fmtBR(parseFloat(document.getElementById('lote-custo').value)*brincos.length)}</strong>`:''}`,
      labelConfirmar:'Aplicar',tipo:'primary',
      callback:async()=>{
        try{
          const data = await api('POST','/api/saude/lote',{
            brincos,tipo:document.getElementById('lote-tipo').value,
            produto_id:document.getElementById('lote-produto-id').value||null,
            produto_nome:produto,
            dose:document.getElementById('lote-dose').value,
            data:document.getElementById('lote-data').value||hoje(),
            proxima_dose:document.getElementById('lote-prox').value||null,
            custo_por_animal:parseFloat(document.getElementById('lote-custo').value)||0,
            observacoes:'Vacinação em lote'
          });
          closeSheet('sheet-lote');
          toast(`Vacinação aplicada em ${data.inseridos} animal(is)!`);
          await loadProdutos();
        }catch(e){toast('Erro: '+e.message);}
      }
    });
  };

  // ── BOOT ──
  async function boot(){
    if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});
    try{
      const data=await api('GET','/api/me');
      if(data.loggedIn){me=data;initApp();return;}
    }catch(e){}
    showScreen('login');
  }

  document.addEventListener('DOMContentLoaded',boot);
})();
