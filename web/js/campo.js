// PCE em campo: lista e busca de produtores e dados dos municípios no aparelho (para trabalhar sem internet).
// Usa funções do app.js (view, go, tela, toast, $, esc, dBR, pad) e do pce-cadastros.js (PCECads) em tempo de execução.
//
// Dados baixados (action pceBaixarMunicipio do Code.gs, só com o módulo PCE): ficam nos stores "propriedades" e "pessoas", com
// campoMun (município baixado; nas pessoas, a lista) e frutosSugeridos nas propriedades que ainda não têm frutos cadastrados.
// Meta "pceCampo" = {MUNICÍPIO NORMALIZADO: {municipio, baixadoEm, nProps, nPessoas}}.
const Campo = (() => {
  const P = CONFIG.PCE;
  const semAcento = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const norm = s => semAcento(s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  const digitos = v => String(v || '').replace(/\D/g, '');
  const INTERVALO_MS = 6 * 3600e3;                                       // atualização automática: no máximo 1x a cada 6 h
  const PAGINA = 25;                                                    // produtores listados por página (local e planilha)
  const SITUACOES_BUSCA = [
    ['com_visita', 'Com visita registrada'],
    ['sem_visita', 'Sem visita registrada'],
    ['sem_visita_ano', 'Sem visita neste ano'],
    ['com_cadastro', 'Com cadastro de imóvel'],
    ['sem_cadastro', 'Sem cadastro de imóvel']
  ];
  const PROGRAMAS_BUSCA = Object.entries((P.cadastros && P.cadastros.rotulos) || { moniliase: 'Monilíase', citros: 'Citros', banana: 'Banana', mandioca: 'Mandioca', soja: 'Soja', propriedade: 'Propriedade' });
  const CULTURA_MODELO = (() => {
    const mapa = {};
    Object.entries((P.fichas && P.fichas.culturaModelo) || {}).forEach(([k, v]) => { mapa[norm(k).replace(/ /g, '')] = v; });
    return mapa;
  })();
  const lerJSON = (v, pad) => { if (Array.isArray(v)) return v; try { return JSON.parse(v) || pad; } catch (e) { return pad; } };
  const fmtDH = ms => { const d = new Date(Number(ms) || 0); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fmtDoc = d => (d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : d);
  const online = () => navigator.onLine && Sync.ativado();

  /* ================= dados no aparelho ================= */
  const lerMeta = async () => (await Store.meta('pceCampo')) || {};
  /** Produtores com registro ainda não enviado: os dados deles não saem do aparelho ao apagar. */
  async function docsEmUso() {
    const s = new Set();
    [...await Store.todos('levantamentos'), ...await Store.todos('colheitas'), ...await Store.todos('cadastrosPce'), ...await Store.todos('termosPce'), ...await Store.todos('propriedades')]
      .forEach(r => { if (r.pendente && !r.excluido) s.add(digitos(r.doc)); });
    return s;
  }
  /** campoMun das pessoas = municípios baixados das propriedades delas. Sem nenhum: some do aparelho (se não estiver pendente nem em uso). */
  async function ajustarPessoas(uso) {
    const porDoc = {};
    (await Store.todos('propriedades')).forEach(p => { if (p.campoMun) (porDoc[digitos(p.doc)] = porDoc[digitos(p.doc)] || new Set()).add(p.campoMun); });
    const del = [], upd = [];
    (await Store.todos('pessoas')).filter(x => Array.isArray(x.campoMun)).forEach(x => {
      const m = [...(porDoc[digitos(x.id)] || [])];
      if (m.length) { if (m.join('|') !== x.campoMun.join('|')) upd.push({ ...x, campoMun: m }); }
      else if (!x.pendente && !uso.has(digitos(x.id))) del.push(x.id);
      else { const o = { ...x }; delete o.campoMun; upd.push(o); }
    });
    await Store.apagar('pessoas', del);
    await Store.gravarVarios('pessoas', upd);
  }
  /** Grava o que veio do servidor. Registro local ainda não enviado (pendente) nunca é sobrescrito. */
  async function aplicar(r, pedidos) {
    const agora = Date.now(), chaves = new Set(pedidos.map(norm));
    const props = (r.propriedades || []).filter(p => p && p.id), pessoas = (r.pessoas || []).filter(p => p && p.id);
    const novos = new Set(props.map(p => p.id));
    // saiu da planilha (ou mudou de município) desde o último download: some do aparelho (só o que foi baixado e não tem edição local)
    const velhos = (await Store.todos('propriedades')).filter(p => p.campoMun && chaves.has(norm(p.campoMun)) && !novos.has(p.id) && !p.pendente);
    await Store.apagar('propriedades', velhos.map(p => p.id));
    await Store.mesclar('propriedades', props, (local, row) => (local && local.pendente ? { ...local, campoMun: row.campoMun } : { ...row, pendente: 0, baixadoEm: agora }));
    await Store.mesclar('pessoas', pessoas, (local, row) => {
      const mun = [...new Set([...((local && Array.isArray(local.campoMun) && local.campoMun) || []), ...(row.campoMun || [])])];
      return local && local.pendente ? { ...local, campoMun: mun } : { ...(local || {}), ...row, campoMun: mun, pendente: 0, baixadoEm: agora };
    });
    // fichas oficiais já feitas dessas propriedades: para mostrar e refazer o PDF sem internet
    const cads = (r.cadastrosPce || []).filter(c => c && c.id), novosC = new Set(cads.map(c => c.id));
    const velhosC = (await Store.todos('cadastrosPce')).filter(c => c.campoMun && chaves.has(norm(c.campoMun)) && !novosC.has(c.id) && !c.pendente);
    await Store.apagar('cadastrosPce', velhosC.map(c => c.id));
    await Store.mesclar('cadastrosPce', cads, (local, row) => (local && local.pendente ? null : { ...(local || {}), ...row, pendente: 0, baixadoEm: agora }));
    await ajustarPessoas(await docsEmUso());
    const m = await lerMeta();
    (r.municipios || []).forEach(x => { m[norm(x.municipio)] = { municipio: x.municipio, baixadoEm: agora, nProps: x.nProps, nPessoas: x.nPessoas }; });
    await Store.setMeta('pceCampo', m);
    return r.municipios || [];
  }
  /** Baixa um município de cada vez (progresso e limite de propriedades por chamada). */
  async function baixar(municipios, progresso) {
    const feitos = [];
    for (const [i, mun] of municipios.entries()) {
      if (progresso) progresso(`Baixando ${mun} (${i + 1} de ${municipios.length})…`);
      let r;
      try { r = await Sync.pceBaixarMunicipio([mun]); }
      catch (e) {
        if (/a[cç][aã]o inv[aá]lida/i.test(e.message)) throw new Error('A planilha ainda não tem esta função: a gerência precisa atualizar o Code.gs (nova versão da implantação).');
        if (e.name === 'AbortError' || e.name === 'TypeError') throw new Error('Sem resposta da planilha. Confira a internet e tente de novo.');
        throw e;
      }
      feitos.push(...await aplicar(r, [mun]));
    }
    return feitos;
  }
  /** Apaga do aparelho os dados baixados de um município (o que tem registro pendente fica, como dado comum). */
  async function apagar(municipio) {
    const K = norm(municipio), uso = await docsEmUso();
    const props = (await Store.todos('propriedades')).filter(p => p.campoMun && norm(p.campoMun) === K);
    const fora = props.filter(p => !p.pendente && !uso.has(digitos(p.doc))), ficam = props.filter(p => !fora.includes(p));
    await Store.apagar('propriedades', fora.map(p => p.id));
    await Store.gravarVarios('propriedades', ficam.map(p => { const o = { ...p }; delete o.campoMun; return o; }));
    const cads = (await Store.todos('cadastrosPce')).filter(c => c.campoMun && norm(c.campoMun) === K);
    await Store.apagar('cadastrosPce', cads.filter(c => !c.pendente && !uso.has(digitos(c.doc))).map(c => c.id));
    await ajustarPessoas(uso);
    const m = await lerMeta(); delete m[K]; await Store.setMeta('pceCampo', m);
    return { apagadas: fora.length, mantidas: ficam.length };
  }
  let tentadoEm = 0, auto = false;
  /** Chamado ao fim de cada sincronização: atualiza os municípios baixados há mais de 6 h (melhor esforço, em silêncio). */
  async function atualizarSozinho() {
    if (auto || !Sync.ativado() || localStorage.getItem('gdv.revogado') || !navigator.onLine || !Sync.pode('pce')) return false;
    const venc = Object.values(await lerMeta()).filter(x => Date.now() - (Number(x.baixadoEm) || 0) >= INTERVALO_MS).map(x => x.municipio);
    if (!venc.length || Date.now() - tentadoEm < 15 * 60e3) return false;
    tentadoEm = Date.now(); auto = true;
    try { await baixar(venc); if (VIEW_CAMPO() === 'pcecampo') telaBaixar(); return true; } finally { auto = false; }
  }
  const VIEW_CAMPO = () => (typeof VIEW !== 'undefined' ? VIEW : '');
  /** LGPD: a gerência tirou o módulo PCE ou revogou o aparelho → os dados baixados e o catálogo saem do aparelho (o que tem registro pendente fica). */
  async function limparSeSemAcesso() {
    if (!(localStorage.getItem('gdv.revogado') || !Sync.pode('pce'))) return false;
    await Store.apagar('meta', ['catalogoPce']);                         // catálogo de culturas e pragas: o servidor só manda a quem tem o módulo
    const m = Object.values(await lerMeta()); if (!m.length) return false;
    for (const x of m) await apagar(x.municipio);
    return true;
  }
  window.addEventListener('gdv-permissoes', () => { limparSeSemAcesso().catch(() => {}); });
  window.addEventListener('gdv-dados', () => { limparSeSemAcesso().catch(() => {}); });

  /* ================= busca (nome do produtor, propriedade, código ou CPF/CNPJ) ================= */
  async function buscar(q, limite = 20) {
    const t = norm(q), d = digitos(q), pal = t.split(' ').filter(Boolean);
    if (t.length < 2 && d.length < 3) return [];
    const pes = new Map((await Store.todos('pessoas')).map(p => [digitos(p.id), p]));
    const props = (await Store.todos('propriedades')).filter(p => !p.excluido);
    const casa = txt => pal.length && pal.every(w => txt.includes(w));
    const res = [], comProp = new Set();
    props.forEach(p => {
      const pe = pes.get(digitos(p.doc)) || null; comProp.add(digitos(p.doc));
      if (casa(norm([p.nome, p.codigo, pe && pe.nome].join(' '))) || (d.length >= 3 && (digitos(p.doc).includes(d) || digitos(p.codigo).includes(d)))) res.push({ prop: p, pessoa: pe });
    });
    pes.forEach((pe, doc) => { if (!comProp.has(doc) && (casa(norm(pe.nome)) || (d.length >= 3 && doc.includes(d)))) res.push({ prop: null, pessoa: pe }); });
    const nome = x => norm((x.pessoa && x.pessoa.nome) || '') + ' ' + norm((x.prop && x.prop.nome) || '');
    return res.sort((a, b) => nome(a).localeCompare(nome(b))).slice(0, limite);
  }
  /** Texto para a consulta sem internet: de quando são os dados baixados que servem a este CPF/CNPJ. */
  async function textoOffline(doc) {
    const m = await lerMeta(), muns = Object.values(m);
    if (!muns.length) return 'só os dados deste aparelho (nenhum município baixado para o campo)';
    const meus = new Set((await Store.todos('propriedades')).filter(p => p.campoMun && digitos(p.doc) === doc).map(p => norm(p.campoMun)));
    const pe = await Store.obter('pessoas', doc); if (pe && Array.isArray(pe.campoMun)) pe.campoMun.forEach(x => meus.add(norm(x)));
    const lista = (meus.size ? muns.filter(x => meus.has(norm(x.municipio))) : muns);
    const txt = lista.map(x => `${x.municipio} em ${fmtDH(x.baixadoEm)}`).join('; ');
    return meus.size ? `dados baixados (${txt})` : `dados baixados (${txt}) — este CPF/CNPJ não está neles`;
  }
  /** Resumo (municípios baixados) para o cartão do módulo e para a lista de produtores. */
  async function resumo() {
    const m = Object.values(await lerMeta());
    return m.length ? m.map(x => `${x.municipio} (${x.nProps}) — ${fmtDH(x.baixadoEm)}`).join(' · ') : '';
  }
  /**
   * Consulta o produtor no servidor (com internet) e guarda no aparelho o que veio, sem sobrescrever registro pendente. Sem internet ou sem
   * resposta, devolve só o que o aparelho já tem (parcial: true). Erro de permissão ou de acesso sobe.
   */
  async function consultar(doc) {
    if (online()) {
      try {
        const r = await Sync.pceConsultar(doc), t = Date.now();
        if (r.pessoa) { const l = await Store.obter('pessoas', r.pessoa.id || doc); if (!l || !l.pendente) await Store.gravar('pessoas', { ...(l || {}), ...r.pessoa, id: r.pessoa.id || doc, criadoEm: (l && l.criadoEm) || t, atualizadoEm: t, pendente: 0 }); }
        for (const p of r.propriedades || []) { const l = await Store.obter('propriedades', p.id); if (p.id && (!l || !l.pendente)) await Store.gravar('propriedades', { ...(l || {}), ...p, pendente: 0 }); }
        return { achou: !!(r.pessoa || (r.propriedades || []).length), parcial: false, visitas: Number(r.levantamentos) || 0, colheitas: Number(r.colheitas) || 0 };
      } catch (e) { if (e.semPermissao || /revogado|inv[aá]lido/i.test(e.message)) throw e; }   // sem resposta: segue com o aparelho
    }
    const achou = !!(await Store.obter('pessoas', doc)) || (await Store.todos('propriedades')).some(p => !p.excluido && digitos(p.doc) === doc);
    return { achou, parcial: true, offline: await textoOffline(doc) };
  }

  /* ================= tela: produtores ================= */
  /** Produtores do aparelho (pessoas + propriedades), um por CPF/CNPJ, com as propriedades e a última atividade. */
  async function produtores() {
    const pes = new Map((await Store.todos('pessoas')).filter(p => !p.excluido).map(p => [digitos(p.id), p]));
    const por = new Map();
    const novo = (doc, pe) => { if (!por.has(doc)) por.set(doc, { doc, pessoa: pe || pes.get(doc) || null, props: [], pend: false }); return por.get(doc); };
    pes.forEach((pe, doc) => { if (doc) novo(doc, pe); });
    (await Store.todos('propriedades')).filter(p => !p.excluido).forEach(p => { const doc = digitos(p.doc); if (!doc) return; const x = novo(doc); x.props.push(p); if (p.pendente) x.pend = true; });
    por.forEach(x => { if (x.pessoa && x.pessoa.pendente) x.pend = true; });
    return [...por.values()];
  }
  const nomeDe = x => (x.pessoa && x.pessoa.nome) || (x.props[0] && x.props[0].nome) || 'Produtor sem nome';
  const linhaProdutor = x => `<li><button type="button" class="campo-res-item" data-campo="abrir" data-cpf="${esc(x.doc)}"><b>${esc(nomeDe(x))}</b>
      <small>${esc([fmtDoc(x.doc), x.props.map(p => p.nome || p.codigo).filter(Boolean).slice(0, 2).join(', ') || 'sem propriedade cadastrada', x.props[0] && x.props[0].municipio].filter(Boolean).join(' · '))}</small>
      ${x.pend ? `<small>${icone('sincronizar')} aguardando envio</small>` : ''}</button></li>`;

  /** Índices locais (programa, situação e servidor por CPF/CNPJ) para aplicar no aparelho os mesmos filtros da planilha. */
  async function indicesLocais(todos) {
    const progs = new Map(), visitas = new Map(), cads = new Set(), servs = new Map();
    const anoAtual = String(new Date().getFullYear());
    const addProg = (doc, v) => { const k = norm(v).replace(/ /g, '').toLowerCase(); if (!doc || !k) return; if (!progs.has(doc)) progs.set(doc, new Set()); progs.get(doc).add(k); };
    const addServ = (doc, v) => { const s = norm(v); if (!doc || !s) return; servs.set(doc, servs.has(doc) ? (servs.get(doc) + ' ' + s) : s); };
    const addVisita = (doc, data) => {
      if (!doc) return;
      const v = visitas.get(doc) || { tem: false, ano: false };
      v.tem = true; if (String(data || '').slice(0, 4) === anoAtual) v.ano = true;
      visitas.set(doc, v);
    };
    todos.forEach(x => {
      if (x.pessoa && x.pessoa.usuario) addServ(x.doc, x.pessoa.usuario);
      x.props.forEach(p => {
        if (p.usuario) addServ(x.doc, p.usuario);
        lerJSON(p.frutos, []).forEach(f => {
          if (!f || Number(f.excluido) === 1) return;
          if (f.modelo) addProg(x.doc, f.modelo);
          else { const m = CULTURA_MODELO[norm(f.cultura || '').replace(/ /g, '')]; if (m) addProg(x.doc, m); }
        });
        (p.cadastrosPce || []).forEach(c => { cads.add(x.doc); addProg(x.doc, c.programa || 'moniliase'); });
        if (p.ultimoTermoPce) addVisita(x.doc, p.ultimoTermoPce.data);
      });
    });
    (await Store.todos('cadastrosPce')).filter(r => !r.excluido).forEach(r => {
      const doc = digitos(r.doc); if (!doc) return;
      cads.add(doc); addProg(doc, r.programa || 'moniliase'); addServ(doc, r.servidor); addServ(doc, r.usuario);
    });
    (await Store.todos('termosPce')).filter(r => !r.excluido && !r.cancelado).forEach(r => {
      const doc = digitos(r.doc); if (!doc) return;
      addVisita(doc, r.data); addProg(doc, r.programa); addProg(doc, r.programaVisita); addServ(doc, r.servidor); addServ(doc, r.usuario);
    });
    (await Store.todos('levantamentos')).filter(r => !r.excluido).forEach(r => {
      const doc = digitos(r.doc); if (!doc) return;
      addVisita(doc, r.data); addServ(doc, r.servidor); addServ(doc, r.usuario);
    });
    return { progs, visitas, cads, servs };
  }

  /** Formulário de busca (texto + botão Buscar/Enter + bloco recolhível Filtros), compartilhado por Produtores e Novo Termo. */
  function formBuscaHTML(pref) {
    return `<form id="${pref}Form" class="campo-busca-form" autocomplete="off">
      <label class="campo-busca-rot"><span class="campo-rot">${icone('busca')} Pesquisar</span>
        <div class="campo-busca-linha">
          <input id="${pref}Q" type="search" autocomplete="off" inputmode="search" maxlength="80" placeholder="Nome, CPF/CNPJ, propriedade ou código">
          <button class="botao campo-btn-buscar" type="submit" id="${pref}Buscar">${icone('busca')} Buscar</button>
        </div>
      </label>
      <details class="campo-filtros" id="${pref}Filtros">
        <summary class="campo-filtros-topo"><span>Filtros <span class="campo-filtros-badge" id="${pref}FiltrosQtd" hidden></span></span></summary>
        <div class="campo-filtros-corpo">
          <label>Município<select id="${pref}Mun"><option value="">Todos os municípios</option>${P.municipios.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}</select></label>
          <div class="duas">
            <label>Programa<select id="${pref}Prog"><option value="">Todos</option>${PROGRAMAS_BUSCA.map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</select></label>
            <label>Situação<select id="${pref}Sit"><option value="">Todas</option>${SITUACOES_BUSCA.map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</select></label>
          </div>
          <label>Servidor<input id="${pref}Serv" type="text" autocomplete="off" maxlength="80" placeholder="Nome ou login do servidor"></label>
          <button class="mini campo-limpar-filtros" type="button" id="${pref}Limpar" hidden>Limpar filtros</button>
        </div>
      </details>
    </form>`;
  }

  /** Liga a busca local (imediata, paginada de 25 em 25) e a busca na planilha (sob demanda no botão Buscar/Enter, paginada com Carregar mais). */
  function ligarBusca({ pref, todos, idx, saidaLocal, saidaSrv, mostrarPadrao }) {
    const form = $('#' + pref + 'Form'), q = $('#' + pref + 'Q'), selMun = $('#' + pref + 'Mun');
    const selProg = $('#' + pref + 'Prog'), selSit = $('#' + pref + 'Sit'), inpServ = $('#' + pref + 'Serv');
    const badge = $('#' + pref + 'FiltrosQtd'), btnLimpar = $('#' + pref + 'Limpar');
    let tq = null, seqLocal = 0, seqSrv = 0, limiteLocal = PAGINA;
    let docsLocais = new Set(), pularSrv = 0, totalSrv = 0, temMaisSrv = false, acumSrv = [], docsSrv = new Set();

    const itemSrv = x => {
      const ps = x.propriedades || [];
      return `<li><button type="button" class="campo-res-item" data-campo="trazer" data-cpf="${esc(digitos(x.doc))}"><b>${esc(x.nome || (ps[0] || {}).nome || 'Produtor sem nome')}</b>
        <small>${esc([fmtDoc(digitos(x.doc)), ps.map(p => p.nome || p.codigo).filter(Boolean).slice(0, 2).join(', ') || 'sem propriedade cadastrada', (ps[0] || {}).municipio].filter(Boolean).join(' · '))}</small></button></li>`;
    };
    const lerFiltros = () => ({
      q: q.value.trim(), municipio: selMun.value, programa: selProg.value,
      situacao: selSit.value, servidor: inpServ.value.trim()
    });
    const atualizarBadge = f => {
      const n = [f.municipio, f.programa, f.situacao, f.servidor].filter(Boolean).length;
      if (badge) { badge.hidden = !n; badge.textContent = String(n); }
      if (btnLimpar) btnLimpar.hidden = !n;
    };
    const limparRemoto = () => {
      seqSrv++; pularSrv = 0; totalSrv = 0; temMaisSrv = false; acumSrv = []; docsSrv = new Set();
      saidaSrv.innerHTML = '';
    };
    const casaLocal = (x, f, pal, d) => {
      const mun = norm(f.municipio);
      if (mun && !x.props.some(p => norm(p.municipio) === mun)) return false;
      if (f.programa) { const ps = idx.progs.get(x.doc); if (!ps || !ps.has(f.programa)) return false; }
      if (f.situacao) {
        const v = idx.visitas.get(x.doc) || {};
        if (f.situacao === 'com_visita' && !v.tem) return false;
        if (f.situacao === 'sem_visita' && v.tem) return false;
        if (f.situacao === 'sem_visita_ano' && v.ano) return false;
        if (f.situacao === 'com_cadastro' && !idx.cads.has(x.doc)) return false;
        if (f.situacao === 'sem_cadastro' && idx.cads.has(x.doc)) return false;
      }
      if (f.servidor) {
        const sp = norm(f.servidor).split(' ').filter(Boolean), st = idx.servs.get(x.doc) || '';
        if (sp.length && !sp.every(w => st.includes(w))) return false;
      }
      if (pal.length || d.length >= 3) {
        const casaTxt = txt => pal.length > 0 && pal.every(w => txt.includes(w));
        const nomePes = (x.pessoa && x.pessoa.nome) || '';
        const bateProp = x.props.some(p => casaTxt(norm([p.nome, p.codigo, nomePes].join(' ')))
          || (d.length >= 3 && (x.doc.includes(d) || digitos(p.codigo).includes(d))));
        const batePes = casaTxt(norm(nomePes)) || (d.length >= 3 && x.doc.includes(d));
        if (!bateProp && !batePes) return false;
      }
      return true;
    };
    const desenharLocal = () => {
      const eu = ++seqLocal, f = lerFiltros();
      atualizarBadge(f);
      const t = norm(f.q), d = digitos(f.q), pal = t.split(' ').filter(Boolean);
      const temFiltro = !!(f.municipio || f.programa || f.situacao || f.servidor);
      const temBusca = t.length >= 2 || d.length >= 3 || temFiltro;
      let filtrados = [];
      if (temBusca || mostrarPadrao) {
        filtrados = todos.filter(x => casaLocal(x, f, (t.length >= 2 || d.length >= 3 || temFiltro) ? pal : [], d));
      }
      if (eu !== seqLocal || !saidaLocal.isConnected) return;
      docsLocais = new Set(filtrados.map(x => x.doc));
      const visiveis = filtrados.slice(0, limiteLocal);
      let extra = '';
      if (!temBusca && !mostrarPadrao) {
        extra = '<p class="dica" style="text-align:left">Digite ou escolha um filtro para buscar.</p>';
      } else if (!visiveis.length) {
        extra = online()
          ? '<p class="dica" style="text-align:left">Nenhum produtor encontrado neste aparelho. Toque em Buscar para procurar na planilha.</p>'
          : '<div class="tf-novo">Nenhum produtor encontrado neste aparelho. Baixe os dados do município (abaixo) ou cadastre como novo.</div>';
      } else if (filtrados.length > visiveis.length) {
        extra = `<button type="button" class="botao sec campo-mais" data-campo-mais="local">Carregar mais (mostrando ${visiveis.length} de ${filtrados.length})</button>`;
      }
      saidaLocal.innerHTML = `${visiveis.length ? `<ul class="campo-res">${visiveis.map(linhaProdutor).join('')}</ul>` : ''}${extra}`;
    };
    const renderRemoto = carregando => {
      const titulo = '<h4 class="pce-sub">Na planilha</h4>';
      if (carregando && !acumSrv.length) {
        saidaSrv.innerHTML = `${titulo}<p class="dica" style="text-align:left">Procurando na planilha…</p>`;
        return;
      }
      const listaHTML = acumSrv.length ? `<ul class="campo-res">${acumSrv.map(itemSrv).join('')}</ul>` : '';
      const maisHTML = temMaisSrv
        ? `<button type="button" class="botao sec campo-mais" data-campo-mais="srv" ${carregando ? 'disabled' : ''}>${carregando ? 'Carregando…' : `Carregar mais (mostrando ${pularSrv} de ${totalSrv})`}</button>`
        : '';
      const vazioHTML = !acumSrv.length && !temMaisSrv
        ? `<p class="dica" style="text-align:left">${docsLocais.size ? 'Nada além do que já está neste aparelho.' : 'Nenhum produtor encontrado na planilha. Cadastre como novo.'}</p>`
        : '';
      saidaSrv.innerHTML = titulo + listaHTML + vazioHTML + maisHTML;
    };
    const buscarRemoto = async reset => {
      const f = lerFiltros(), t = norm(f.q), d = digitos(f.q);
      const temFiltro = !!(f.municipio || f.programa || f.situacao || f.servidor);
      const temTexto = t.length >= 3 || d.length >= 3;
      if (!temFiltro && !temTexto) {
        saidaSrv.innerHTML = '<div class="tf-novo">Informe pelo menos 3 letras ou números, ou escolha um filtro para buscar na planilha.</div>';
        return;
      }
      if (!online()) {
        saidaSrv.innerHTML = `<div class="tf-novo" id="campo-sem-internet">${icone('alerta')} Sem internet: a busca olhou só este aparelho. Com internet, toque em Buscar para procurar também na planilha.</div>`;
        return;
      }
      if (reset) { pularSrv = 0; totalSrv = 0; temMaisSrv = false; acumSrv = []; docsSrv = new Set(); }
      const eu = ++seqSrv;
      renderRemoto(true);
      try {
        const r = await Sync.pceBuscarTexto({ ...f, pular: pularSrv, limite: PAGINA });
        if (eu !== seqSrv || !saidaSrv.isConnected) return;
        const novos = r.resultados || [];
        novos.forEach(x => {
          const doc = digitos(x.doc);
          if (!doc || docsLocais.has(doc) || docsSrv.has(doc)) return;
          docsSrv.add(doc); acumSrv.push(x);
        });
        pularSrv += novos.length;
        totalSrv = Number(r.total) || pularSrv;
        temMaisSrv = !!r.temMais;
        renderRemoto(false);
      } catch (e) {
        if (eu !== seqSrv || !saidaSrv.isConnected) return;
        saidaSrv.innerHTML = `<h4 class="pce-sub">Na planilha</h4><div class="tf-novo">${/a[cç][aã]o inv[aá]lida/i.test(e.message)
          ? 'A planilha ainda não tem esta busca: a gerência precisa atualizar o Code.gs.'
          : (e.name === 'AbortError' || e.name === 'TypeError')
            ? 'Sem resposta da planilha. Confira a internet; a busca acima olhou só este aparelho.' : esc(e.message)}</div>`;
      }
    };
    const aoMudar = () => { limiteLocal = PAGINA; limparRemoto(); desenharLocal(); };
    q.oninput = () => { clearTimeout(tq); tq = setTimeout(aoMudar, 150); };
    inpServ.oninput = () => { clearTimeout(tq); tq = setTimeout(aoMudar, 150); };
    selMun.onchange = aoMudar;
    selProg.onchange = aoMudar;
    selSit.onchange = aoMudar;
    if (btnLimpar) btnLimpar.onclick = () => { selMun.value = ''; selProg.value = ''; selSit.value = ''; inpServ.value = ''; aoMudar(); };
    form.onsubmit = e => { e.preventDefault(); clearTimeout(tq); desenharLocal(); buscarRemoto(true); };
    saidaLocal.addEventListener('click', e => {
      if (e.target.closest('[data-campo-mais="local"]')) { limiteLocal += PAGINA; desenharLocal(); }
    });
    saidaSrv.addEventListener('click', e => {
      if (e.target.closest('[data-campo-mais="srv"]')) buscarRemoto(false);
    });
    desenharLocal();
  }

  async function telaProdutores() {
    const mostrar = tela();
    const s = await PCEUI.exigirServidor('pce', null, true); if (!s || !mostrar.viva()) return;
    const todos = (await produtores()).sort((a, b) => norm(nomeDe(a)).localeCompare(norm(nomeDe(b)))), baixados = await resumo();
    const idx = await indicesLocais(todos);
    const podeAnt = PCEUI.podeAntigo(), dig = PCEUI.soDigitador(s) && podeAnt;
    if (!mostrar.viva()) return;
    mostrar(`<div class="tela-cab"><h2>${icone('pessoa')} Produtores</h2></div>
      <div class="srv-banner pce-serv"><div>Servidor: <strong>${esc(s.nome)}</strong>${dig ? ' · Digitação do papel' : ' · ' + esc(s.cargo) + ' · ' + esc(s.lotacao)}${s.matricula ? ' · Mat. ' + esc(s.matricula) : ''}</div>
        <button type="button" data-pce="servidor" id="pce-meusdados">Alterar no Perfil do servidor</button></div>
      <button class="botao campo-novo-topo" type="button" data-campo="novo" id="campo-novo">${icone('mais')} Novo produtor</button>
      <div class="card">
        ${formBuscaHTML('campo')}
        <div id="campoRes" aria-live="polite"></div><div id="campoSrv" aria-live="polite"></div></div>
      <div class="card" id="campo-offline"><h3>${icone('baixar')} Dados para trabalhar sem internet</h3>
        <p class="dica" style="text-align:left" id="pce-campo-res">${baixados ? 'No aparelho: ' + esc(baixados) : 'Nenhum município baixado neste aparelho.'}</p>
        <button class="botao sec" type="button" data-v="pcecampo" id="pce-campo">${icone('baixar')} Baixar dados para o campo</button></div>`);
    ligarBusca({ pref: 'campo', todos, idx, saidaLocal: $('#campoRes'), saidaSrv: $('#campoSrv'), mostrarPadrao: true });
  }

  /* ================= tela: baixar dados para o campo ================= */
  /* ================= tela: novo Termo (aba Termos) ================= */
  // Procura o produtor ou a propriedade para gerar o Termo: no aparelho (imediato) e, com internet, na planilha (botão Buscar / Enter).
  // O que vem da planilha é só a identificação: o cadastro completo chega pelo consultar(doc).
  async function telaNovoTermo() {
    const mostrar = tela();
    const s = await PCEUI.exigirServidor('pcenovotermo', null, true); if (!s || !mostrar.viva()) return;
    if (!Sync.pode('pce') || PCEUI.soDigitador(s)) { toast('O Termo de campo é gerado por quem tem o módulo PCE e os dados de servidor.', true); return go('pcetermos'); }
    const todos = (await produtores()).sort((a, b) => norm(nomeDe(a)).localeCompare(norm(nomeDe(b))));
    const idx = await indicesLocais(todos);
    if (!mostrar.viva()) return;
    mostrar(`<div class="card" id="pce-novotermo"><h3>${icone('formulario')} Novo Termo de Fiscalização</h3>
        <p class="dica" style="text-align:left">Procure o produtor ou a propriedade. Ao abrir, escolha “Nova visita” ou “Termos de Fiscalização” na propriedade.</p>
        ${formBuscaHTML('nt')}
        <h4 class="pce-sub">Neste aparelho</h4><div id="ntLocal" aria-live="polite"></div>
        <div id="ntSrv" aria-live="polite"></div></div>
      <button class="botao sec" type="button" data-v="pcetermos">${icone('voltar')} Voltar aos termos</button>`);
    ligarBusca({ pref: 'nt', todos, idx, saidaLocal: $('#ntLocal'), saidaSrv: $('#ntSrv'), mostrarPadrao: false });
  }

  async function telaBaixar() {
    const mostrar = tela();
    const m = await lerMeta(), lista = Object.values(m).sort((a, b) => a.municipio.localeCompare(b.municipio, 'pt-BR'));
    if (!mostrar.viva()) return;
    const totP = lista.reduce((s, x) => s + (x.nProps || 0), 0), totPe = lista.reduce((s, x) => s + (x.nPessoas || 0), 0);
    mostrar(`<div class="card pce-stats">
        <div class="pce-stats-topo">
          <b>${icone('baixar')} Armazenamento offline</b>
          <small>Dados guardados neste aparelho</small>
        </div>
        <div class="pce-stats-grid">
          <div class="pce-stat-item"><span class="pce-stat-num">${lista.length}</span><span class="pce-stat-rot">Municípios salvos</span></div>
          <div class="pce-stat-item"><span class="pce-stat-num">${totP}</span><span class="pce-stat-rot">Propriedades</span></div>
          <div class="pce-stat-item"><span class="pce-stat-num">${totPe}</span><span class="pce-stat-rot">Produtores</span></div>
        </div>
      </div>
      <div class="card" id="campo-topo"><h3>${icone('baixar')} Dados para o campo</h3>
        <p class="dica" style="text-align:left">Antes de sair, <b>com internet</b>, baixe os produtores e as propriedades do(s) município(s) da viagem. Sem internet, a busca por CPF, nome ou código e a nova visita usam esses dados. Com internet, eles se atualizam sozinhos (a cada 6 h).</p>
        <p class="dica campo-lgpd" style="text-align:left">${icone('bloqueio')} São dados pessoais (LGPD): use só no serviço e <b>apague do aparelho ao voltar</b>.</p></div>
      <div class="card" id="campo-baixados"><h3>Neste aparelho</h3>${lista.length ? lista.map(x => `<div class="campo-mun" data-mun="${esc(x.municipio)}">
          <div><b>${esc(x.municipio)}</b> — ${x.nProps} propriedade(s), ${x.nPessoas} produtor(es) <small>— baixado em ${esc(fmtDH(x.baixadoEm))}</small></div>
          <div class="campo-mun-acoes"><button class="mini" data-campo="atualizar" data-mun="${esc(x.municipio)}">Atualizar</button>
          <button class="mini campo-apagar" data-campo="apagar" data-mun="${esc(x.municipio)}">Apagar do aparelho</button></div></div>`).join('')
        : '<div class="vazio">Nenhum município baixado.</div>'}</div>
      <div class="card"><h3>Baixar municípios</h3>
        <label>Filtrar<input id="campo-filtro" placeholder="Nome do município" autocomplete="off"></label>
        <div class="campo-muns" id="campo-muns">${P.municipios.map(x => `<label class="chk"><input type="checkbox" name="campo-mun" value="${esc(x)}" ${m[norm(x)] ? 'checked' : ''}> ${esc(x)}</label>`).join('')}</div>
        <button class="botao" type="button" data-campo="baixar" id="campo-baixar">${icone('baixar')} Baixar selecionados</button>
        <div id="campo-st" class="tf-status" aria-live="polite"></div></div>
      <button class="botao sec" data-v="pce">${icone('voltar')} Voltar aos produtores</button>`);
    $('#campo-filtro').oninput = e => { const q = norm(e.target.value); document.querySelectorAll('#campo-muns label').forEach(l => { l.hidden = !!q && !norm(l.textContent).includes(q); }); };
  }
  async function executarBaixar(muns) {
    const st = $('#campo-st'), btn = $('#campo-baixar');
    if (!muns.length) return toast('Marque pelo menos um município.', true);
    if (!navigator.onLine) return toast('Sem internet: baixe os dados antes de sair, com conexão.', true);
    if (!Sync.ativado()) return toast('Aparelho não ativado.', true);
    if (btn) btn.disabled = true;
    const msg = t => { const s = $('#campo-st'); if (s) s.innerHTML = `<small>${esc(t)}</small>`; };
    try {
      const r = await baixar(muns, msg);
      toast(`Dados baixados: ${r.map(x => `${x.municipio} (${x.nProps})`).join(', ')}.`);
      if (VIEW_CAMPO() === 'pcecampo') await telaBaixar();
    } catch (e) {
      if (st && st.isConnected) st.innerHTML = `<div class="tf-alerta">${icone('alerta')} ${esc(e.message)}</div>`;
      toast(e.message, true);
    } finally { if (btn && btn.isConnected) btn.disabled = false; }
  }

  /* ================= ações (cliques) ================= */
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-campo]'); if (!el) return;
    const a = el.dataset.campo, mun = el.dataset.mun;
    try {
      if (a === 'baixar') await executarBaixar([...document.querySelectorAll('input[name=campo-mun]:checked')].map(c => c.value));
      else if (a === 'atualizar') await executarBaixar([mun]);
      else if (a === 'apagar') {
        if (!confirm(`Apagar do aparelho os dados baixados de ${mun}? O que tem registro ainda não enviado fica. Os dados continuam na planilha.`)) return;
        const r = await apagar(mun);
        toast(`${mun}: ${r.apagadas} propriedade(s) apagada(s)${r.mantidas ? `; ${r.mantidas} ficou(aram) por ter registro pendente` : ''}.`);
        await telaBaixar();
      }
      else if (a === 'abrir') go('pceprodutor', el.dataset.cpf);
      else if (a === 'novo') { const v = ($('#campoQ') || $('#ntQ') || {}).value; go('pceprodform', { doc: digitos(v).length >= 11 ? digitos(v) : '' }); }
      else if (a === 'trazer') {                                          // resultado da planilha: traz o cadastro completo para o aparelho e abre o produtor
        el.disabled = true;
        const r = await consultar(el.dataset.cpf);
        if (r.achou) go('pceprodutor', el.dataset.cpf); else { el.disabled = false; toast('Não foi possível trazer este cadastro agora. Tente de novo.', true); }
      }
    } catch (err) { toast(err.message || String(err), true); }
  });

  return { telaProdutores, telaNovoTermo, telaBaixar, baixar, apagar, atualizarSozinho, buscar, consultar, textoOffline, resumo, produtores, norm, fmtDoc };
})();
