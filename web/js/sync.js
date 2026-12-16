// Sincronização com a planilha (Apps Script). Envia o que está pendente e recebe o que mudou.
// O núcleo do envio (lote, marcar enviados, arquivos) fica em envio.js, compartilhado com o service worker (envio em segundo plano).
const Sync = (() => {
  let rodando = false, rodandoArq = false, repetirAposArq = false;
  const listeners = [];
  let estado = { tipo: 'idle', msg: '' };

  // Só vale o token de sessão ("u." + 64 hex) devolvido pelo servidor ao entrar. Qualquer outra coisa guardada em gdv.key (credencial de versões
  // anteriores do app) é ignorada aqui e apagada em prepararFundo(): quem a tinha entra de novo com matrícula e senha.
  const ehToken = k => /^u\.[0-9a-f]{64}$/.test(k || '');
  const cfg = () => {
    const k = localStorage.getItem('gdv.key') || '';
    return {
      // o endereço oficial (config.js) manda: um endereço antigo guardado na entrada não pode prender o aparelho numa
      // implantação velha. O guardado só vale sem endereço oficial ou nos testes (localhost).
      url: (CONFIG.sync.url && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? CONFIG.sync.url : localStorage.getItem('gdv.url') || CONFIG.sync.url) || '',
      key: ehToken(k) ? k : ''
    };
  };
  const ativado = () => { const c = cfg(); return !!(c.url && c.key); };
  const nome = () => localStorage.getItem('gdv.nome') || '';
  /** Mesmo nome de login, como o servidor compara (nomeChave_): sem diferença de maiúsculas e espaços. */
  const chaveNome = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const mesmoNome = (a, b) => chaveNome(a) === chaveNome(b);

  /* ---------- Acesso: matrícula e senha (token de sessão 'u.…') ----------
     Guardado no aparelho: gdv.url, gdv.key (token), gdv.nome (nome do usuário, vira o Fiscal 1 do turno) e gdv.usuario
     ({id, matricula, nome}, também depois de sair: é quem deixou registros no aparelho). gdv.revogado: '1' = o servidor recusou o acesso
     (a tela pede para entrar de novo, sem tocar nos registros guardados); 'senha' = senha provisória pendente (a tela pede a troca). */
  const lerUsuario = () => { try { const u = JSON.parse(localStorage.getItem('gdv.usuario') || 'null'); return u && u.id ? u : null; } catch (e) { return null; } };
  /** Quem está com o acesso aberto (null: sem acesso). */
  const usuario = () => (ativado() ? lerUsuario() : null);
  /** Dados do servidor logado (nome, cargo, matrícula, lotação) compartilhados por todos os módulos. Isolados por usuarioId no aparelho. */
  function dadosServidor() {
    const u = usuario() || lerUsuario();
    let s = null;
    try { s = JSON.parse(localStorage.getItem('gdv.servidor') || 'null'); } catch (e) { s = null; }
    if (s && u && u.id && s.usuarioId && s.usuarioId !== u.id) s = null;
    return {
      nome: (s && s.nome) || (u && u.nome) || nome() || '',
      cargo: (s && s.cargo) || '',
      matricula: (s && s.matricula) || (u && u.matricula) || '',
      lotacao: (s && s.lotacao) || ''
    };
  }
  const dadosServidorOk = s => { const d = s || dadosServidor(); return !!(d && d.nome && d.cargo && d.lotacao); };
  function salvarDadosServidor(d) {
    const u = usuario() || lerUsuario() || {};
    const limpo = {
      usuarioId: u.id || '',
      nome: String((d && d.nome) || '').trim().replace(/\s+/g, ' '),
      cargo: String((d && d.cargo) || '').trim().replace(/\s+/g, ' '),
      matricula: String((d && d.matricula) || '').trim(),
      lotacao: String((d && d.lotacao) || '').trim()
    };
    try { localStorage.setItem('gdv.servidor', JSON.stringify(limpo)); } catch (e) { /* sem armazenamento */ }
    return limpo;
  }
  /** 'entrar' (sem acesso, ou recusado pelo servidor), 'senha' (trocar a senha provisória) ou 'ok'. */
  function situacao() {
    const r = localStorage.getItem('gdv.revogado');
    return !ativado() || (r && r !== 'senha') ? 'entrar' : r === 'senha' ? 'senha' : 'ok';
  }
  const falhaDeRede = e => !!e && (e.name === 'AbortError' || e instanceof TypeError || e instanceof SyntaxError);
  const semInternet = acao => Object.assign(new Error(`Sem internet ou servidor indisponível. ${acao} precisa de conexão.`), { rede: true });
  const recusadaPeloServidor = e => !!e && /revogado|inv[aá]lido|entre com sua matr[ií]cula/i.test(e.message || '');
  const urlServidor = manual => {
    const url = String(manual || cfg().url || '').trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) throw new Error('Endereço do servidor inválido.');
    return url;
  };

  /** Entra com matrícula e senha (aplicativo "campo"). Precisa de internet. Guarda o token, o usuário e os módulos liberados;
   *  trocarSenha = 1 deixa o app na tela de trocar a senha provisória. */
  async function entrar(matricula, senha, urlManual) {
    const url = urlServidor(urlManual);
    const mat = String(matricula || '').trim();
    if (!mat) throw new Error('Informe a matrícula.');
    if (!senha) throw new Error('Informe a senha.');
    let j;
    try { j = await Envio.post({ url, key: '' }, { action: 'entrar', matricula: mat, senha, aplicativo: 'campo', aparelhoId: await idDoAparelho() }, 25000); }
    catch (e) { throw falhaDeRede(e) ? semInternet('Entrar') : e; }
    return guardarEntrada(j, url, mat);
  }
  const idDoAparelho = () => Envio.idAparelho().catch(() => undefined);      // sem banco: entra sem o id do aparelho
  /** Link para criar a senha (gerado pela gerência): de quem é ({matricula, nome}), sem gastá-lo. */
  async function conferirLinkSenha(link) {
    try { return await Envio.post({ url: urlServidor(), key: '' }, { action: 'linkSenhaConferir', link }, 25000); }
    catch (e) { throw falhaDeRede(e) ? semInternet('Criar a senha') : e; }
  }
  /** Cria a senha pelo link e já entra, como em entrar(). O servidor encerra as outras sessões da pessoa. */
  async function senhaPorLink(link, senhaNova) {
    const url = urlServidor();
    let j;
    try { j = await Envio.post({ url, key: '' }, { action: 'senhaPorLink', link, senhaNova, aplicativo: 'campo', aparelhoId: await idDoAparelho() }, 25000); }
    catch (e) { throw falhaDeRede(e) ? semInternet('Criar a senha') : e; }
    return guardarEntrada(j, url, '');
  }
  /** Guarda no aparelho o acesso que o servidor acabou de abrir. */
  async function guardarEntrada(j, url, mat) {
    if (!j.token || !j.usuario || !j.usuario.id) throw new Error('Resposta inesperada do servidor. Tente de novo.');
    await reterDoAnterior(j.usuario.id);                                       // antes de trocar a credencial: nada da pessoa anterior sobe com este acesso
    // outra pessoa neste aparelho (o PC da base): baixa tudo do novo login desde o início e esquece o turno em andamento da anterior.
    // Sem isso, quem entra depois só recebia o que mudou desde a última sincronização da pessoa anterior (o turno aberto no celular não vinha).
    if ((usuario() || {}).id !== j.usuario.id) { try { await Store.setMeta('lastSync', 0); await Store.setMeta('turnoAtual', ''); } catch (e) { /* sem banco */ } }
    localStorage.setItem('gdv.url', url); localStorage.setItem('gdv.key', j.token); localStorage.setItem('gdv.nome', j.usuario.nome || '');
    localStorage.setItem('gdv.usuario', JSON.stringify({ id: j.usuario.id, matricula: j.usuario.matricula || mat, nome: j.usuario.nome || '' }));
    if (Number(j.trocarSenha) === 1) localStorage.setItem('gdv.revogado', 'senha'); else localStorage.removeItem('gdv.revogado');
    if (j.modulos) await guardarPermissoes(j.modulos);
    await espelharCred();
    return j;
  }
  /** Troca a senha (a provisória ou a atual). Precisa de internet. Libera o app se era a troca obrigatória. */
  async function trocarSenha(senhaAtual, senhaNova) {
    let j;
    try { j = await Envio.post(cfg(), { action: 'trocarSenha', senhaAtual, senhaNova }, 25000); }
    catch (e) { throw falhaDeRede(e) ? semInternet('Trocar a senha') : e; }
    if (localStorage.getItem('gdv.revogado') === 'senha') localStorage.removeItem('gdv.revogado');
    if (j.modulos) await guardarPermissoes(j.modulos);
    await espelharCred();
    return j;
  }
  /** Sai: encerra o acesso no servidor (precisa de internet: depois só se volta com internet) e apaga a credencial deste aparelho.
   *  Os registros não enviados ficam no aparelho, em nome de quem os fez (ver reterDoAnterior). */
  async function sair() {
    const c = cfg();
    if (c.key) {
      try { await Envio.post(c, { action: 'sair' }, 15000); }
      catch (e) { if (falhaDeRede(e)) throw semInternet('Sair'); /* o servidor recusou (acesso já encerrado): limpa só aqui */ }
    }
    desativar();
  }
  function desativar() {
    ['gdv.key', 'gdv.nome', 'gdv.revogado'].forEach(k => localStorage.removeItem(k)); espelharCred();
    try { sessionStorage.removeItem('gdv.tela'); } catch (e) {}
    Store.setMeta('escalaDados', null).catch(() => {});                 // última leitura das escalas (coordenação): não fica para o próximo
  }
  /** Credencial de versões anteriores (código de ativação, sem token de sessão): apaga e deixa o aparelho em "entrar". Os registros pendentes não são tocados. */
  function limparCredencialAntiga() {
    const k = localStorage.getItem('gdv.key');
    if (k && !ehToken(k)) ['gdv.key', 'gdv.nome', 'gdv.revogado', 'gdv.semCodigo'].forEach(x => localStorage.removeItem(x));
    else localStorage.removeItem('gdv.semCodigo');
  }
  /** Marca a credencial como recusada pelo servidor (a tela pede para entrar de novo) ou limpa a marca. A troca de senha pendente só sai em trocarSenha(). */
  function marcarRevogado(sim) {
    const atual = localStorage.getItem('gdv.revogado') || '';
    if (sim ? atual === '1' : (!atual || atual === 'senha')) return;
    if (sim) localStorage.setItem('gdv.revogado', '1'); else localStorage.removeItem('gdv.revogado');
    espelharCred();
  }
  /** Alguma chamada respondeu "troque a senha provisória": a tela de trocar a senha assume. */
  function exigirTrocaDeSenha() {
    if (!usuario() || localStorage.getItem('gdv.revogado') === 'senha') return;
    localStorage.setItem('gdv.revogado', 'senha'); espelharCred();
    window.dispatchEvent(new Event('gdv-dados'));
  }

  /* Quem entra depois de OUTRA pessoa neste aparelho não envia, com o seu acesso, o que ela deixou sem enviar (o servidor carimba o
     usuário pelo acesso). Os ids ficam na meta "retidos" (envio.js os deixa de fora) até a dona ou o dono entrar de novo. */
  async function reterDoAnterior(novoId) {
    try {
      const antes = lerUsuario(), lista = (await Store.meta('retidos')) || [];
      let nova = null;
      if (antes && antes.id !== novoId) {
        const p = await pendentes(), ids = {}; let n = 0;
        Envio.NOMES.forEach(l => {
          const ja = new Set(lista.flatMap(e => (e.ids || {})[l] || []));
          ids[l] = p[l].map(r => r.id).filter(id => !ja.has(id)); n += ids[l].length;
        });
        if (n) nova = { usuarioId: antes.id, nome: antes.nome, matricula: antes.matricula, em: Date.now(), ids };
      }
      const resto = lista.filter(e => e.usuarioId !== novoId);                // a pessoa que entra recupera os seus
      if (nova) resto.push(nova);
      if (nova || resto.length !== lista.length) await Store.setMeta('retidos', resto);
    } catch (e) { /* sem banco */ }
  }
  /** Pessoas com registros retidos neste aparelho (que não são do acesso atual): [{nome, matricula, n}]. */
  async function retidos() {
    try {
      const eu = (usuario() || {}).id || '', ret = await Store.meta('retidos');
      return (ret || []).filter(e => e.usuarioId !== eu).map(e => ({ nome: e.nome, matricula: e.matricula, n: Envio.NOMES.reduce((s, l) => s + ((e.ids || {})[l] || []).length, 0) }));
    } catch (e) { return []; }
  }

  /* ---------- Envio em segundo plano (Background Sync, Chrome/Android) ----------
     O service worker não lê localStorage: a credencial é copiada para a meta "cred" do IndexedDB (entrar, sair, revogação e
     ao abrir o app). Ao sair a cópia é apagada. */
  async function espelharCred() {
    try {
      const c = cfg();
      if (c.url && c.key) await Store.setMeta('cred', { url: c.url, key: c.key, nome: nome(), usuarioId: (usuario() || {}).id || '', revogado: localStorage.getItem('gdv.revogado') ? 1 : 0 });
      else await Store.apagar('meta', ['cred']);
    } catch (e) { /* sem banco: o envio em segundo plano só fica indisponível */ }
  }
  /** Ao abrir o app: o service worker pode ter visto a credencial recusada com o app fechado — a tela pede para entrar de novo. */
  async function importarRevogacao() {
    try {
      const m = await Store.meta('cred'), c = cfg();
      if (m && m.revogado && c.key && m.key === c.key && !localStorage.getItem('gdv.revogado')) localStorage.setItem('gdv.revogado', '1');
    } catch (e) { /* idem */ }
  }
  /** Ao abrir o app (antes da 1ª tela): traz a revogação vista pelo service worker, espelha a credencial e agenda o envio a cada pendência. */
  async function prepararFundo() {
    limparCredencialAntiga();
    await importarRevogacao();
    await espelharCred();
    Store.quandoPendente(agendarEnvio);
  }
  /** O navegador acorda o service worker para enviar os pendentes quando houver internet, mesmo com o app fechado (Android). */
  const envioAutomatico = () => 'serviceWorker' in navigator && typeof window.SyncManager !== 'undefined';
  let periodicoPedido = false;
  function agendarEnvio() {
    try {
      if (!ativado() || !('serviceWorker' in navigator)) return;
      navigator.serviceWorker.ready.then(async reg => {
        if ('sync' in reg) await reg.sync.register(Envio.TAG).catch(() => {});
        // Periodic Background Sync: só se o navegador já concedeu (app instalado e usado com frequência); nunca pede permissão
        if (!periodicoPedido && 'periodicSync' in reg && navigator.permissions) {
          periodicoPedido = true;
          const st = await navigator.permissions.query({ name: 'periodic-background-sync' }).catch(() => null);
          if (st && st.state === 'granted') await reg.periodicSync.register(Envio.TAG_PERIODICO, { minInterval: 15 * 60 * 1000 }).catch(() => {});
        }
      }).catch(() => {});
    } catch (e) { /* sem suporte: o envio acontece quando o app abrir com internet */ }
  }
  function emitir(e) { estado = e; listeners.forEach(f => f(e)); }

  /* ---------- Módulos autorizados (definidos pela gerência no painel → Servidores) ----------
     O servidor devolve {veiculos, tf, pce, antigo} a cada sync; guardamos a última (meta "permissoes") para usar sem internet.
     Padrão: módulos liberados (aparelho que nunca sincronizou, ou versão antiga do servidor que não manda permissões);
     "antigo" (Gerenciar termos realizados: registro/termo antigo e PDF escaneado) é o contrário: desligado até o servidor mandar antigo=1. */
  const MODULOS = { veiculos: 'Fiscalização de Trânsito', tf: 'TF de Barreira', pce: 'PCE', antigo: 'Gerenciar termos realizados', escala: 'Escalas de plantão', educacao: 'Educação Sanitária', checklist: 'Check-list de veículo' };
  const { MODULO_DO_STORE, normPerm } = Envio;
  let PERM = normPerm(null);
  const permissoes = () => ({ ...PERM });
  const pode = m => (m === 'antigo' ? Envio.podeAntigo(PERM) : m === 'escala' ? PERM.escala === 1 : PERM[m] !== 0);
  const storePermitido = n => Envio.storePermitido(n, PERM);
  async function carregarPermissoes() {
    try { PERM = normPerm(await Store.meta('permissoes')); } catch (e) { /* sem banco: tudo liberado */ }
    try { const b = await Store.meta('bvas'); if (Array.isArray(b)) CONFIG.aplicarBvas(b); } catch (e) { /* sem banco: só as BVAs do config.js */ }
    return permissoes();
  }
  /** Novas permissões vindas do servidor: guarda e avisa a tela (gdv-permissoes) se algo mudou. */
  async function guardarPermissoes(o) {
    if (!o) return false;
    const novo = normPerm(o), mudou = Object.keys(novo).some(k => novo[k] !== PERM[k]);
    PERM = novo; await Store.setMeta('permissoes', novo);
    if (mudou) window.dispatchEvent(new CustomEvent('gdv-permissoes', { detail: permissoes() }));
    return mudou;
  }
  /** Módulos sem autorização que ainda têm registros guardados no aparelho (não enviados). */
  async function bloqueadosComPendentes(p) {
    p = p || await pendentes();
    const m = new Set();
    Object.keys(MODULO_DO_STORE).forEach(n => { if (n !== 'a' && (p[n] || []).length && !storePermitido(n)) MODULO_DO_STORE[n].forEach(x => { if (!pode(x)) m.add(x); }); });
    const aTF = p.aTF || [], aPCE = (p.a || []).filter(id => !aTF.includes(id));                                // arquivos: fotos/assinaturas do TF ou do PCE
    if (aTF.length && !pode('tf')) m.add('tf');
    if (aPCE.length && !pode('pce')) m.add('pce');
    if (!pode('antigo') && (pode('pce') || pode('tf')) && ([...(p.g || []), ...(p.c || []), ...(p.k || []), ...(p.m || []), ...(p.f || [])].some(Envio.ehAntigo)               // registro do papel guardado
      || (await arquivosPendentes(null, { ...PERM, antigo: 1 })).length > (await arquivosPendentes(null, PERM)).length)) m.add('antigo');   // ou PDF/foto dele ainda não enviado
    return [...m];
  }
  function avisoSemPermissao(mods) {
    const mod = mods.filter(m => m !== 'antigo'), txt = [];
    if (mod.length) txt.push(`Sem autorização para o módulo ${mod.map(m => MODULOS[m]).join(' / ')}`);
    if (mods.includes('antigo')) txt.push('Sem autorização para digitar registros antigos (do papel)');
    return txt.length ? `${txt.join('. ')} — fale com a gerência. Os registros continuam guardados neste aparelho.` : '';
  }

  async function chamar(corpo, limiteMs) {
    try {
      const r = await Envio.post(cfg(), corpo, limiteMs);
      if (r && Number(r.trocarSenha) === 1) exigirTrocaDeSenha();
      return r;
    } catch (e) {
      if (e.trocarSenha) exigirTrocaDeSenha();
      if (e.semPermissao) await guardarPermissoes(e.permissoes || { ...PERM, [e.semPermissao]: 0 });   // gerência tirou o módulo
      throw e;
    }
  }

  const { limpo, arquivosPendentes, pendentes } = Envio;

  /* Numeração de TF: o servidor guarda UMA sequência por barreira/ano. Aqui guardamos só o "último nº usado" conhecido,
     para propor um número provisório quando não há internet. */
  async function lembrarUltimos(ultimos) {
    if (!ultimos) return;
    const uv = (await Store.meta('ultimoVisto')) || {};
    Object.keys(ultimos).forEach(k => { uv[k] = Math.max(uv[k] || 0, ultimos[k] || 0); });
    await Store.setMeta('ultimoVisto', uv);
  }
  /* Termo de Colheita (PCE): uma sequência por unidade/ano, chave "UNIDADE|ano" (unidade em maiúsculas). */
  const unidadePce = u => String(u || '').trim().replace(/\s+/g, ' ').toUpperCase();
  async function lembrarUltimosPce(ultimos) {
    if (!ultimos) return;
    const uv = (await Store.meta('ultimoVistoPce')) || {};
    Object.keys(ultimos).forEach(k => { const kk = k.toUpperCase(); uv[kk] = Math.max(uv[kk] || 0, Number(ultimos[k]) || 0); });
    await Store.setMeta('ultimoVistoPce', uv);
  }
  /* Termo de Fiscalização do PCE ("T|UNIDADE|ano") e Cadastro de imóvel ("C|PROGRAMA|UNIDADE|ano"): último nº conhecido, para o provisório sem internet. */
  async function lembrarUltimosDocPce(ultimos) {
    if (!ultimos) return;
    const uv = (await Store.meta('ultimoVistoDocPce')) || {};
    Object.keys(ultimos).forEach(k => { const kk = k.toUpperCase(); uv[kk] = Math.max(uv[kk] || 0, Number(ultimos[k]) || 0); });
    await Store.setMeta('ultimoVistoDocPce', uv);
  }
  /* Termo de Educação Sanitária: último nº por "UNIDADE|ano", para o número provisório sem internet; consulta e gravação online do número. */
  async function lembrarUltimosEducacao(ultimos) {
    if (!ultimos) return;
    const uv = (await Store.meta('ultimoVistoEducacao')) || {};
    Object.keys(ultimos).forEach(k => { const kk = k.toUpperCase(); uv[kk] = Math.max(uv[kk] || 0, Number(ultimos[k]) || 0); });
    await Store.setMeta('ultimoVistoEducacao', uv);
  }
  const educacaoProximoNumero = (unidade, ano) => chamar({ action: 'educacaoProximoNumero', unidade: unidadePce(unidade), ano }, 9000);
  const educacaoRegistrar = registro => chamar({ action: 'educacaoRegistrar', registro: limpo(registro) }, 20000);
  const pceDocNumero = (tipo, unidade, ano, programa) => chamar({ action: 'pceDocNumero', tipo, unidade: unidadePce(unidade), ano, programa }, 9000);
  /** Grava o Termo de Fiscalização / Cadastro do PCE só se o número ainda estiver livre (como o Termo de Colheita). */
  const pceDocRegistrar = (tipo, registro, pessoa, propriedade) => chamar({ action: 'pceDocRegistrar', tipo, registro: limpo(registro),
    pessoa: pessoa ? limpo(pessoa) : undefined, propriedade: propriedade ? limpo(propriedade) : undefined }, 20000);
  const pceProximoNumero = (unidade, ano) => chamar({ action: 'pceProximoNumero', unidade: unidadePce(unidade), ano }, 9000);
  /** Emissão do Termo de Colheita: a planilha só grava se o número ainda estiver livre (como o TF). */
  const pceEmitir = (colheita, pessoa, propriedade) => chamar({ action: 'pceEmitir', colheita: limpo(colheita),
    pessoa: pessoa ? limpo(pessoa) : undefined, propriedade: propriedade ? limpo(propriedade) : undefined }, 20000);
  /** Cadastro do produtor (pessoa + propriedades) e nº de levantamentos/termos, consultados no servidor. */
  const pceConsultar = doc => chamar({ action: 'pceConsultar', doc }, 15000);
  /** Busca paginada de produtores na planilha (q, municipio, programa, situacao, servidor, pular, limite). Aceita objeto ou (q, municipio). */
  const pceBuscarTexto = (qOuFiltros, municipio) => {
    const body = (qOuFiltros && typeof qOuFiltros === 'object')
      ? { action: 'pceBuscarTexto', q: qOuFiltros.q || '', municipio: qOuFiltros.municipio || '',
          programa: qOuFiltros.programa || '', situacao: qOuFiltros.situacao || '',
          servidor: qOuFiltros.servidor || '', pular: Number(qOuFiltros.pular) || 0,
          limite: Number(qOuFiltros.limite) || 25 }
      : { action: 'pceBuscarTexto', q: qOuFiltros || '', municipio: municipio || '' };
    return chamar(body, 20000);
  };
  /** Termos de Fiscalização ('termo') ou Cadastros ('cadastro') de TODOS os servidores, uma página por vez (filtros: q, municipio, de, ate, pular). Só online. */
  const pceTermosBuscar = (tipo, filtros) => chamar({ action: 'pceTermosBuscar', tipo, ...(filtros || {}) }, 20000);
  /** Um Termo/Cadastro completo (de qualquer servidor) com o produtor e a propriedade, para abrir, imprimir ou editar. */
  const pceRegistroObter = (tipo, id) => chamar({ action: 'pceRegistroObter', tipo, id }, 20000);
  /** PCE em campo: propriedades e produtores do(s) município(s), para consultar sem internet (campo.js grava no aparelho). */
  const pceBaixarMunicipio = municipios => chamar({ action: 'pceBaixarMunicipio', municipios }, 90000);

  /** Envia ao Drive até N fotos/assinaturas pendentes (PCE e TF), uma por requisição (envio.js). */
  const enviarPendentesArquivos = ids => Envio.enviarArquivos(ids, chamar);
  async function enviarArquivos() {
    if (rodando || !ativado() || !navigator.onLine || (!pode('pce') && !pode('tf') && !pode('checklist'))) return 0;
    rodando = true; rodandoArq = true;
    try { return await enviarPendentesArquivos(await arquivosPendentes(null, PERM)); }
    finally {
      rodando = false; rodandoArq = false; await atualizarContagem();
      if (repetirAposArq) { repetirAposArq = false; sincronizar(); }
    }
  }

  /** Consulta rápida: último nº usado e próximo, direto na planilha. */
  const proximoNumero = (barreira, ano) => chamar({ action: 'tfProximoNumero', barreira, ano }, 9000);
  /** Emissão: a planilha só grava o TF se o número ainda estiver livre. */
  const emitirTF = (tf, pessoa, placa) => chamar({ action: 'tfEmitir', tf: limpo(tf), pessoa: pessoa ? limpo(pessoa) : undefined, placa: placa ? limpo(placa) : undefined }, 20000);   // TF do papel sem fiscalizado identificado: sem pessoa
  /**
   * Sinal "TF em preenchimento" para o painel (melhor esforço): sem internet ou sem ativação não envia nada; erro nunca aparece
   * para o fiscal e não entra em fila. Tempo limite curto (8 s). Os envios saem um de cada vez, na ordem (um "fim" nunca chega
   * antes de um "preenchendo" anterior ainda em trânsito).
   */
  let filaAndamento = Promise.resolve();
  function tfAndamento(dados) {
    if (!ativado() || localStorage.getItem('gdv.revogado') || !navigator.onLine || !pode('tf')) return filaAndamento;
    filaAndamento = filaAndamento.then(() => chamar({ action: 'tfAndamento', ...dados }, 8000)).catch(() => {});
    return filaAndamento;
  }
  /** Cadastro + histórico (reincidência) de um CPF/CNPJ e/ou placa, consultados no servidor. */
  const consultar = (doc, placa) => chamar({ action: 'tfConsultar', doc, placa });

  /* Turno compartilhado (pareamento): o dono pede um código de 6 números; o colega, com o próprio login, entra com ele e recebe o
     turno e os veículos já lançados; depois a sincronização traz os lançamentos de todos. Precisa de internet nos dois. */
  const convidarColega = turnoId => chamar({ action: 'turnoConvidar', turnoId }, 20000);
  const parearTurno = codigo => entrada({ action: 'turnoParear', codigo });
  /** Turnos em andamento nas BVAs fixas abertos por outros logins; turnoEntrar entra num deles sem código (um toque). */
  // turnos em andamento na BVA (outros logins) e os do próprio login abertos em outro aparelho (meus): estes entram já no aparelho
  const turnosAbertos = async () => {
    const r = await chamar({ action: 'turnosAbertos' }, 6000);
    if (Array.isArray(r.meus) && r.meus.length) await aplicar('turnos', r.meus);
    return r;
  };
  const entrarNoTurno = turnoId => entrada({ action: 'turnoEntrar', turnoId });
  async function entrada(req) {
    const r = await chamar(req, 45000);                              // a planilha pode estar ocupada (vários aparelhos ao mesmo tempo)
    await Store.gravar('turnos', { ...r.turno, pendente: 0 });
    for (const v of r.veiculos || []) await Store.gravar('veiculos', { ...v, pendente: 0 });
    if ((r.tfs || []).length) await aplicar('tfs', r.tfs);          // TFs já lavrados no turno (dono e colegas)
    return r;
  }
  const sairDoTurno = turnoId => chamar({ action: 'turnoSair', turnoId }, 20000);
  /** Dono: tira do turno o colega que entrou por engano (só se ele não lançou nada). */
  const removerColega = (turnoId, colega) => chamar({ action: 'turnoRemoverColega', turnoId, colega }, 20000);
  /** Nºs dos TFs de barreira do turno na planilha (os do colega também), para o Termo do turno. */
  const tfsDoTurno = turnoId => chamar({ action: 'turnoTFs', turnoId }, 8000);
  /** Histórico → "Buscar meus turnos na planilha": turnos do período (os do login e os em que entrou pelo código), veículos e TFs do login.
   *  Guarda no aparelho como na sincronização (edição local pendente mais nova fica). Devolve quantos turnos vieram. */
  async function recuperarTurnos(de, ate) {
    const r = await chamar({ action: 'turnoRecuperar', de, ate }, 45000);
    await aplicar('turnos', r.turnos || []); await aplicar('veiculos', r.veiculos || []); await aplicar('tfs', r.tfs || []);
    const comp = (await Store.meta('turnosCompartilhados')) || [], novos = (r.compartilhados || []).filter(id => !comp.includes(id));
    if (novos.length) await Store.setMeta('turnosCompartilhados', comp.concat(novos).slice(-200));   // a limpeza do aparelho não apaga
    return (r.turnos || []).length;
  }
  /** Turno antigo (Termo do papel): grava o turno encerrado e os totais; os PDFs (aba arquivos, dono "turnos") sobem na sincronização. */
  /** Corrige o nº do TF do turno (a letra é refeita pelo servidor pela ordem do nº novo). */
  const corrigirNumeroTurno = (turnoId, numero) => chamar({ action: 'turnoNumero', turnoId, numero }, 20000);
  const turnoPapel = (turno, veiculos, pessoas) => chamar({ action: 'turnoPapelRegistrar', turno, veiculos, pessoas }, 30000);
  /* escalas de plantão (só a coordenação; precisa de internet) e as do próprio fiscal (guardadas no sync) */
  const escalaDados = (convenio) => chamar({ action: 'escalaDados', convenio: convenio ? 1 : 0 }, 30000);
  const escalaSalvar = escala => chamar({ action: 'escalaSalvar', escala }, 30000);
  const escalaExcluir = id => chamar({ action: 'escalaExcluir', id }, 30000);
  const escalaGerar = (bva, periodos) => chamar({ action: 'escalaGerar', bva, periodos }, 60000);
  /* relatório da equipe (escala publicada): lista, relatório (números da planilha) e gravação dos textos (responsável/coordenação) */
  const relEquipeLista = () => chamar({ action: 'relEquipeLista' }, 30000);
  const relEquipe = escalaId => chamar({ action: 'relEquipe', escalaId }, 45000);
  const relEquipeSalvar = (escalaId, dados) => chamar({ action: 'relEquipeSalvar', escalaId, dados }, 30000);
  /**
   * Aparelho de base com vários logins: as telas mostram só o que é do login atual e o dos turnos de que ele participa (quem abriu e
   * os colegas). O resto continua guardado no aparelho (escondido); o que outra pessoa deixou sem enviar fica retido até ela entrar.
   * Registro sem "usuario" ainda não foi à planilha: é deste aparelho e, se não está retido, do login atual.
   */
  async function visiveis(store, lista) {
    const eu = nome(); if (!eu) return lista;
    const letra = Object.keys(Envio.STORES).find(k => Envio.STORES[k] === store);
    const R = await Envio.retidosDeOutros(), ret = (letra && R[letra]) || new Set();
    const meuId = (usuario() || {}).id || '';
    const participa = t => !!t && ((meuId && t._login === meuId) || (t.usuario && mesmoNome(t.usuario, eu)) || listaJSON_(t.colegas).some(n => mesmoNome(n, eu)));
    let meusTurnos = null;
    if (store !== 'turnos' && lista.some(r => r && r.turnoId)) {
      meusTurnos = new Set((await Store.todos('turnos')).filter(t => participa(t) && !R.t.has(t.id)).map(t => t.id));
    }
    return lista.filter(r => r && !ret.has(r.id) && (!r.usuario || (meuId && r._login === meuId) || mesmoNome(r.usuario, eu) || (store === 'turnos' ? participa(r) : !!(meusTurnos && r.turnoId && meusTurnos.has(r.turnoId)))));
  }
  const listaJSON_ = s => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const minhasEscalas = async () => { try { return (await Store.meta('minhasEscalas')) || []; } catch (e) { return []; } };
  /** Turno em BVA fixa: onde há escala publicada cobrindo o dia, só quem está nela (coordenação e gerência, livres). true = pode. */
  async function podeTurnoNaBva(bva, dia) {
    let m = null; try { m = await Store.meta('escalasDaBva'); } catch (e) { m = null; }
    if (!m || Number(m.livre) === 1) return true;
    const l = Array.isArray(m.escalas) ? m.escalas : [];
    const k = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const es = l.filter(e => k(e.bva) === k(bva) && e.inicio <= dia && e.fim >= dia);
    return !es.length || es.some(e => Number(e.eu) === 1);
  }

  /* ---------- Índice de reincidência (consulta do TF sem internet) ----------
     Resumo de TODOS os TFs não cancelados (todas as barreiras) por hash do CPF/CNPJ, da placa e da placa + BVA: {h: {n, ap, re, au, li, ad, ult}}, sem dados
     pessoais em claro. Guardado na meta "tfIndice" {agora (hora do servidor), baixadoEm, itens}; atualizado (incremental) no máximo 1x a cada
     30 min, com internet e com o módulo TF ou o de veículos liberado. Inclui o alerta de cuidado por placa ({n, ult, cu, ob: observações}). Melhor esforço: falha não aparece para o fiscal. */
  const INDICE_INTERVALO_MS = 30 * 60 * 1000;
  let indiceTentado = 0;                                                     // falhou (ex.: servidor antigo): espera 5 min para tentar de novo
  async function atualizarIndice(forcar) {
    if (!(pode('tf') || pode('veiculos')) || !navigator.onLine || !ativado()) return false;
    const atual = await Store.meta('tfIndice');
    if (!forcar && atual && Date.now() - (Number(atual.baixadoEm) || 0) < INDICE_INTERVALO_MS) return false;
    if (!forcar && Date.now() - indiceTentado < 5 * 60 * 1000) return false;
    indiceTentado = Date.now();
    const incr = !!(atual && atual.itens && atual.agora && atual.v >= 3);           // v 2: chave placa + BVA; v 3: alerta de cuidado (índice antigo: baixa inteiro)
    const r = await chamar({ action: 'tfIndiceReincidencia', desde: incr ? atual.agora : 0 }, 30000);
    const itens = r.completo || !incr ? {} : { ...atual.itens };
    (r.itens || []).forEach(a => { if (!a || !a.h) return; if (Number(a.n) > 0) itens[a.h] = a.cu != null ? { n: a.n, ult: a.ult, cu: a.cu, ob: Array.isArray(a.ob) ? a.ob : [] } : { n: a.n, ap: a.ap, re: a.re, au: a.au, li: a.li, ad: a.ad, ult: a.ult }; else delete itens[a.h]; });
    await Store.setMeta('tfIndice', { v: 3, agora: Number(r.agora) || Date.now(), baixadoEm: Date.now(), itens });
    return true;
  }

  // campos do encerramento de um turno (iguais aos que a planilha protege contra reabertura)
  const CAMPOS_ENCERRAMENTO = ['encerrado', 'fim', 'latFim', 'lngFim', 'precFim', 'encerradoPor', 'encerradoEm'];
  const labAtt = v => { try { const o = typeof v === 'string' ? JSON.parse(v || 'null') : v; return o && Number(o.atualizadoEm) || 0; } catch (e) { return 0; } };
  const labMaisNovo = (a, b) => labAtt(a) > labAtt(b);
  async function aplicar(store, linhas) {
    const meuId = (usuario() || {}).id || '';                          // o servidor mandou para este login: é dele ver (Sync.visiveis)
    await Store.mesclar(store, linhas, (local, row) => {
      if (meuId) row = { ...row, _login: meuId };
      if (local && local.pendente && local.atualizadoEm > row.atualizadoEm) {               // edição local mais nova: fica a local…
        // …mas o turno encerrado na planilha (pela gerência, p.ex.) encerra aqui também; o resto da edição local continua pendente
        if (store === 'turnos' && Number(row.encerrado) === 1 && (Number(local.encerrado) !== 1 || row.encerradoPor)) {
          const m = { ...local }; CAMPOS_ENCERRAMENTO.forEach(c => { if (c in row) m[c] = row[c]; });
          return m;
        }
        // Termo de Colheita: resultado laboratorial mais novo vindo da planilha (lançado no painel) entra na edição local pendente
        if (store === 'colheitas' && row.laboratorio && labMaisNovo(row.laboratorio, local.laboratorio)) return { ...local, laboratorio: row.laboratorio };
        return null;
      }
      return { ...row, pendente: 0 };
    });
  }

  /** O turno em andamento neste aparelho veio encerrado da planilha (pela gerência no painel, ou por outro motivo):
   *  deixa de ser o turno atual e avisa a tela (gdv-turno-encerrado). Os veículos pendentes continuam subindo normalmente. */
  async function conferirTurnoAtual(linhas) {
    const id = await Store.meta('turnoAtual');
    if (!id || !(linhas || []).some(t => t && t.id === id && Number(t.encerrado) === 1)) return;
    const t = await Store.obter('turnos', id);
    if (!t || Number(t.encerrado) !== 1) return;
    await Store.setMeta('turnoAtual', '');
    window.dispatchEvent(new CustomEvent('gdv-turno-encerrado', { detail: { id, numeroTF: t.numeroTF || '', fim: t.fim || '', encerradoPor: t.encerradoPor || '' } }));
  }

  /**
   * Sincroniza (envia pendentes + sinal do aparelho, recebe mudanças). Chamada durante outra sincronização: não é descartada —
   * roda de novo assim que a atual terminar (ex.: o encerramento salvo no meio de uma sincronização automática sai logo em seguida).
   * Devolve uma promessa que termina com tudo (inclusive a repetição); o resultado fica em Sync.estado().
   */
  let corrida = null, repetir = false;
  const REVISAO_MS = 6 * 3600e3, REVISAO_JANELA_MS = 3 * 864e5;   // revisão das mudanças recentes (rodada)
  function sincronizar() {
    if (corrida) { repetir = true; return corrida; }
    corrida = (async () => {
      for (let i = 0; i < 3; i++) {
        repetir = false;
        await rodada();
        if (!repetir) break;
      }
    })().finally(() => { corrida = null; window.dispatchEvent(new Event('gdv-sync-fim')); });   // a tela atualiza o status do encerramento
    return corrida;
  }
  /** Frutos que a planilha guardou (já mesclados com os de outros aparelhos) viram os frutos da propriedade aqui; edição feita depois do envio fica. */
  async function adotarPropriedades(linhas) {
    if (!Array.isArray(linhas) || !linhas.length) return;
    await Store.mesclar('propriedades', linhas, (local, row) => {
      if (!local || (Number(local.atualizadoEm) || 0) > (Number(row.atualizadoEm) || 0)) return null;   // sem registro ou editado de novo depois do envio
      const o = { ...local, frutos: row.frutos || '' };
      if (o.frutos) delete o.frutosSugeridos;
      return o;
    });
  }
  /**
   * Recusados do PCE: Termo da mesma visita e programa que a planilha já tem (outro aparelho ou reenvio com outro id) é cancelado aqui, sem
   * apagar nada (o número continua usado); propriedade recusada continua pendente, marcada para a tela avisar.
   */
  async function tratarRecusadosPce(rec) {
    rec = rec || {};
    const dup = (rec.termosPce || []).map(String);
    if (dup.length) {
      await Store.mesclar('termosPce', dup.map(id => ({ id })), (a, row) => (a && !Number(a.cancelado) && a.visitaId
        ? { ...a, cancelado: 1, motivoCancel: 'Duplicado: a planilha já tem o Termo deste programa nesta visita', pendente: 1, atualizadoEm: Math.max(Date.now(), (Number(a.atualizadoEm) || 0) + 1) } : null));
      window.dispatchEvent(new CustomEvent('gdv-termo-duplicado', { detail: { ids: dup } }));
    }
    const props = (rec.propriedades || []).map(String);
    if (props.length) await Store.mesclar('propriedades', props.map(id => ({ id })), a => (a && a.pendente ? { ...a, recusadoEm: Date.now() } : null));
  }
  async function rodada() {
    const c = cfg();
    if (rodando || !c.url || !c.key || localStorage.getItem('gdv.revogado') === 'senha') {   // senha provisória pendente: nada sobe antes da troca
      if (rodandoArq) repetirAposArq = true;                                                // pedido chegou durante enviarArquivos(): roda assim que terminar
      return;
    }
    try { await Store.setMeta('standalone', instaladoAgora()); } catch (e) { /* sem banco */ }
    if (!navigator.onLine) { await atualizarContagem(); return; }
    rodando = true;
    emitir({ tipo: 'sync', msg: 'Sincronizando…' });
    try {
      let foraEscala = [];                                                   // turnos recusados pela escala nesta sincronização (o cartão do turno avisa)
      // revisão a cada 6 h: a primeira volta pede de novo as mudanças dos últimos 3 dias (o que o aparelho tenha perdido volta; o app regrava pelo id)
      const revisar = Date.now() - ((await Store.meta('revisadoEm')) || 0) >= REVISAO_MS;
      for (let volta = 0; volta < 20; volta++) {
        const l = await Envio.enviarLote(chamar, PERM, 'app', revisar && volta === 0 ? Date.now() - REVISAO_JANELA_MS : undefined), r = l.r;   // pendentes permitidos + sinal do aparelho → planilha; marca os enviados
        if (Array.isArray(r.turnosForaEscala)) foraEscala = foraEscala.concat(r.turnosForaEscala.map(String));
        const mudou = await guardarPermissoes(r.permissoes);
        await aplicar('turnos', r.turnos);
        await conferirTurnoAtual(r.turnos);
        await aplicar('veiculos', r.veiculos);
        await aplicar('tfs', r.tfs || []);
        await aplicar('levantamentos', r.levantamentos || []);
        await aplicar('colheitas', r.colheitas || []);
        await aplicar('cadastrosPce', r.cadastrosPce || []);
        await aplicar('termosPce', r.termosPce || []);
        await aplicar('termosEducacao', r.termosEducacao || []);
        await aplicar('checklists', r.checklists || []);
        await lembrarUltimosEducacao(r.ultimosEducacao);
        await adotarPropriedades(r.propriedadesGravadas);
        await tratarRecusadosPce(l.rec);
        if (r.catalogoPce && typeof r.catalogoPce === 'object') await Store.setMeta('catalogoPce', r.catalogoPce);
        await lembrarUltimosDocPce(r.ultimosDocPce);
        if (r.barreiras) await Store.setMeta('barreiras', r.barreiras);
        if (r.eu && nome() && r.eu !== nome()) { localStorage.setItem('gdv.nome', r.eu); espelharCred(); }   // nome da conta mudou no painel
        if (Array.isArray(r.minhasEscalas)) await Store.setMeta('minhasEscalas', r.minhasEscalas);   // escalas de plantão publicadas do fiscal
        if (r.escalasDaBva && Array.isArray(r.escalasDaBva.escalas)) await Store.setMeta('escalasDaBva', r.escalasDaBva);       // turno em BVA fixa só para quem está na escala
        if (Array.isArray(r.bvas)) { await Store.setMeta('bvas', r.bvas); CONFIG.aplicarBvas(r.bvas); }   // BVAs cadastradas no painel
        await lembrarUltimos(r.ultimos);
        await lembrarUltimosPce(r.ultimosPce);
        await Store.setMeta('lastSync', r.agora);
        await Envio.guardarErro(null);                                     // o último erro já foi junto no sinal deste envio
        if (mudou && !l.recusouAlgo) continue;                               // módulo liberado agora: manda o que estava guardado
        if (!l.resta) break;
      }
      await Store.setMeta('turnosForaEscala', foraEscala);
      if (revisar) await Store.setMeta('revisadoEm', Date.now());
      let erroArq = '';
      if (pode('pce') || pode('tf') || pode('checklist')) {
        try { await enviarPendentesArquivos(await arquivosPendentes(null, PERM)); }   // falha numa foto não derruba o sync principal
        catch (e) { erroArq = e.message || String(e); }
      }
      try { await atualizarIndice(); } catch (e) { /* índice de reincidência: melhor esforço (tenta de novo na próxima sincronização) */ }
      // dados do PCE em campo (municípios baixados): atualiza sozinho no máximo 1x a cada 6 h, sem segurar a sincronização
      if (typeof Campo !== 'undefined') Campo.atualizarSozinho().catch(() => {});
      await Store.setMeta('ultimaSync', Date.now());
      marcarRevogado(false);
      const resta = await pendentes(), semPerm = await bloqueadosComPendentes(resta);
      const aviso = avisoSemPermissao(semPerm);
      emitir({ tipo: 'ok', msg: erroArq ? 'Sincronizado (fotos/assinaturas: ' + erroArq + ')' : 'Sincronizado', pend: resta.total, erroArquivos: erroArq,
        semPermissao: semPerm, aviso });
      window.dispatchEvent(new Event('gdv-dados'));
    } catch (e) {
      const recusada = recusadaPeloServidor(e);
      if (!recusada && !e.trocarSenha) {
        await Envio.guardarErro(e);                                          // vai no próximo sinal; a tela mostra o motivo
        await Envio.avisarFalha(chamar, e, 'app');                           // erro do servidor: "ping" leve só com o sinal (uma vez)
      }
      const p = await pendentes();
      emitir({ tipo: 'erro', msg: Envio.motivoErro(e), pend: p.total });
      if (recusada && cfg().key === c.key && !localStorage.getItem('gdv.revogado')) {   // pede para entrar de novo (uma vez; a recusa do acesso antigo não vale para quem acabou de entrar)
        marcarRevogado(true); window.dispatchEvent(new Event('gdv-dados'));
      } else if (p.total) agendarEnvio();                                     // sem internet/servidor: o Android tenta de novo sozinho
    } finally {
      rodando = false;
      prepararSaida();
    }
  }
  const instaladoAgora = () => { try { return matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true; } catch (e) { return false; } };

  /* ---------- Saída do app com encerramento ainda não enviado ----------
     Fiscal encerra e fecha o app logo em seguida (comum no iPhone, que não envia em segundo plano): ao esconder/fechar a página, um
     sendBeacon leva o turno encerrado (e os veículos dele) à planilha sem esperar resposta. O corpo é montado antes (a saída não
     espera o banco); os registros continuam pendentes no aparelho e sobem de novo na próxima sincronização (a planilha não duplica). */
  let corpoSaida = null;
  async function prepararSaida() {
    try {
      corpoSaida = null;
      const c = cfg();
      if (!c.url || !c.key || localStorage.getItem('gdv.revogado') || !pode('veiculos')) return;
      const p = await pendentes(), ret = await Envio.retidosDeOutros(), meusT = p.t.filter(t => !ret.t.has(t.id));   // sem os retidos de outra pessoa
      const enc = meusT.filter(t => Number(t.encerrado) === 1);
      if (!enc.length) return;
      const ids = new Set(enc.map(t => t.id));
      const corpo = { action: 'sync', since: 9e15, key: c.key, turnos: meusT.slice(0, 50).map(limpo),
        veiculos: p.v.filter(v => ids.has(v.turnoId) && !ret.v.has(v.id)).slice(0, 300).map(limpo), aparelho: await Envio.sinal(p, 'app') };
      let txt = JSON.stringify(corpo);
      if (txt.length > 60000) { corpo.veiculos = []; txt = JSON.stringify(corpo); }
      if (txt.length <= 60000) corpoSaida = { url: c.url, txt };
    } catch (e) { corpoSaida = null; }
  }
  function enviarNaSaida() {
    if (!corpoSaida || !navigator.onLine || rodando || typeof navigator.sendBeacon !== 'function') return false;
    try { return navigator.sendBeacon(corpoSaida.url, new Blob([corpoSaida.txt], { type: 'text/plain;charset=utf-8' })); } catch (e) { return false; }
  }

  async function atualizarContagem() {
    const p = await pendentes(), semPerm = await bloqueadosComPendentes(p);
    prepararSaida();
    if (p.total) agendarEnvio();
    emitir({ tipo: navigator.onLine ? 'idle' : 'offline', pend: p.total, msg: '', semPermissao: semPerm, aviso: avisoSemPermissao(semPerm) });
  }

  const baixarArquivo = (id, limiteMs) => chamar({ action: 'arquivoBaixar', id }, limiteMs || 15000);
  async function testar() { return chamar({ action: 'ping' }); }
  /** Turnos encerrados neste aparelho que ainda não chegaram à planilha (mais recente primeiro). */
  async function encerramentosPendentes() {
    return (await Store.todos('turnos')).filter(t => t.pendente && Number(t.encerrado) === 1 && !Number(t.cancelado)).sort((a, b) => (b.atualizadoEm || 0) - (a.atualizadoEm || 0));
  }

  function iniciar() {
    // o service worker enviou pendentes em segundo plano: atualiza o selo e a tela
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', ev => {
      if (!ev.data || ev.data.tipo !== 'gdv-enviado' || rodando) return;
      importarRevogacao().then(atualizarContagem).then(() => window.dispatchEvent(new Event('gdv-dados'))).catch(() => {});
    });
    window.addEventListener('online', sincronizar);
    window.addEventListener('offline', atualizarContagem);
    // automático: a cada 20 s com turno aberto (o painel acompanha a barreira quase ao vivo); sem turno, a cada minuto
    let ultimaAuto = 0;
    setInterval(async () => {
      const comTurno = !!(await Store.meta('turnoAtual').catch(() => ''));
      if (comTurno || Date.now() - ultimaAuto >= 59000) { ultimaAuto = Date.now(); sincronizar(); }
    }, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); else enviarNaSaida(); });
    window.addEventListener('pagehide', enviarNaSaida);
    sincronizar();
  }

  return { prepararFundo, envioAutomatico, encerramentosPendentes, emAndamento: () => rodando || !!corrida, prepararSaida, agendarEnvio, iniciar, sincronizar, testar, atualizarContagem, ativado, nome, usuario, dadosServidor, dadosServidorOk, salvarDadosServidor, situacao, entrar, trocarSenha, conferirLinkSenha, senhaPorLink, sair, retidos, pendentesMeus: Envio.pendentesMeus, marcarRevogado, consultar, convidarColega, parearTurno, turnosAbertos, entrarNoTurno, sairDoTurno, removerColega, podeTurnoNaBva, visiveis, turnoPapel, mesmoNome, recuperarTurnos, tfsDoTurno, escalaDados, escalaSalvar, escalaExcluir, escalaGerar, relEquipeLista, relEquipe, relEquipeSalvar, minhasEscalas, corrigirNumeroTurno, atualizarIndice, proximoNumero, emitirTF, lembrarUltimos, tfAndamento,
    permissoes, pode, carregarPermissoes, bloqueadosComPendentes, avisoSemPermissao, MODULOS,
    pceProximoNumero, pceEmitir, pceConsultar, pceBuscarTexto, pceTermosBuscar, pceRegistroObter, pceBaixarMunicipio, lembrarUltimosPce, pceDocNumero, pceDocRegistrar, lembrarUltimosDocPce, lembrarUltimosEducacao, educacaoProximoNumero, educacaoRegistrar, enviarArquivos, baixarArquivo, arquivosPendentes, unidadePce, onEstado: f => listeners.push(f), estado: () => estado, cfg };
})();
