/* ---------- PCE: Termo de Colheita de Amostras (numeração), consulta e arquivos ---------- */

/** Unidade da numeração do Termo de Colheita: sem espaços sobrando e em MAIÚSCULAS (ex.: "MANAUS"). */
function unidadePce_(v) { return String(v || '').trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 64); }

/** "NNN/AAAA/UNIDADE" (3 dígitos). */
function numeroTxtPce_(numero, ano, unidade) { return String(numero).padStart(3, '0') + '/' + ano + '/' + unidade; }

/** Último nº usado por "UNIDADE|ano" (todas as unidades/anos já vistos): base para propor número sem internet. */
function ultimosPce_() {
  const regs = lerLeitura_('Colheitas'), o = {};
  regs.forEach(function (r) {
    if (!r.unidade || !r.ano) return;
    const k = r.unidade + '|' + r.ano;
    o[k] = Math.max(o[k] || 0, r.numero);
  });
  lerLeitura_('Numeracao').forEach(function (r) {
    if (String(r.id).indexOf(SEQUENCIAS.PCE.prefixo) !== 0 || !r.barreira || !r.ano) return;
    const k = r.barreira + '|' + r.ano;
    o[k] = Math.max(o[k] || 0, r.ultimo);
  });
  return o;
}

/** "Qual é o próximo número?" – consulta rápida antes de gerar o termo (não reserva nada). */
function pceProximoNumero_(req) {
  const unidade = unidadePce_(req.unidade), ano = Number(req.ano) || new Date().getFullYear();
  if (!unidade) throw new Error('Informe a unidade.');
  const u = ultimoSeq_('PCE', unidade, ano);
  return { ok: true, unidade: unidade, ano: ano, ultimo: u.ultimo, proximo: u.ultimo + 1,
           ultimoTermo: u.ref ? { numeroTxt: u.ref.numeroTxt, data: u.ref.data, hora: u.ref.hora, usuario: u.ref.usuario } : null };
}

/** Emissão do Termo de Colheita: grava só se o número ainda estiver livre (sob lock), como no TF. */
function pceEmitir_(req, usuario) {
  const c = req.colheita || {};
  if (Number(c.registroAntigo) === 1) exigirAntigo_(usuario);                  // termo digitado do papel: só com a permissão "Digitar do papel"
  c.unidade = unidadePce_(c.unidade);
  const unidade = c.unidade, ano = Number(c.ano) || 0, numero = Number(c.numero) || 0;
  if (!c.id || !unidade || !ano || numero < 1) throw new Error('Dados do Termo de Colheita incompletos.');
  if (!c.numeroTxt) c.numeroTxt = numeroTxtPce_(numero, ano, unidade);
  const lock = lockMedido_();
  lock.waitLock(30000);
  try {
    const todos = lerLeitura_('Colheitas');
    const ocupante = todos.filter(function (r) { return r.unidade === unidade && r.ano === ano && r.numero === numero && r.id !== c.id; })[0];
    if (ocupante) {
      const u = ultimoSeq_('PCE', unidade, ano, todos);
      return { ok: true, emitido: false, ocupadoPor: { numeroTxt: ocupante.numeroTxt, data: ocupante.data, hora: ocupante.hora, usuario: ocupante.usuario },
               ultimo: u.ultimo, proximo: u.ultimo + 1 };
    }
    const agora = Date.now(), antes = todos.filter(function (r) { return r.id === c.id; })[0];
    if (antes && !mesmoDono_(antes.usuario, usuario)) throw new Error(MSG_REGISTRO_ALHEIO_);   // mesmo id de termo de outro login (IDOR)
    c.emitidoEm = (antes && antes.emitidoEm) || agora;                            // reenvio do mesmo termo não muda a data de emissão
    gravar_('Colheitas', [c], agora, usuario);
    if (req.pessoa) gravar_('Pessoas', [req.pessoa], agora, usuario);
    if (req.propriedade) gravar_('Propriedades', [req.propriedade], agora, usuario);
    return { ok: true, emitido: true, numero: numero, numeroTxt: c.numeroTxt, emitidoEm: c.emitidoEm, srv_ts: agora };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- PCE: Cadastro de imóvel (por programa; hoje "moniliase") e Termo de Fiscalização do PCE ----------
 * Numeração como no Termo de Colheita: online o app pergunta o próximo (pceDocNumero) e grava com pceDocRegistrar (só se o número estiver
 * livre, sob lock); sem internet o número é provisório e sobe no sync (número repetido = conflito = 1, como no TF). Registro digitado do
 * papel (registroAntigo = 1, só com a permissão "Digitar do papel"): o número é o do papel (numeroOrigem "papel"); a planilha aceita
 * qualquer número livre e recusa número já usado; o próximo sugerido continua sendo "maior número usado + 1" (padrão do Termo de Colheita). */
const PROGRAMAS_PCE = ['moniliase', 'banana', 'citros', 'mandioca', 'soja', 'propriedade'];
const DOCS_PCE = {
  termo: { aba: 'TermosPCE', seq: 'TPCE', nome: 'Termo de Fiscalização' },
  cadastro: { aba: 'CadastrosPCE', seq: 'CPCE', nome: 'Cadastro de imóvel' }
};
function programaPce_(v) { const s = normPub_(v).replace(/ /g, ''); return PROGRAMAS_PCE.indexOf(s) >= 0 ? s : 'moniliase'; }
function tipoDocPce_(v) { if (v !== 'termo' && v !== 'cadastro') throw new Error('Tipo de documento do PCE inválido.'); return v; }
/** Termo "001.2026.AUTAZES"; Cadastro "001-2026-AUTAZES". */
function numeroTxtDocPce_(tipo, numero, ano, unidade) {
  const n = String(numero).padStart(3, '0');
  return tipo === 'termo' ? n + '.' + ano + '.' + unidade : n + '-' + ano + '-' + unidade;
}
function grupoDocPce_(tipo, unidade, programa) { return tipo === 'termo' ? unidade : String(programa || 'moniliase').toUpperCase() + '|' + unidade; }
/** Último nº usado por chave (base para o número provisório sem internet): "T|UNIDADE|ano" (termo) e "C|PROGRAMA|UNIDADE|ano" (cadastro). */
function ultimosDocPce_() {
  const o = {}, num = lerLeitura_('Numeracao');
  [['termo', 'T|'], ['cadastro', 'C|']].forEach(function (x) {
    const D = DOCS_PCE[x[0]], seq = SEQUENCIAS[D.seq];
    lerLeitura_(D.aba).forEach(function (r) {
      if (!r.unidade || !r.ano) return;
      const k = x[1] + grupoSeq_(D.seq, r) + '|' + r.ano;
      o[k] = Math.max(o[k] || 0, r.numero);
    });
    num.forEach(function (r) {
      if (String(r.id).indexOf(seq.prefixo) !== 0 || !r.barreira || !r.ano) return;
      const k = x[1] + r.barreira + '|' + r.ano;
      o[k] = Math.max(o[k] || 0, r.ultimo);
    });
  });
  return o;
}
/** "Qual é o próximo número?" do Termo de Fiscalização (unidade/ano) ou do Cadastro (programa/unidade/ano). Não reserva nada. */
function pceDocNumero_(req) {
  const tipo = tipoDocPce_(req.tipo), unidade = unidadePce_(req.unidade), ano = Number(req.ano) || new Date().getFullYear(), programa = programaPce_(req.programa);
  if (!unidade) throw new Error('Informe a unidade.');
  const u = ultimoSeq_(DOCS_PCE[tipo].seq, grupoDocPce_(tipo, unidade, programa), ano);
  return { ok: true, tipo: tipo, unidade: unidade, ano: ano, programa: programa, ultimo: u.ultimo, proximo: u.ultimo + 1,
           ultimoReg: u.ref ? { numeroTxt: u.ref.numeroTxt, data: u.ref.data, hora: u.ref.hora, usuario: u.ref.usuario } : null };
}
/** Prepara o registro recebido do app: unidade em maiúsculas, programa válido e nº em texto no formato do papel. */
function normalizarDocPce_(tipo, r) {
  r.unidade = unidadePce_(r.unidade);
  if (tipo === 'cadastro') r.programa = programaPce_(r.programa);
  else r.programa = r.programa ? programaPce_(r.programa) : '';
  if (Number(r.numero) > 0 && Number(r.ano) > 0) r.numeroTxt = numeroTxtDocPce_(tipo, Number(r.numero), Number(r.ano), r.unidade);
  return r;
}
/** Grava o Termo/Cadastro só se o número ainda estiver livre (sob lock). Também grava o produtor e a propriedade. */
function pceDocRegistrar_(req, usuario) {
  const tipo = tipoDocPce_(req.tipo), D = DOCS_PCE[tipo], r = normalizarDocPce_(tipo, req.registro || {});
  if (Number(r.registroAntigo) === 1) exigirAntigo_(usuario);                     // digitado do papel: só com a permissão "Digitar do papel"
  if (tipo === 'termo' && !normalizarTermoPceVisita_(r)) throw new Error('As culturas do Termo ficaram grandes demais.');   // visitaId/programaVisita/culturas (pce-visita.gs)
  const unidade = r.unidade, ano = Number(r.ano) || 0, numero = Number(r.numero) || 0, grupo = grupoDocPce_(tipo, unidade, r.programa);
  if (!r.id || !unidade || !ano || numero < 1) throw new Error('Dados do ' + D.nome + ' incompletos.');
  const lock = lockMedido_();
  lock.waitLock(30000);
  try {
    const todos = lerLeitura_(D.aba);
    const ocupante = todos.filter(function (x) { return grupoSeq_(D.seq, x) === grupo && x.ano === ano && x.numero === numero && x.id !== r.id && x.excluido !== 1; })[0];
    if (ocupante) {
      const u = ultimoSeq_(D.seq, grupo, ano, todos);
      return { ok: true, emitido: false, ocupadoPor: { numeroTxt: ocupante.numeroTxt, data: ocupante.data, hora: ocupante.hora, usuario: ocupante.usuario, nome: ocupante.nome },
               ultimo: u.ultimo, proximo: u.ultimo + 1 };
    }
    const chaveVisita = tipo === 'termo' && Number(r.excluido) !== 1 && Number(r.cancelado) !== 1 ? chaveTermoVisita_(r) : '';
    const doVisita = chaveVisita && todos.filter(function (x) { return x.id !== r.id && chaveTermoVisita_(x) === chaveVisita && Number(x.excluido) !== 1 && Number(x.cancelado) !== 1; })[0];
    if (doVisita) return { ok: true, emitido: false, termoDaVisita: { id: doVisita.id, numeroTxt: doVisita.numeroTxt, programaVisita: doVisita.programaVisita } };   // um Termo por programa da visita
    const agora = Date.now(), antes = todos.filter(function (x) { return x.id === r.id; })[0];
    if (antes && ABAS_COM_DONO_.indexOf(D.aba) >= 0 && !mesmoDono_(antes.usuario, usuario) && !podeGerenciarTermosPce_(usuario)) throw new Error(MSG_REGISTRO_ALHEIO_);   // IDOR (exceção: "Gerenciar termos realizados")
    r.emitidoEm = (antes && antes.emitidoEm) || agora;
    gravar_(D.aba, [r], agora, usuario);
    if (req.pessoa) gravar_('Pessoas', [req.pessoa], agora, usuario);
    if (req.propriedade) gravar_('Propriedades', [req.propriedade], agora, usuario);
    return { ok: true, emitido: true, numero: numero, numeroTxt: r.numeroTxt, emitidoEm: r.emitidoEm, srv_ts: agora };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- PCE: gerenciar termos realizados (ver e editar Termos e Cadastros de qualquer servidor) ----------
 * Ver: quem tem o módulo PCE busca (pceTermosBuscar) e abre (pceRegistroObter) os Termos de Fiscalização e os Cadastros de TODOS os servidores;
 * o sync continua mandando ao aparelho só os próprios (volume). Editar: quem tem a permissão "antigo" (rótulo "Gerenciar termos realizados")
 * altera Termo e Cadastro de outro servidor; o autor continua o mesmo (coluna usuario) e a edição vai para HistoricoDeAlteracoes com o antes e o
 * depois dos campos mudados (planilha.gs gravar_). Só o PCE: o TF de Barreira, o Termo de Colheita e os demais registros com dono não mudam. */
const TERMOS_PCE_PAGINA_ = 30;

/** Pode editar Termo/Cadastro do PCE de outro servidor: módulo PCE + permissão "antigo" ("Gerenciar termos realizados"). */
function podeGerenciarTermosPce_(usuario) {
  const perm = permissoesDe_(usuario);
  return !!(perm.pce && perm.antigo);
}

/** Resumo de um Termo/Cadastro para a lista (sem CPF, endereço, fotos nem assinaturas). minha = é do login que pergunta. */
function resumoRegistroPce_(tipo, r, usuario) {
  const o = { id: r.id, numeroTxt: r.numeroTxt, nome: r.nome, data: r.data, hora: r.hora, municipio: r.municipio, servidor: r.servidor, autor: r.usuario,
              minha: mesmoDono_(r.usuario, usuario) ? 1 : 0, registroAntigo: Number(r.registroAntigo) || 0 };
  if (tipo === 'termo') {
    const cs = lerJSONSeguro_(r.culturas, []);
    o.programaVisita = r.programaVisita; o.visitaId = r.visitaId ? 1 : 0; o.cancelado = Number(r.cancelado) || 0;
    o.culturas = (Array.isArray(cs) ? cs : []).map(function (c) { return c && c.cultura ? String(c.cultura) : ''; }).filter(Boolean).join(', ');
  } else {
    o.programa = r.programa; o.propriedade = r.propriedade; o.propriedadeId = r.propriedadeId;
  }
  return o;
}

/**
 * Lista Termos de Fiscalização (tipo "termo") ou Cadastros (tipo "cadastro") de todos os servidores, do mais novo ao mais antigo. Filtros: texto
 * (todas as palavras em nº, produtor, município, programa, cultura, propriedade ou servidor; ou parte do CPF/CNPJ), município e período (de/ate, AAAA-MM-DD).
 * Páginas de 30 (pular = quantos já vieram). Só leitura; fica em AcessosADados (lido_).
 */
function pceTermosBuscar_(req, usuario) {
  const tipo = tipoDocPce_(req.tipo || 'termo'), D = DOCS_PCE[tipo];
  const q = String(req.q || '').trim().slice(0, 80), pal = normPub_(q).split(' ').filter(Boolean), d = digitos_(q);
  const mun = normPub_(String(req.municipio || '').slice(0, 80));
  const de = /^\d{4}-\d{2}-\d{2}$/.test(String(req.de || '')) ? String(req.de) : '', ate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.ate || '')) ? String(req.ate) : '';
  const pular = Math.max(0, Math.floor(Number(req.pular) || 0));
  const itens = lerLeitura_(D.aba).filter(function (r) {
    if (!r.id || Number(r.excluido) === 1) return false;
    if (mun && normPub_(r.municipio) !== mun) return false;
    if (de && String(r.data) < de) return false;
    if (ate && String(r.data) > ate) return false;
    if (!pal.length) return true;
    const cs = tipo === 'termo' ? lerJSONSeguro_(r.culturas, []) : [];
    const texto = normPub_([r.numeroTxt, r.nome, r.municipio, r.programaVisita, r.programa, r.propriedade, r.servidor,
      (Array.isArray(cs) ? cs : []).map(function (c) { return c && c.cultura; }).join(' ')].join(' '));
    return pal.every(function (w) { return texto.indexOf(w) >= 0; }) || (d.length >= 3 && digitos_(r.doc).indexOf(d) >= 0);
  }).sort(function (a, b) { return String(b.data + ' ' + b.hora).localeCompare(String(a.data + ' ' + a.hora)) || (Number(b.criadoEm) || 0) - (Number(a.criadoEm) || 0); });
  return { ok: true, tipo: tipo, total: itens.length, pular: pular, itens: itens.slice(pular, pular + TERMOS_PCE_PAGINA_).map(function (r) { return resumoRegistroPce_(tipo, r, usuario); }),
           podeEditar: podeGerenciarTermosPce_(usuario) ? 1 : 0 };
}

/**
 * O Termo/Cadastro completo (como o aparelho guarda), com o produtor e a propriedade, para abrir, imprimir ou editar o de outro servidor.
 * `registro.usuario` é o autor. Fotos e assinaturas ficam no Drive: o aparelho recebe só as referências.
 */
function pceRegistroObter_(req, usuario) {
  const tipo = tipoDocPce_(req.tipo), D = DOCS_PCE[tipo], id = String(req.id || '').slice(0, 64);
  if (!id) throw new Error('Informe o registro.');
  const r = lerLeitura_(D.aba).filter(function (x) { return x.id === id && Number(x.excluido) !== 1; })[0];
  if (!r) throw new Error('Registro não encontrado.');
  const sem = function (o) { const c = {}; Object.keys(o).forEach(function (k) { if (k !== 'srv_ts' && k !== '_linha') c[k] = o[k]; }); return c; };
  const prop = r.propriedadeId ? lerLeitura_('Propriedades').filter(function (p) { return p.id === r.propriedadeId; })[0] : null;
  const pes = digitos_(r.doc) && docValido_(digitos_(r.doc)) ? lerLeitura_('Pessoas').filter(function (p) { return p.id === digitos_(r.doc); })[0] : null;
  const propriedade = prop ? sem(prop) : null;
  if (propriedade) { delete propriedade.usuario; propriedade.frutos = frutosParaApp_(prop.frutos); }
  const pessoa = pes ? sem(pes) : null;
  if (pessoa) delete pessoa.usuario;
  return { ok: true, tipo: tipo, registro: sem(r), propriedade: propriedade, pessoa: pessoa, podeEditar: podeGerenciarTermosPce_(usuario) ? 1 : 0 };
}

const AUDITORIA_PCE_CAMPOS_FORA_ = ['srv_ts', 'usuario', 'atualizadoEm'];   // mudam a cada gravação: não são "campo alterado"
/**
 * Edição de Termo/Cadastro do PCE feita por quem não é o autor: uma linha em HistoricoDeAlteracoes com quem alterou (usuarioId), quando (em),
 * o autor (na ação) e o antes/depois só dos campos que mudaram (cada valor até 600 caracteres). Devolve o item ou null se nada mudou.
 * `antes`/`depois`: linhas cruas da aba (mesma ordem de `cols`). O chamador grava (inserir_) dentro do lock.
 */
function auditoriaEdicaoPce_(nome, cols, antes, depois, autor, usuario, id, agora) {
  const a = {}, b = {};
  cols.forEach(function (c, i) {
    if (AUDITORIA_PCE_CAMPOS_FORA_.indexOf(c) >= 0) return;
    const x = String(antes[i] === null || antes[i] === undefined ? '' : antes[i]), y = String(depois[i] === null || depois[i] === undefined ? '' : depois[i]);
    if (x === y) return;
    a[c] = x.slice(0, 600); b[c] = y.slice(0, 600);
  });
  if (!Object.keys(a).length) return null;
  return { id: uuid_(), em: agora, usuarioId: (USUARIO_ATUAL_ && USUARIO_ATUAL_.id) || textoAutor_(usuario),
           acao: (nome === 'TermosPCE' ? 'editar Termo do PCE de outro servidor' : 'editar Cadastro do PCE de outro servidor') + ' (autor: ' + textoAutor_(autor) + ')',
           tabela: nome, registroId: id, antes: JSON.stringify(a), depois: JSON.stringify(b) };
}

/** Cadastro do produtor (pessoa + propriedades) e quantos levantamentos/termos já existem para o CPF/CNPJ. */
function pceConsultar_(req, usuario) {
  const doc = digitos_(String(req.doc || '').slice(0, 40));
  if (doc.length !== 11 && doc.length !== 14) throw new Error('Informe um CPF/CNPJ completo.');
  const pessoa = docValido_(doc) ? lerLeitura_('Pessoas').filter(function (p) { return p.id === doc && p.excluido !== 1; })[0] : null;   // documento padrão: sem cadastro
  const visitas = visitasPce_(), levsDe = indiceVisitasPorPropriedade_(visitas.filter(function (v) { return v.origem === 'levantamento'; }));
  const propriedades = lerLeitura_('Propriedades').filter(function (p) { return digitos_(p.doc) === doc && p.excluido !== 1; })
    .map(function (p) { return { id: p.id, codigo: p.codigo, nome: p.nome, doc: p.doc, municipio: p.municipio, situacaoFundiaria: p.situacaoFundiaria, lat: p.lat, lon: p.lon,
                                 cnpj: p.cnpj, empresa: p.empresa, endereco: p.endereco, uf: p.uf, viaAcesso: p.viaAcesso, comercial: p.comercial, tipoPropriedade: p.tipoPropriedade,
                                 frutos: frutosParaApp_(p.frutos), frutosSugeridos: frutosSugeridos_(p.frutos, levsDe(p)) }; });
  const levantamentos = visitas.filter(function (r) { return digitos_(r.doc) === doc; }).length;
  const colheitas = lerLeitura_('Colheitas').filter(function (r) { return digitos_(r.doc) === doc && r.excluido !== 1 && r.cancelado !== 1; }).length;
  const cadastros = lerLeitura_('CadastrosPCE').filter(function (r) { return digitos_(r.doc) === doc && r.excluido !== 1; })
    .map(function (r) { const o = {}; TABELAS.CadastrosPCE.forEach(function (c) { if (c !== 'srv_ts' && c !== 'usuario') o[c] = r[c]; }); o.pendente = 0; return o; });
  const achou = pessoa || propriedades.length || levantamentos || colheitas || cadastros.length;
  const c = aba_('Consultas');
  acrescentarLinhas_(c, [[Date.now(), usuario, doc.slice(0, 3) + '***' + doc.slice(-2), '', achou ? 'PCE: encontrado' : 'PCE: novo']]);
  return {
    ok: true,
    pessoa: pessoa ? { id: pessoa.id, tipo: pessoa.tipo, nome: pessoa.nome, rg: pessoa.rg, endereco: pessoa.endereco, municipio: pessoa.municipio,
                       uf: pessoa.uf, telefone: pessoa.telefone, email: pessoa.email } : null,
    propriedades: propriedades, levantamentos: levantamentos, colheitas: colheitas, cadastrosPce: cadastros
  };
}

const BUSCA_PCE_PADRAO = 25;                    // produtores devolvidos por página
const BUSCA_PCE_TETO = 50;                      // teto imposto pelo servidor
const SITUACOES_BUSCA_PCE_ = ['com_visita', 'sem_visita', 'sem_visita_ano', 'com_cadastro', 'sem_cadastro'];
const CULTURA_PROGRAMA_PCE_ = {
  laranja: 'citros', limao: 'citros', tangerina: 'citros', pomelo: 'citros', citros: 'citros',
  banana: 'banana', bananeira: 'banana',
  cacau: 'moniliase', cupuacu: 'moniliase', herrania: 'moniliase', cacaui: 'moniliase', cupui: 'moniliase', macambo: 'moniliase',
  mandioca: 'mandioca', soja: 'soja'
};

/** Programas inferidos dos frutos cadastrados na propriedade (para o filtro por programa achar quem ainda não tem ficha/termo). */
function programasDosFrutos_(frutosRaw) {
  const lista = lerJSONSeguro_(frutosRaw, []), out = {};
  if (!Array.isArray(lista)) return out;
  lista.forEach(function (f) {
    if (!f || Number(f.excluido) === 1) return;
    const mod = normPub_(f.modelo || '').replace(/ /g, '');
    if (mod && PROGRAMAS_PCE.indexOf(mod) >= 0) { out[mod] = 1; return; }
    const c = normPub_(f.cultura || '').replace(/ /g, '');
    if (CULTURA_PROGRAMA_PCE_[c]) out[CULTURA_PROGRAMA_PCE_[c]] = 1;
  });
  return out;
}

/**
 * Busca paginada de produtores na planilha com filtros (texto, município, programa, situação e servidor).
 * Exige ao menos 1 filtro ou texto >= 3 letras/números (impede varredura irrestrita). Devolve projeção mínima
 * (nome, documento e resumo das propriedades): o cadastro completo vem depois, pelo pceConsultar.
 * Paginação: pular + limite (padrão 25, teto 50). Auditoria em Consultas registrada apenas na 1ª página (pular === 0).
 */
function pceBuscarTexto_(req, usuario) {
  const q = String(req.q || '').trim().slice(0, 80), t = normPub_(q), d = digitos_(q), pal = t.split(' ').filter(Boolean);
  const mun = normPub_(String(req.municipio || '').slice(0, 80));
  const progBruto = normPub_(String(req.programa || '').slice(0, 40)).replace(/ /g, '');
  const prog = PROGRAMAS_PCE.indexOf(progBruto) >= 0 ? progBruto : '';
  const sitBruto = String(req.situacao || '').trim().toLowerCase().slice(0, 40);
  const sit = SITUACOES_BUSCA_PCE_.indexOf(sitBruto) >= 0 ? sitBruto : '';
  const serv = normPub_(String(req.servidor || '').slice(0, 80)), servPal = serv.split(' ').filter(Boolean);
  const temFiltro = !!(mun || prog || sit || servPal.length);
  const temTexto = t.length >= 3 || d.length >= 3;
  if (!temFiltro && !temTexto) throw new Error('Digite pelo menos 3 letras ou números, ou escolha um filtro para buscar.');
  const pular = Math.max(0, Math.floor(Number(req.pular) || 0));
  const limReq = Math.floor(Number(req.limite) || 0);
  const limite = limReq > 0 ? Math.min(BUSCA_PCE_TETO, limReq) : BUSCA_PCE_PADRAO;
  const casa = function (txt) { return !pal.length || pal.every(function (w) { return txt.indexOf(w) >= 0; }); };
  const nomes = {}, pessoasUsr = {}, pesExcl = {};
  lerLeitura_('Pessoas').forEach(function (p) {
    const k = digitos_(p.id);
    if (Number(p.excluido) === 1) { if (k) pesExcl[k] = 1; return; }
    if (k && docValido_(k)) { nomes[k] = String(p.nome || ''); if (p.usuario) pessoasUsr[k] = String(p.usuario); }
  });
  const precisaCruzamento = !!(prog || sit || servPal.length);
  const progsPorDoc = {}, visitaPorDoc = {}, cadPorDoc = {}, servPorDoc = {};
  const addProg = function (doc, v) {
    const k = normPub_(v || '').replace(/ /g, '');
    if (!doc || !k || PROGRAMAS_PCE.indexOf(k) < 0) return;
    (progsPorDoc[doc] = progsPorDoc[doc] || {})[k] = 1;
  };
  const addServ = function (doc, v) {
    const s = normPub_(v || '');
    if (!doc || !s) return;
    servPorDoc[doc] = servPorDoc[doc] ? (servPorDoc[doc] + ' ' + s) : s;
  };
  if (precisaCruzamento) {
    Object.keys(pessoasUsr).forEach(function (doc) { addServ(doc, pessoasUsr[doc]); });
    const anoAtual = String(new Date().getFullYear());
    lerLeitura_('CadastrosPCE').forEach(function (r) {
      if (!r.id || Number(r.excluido) === 1) return;
      const doc = digitos_(r.doc); if (!doc || !docValido_(doc)) return;
      cadPorDoc[doc] = 1;
      addProg(doc, r.programa || 'moniliase');
      addServ(doc, r.servidor); addServ(doc, r.usuario);
    });
    lerLeitura_('TermosPCE').forEach(function (r) {
      if (!r.id || Number(r.excluido) === 1 || Number(r.cancelado) === 1) return;
      const doc = digitos_(r.doc); if (!doc || !docValido_(doc)) return;
      const v = visitaPorDoc[doc] || (visitaPorDoc[doc] = { tem: false, ano: false });
      v.tem = true; if (String(r.data || '').slice(0, 4) === anoAtual) v.ano = true;
      addProg(doc, r.programa); addProg(doc, r.programaVisita);
      addServ(doc, r.servidor); addServ(doc, r.usuario);
    });
    lerLeitura_('Levantamentos').forEach(function (r) {
      if (!r.id || Number(r.excluido) === 1) return;
      const doc = digitos_(r.doc); if (!doc || !docValido_(doc)) return;
      const v = visitaPorDoc[doc] || (visitaPorDoc[doc] = { tem: false, ano: false });
      v.tem = true; if (String(r.data || '').slice(0, 4) === anoAtual) v.ano = true;
      addServ(doc, r.servidor); addServ(doc, r.usuario);
    });
  }
  const por = {}, ordem = [];
  const item = function (doc) { if (!por[doc]) { por[doc] = { doc: doc, nome: nomes[doc] || '', propriedades: [] }; ordem.push(doc); } return por[doc]; };
  lerLeitura_('Propriedades').forEach(function (p) {
    const doc = digitos_(p.doc);
    if (!p.id || !doc || !docValido_(doc) || Number(p.excluido) === 1 || pesExcl[doc]) return;
    if (precisaCruzamento) {
      addServ(doc, p.usuario);
      const pf = programasDosFrutos_(p.frutos);
      Object.keys(pf).forEach(function (k) { addProg(doc, k); });
    }
    if (mun && normPub_(p.municipio) !== mun) return;
    const bate = (!pal.length && d.length < 3)
      || casa(normPub_([p.nome, p.codigo, nomes[doc]].join(' ')))
      || (d.length >= 3 && (doc.indexOf(d) >= 0 || digitos_(p.codigo).indexOf(d) >= 0));
    if (bate) item(doc).propriedades.push({ id: p.id, nome: p.nome, codigo: p.codigo, municipio: p.municipio });
  });
  if (!mun) {                                                       // produtor sem propriedade cadastrada: só aparece na busca sem município
    Object.keys(nomes).forEach(function (doc) {
      if (por[doc]) return;
      const bate = (!pal.length && d.length < 3) || casa(normPub_(nomes[doc])) || (d.length >= 3 && doc.indexOf(d) >= 0);
      if (bate) item(doc);
    });
  }
  const todos = ordem.map(function (k) { return por[k]; }).filter(function (x) {
    const doc = x.doc;
    if (prog && !(progsPorDoc[doc] && progsPorDoc[doc][prog])) return false;
    if (sit) {
      const v = visitaPorDoc[doc] || {};
      if (sit === 'com_visita' && !v.tem) return false;
      if (sit === 'sem_visita' && v.tem) return false;
      if (sit === 'sem_visita_ano' && v.ano) return false;
      if (sit === 'com_cadastro' && !cadPorDoc[doc]) return false;
      if (sit === 'sem_cadastro' && cadPorDoc[doc]) return false;
    }
    if (servPal.length) {
      const txt = servPorDoc[doc] || '';
      if (!servPal.every(function (w) { return txt.indexOf(w) >= 0; })) return false;
    }
    return true;
  }).sort(function (a, b) {
    return normPub_(a.nome || (a.propriedades[0] || {}).nome).localeCompare(normPub_(b.nome || (b.propriedades[0] || {}).nome))
      || String(a.doc).localeCompare(String(b.doc));
  });
  const pagina = todos.slice(pular, pular + limite);
  const temMais = (pular + pagina.length) < todos.length;
  if (pular === 0) {
    const filtrosTxt = [];
    if (mun) filtrosTxt.push('mun=' + mun);
    if (prog) filtrosTxt.push('prog=' + prog);
    if (sit) filtrosTxt.push('sit=' + sit);
    if (serv) filtrosTxt.push('serv=' + serv);
    const resumoQ = d.length >= 3 && !pal.length ? '(número)' : t;
    const desc = [resumoQ, filtrosTxt.length ? '[' + filtrosTxt.join(', ') + ']' : ''].filter(Boolean).join(' ');
    const c = aba_('Consultas');
    acrescentarLinhas_(c, [[Date.now(), usuario, '', '', ('PCE busca: ' + desc + ' (' + todos.length + ')').slice(0, 480)]]);
  }
  return { ok: true, resultados: pagina, total: todos.length, pular: pular, limite: limite, temMais: temMais };
}

/* ---------- PCE em campo: dados do(s) município(s) para consultar sem internet ---------- */
const CAMPO_MAX_PROPS = 5000;                   // propriedades por chamada (resposta de ~1,5 MB)
// campos que não vão para o aparelho: técnicos da planilha e nomes que o app usa para controle local
const CAMPO_FORA = ['srv_ts', 'usuario', 'pendente', 'campoMun', 'baixadoEm', 'excluido', 'cadastrosPce', 'ultimoTermoPce'];

/**
 * Todas as colunas da aba (as do sistema e as acrescentadas à mão, pelo cabeçalho), sem as técnicas: colunas novas da ficha ou do
 * cadastro de propriedade chegam ao aparelho sem mudar o código. Leitura pura (não cria aba nem coluna).
 */
function lerTodasColunas_(nome) {
  const sh = planilha_().getSheetByName(nome), base = TABELAS[nome];
  if (!sh || sh.getLastRow() < 2) return [];
  const nc = Math.max(base.length, Number(sh.getLastColumn ? sh.getLastColumn() : 0) || 0);
  const cab = sh.getRange(1, 1, 1, nc).getValues()[0].map(function (c) { return String(c === null || c === undefined ? '' : c).trim(); });
  return sh.getRange(2, 1, sh.getLastRow() - 1, nc).getValues().map(function (l) {
    const o = {};
    cab.forEach(function (c, i) {
      if (!c || CAMPO_FORA.indexOf(c) >= 0 || Object.prototype.hasOwnProperty.call(o, c)) return;
      let v = l[i];
      if (v instanceof Date) v = Utilities.formatDate(v, 'America/Manaus', 'yyyy-MM-dd');
      o[c] = CAMPOS_NUMERICOS.indexOf(c) >= 0 ? (Number(v) || 0) : String(v === null || v === undefined ? '' : v);
    });
    return o;
  });
}

/**
 * "Baixar dados para o campo": propriedades do(s) município(s) (comparação sem acento/maiúsculas), os produtores donos delas (por doc)
 * e, por propriedade, os frutos e a sugestão de frutos dos levantamentos antigos. Só módulo PCE.
 * Cada download fica registrado na aba Consultas (quem, quando, municípios e quantas propriedades).
 */
function pceBaixarMunicipio_(req, usuario) {
  const pedidos = Array.isArray(req.municipios) ? req.municipios : [];
  if (!pedidos.length) throw new Error('Escolha pelo menos um município.');
  if (pedidos.length > 62) throw new Error('Município(s) inválido(s).');
  const alvo = {};                                                  // nome normalizado → nome como pedido
  pedidos.forEach(function (m) { const s = String(m || '').trim().slice(0, 80), k = normPub_(s); if (k) alvo[k] = s; });
  if (!Object.keys(alvo).length) throw new Error('Escolha pelo menos um município.');
  const propsExcl = {}; lerLeitura_('Propriedades').forEach(function (p) { if (p.excluido === 1) propsExcl[p.id] = 1; });
  const pesExcl = {}; lerLeitura_('Pessoas').forEach(function (p) { if (p.excluido === 1) pesExcl[digitos_(p.id)] = 1; });
  const props = lerTodasColunas_('Propriedades').filter(function (p) { return p.id && !propsExcl[p.id] && !pesExcl[digitos_(p.doc)] && alvo[normPub_(p.municipio)]; });
  if (props.length > CAMPO_MAX_PROPS) {
    throw new Error('São ' + props.length + ' propriedades nesse(s) município(s); o limite é ' + CAMPO_MAX_PROPS.toLocaleString('pt-BR') +
      ' por vez. Baixe menos municípios de cada vez.');
  }
  const visitas = visitasPce_(), levsDe = indiceVisitasPorPropriedade_(visitas.filter(function (v) { return v.origem === 'levantamento'; }));
  const docs = {}, porMun = {};
  props.forEach(function (p) {
    p.frutosSugeridos = frutosSugeridos_(p.frutos, levsDe(p));      // só leitura no app até salvar; só para propriedade sem frutos
    p.frutos = frutosParaApp_(p.frutos);
    const k = normPub_(p.municipio);
    p.campoMun = alvo[k];
    const d = digitos_(p.doc);
    if (d) (docs[d] = docs[d] || {})[alvo[k]] = 1;
    porMun[alvo[k]] = porMun[alvo[k]] || { props: 0, docs: {} };
    porMun[alvo[k]].props++; if (d) porMun[alvo[k]].docs[d] = 1;
  });
  const pessoas = lerTodasColunas_('Pessoas').filter(function (x) { return x.id && docValido_(x.id) && !pesExcl[digitos_(x.id)] && docs[digitos_(x.id)]; })
    .map(function (x) { x.campoMun = Object.keys(docs[digitos_(x.id)]); return x; });
  // Cadastros de imóvel do PCE dessas propriedades (para as fichas) e o último Termo de Fiscalização de cada uma
  const porProp = {}; props.forEach(function (p) { porProp[p.id] = p; });
  const excluidos = {}; lerLeitura_('CadastrosPCE').forEach(function (c) { if (c.excluido === 1) excluidos[c.id] = 1; });
  const cadastrosPce = lerTodasColunas_('CadastrosPCE').filter(function (c) { return c.id && !excluidos[c.id] && porProp[c.propriedadeId]; })
    .map(function (c) { c.campoMun = porProp[c.propriedadeId].campoMun; return c; });
  cadastrosPce.forEach(function (c) { const p = porProp[c.propriedadeId]; (p.cadastrosPce = p.cadastrosPce || []).push({ id: c.id, programa: c.programa, numeroTxt: c.numeroTxt, data: c.data }); });
  lerLeitura_('TermosPCE').forEach(function (t) {
    const p = porProp[t.propriedadeId];
    if (!p || t.excluido === 1 || t.cancelado === 1) return;
    if (!p.ultimoTermoPce || String(t.data + ' ' + t.hora) > String(p.ultimoTermoPce.data + ' ' + p.ultimoTermoPce.hora)) {
      p.ultimoTermoPce = { id: t.id, numeroTxt: t.numeroTxt, data: t.data, hora: t.hora, plantasInspecionadas: t.plantasInspecionadas, amostra: t.amostra, sintomas: t.sintomas };
    }
  });
  const municipios = Object.keys(alvo).map(function (k) {
    const m = porMun[alvo[k]] || { props: 0, docs: {} };
    return { municipio: alvo[k], nProps: m.props, nPessoas: Object.keys(m.docs).length };
  });
  const c = aba_('Consultas');
  acrescentarLinhas_(c, [[Date.now(), usuario, '', '',
    ('PCE campo: ' + municipios.map(function (m) { return m.municipio + ' (' + m.nProps + ')'; }).join(', ')).slice(0, 480)]]);
  return { ok: true, agora: Date.now(), municipios: municipios, propriedades: props, pessoas: pessoas, cadastrosPce: cadastrosPce };
}

const ARQ_MIMES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };
const ARQ_MAX_BYTES = 4 * 1024 * 1024;                 // fotos e assinaturas (o app já reduz as fotos)
const ARQ_MAX_BYTES_PDF = 10 * 1024 * 1024;            // PDF escaneado (registro digitado do papel): ≈ 13,4 MB em base64, bem abaixo do limite do POST
const ARQ_RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Subpasta com esse nome dentro de "pai" (cria se não existir). */
function subpasta_(pai, nome) {
  const it = pai.getFoldersByName(nome);
  return it.hasNext() ? it.next() : pai.createFolder(nome);
}

/** Pasta "GDV - Arquivos" (id guardado em PASTA_ARQUIVOS nas propriedades do script; recriada se sumir). */
function pastaArquivos_() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('PASTA_ARQUIVOS');
  if (id) {
    try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* pasta apagada ou sem acesso: cria outra */ }
  }
  const nova = DriveApp.createFolder('GDV - Arquivos');
  props.setProperty('PASTA_ARQUIVOS', nova.getId());
  return nova;
}

/**
 * Recebe UMA foto/assinatura/PDF (base64 sem o prefixo "data:") e grava no Drive, em GDV - Arquivos/PCE/<ano>/<dono> (levantamentos,
 * colheitas) ou GDV - Arquivos/TF/<ano> (dono "tfs": fotos e assinaturas do TF de Barreira; sem PDF).
 * tipo "documento" = PDF escaneado (application/pdf, até 10 MB, conteúdo começando por "%PDF-"); foto/assinatura = JPEG/PNG até 4 MB.
 * Idempotente pelo id: reenvio do mesmo arquivo devolve o registro já gravado. Os arquivos NÃO são compartilhados.
 */
function arquivoEnviar_(req, usuario) {
  const a = req.arquivo || {};
  const id = String(a.id || ''), dono = String(a.dono || ''), donoId = String(a.donoId || ''), tipo = String(a.tipo || '');
  const papel = String(a.papel || ''), mime = String(a.mime || '');
  // foto do levantamento: cultura a que a foto pertence (texto livre, só informativo: aba Arquivos e nome no Drive)
  const rotulo = tipo === 'foto' ? String(a.rotulo || '').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  if (!ARQ_RE_UUID.test(id)) throw new Error('Identificador de arquivo inválido.');
  if (['levantamentos', 'colheitas', 'tfs', 'turnos', 'cadastrosPce', 'termosPce', 'checklists'].indexOf(dono) < 0) throw new Error('Arquivo sem registro de origem válido.');
  if (!donoId || donoId.length > 64) throw new Error('Arquivo sem registro de origem válido.');
  if (tipo !== 'foto' && tipo !== 'assinatura' && tipo !== 'documento') throw new Error('Tipo de arquivo inválido.');
  if (['', 'servidor', 'produtor', 'testemunha1', 'testemunha2', 'fiscalizado', 'responsavel', 'condutor'].indexOf(papel) < 0) throw new Error('Papel da assinatura inválido.');
  if (!ARQ_MIMES[mime]) throw new Error('Formato não aceito (somente JPEG, PNG ou PDF).');
  const pdf = mime === 'application/pdf';
  if (pdf !== (tipo === 'documento')) throw new Error(pdf ? 'PDF só pode ser enviado como documento.' : 'Documento só pode ser PDF.');
  if (pdf && papel) throw new Error('Papel inválido para documento.');
  if (tipo === 'documento') exigirAntigo_(usuario);                                // PDF escaneado: só para registro antigo (Digitar do papel)
  const max = pdf ? ARQ_MAX_BYTES_PDF : ARQ_MAX_BYTES, maxTxt = pdf ? '10 MB' : '4 MB';

  const existente = function () { return lerLeitura_('Arquivos').filter(function (r) { return r.id === id; })[0]; };
  const resposta = function (r) { return { ok: true, id: r.id, url: r.url, driveId: r.driveId, existente: true }; };
  const ja = existente();
  if (ja) return resposta(ja);

  const b64 = String(req.base64 || '').replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  if (!b64 || b64.length > Math.ceil(max / 3) * 4 + 4) throw new Error('Arquivo vazio ou maior que ' + maxTxt + '.');
  let bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (e) { throw new Error('Arquivo corrompido (base64 inválido).'); }
  if (!bytes.length || bytes.length > max) throw new Error('Arquivo vazio ou maior que ' + maxTxt + '.');
  const b = function (i) { return bytes[i] & 0xff; };
  const jpeg = b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff;
  const png = b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47;
  const ehPdf = bytes.length >= 5 && b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46 && b(4) === 0x2d;   // "%PDF-"
  if ((mime === 'image/jpeg' && !jpeg) || (mime === 'image/png' && !png) || (pdf && !ehPdf)) throw new Error('O conteúdo do arquivo não corresponde ao formato informado.');

  const ano = String(new Date().getFullYear());
  const lock = lockMedido_();
  let pasta, n;
  lock.waitLock(30000);
  try {                                                                     // pastas e numeração do nome sob lock (sem duplicar pastas)
    pasta = dono === 'tfs' ? subpasta_(subpasta_(pastaArquivos_(), 'TF'), ano)          // TF: GDV - Arquivos/TF/<ano>
      : dono === 'turnos' ? subpasta_(subpasta_(pastaArquivos_(), 'Turnos'), ano)        // Termo do turno do papel: GDV - Arquivos/Turnos/<ano>
      : dono === 'checklists' ? subpasta_(subpasta_(pastaArquivos_(), 'Checklists'), ano) // Check-list de veículo: GDV - Arquivos/Checklists/<ano>
      : subpasta_(subpasta_(subpasta_(pastaArquivos_(), 'PCE'), ano), dono);
    n = lerLeitura_('Arquivos').filter(function (r) { return r.dono === dono && r.donoId === donoId && r.tipo === tipo; }).length + 1;
  } finally { lock.releaseLock(); }

  const seguro = function (v) { return String(v).replace(/[^A-Za-z0-9_-]/g, '-'); };
  const rotSeguro = rotulo.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  const nome = seguro(donoId) + '_' + tipo + '_' + (papel || n) + (rotSeguro ? '_' + rotSeguro : '') + '_' + id + '.' + ARQ_MIMES[mime];
  const arq = pasta.createFile(Utilities.newBlob(bytes, mime, nome));      // privado: herda o acesso da pasta (somente o dono da planilha)

  let gravado = false;
  try {
    lock.waitLock(30000);
    try {
      const outro = existente();                                            // envio duplicado simultâneo: fica o primeiro
      if (outro) return resposta(outro);
      const sh = aba_('Arquivos'), cols = TABELAS.Arquivos;
      const reg = { id: id, dono: dono, donoId: donoId, tipo: tipo, papel: papel, nome: nome, mime: mime, tamanho: bytes.length,
                    driveId: arq.getId(), url: arq.getUrl(), usuario: usuario, criadoEm: Date.now(), rotulo: rotulo };
      inserir_('Arquivos', [reg]);
      gravado = true;
      return { ok: true, id: id, url: reg.url, driveId: reg.driveId, existente: false };
    } finally { lock.releaseLock(); }
  } finally {
    // sem linha em Arquivos (duplicado, trava ocupada, erro ao gravar): o arquivo vai para a lixeira, sem deixar cópia órfã no Drive
    if (!gravado) { try { arq.setTrashed(true); } catch (e) { /* segue com o erro original */ } }
  }
}

/**
 * Baixa UMA foto ou assinatura do Drive pelo id (UUID v4 registrado na aba Arquivos) em base64 (sem o prefixo "data:").
 * Usado pelo app quando a cópia local no aparelho não existe mais (limpeza do navegador, outro aparelho) e há internet,
 * guardando de volta no IndexedDB para futuras reimpressões offline. Só entrega imagens (JPEG/PNG) com permissão do módulo.
 */
function arquivoBaixar_(req, usuario) {
  const id = String(req.id || '');
  if (!ARQ_RE_UUID.test(id)) throw new Error('Identificador de arquivo inválido.');
  const reg = lerLeitura_('Arquivos').filter(function (r) { return r.id === id; })[0];
  if (!reg || !reg.driveId) throw new Error('Arquivo não encontrado.');
  const modulo = reg.dono === 'tfs' ? 'tf' : reg.dono === 'turnos' ? 'veiculos' : reg.dono === 'checklists' ? 'checklist' : 'pce';
  exigirModulo_(usuario, modulo);
  if ((reg.tipo !== 'foto' && reg.tipo !== 'assinatura') || (reg.mime !== 'image/jpeg' && reg.mime !== 'image/png')) {
    throw new Error('Somente fotos e assinaturas podem ser baixadas por esta ação.');
  }
  const arq = DriveApp.getFileById(reg.driveId);
  if (arq.isTrashed && arq.isTrashed()) throw new Error('Arquivo removido do Drive.');
  const bytes = arq.getBlob().getBytes();
  return {
    ok: true, id: reg.id, dono: reg.dono, donoId: reg.donoId, tipo: reg.tipo, papel: reg.papel || '',
    mime: reg.mime, tamanho: bytes.length, driveId: reg.driveId, url: reg.url || '', rotulo: reg.rotulo || '',
    base64: Utilities.base64Encode(bytes)
  };
}

/* ---------- PCE: levantamento por praga/doença ----------
 * Coluna "pragas" (JSON [{praga, culturas:[{cultura, area, espLinha, espPlanta, espUnidade (m | cm; vazio = registro anterior), resultado, coleta, tipoMaterial, codigoAmostra, destinoAmostra, fotos}]}]),
 * resultado = detectada | nao_detectada | suspeita. Registro anterior (sem "pragas"): cada cultura da coluna "culturas" vira um item da praga
 * dela (resultado "detectada") ou da praga '' = "Sem praga informada" (resultado "nao_detectada"). Detectada e suspeita contam como detecção. */
const RESULTADOS_PCE = ['detectada', 'nao_detectada', 'suspeita'];
/* Formulário de cítricos no levantamento (coluna "citros"): códigos das opções iguais aos de CONFIG.PCE.citros (web/js/config.js). */
const CITROS_ = {
  naoComercial: ['sitio', 'residencia', 'vegetacao', 'publica', 'outros'],
  atividades: ['viveiro_mudas', 'viveiro_semorigem', 'viveiro_portaenxerto', 'viveiro_clonal', 'frutos', 'outros'],
  situacoes: ['proprietario', 'arrendatario', 'cooperativa', 'outras'],
  formasEntrega: ['saco', 'caixa', 'granel'], compradores: ['atravessador', 'supermercado', 'feira', 'cooperativa', 'outros'],
  materiais: ['muda', 'borbulha', 'cavalinho', 'semente'], delimitacao: ['pintapreta'], deteccao: ['cancro', 'hlb', 'acaro'],
  maxCulturas: 20, maxTexto: 200
};
/**
 * Dados de citros recebidos do app → texto JSON gravado (ou '' se nada preenchido / inválido). Só as chaves conhecidas; opções fora da
 * lista viram ''; textos com até 200 caracteres (sem quebra de linha nem "=+-@" no início); números ≥ 0 (negativo ou inválido = vazio;
 * idade e plantas inteiros); no máximo 20 linhas na cultura do citros (as demais são descartadas). cnpj/endereco/uf (app da versão anterior,
 * hoje colunas do levantamento) só se vierem preenchidos: CNPJ só com 14 dígitos; UF com 2 letras. deteccao.tem: sim = presença, nao = ausência.
 */
function citrosTexto_(v) {
  const o = v && typeof v === 'object' ? v : lerJSONSeguro_(v, null);
  if (!o || typeof o !== 'object' || Array.isArray(o)) return '';
  const X = CITROS_, t = function (x) { return textoCurto_(x, X.maxTexto); };
  const um = function (x, l) { return l.indexOf(x) >= 0 ? x : ''; }, sn = function (x) { return um(x, ['sim', 'nao']); };
  const varios = function (x, l) { return (Array.isArray(x) ? x : []).filter(function (y, i, a) { return l.indexOf(y) >= 0 && a.indexOf(y) === i; }); };
  const num = function (x, inteiro) {
    if (x === '' || x === null || x === undefined) return '';
    const n = Number(String(x).replace(',', '.'));
    if (!isFinite(n) || n < 0) return '';
    return inteiro ? Math.round(n) : Math.round(n * 1000) / 1000;
  };
  const sub = function (x) { return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; };
  const culturas = (Array.isArray(o.culturas) ? o.culturas : []).filter(function (c) { return c && typeof c === 'object'; }).map(function (c) {
    return { atividade: um(c.atividade, X.atividades), cultivar: t(c.cultivar), area: num(c.area), idade: num(c.idade, true), plantas: num(c.plantas, true), producao: num(c.producao) };
  }).filter(function (c) { return Object.keys(c).some(function (k) { return c[k] !== ''; }); }).slice(0, X.maxCulturas);
  const delimitacao = {}, deteccao = {}, dl = sub(o.delimitacao), dt = sub(o.deteccao);
  X.delimitacao.forEach(function (k) { const d = sub(dl[k]); delimitacao[k] = { tem: sn(d.tem), tempo: t(d.tempo), controle: sn(d.controle), qual: t(d.qual) }; });
  X.deteccao.forEach(function (k) { const d = sub(dt[k]); deteccao[k] = { tem: sn(d.tem), tempo: t(d.tempo) }; });
  const cnpj = digitos_(o.cnpj), rt = sub(o.rt);
  const r = { v: 1, comercial: sn(o.comercial), naoComercial: um(o.naoComercial, X.naoComercial), naoComercialOutros: t(o.naoComercialOutros),
              cnpj: cnpj.length === 14 ? cnpj : '', endereco: t(o.endereco), uf: String(o.uf || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2),
              atividades: varios(o.atividades, X.atividades), atividadeOutros: t(o.atividadeOutros), situacao: um(o.situacao, X.situacoes), situacaoOutras: t(o.situacaoOutras),
              culturas: culturas, entrega: sn(o.entrega), formasEntrega: varios(o.formasEntrega, X.formasEntrega), compradores: varios(o.compradores, X.compradores),
              compradorOutros: t(o.compradorOutros), beneficia: sn(o.beneficia), beneficiaTipo: t(o.beneficiaTipo), materiais: varios(o.materiais, X.materiais),
              origemMaterial: t(o.origemMaterial), delimitacao: delimitacao, deteccao: deteccao, rt: { nome: t(rt.nome), conselho: t(rt.conselho) } };
  const temAlgo = function (x) {
    if (Array.isArray(x)) return x.some(temAlgo);
    if (x && typeof x === 'object') return Object.keys(x).some(function (k) { return k !== 'v' && temAlgo(x[k]); });
    return String(x === null || x === undefined ? '' : x) !== '';
  };
  ['cnpj', 'endereco', 'uf'].forEach(function (k) { if (r[k] === '') delete r[k]; });   // da versão anterior do app (hoje são colunas do levantamento)
  return temAlgo(r) ? JSON.stringify(r) : '';
}
/**
 * Identificação do produtor/propriedade no levantamento (colunas cnpj, empresa, endereco, uf): CNPJ só com 14 dígitos (senão vazio), UF com 2 letras,
 * empresa até 120 e endereço até 200 caracteres; comercial só 'sim', 'nao' ou ''. Campo não enviado (app antigo) continua não enviado.
 */
function identLev_(r) {
  if (!r || typeof r !== 'object') return;
  if ('cnpj' in r) { const d = digitos_(r.cnpj); r.cnpj = d.length === 14 ? d : ''; }
  if ('uf' in r) r.uf = String(r.uf || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  if ('empresa' in r) r.empresa = textoCurto_(r.empresa, 120);
  if ('endereco' in r) r.endereco = textoCurto_(r.endereco, 200);
  if ('comercial' in r) r.comercial = r.comercial === 'sim' || r.comercial === 'nao' ? r.comercial : '';
}
function culturaPce_(c, resultado) {
  return { cultura: String(c.cultura).trim(), area: numOuNulo_(c.area), espLinha: String(c.espLinha || ''), espPlanta: String(c.espPlanta || ''),
           espUnidade: ['m', 'cm'].indexOf(c.espUnidade) >= 0 ? c.espUnidade : '',
           resultado: resultado, coleta: c.coleta === 'Sim' ? 'Sim' : 'Não', tipoMaterial: String(c.tipoMaterial || ''),
           codigoAmostra: String(c.codigoAmostra || ''), destinoAmostra: String(c.destinoAmostra || ''),
           nFotos: Array.isArray(c.fotos) ? c.fotos.filter(Boolean).length : 0 };
}
const temCultura_ = function (c) { return c && typeof c === 'object' && String(c.cultura || '').trim(); };
/** Pragas avaliadas no levantamento (registro inteiro), no formato novo; registros anteriores são convertidos. */
function pragasLev_(r) {
  const p = lerJSONSeguro_(r.pragas, null);
  if (Array.isArray(p) && p.some(function (g) { return g && typeof g === 'object' && Array.isArray(g.culturas) && g.culturas.some(temCultura_); })) {
    return p.filter(function (g) { return g && typeof g === 'object' && Array.isArray(g.culturas); }).map(function (g) {
      return { praga: String(g.praga || '').trim(), culturas: g.culturas.filter(temCultura_).map(function (c) {
        return culturaPce_(c, RESULTADOS_PCE.indexOf(c.resultado) >= 0 ? c.resultado : 'nao_detectada'); }) };
    }).filter(function (g) { return g.culturas.length; });
  }
  const a = lerJSONSeguro_(r.culturas, []), grupos = {}, ordem = [];
  (Array.isArray(a) ? a : []).filter(temCultura_).forEach(function (c) {
    const praga = String(c.praga || c.pragaAvaliada || '').trim();
    const res = RESULTADOS_PCE.indexOf(c.resultado) >= 0 ? c.resultado : (String(c.praga || '').trim() ? 'detectada' : 'nao_detectada');
    if (!grupos[praga]) { grupos[praga] = { praga: praga, culturas: [] }; ordem.push(praga); }
    grupos[praga].culturas.push(culturaPce_(c, res));
  });
  return ordem.map(function (k) { return grupos[k]; });
}
/** Culturas do levantamento, uma por cultura × praga: praga = nome só se detectada/suspeita ('' = não detectada); avaliada = praga do card. */
function culturasLev_(r) {
  const out = [];
  pragasLev_(r).forEach(function (g) {
    g.culturas.forEach(function (c) {
      out.push({ cultura: c.cultura, area: c.area, espLinha: c.espLinha, espPlanta: c.espPlanta, espUnidade: c.espUnidade, praga: c.resultado === 'nao_detectada' ? '' : g.praga,
                 avaliada: g.praga, resultado: c.resultado, coleta: c.coleta, tipoMaterial: c.tipoMaterial, codigoAmostra: c.codigoAmostra, destinoAmostra: c.destinoAmostra });
    });
  });
  return out;
}
/** Resumo por praga para o painel (sem dados pessoais): [{praga, culturas:[{cultura, area, resultado, coleta}], nFotos}]. */
function pragasPainel_(r) {
  return pragasLev_(r).map(function (g) {
    return { praga: g.praga, nFotos: g.culturas.reduce(function (s, c) { return s + c.nFotos; }, 0),
             culturas: g.culturas.map(function (c) { return { cultura: c.cultura, area: c.area, resultado: c.resultado, coleta: c.coleta }; }) };
  });
}
function pragasDe_(culturas) {
  const vistas = {};
  culturas.forEach(function (c) { if (c.praga) vistas[c.praga] = true; });
  return Object.keys(vistas);
}

/**
 * Resolve o período do painel. Sem datas: últimos 30 dias (até hoje, horário de Manaus). Só "de": até hoje.
 * Só "ate": 30 dias terminando em "ate". Máximo de 366 dias.
 */
function periodoPainel_(filtro) {
  filtro = filtro || {};
  const temDe = String(filtro.de || '') !== '', temAte = String(filtro.ate || '') !== '';
  if ((temDe && !diaValido_(filtro.de)) || (temAte && !diaValido_(filtro.ate))) throw new Error('Período inválido: use datas no formato aaaa-mm-dd.');
  const ate = temAte ? filtro.ate : hojeManaus_();
  const de = temDe ? filtro.de : somarDias_(ate, -29);
  if (de > ate) throw new Error('Período inválido: a data inicial é posterior à data final.');
  const dias = Math.round((Date.parse(ate + 'T00:00:00Z') - Date.parse(de + 'T00:00:00Z')) / 864e5) + 1;
  if (dias > PAINEL_MAX_DIAS) throw new Error('Período longo demais (máximo de ' + PAINEL_MAX_DIAS + ' dias). Escolha um período menor.');
  return { de: de, ate: ate, dias: dias };
}

/** Auditoria de uma sequência a partir de registros já lidos (usada pelo menu e pelo painel). */
function auditarRegs_(tipo, grupo, ano, todos, numeracao) {
  const s = SEQUENCIAS[tipo];
  ano = Number(ano);
  const ini = tipo === 'TF' ? inicioAppTF_(todos) : {};                         // TF da série do papel: sequência à parte (fora da auditoria do app)
  const regs = todos.filter(function (r) { return grupoSeq_(tipo, r) === grupo && r.ano === ano && (tipo === 'TF' || numSeq_(tipo, r) > 0) && r.excluido !== 1 && (tipo !== 'AI' || Number(r.auto) === 1) && !(tipo === 'TF' && seriePapelTF_(r, ini)); });
  const usos = {};
  regs.forEach(function (r) { const n = numSeq_(tipo, r); (usos[n] = usos[n] || []).push(r); });
  const nums = Object.keys(usos).map(Number).sort(function (a, b) { return a - b; });
  const base = numeracao.filter(function (r) { return r.id === chaveSeq_(tipo, grupo, ano); })[0];
  const inicio = base ? base.ultimo + 1 : 1, lacunas = [], duplicados = [];
  const maior = nums.length ? nums[nums.length - 1] : inicio - 1;
  for (let n = inicio; n <= maior; n++) if (!usos[n]) lacunas.push(n);
  nums.forEach(function (n) { if (usos[n].length > 1) duplicados.push({ numero: n, ids: usos[n].map(function (r) { return r.usuario + ' ' + r.data + ' ' + r.hora; }) }); });
  const orig = function (r) { return tipo === 'AI' ? r.autoNumeroOrigem : r.numeroOrigem; };
  const editados = regs.filter(function (r) { return orig(r) === 'editado' || orig(r) === 'provisorio' || orig(r) === 'papel'; }).map(function (r) { return { numero: numSeq_(tipo, r), origem: orig(r), sugerido: r.numeroSugerido, usuario: r.usuario }; });
  return { total: regs.length, primeiro: nums[0] || null, ultimo: maior || null, inicioEsperado: inicio, lacunas: lacunas, duplicados: duplicados, editados: editados,
           conflitos: regs.filter(function (r) { return Number(r[SEQUENCIAS[tipo].conflito || 'conflito']) === 1; }).length, cancelados: regs.filter(function (r) { return r.cancelado === 1; }).length };
}

/**
 * Dados do período para o painel (o painel calcula indicadores, gráficos e mapa no navegador).
 * filtro: {de:'aaaa-mm-dd', ate:'aaaa-mm-dd'}. Turnos em andamento vêm SEMPRE, qualquer que seja o período.
 * Registros excluídos ficam de fora; TFs/termos cancelados vêm com cancelado = 1. Documentos mascarados; sem telefone,
 * e-mail, endereço, RG, matrícula, testemunhas, assinaturas nem ids de fotos (só contagens).
 */
function painelDados(token, filtro) {
  const admin = adminDoToken_(token);
  encerrarTurnosAutomaticoBarato_();                 // turno esquecido aberto há mais de 12 h (antes do gatilho estar ativo, também)
  const r = dadosPainel_(admin, filtro);
  if (!r.aoVivo) {
    r.rotinas = situacaoRotinas_();                  // último backup e último arquivamento (rodapé do painel)
    const av = avisoArquivo_(r.periodo.de);          // período antes do ano anterior: parte dos turnos/veículos está no arquivo anual
    if (av) { r.avisoArquivo = av.texto; r.arquivosAnuais = av.arquivos; }
  }
  return r;
}

/** Corpo do painelDados (sem credencial): usado também pelo relatório mensal. */
function dadosPainel_(admin, filtro) {
  const p = periodoPainel_(filtro), de = p.de, ate = p.ate;
  const noPeriodo = function (r) { return r.data >= de && r.data <= ate; };

  // Barreira (Controle de veículos)
  const aoVivo = filtro && filtro.aoVivo === true, idsVivo = {};
  if (aoVivo) (Array.isArray(filtro.ids) ? filtro.ids : []).slice(0, 500).forEach(function (id) { idsVivo[String(id)] = true; });
  const turnosLidos = lerLeitura_('Turnos').filter(function (t) {
    return t.id && (t.encerrado !== 1 || (aoVivo ? idsVivo[t.id] === true : noPeriodo(t)));
  });
  const porTurno = {};
  turnosLidos.forEach(function (t) { porTurno[t.id] = { n: 0, pessoas: 0, ts: 0, hora: '' }; });
  const veiculos = lerLeitura_('Veiculos').filter(function (v) { return v.id && porTurno[v.turnoId] && v.excluido !== 1; }).map(function (v) {
    const a = porTurno[v.turnoId];
    a.n++; a.pessoas += v.pessoas;
    if (v.srv_ts > a.ts) a.ts = v.srv_ts;
    if (String(v.hora) > a.hora) a.hora = String(v.hora);
    const o = { id: v.id, turnoId: v.turnoId, hora: v.hora, placa: v.placa, tipo: v.tipo, pessoas: v.pessoas, srv_ts: v.srv_ts, usuario: v.usuario };
    if (v.embarcacao) o.embarcacao = v.embarcacao;                                                          // tipo EM: nome no lugar da placa
    if (v.ufOrigem || v.ufDestino) { o.ufOrigem = v.ufOrigem || ''; o.ufDestino = v.ufDestino || ''; }        // origem/destino (opcional)
    if (v.carga === 1) { o.carga = 1; o.produtos = produtosTF_(v.produtos).map(function (p) { return p.texto; }).join('; '); }   // registro antigo
    return o;
  });
  // sinal dos aparelhos: vale para o turno o aparelho do fiscal com este turno aberto (turnoAtual) ou encerrado sem enviar
  // (aparelho de versão antiga, sem sinal próprio, não conta: não se sabe qual turno ele tem aberto)
  const aparelhosPorUsuario = {};
  lerAparelhos_().forEach(function (ap) { (aparelhosPorUsuario[ap.usuario] = aparelhosPorUsuario[ap.usuario] || []).push(ap); });
  const sinalDoTurno = function (t) {
    if (t.encerrado === 1) return null;
    const lst = (aparelhosPorUsuario[t.usuario] || []).filter(function (ap) {
      return !ap.legado && (ap.turnoAtual === t.id || ap.turnosEncerradosPendentes.indexOf(t.id) >= 0);
    });
    if (!lst.length) return null;
    const enc = lst.filter(function (ap) { return ap.turnosEncerradosPendentes.indexOf(t.id) >= 0; });
    const ap = (enc.length ? enc : lst).slice().sort(function (x, y) { return y.ultimoSinal - x.ultimoSinal; })[0];
    const o = resumoAparelho_(ap);
    o.ultimoSinal = Math.max.apply(null, lst.map(function (x) { return x.ultimoSinal || 0; }));
    o.encerradoNoCelular = enc.length ? 1 : 0;
    o.fimNoCelular = enc.length ? String(ap.fimPendentes[t.id] || '') : '';
    o.n = lst.length;
    return o;
  };
  const turnos = turnosLidos.map(function (t) {
    const a = porTurno[t.id], ini = tsManaus_(t.data, t.inicio), sa = sinalDoTurno(t);
    let fim = t.fim ? tsManaus_(t.data, t.fim) : null;
    if (fim !== null && ini !== null && fim < ini) fim += 864e5;                       // turno que passou da meia-noite
    return { id: t.id, numeroTF: t.numeroTF, data: t.data, letra: t.letra, inicio: t.inicio, fim: t.fim, fiscal: t.fiscal, local: t.local,
             unidade: t.unidade, posto: t.posto, encerrado: t.encerrado === 1 ? 1 : 0, emAndamento: t.encerrado !== 1, usuario: t.usuario,
             criadoEm: t.criadoEm, atualizadoEm: t.atualizadoEm, srv_ts: t.srv_ts, encerradoPor: t.encerradoPor, encerradoEm: t.encerradoEm || null,
             latIni: numOuNulo_(t.latIni), lngIni: numOuNulo_(t.lngIni), precIni: numOuNulo_(t.precIni),
             latFim: numOuNulo_(t.latFim), lngFim: numOuNulo_(t.lngFim), precFim: numOuNulo_(t.precFim),
             inicioTs: ini, fimTs: fim, nVeiculos: a.n, nPessoas: a.pessoas + (t.pessoasEducacao || 0), pessoasEducacao: t.pessoasEducacao || 0, soPessoas: t.soPessoas === 1 ? 1 : 0,
             ultimoVeiculoHora: a.hora, ultimoVeiculoTs: a.ts || null, ultimoSinal: Math.max(t.srv_ts, a.ts, sa ? sa.ultimoSinal : 0) || null,
             aparelho: sa, encerradoNoCelular: sa ? sa.encerradoNoCelular : 0, fimNoCelular: sa ? sa.fimNoCelular : '' };
  });

  const agoraMs = Date.now(), tfsAndamento = tfsAndamento_(agoraMs);                 // TF em preenchimento: vem sempre (normal e ao vivo)
  const alertasCuidado = alertasCuidado_(agoraMs);                                    // alerta de cuidado marcado no campo: idem
  if (aoVivo) return { ok: true, agora: agoraMs, admin: admin, aoVivo: true, periodo: p, turnos: turnos, veiculos: veiculos, tfsAndamento: tfsAndamento, alertasCuidado: alertasCuidado };

  // TF de Barreira
  const todosTFs = lerLeitura_('TFs').filter(function (r) { return r.id; });
  const tfsPer = todosTFs.filter(noPeriodo), REINC = reincidenciaTFs_(todosTFs);   // reincidência recalculada (CPF/CNPJ e placa válidos)
  const tfs = tfsPer.map(function (r) {
    return { id: r.id, barreira: r.barreira, ano: r.ano, numero: r.numero, numeroTxt: r.numeroTxt, numeroSugerido: r.numeroSugerido,
             numeroOrigem: r.numeroOrigem, conflito: r.conflito, emitidoEm: r.emitidoEm, turnoId: r.turnoId, veiculoId: r.veiculoId,
             data: r.data, hora: r.hora, fiscal: r.fiscal, local: r.local, placa: r.placa, origem: r.origem, destino: r.destino,
             ufOrigem: ufNorm_(r.ufOrigem) || ufDoTexto_(r.origem), ufDestino: ufNorm_(r.ufDestino) || ufDoTexto_(r.destino),
             doc: mascararDoc_(r.doc), tipoDoc: tipoDoc_(r.doc), nome: r.nome, municipio: r.municipio, uf: r.uf, relacao: r.relacao,
             inspecao: r.inspecao, coleta: r.coleta, amostras: r.amostras, procedimento: r.procedimento, fiel: r.fiel, auto: r.auto,
             advertencia: r.advertencia, documentos: documentosTF_(r.documentos), produtos: produtosTF_(r.produtos),
             reincidente: REINC[r.id].reincidente ? 1 : 0, tfsAnteriores: REINC[r.id].anteriores, cancelado: r.cancelado, motivoCancel: r.motivoCancel,
             nFotos: contarFotos_(r.fotos), assinado: contarAssinaturas_(r.assinaturas) ? 1 : 0,   // só contagens: nunca os ids/imagens (LGPD)
             criadoEm: r.criadoEm, srv_ts: r.srv_ts, usuario: r.usuario };
  });

  // PCE: visitas contáveis (levantamentos antigos + Termos do fluxo novo, visitasPce_; período e 365 dias anteriores, para "novo foco" e cobertura) e Termos de Colheita
  const iniHist = somarDias_(de, -365), fimHist = somarDias_(de, -1);
  const levLidos = visitasPce_();
  const historicoPce = [], levantamentos = [];
  levLidos.forEach(function (r) {
    if (r.data >= iniHist && r.data <= fimHist) { historicoPce.push({ municipio: r.municipio, data: r.data, pragas: pragasDe_(culturasLev_(r)) }); return; }
    if (!noPeriodo(r)) return;
    const cult = culturasLev_(r);
    levantamentos.push({ id: r.id, data: r.data, hora: r.hora, servidor: r.servidor, cargo: r.cargo, lotacao: r.lotacao,
                         doc: mascararDoc_(r.doc), tipoDoc: tipoDoc_(r.doc), nome: r.nome, propriedade: r.propriedade,
                         codigoPropriedade: r.codigoPropriedade, situacaoFundiaria: r.situacaoFundiaria, municipio: r.municipio,
                         lat: numOuNulo_(r.lat), lon: numOuNulo_(r.lon), precisao: numOuNulo_(r.precisao),
                         culturas: cult, pragas: pragasDe_(cult), pragasLev: pragasPainel_(r), nFotos: contarFotos_(r.fotos), nAssinaturas: contarAssinaturas_(r.assinaturas),
                         nDocumentos: contarFotos_(r.documentos), tipoLocal: r.tipoLocal, origemVisita: r.origemVisita, comercial: r.comercial,
                         origem: r.origem, programas: r.programas, criadoEm: r.criadoEm, srv_ts: r.srv_ts, usuario: r.usuario });
  });
  const todasColheitas = lerLeitura_('Colheitas').filter(function (r) { return r.id && r.excluido !== 1; });
  const colPer = todasColheitas.filter(noPeriodo);
  const levPorId = {}; levLidos.forEach(function (r) { levPorId[r.id] = r; });
  const colheitas = colPer.map(function (r) {
    return { id: r.id, unidade: r.unidade, ano: r.ano, numero: r.numero, numeroTxt: r.numeroTxt, numeroSugerido: r.numeroSugerido,
             numeroOrigem: r.numeroOrigem, conflito: r.conflito, emitidoEm: r.emitidoEm, levantamentoId: r.levantamentoId,
             data: r.data, hora: r.hora, servidor: r.servidor, lotacao: r.lotacao, municipio: r.municipio,
             doc: mascararDoc_(r.doc), tipoDoc: tipoDoc_(r.doc), nome: r.nome,
             lat: numOuNulo_(r.lat), lon: numOuNulo_(r.lon), precisao: numOuNulo_(r.precisao),
             cultura: r.cultura, quantidade: r.quantidade, analise: r.analise, partes: r.partes, local: r.local,
             cancelado: r.cancelado, motivoCancel: r.motivoCancel, nFotos: contarFotos_(r.fotos), nDocumentos: contarFotos_(r.documentos),
             laboratorio: labObjeto_(r.laboratorio), pragaTermo: pragaDoTermo_(r, levPorId),
             criadoEm: r.criadoEm, srv_ts: r.srv_ts, usuario: r.usuario };
  });

  // PCE: Termos de Fiscalização e Cadastros de imóvel (monilíase…) do período, sem testemunhas, assinaturas nem ids de arquivos
  const todosTermosPce = lerLeitura_('TermosPCE').filter(function (r) { return r.id && r.excluido !== 1; });
  const termosPcePer = todosTermosPce.filter(noPeriodo);
  const termosPce = termosPcePer.map(function (r) {
    return { id: r.id, unidade: r.unidade, ano: r.ano, numero: r.numero, numeroTxt: r.numeroTxt, numeroSugerido: r.numeroSugerido, numeroOrigem: r.numeroOrigem,
             conflito: r.conflito, emitidoEm: r.emitidoEm, propriedadeId: r.propriedadeId, cadastroId: r.cadastroId, programa: r.programa,
             doc: mascararDoc_(r.doc), tipoDoc: tipoDoc_(r.doc), nome: r.nome, atividade: r.atividade, empresa: r.empresa, endereco: r.endereco,
             municipio: r.municipio, uf: r.uf, lat: numOuNulo_(r.lat), lon: numOuNulo_(r.lon), data: r.data, hora: r.hora,
             servidor: r.servidor, cargo: r.cargo, matricula: r.matricula, lotacao: r.lotacao,
             pragas: lerJSONSeguro_(r.pragas, []), tipoLocal: lerJSONSeguro_(r.tipoLocal, []), acoes: lerJSONSeguro_(r.acoes, []),
             constatacao: r.constatacao, enquadramento: r.enquadramento, plantasInspecionadas: r.plantasInspecionadas, visitaId: r.visitaId, programaVisita: r.programaVisita,
             programasPulados: lerJSONSeguro_(r.programasPulados, []),   // programas da propriedade não avaliados na visita, com a justificativa (alerta do painel)
             amostra: r.amostra, sintomas: r.sintomas, hospedeiros: lerJSONSeguro_(r.hospedeiros, []), cancelado: r.cancelado, motivoCancel: r.motivoCancel,
             nDocumentos: contarFotos_(r.documentos), criadoEm: r.criadoEm, srv_ts: r.srv_ts, usuario: r.usuario };
  });
  const todosCadastrosPce = lerLeitura_('CadastrosPCE').filter(function (r) { return r.id && r.excluido !== 1; });
  const ligados = {}; termosPce.forEach(function (t) { if (t.cadastroId) ligados[t.cadastroId] = true; });
  const cadPer = todosCadastrosPce.filter(function (r) { return noPeriodo(r) || ligados[r.id]; });
  const cadastrosPce = cadPer.map(function (r) {
    return { id: r.id, programa: r.programa, unidade: r.unidade, ano: r.ano, numero: r.numero, numeroTxt: r.numeroTxt, numeroSugerido: r.numeroSugerido,
             numeroOrigem: r.numeroOrigem, conflito: r.conflito, propriedadeId: r.propriedadeId, doc: mascararDoc_(r.doc), tipoDoc: tipoDoc_(r.doc), nome: r.nome,
             propriedade: r.propriedade, municipio: r.municipio, uf: r.uf, lat: numOuNulo_(r.lat), lon: numOuNulo_(r.lon), data: r.data, hora: r.hora,
             servidor: r.servidor, cargo: r.cargo, matricula: r.matricula, lotacao: r.lotacao, local: r.local, dados: lerJSONSeguro_(r.dados, {}),
             totalPlantas: r.totalPlantas, noPeriodo: noPeriodo(r) ? 1 : 0, nDocumentos: contarFotos_(r.documentos), criadoEm: r.criadoEm, srv_ts: r.srv_ts, usuario: r.usuario };
  });

  const termosEducacao = termosEducacaoVivos_(de, ate);
  const total = turnos.length + veiculos.length + tfs.length + levantamentos.length + colheitas.length + historicoPce.length + termosPce.length + cadastrosPce.length + termosEducacao.length;
  if (total > PAINEL_MAX_REGISTROS) throw new Error('O período escolhido tem registros demais (' + total + '). Escolha um período menor.');

  // Auditoria da numeração: cada barreira/ano (TF) e unidade/ano (Termo de Colheita) presente no período, sobre TODOS os registros do ano
  const numeracao = lerLeitura_('Numeracao');
  const auditar = function (tipo, todos, doPeriodo) {
    const vistos = {}, out = [];
    doPeriodo.forEach(function (r) {
      const g = grupoSeq_(tipo, r), k = g + '|' + r.ano;
      if (!r.unidade && !r.barreira || !r.ano || vistos[k]) return;
      vistos[k] = true;
      const a = auditarRegs_(tipo, g, r.ano, todos, numeracao);
      a.grupo = g; a.ano = r.ano; a.lacunasTotal = a.lacunas.length; a.lacunas = a.lacunas.slice(0, PAINEL_MAX_LACUNAS);
      out.push(a);
    });
    return out;
  };

  return {
    ok: true,
    agora: Date.now(),
    admin: admin,
    periodo: p,
    turnos: turnos,
    veiculos: veiculos,
    tfsAndamento: tfsAndamento,
    alertasCuidado: alertasCuidado,
    bvasCadastro: bvasCadastro_(),                    // BVAs cadastradas no painel (bvas.gs)
    tfs: tfs,
    levantamentos: levantamentos,
    colheitas: colheitas,
    historicoPce: historicoPce,
    termosPce: termosPce,
    cadastrosPce: cadastrosPce,
    termosEducacao: termosEducacao,
    barreiras: lerLeitura_('Barreiras').filter(function (b) { return b.id; })
      .map(function (b) { return { id: b.id, nome: b.nome, sufixo: b.sufixo, local: b.local, ativo: b.ativo === 1, bva: bvaDoCadastro_(b) }; }),
    auditoria: { tf: auditar('TF', todosTFs, tfsPer), pce: auditar('PCE', todasColheitas, colPer),
                 termosPce: auditar('TPCE', todosTermosPce, termosPcePer), cadastrosPce: auditar('CPCE', todosCadastrosPce, todosCadastrosPce.filter(noPeriodo)) }
  };
}

/* ---------- PCE: resultado laboratorial do Termo de Colheita ----------
 * Coluna "laboratorio" (JSON) da aba Colheitas, registrada depois da coleta no app (tela do termo → "Resultado do laboratório") ou
 * no painel (aba PCE → termos de colheita → painelPceLaudo). Não muda o número, o PDF nem os demais campos do termo. Cada registro
 * leva atualizadoEm/por: no sync, o resultado mais novo vale (um reenvio do termo pelo celular não apaga o lançado no painel). */
const LAB_RESULTADOS = ['aguardando', 'negativo', 'positivo', 'inconclusivo', 'inviavel'];
/** Resultado laboratorial normalizado (só os campos conhecidos, textos curtos); null = sem resultado. */
function labObjeto_(v) {
  const o = v && typeof v === 'object' ? v : lerJSONSeguro_(v, null);
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const dia = function (x) { x = String(x || '').slice(0, 10); return diaValido_(x) ? x : ''; };
  const r = { laboratorio: textoCurto_(o.laboratorio, 60), laboratorioOutro: textoCurto_(o.laboratorioOutro, 80), envio: dia(o.envio), laudo: textoCurto_(o.laudo, 60),
              dataResultado: dia(o.dataResultado), resultado: LAB_RESULTADOS.indexOf(o.resultado) >= 0 ? o.resultado : 'aguardando',
              praga: textoCurto_(o.praga, 120), obs: textoCurto_(o.obs, 500), atualizadoEm: Number(o.atualizadoEm) || 0, por: textoCurto_(o.por, 80) };
  if (!r.laboratorio && !r.envio && !r.laudo && !r.dataResultado && r.resultado === 'aguardando' && !r.obs && !r.praga) return null;
  return r;
}
function labTexto_(v) { const o = labObjeto_(v); return o ? JSON.stringify(o) : ''; }
/** Entre o resultado gravado e o recebido, fica o de atualizadoEm maior (empate: o gravado). */
function labMaisNovo_(atual, novo) {
  const a = labObjeto_(atual), b = labObjeto_(novo);
  if (!b) return a ? JSON.stringify(a) : '';
  if (!a) return JSON.stringify(b);
  return b.atualizadoEm > a.atualizadoEm ? JSON.stringify(b) : JSON.stringify(a);
}
/** Praga do termo de colheita: a confirmada no resultado positivo; senão a da amostra do levantamento ligado (mesma cultura); senão o tipo de análise. */
function pragaDoTermo_(c, levPorId) {
  const lab = labObjeto_(c.laboratorio);
  if (lab && lab.resultado === 'positivo' && lab.praga) return lab.praga;
  const lev = levPorId && c.levantamentoId ? levPorId[c.levantamentoId] : null;
  if (lev) {
    const pr = pragasLev_(lev), cu = String(c.cultura || '').trim();
    const g = pr.filter(function (x) { return x.praga && x.culturas.some(function (y) { return y.cultura === cu && y.coleta === 'Sim'; }); })[0]
           || pr.filter(function (x) { return x.praga && x.culturas.some(function (y) { return y.cultura === cu; }); })[0]
           || pr.filter(function (x) { return x.praga && x.culturas.some(function (y) { return y.coleta === 'Sim'; }); })[0];
    if (g) return g.praga;
  }
  return textoCurto_(c.analise, 120);
}

/** Painel → PCE → termos de colheita: o administrador registra o resultado laboratorial (grava SÓ a coluna laboratorio, com quem/quando). */
function painelPceLaudo(token, req) {
  const admin = adminDoToken_(token, true), id = String(req.id || '').slice(0, 64);
  const lab = labObjeto_(req.laboratorio);
  if (!id) throw new Error('Termo de colheita não informado.');
  if (!lab) throw new Error('Informe o resultado laboratorial (laboratório, datas, nº do laudo ou resultado).');
  if (lab.laboratorio === 'Outro' && !lab.laboratorioOutro) throw new Error('Informe o nome do laboratório (opção "Outro").');
  if (lab.envio && lab.dataResultado && lab.dataResultado < lab.envio) throw new Error('A data do resultado é anterior à data de envio.');
  if (lab.resultado === 'positivo' && !lab.praga) throw new Error('Resultado positivo: informe a praga confirmada.');
  if (CONV_RE_CPF.test(lab.obs + ' ' + lab.laudo)) throw new Error('Não informe CPF no resultado (LGPD).');
  const lock = lockMedido_(); lock.waitLock(20000);
  try {
    const t = lerTudo_('Colheitas'), il = t.cols.indexOf('laboratorio'), is = t.cols.indexOf('srv_ts');
    for (let i = 0; i < t.valores.length; i++) {
      if (String(t.valores[i][0]) !== id) continue;
      const o = paraObjeto_(t.cols, t.valores[i]);
      if (o.excluido === 1) break;
      const agora = Date.now();
      lab.atualizadoEm = agora; lab.por = admin;
      gravarCelula_(t.sh, i + 2, il + 1, JSON.stringify(lab));
      gravarCelula_(t.sh, i + 2, is + 1, agora);                       // o aparelho do servidor recebe o resultado no próximo sync (atualizadoEm do termo não muda)
      return { ok: true, id: id, numeroTxt: o.numeroTxt, laboratorio: lab };
    }
    throw new Error('Termo de colheita não encontrado.');
  } finally { lock.releaseLock(); }
}

/* ---------- Painel → PCE → Produtores (listar e excluir logicamente) ---------- */

const PAINEL_PRODUTORES_MAX = 200;

/** Formata o resumo legível dos vínculos que impedem excluir um produtor. */
function resumoVinculosProdutor_(v) {
  const p = [];
  if (v.termosPce) p.push(v.termosPce + (v.termosPce === 1 ? ' termo/visita do PCE' : ' termos/visitas do PCE'));
  if (v.levantamentos) p.push(v.levantamentos + (v.levantamentos === 1 ? ' levantamento' : ' levantamentos'));
  if (v.colheitas) p.push(v.colheitas + (v.colheitas === 1 ? ' termo de colheita' : ' termos de colheita'));
  if (v.cadastrosPce) p.push(v.cadastrosPce + (v.cadastrosPce === 1 ? ' cadastro de imóvel do PCE' : ' cadastros de imóvel do PCE'));
  if (v.tfs) p.push(v.tfs + (v.tfs === 1 ? ' TF de barreira' : ' TFs de barreira'));
  return p.join(', ');
}

/** Conta e lista registros ativos ligados a um produtor (por CPF/CNPJ válido) ou às propriedades dele (por propriedadeId). */
function vinculosProdutor_(doc, propIds) {
  const pid = propIds || {};
  const temDoc = !!(doc && docValido_(doc));
  const itens = [];
  const c = { termosPce: 0, levantamentos: 0, colheitas: 0, cadastrosPce: 0, tfs: 0 };
  lerLeitura_('TermosPCE').forEach(function (r) {
    if (!r.id || r.excluido === 1) return;
    if ((temDoc && digitos_(r.doc) === doc) || (r.propriedadeId && pid[r.propriedadeId])) {
      c.termosPce++;
      itens.push({ tipo: 'Termo de Fiscalização PCE', tabela: 'TermosPCE', id: r.id, numero: r.numeroTxt || String(r.numero || ''), data: String(r.data || '').slice(0, 10), servidor: r.servidor || r.usuario || '' });
    }
  });
  lerLeitura_('Levantamentos').forEach(function (r) {
    if (!r.id || r.excluido === 1) return;
    if (temDoc && digitos_(r.doc) === doc) {
      c.levantamentos++;
      itens.push({ tipo: 'Levantamento', tabela: 'Levantamentos', id: r.id, numero: r.propriedade || String(r.id).slice(0, 8), data: String(r.data || '').slice(0, 10), servidor: r.servidor || r.usuario || '' });
    }
  });
  lerLeitura_('Colheitas').forEach(function (r) {
    if (!r.id || r.excluido === 1) return;
    if (temDoc && digitos_(r.doc) === doc) {
      c.colheitas++;
      itens.push({ tipo: 'Termo de Colheita', tabela: 'Colheitas', id: r.id, numero: r.numeroTxt || String(r.numero || ''), data: String(r.data || '').slice(0, 10), servidor: r.servidor || r.usuario || '' });
    }
  });
  lerLeitura_('CadastrosPCE').forEach(function (r) {
    if (!r.id || r.excluido === 1) return;
    if ((temDoc && digitos_(r.doc) === doc) || (r.propriedadeId && pid[r.propriedadeId])) {
      c.cadastrosPce++;
      itens.push({ tipo: 'Cadastro de Imóvel PCE', tabela: 'CadastrosPCE', id: r.id, numero: r.numeroTxt || String(r.numero || ''), data: String(r.data || '').slice(0, 10), servidor: r.servidor || r.usuario || '' });
    }
  });
  lerLeitura_('TFs').forEach(function (r) {
    if (!r.id || r.cancelado === 1) return;
    if (temDoc && digitos_(r.doc) === doc) {
      c.tfs++;
      itens.push({ tipo: 'TF de Barreira', tabela: 'TFs', id: r.id, numero: r.numeroTxt || String(r.numero || ''), data: String(r.data || '').slice(0, 10), servidor: r.fiscal || r.usuario || '' });
    }
  });
  c.total = c.termosPce + c.levantamentos + c.colheitas + c.cadastrosPce + c.tfs;
  c.resumo = resumoVinculosProdutor_(c);
  c.itens = itens.sort(function (a, b) { return String(b.data).localeCompare(String(a.data)) || String(a.tipo).localeCompare(String(b.tipo)); });
  return c;
}

/** Painel → PCE → Produtores: lista produtores ativos (e propriedades sem documento válido) com filtro opcional. Só gerência. */
function painelPceProdutores(token, req) {
  adminDoToken_(token, true);
  if (!USUARIO_ATUAL_ || !USUARIO_ATUAL_.modulos || !USUARIO_ATUAL_.modulos.pce) throw new Error('Sem autorização para o módulo PCE.');
  const q = String((req && req.q) || '').trim().slice(0, 80);
  const t = normPub_(q), d = digitos_(q), pal = t.split(' ').filter(Boolean);
  const mun = normPub_(String((req && req.municipio) || '').slice(0, 80));
  const porChave = {};
  const garantir = function (chave, doc, propId) {
    if (!porChave[chave]) {
      porChave[chave] = { chave: chave, doc: doc || '', propriedadeId: propId || '', semDoc: !doc,
                          nome: '', municipio: '', usuario: '', criadoEm: 0, propriedades: [] };
    }
    return porChave[chave];
  };
  const pesExcl = {};
  lerLeitura_('Pessoas').forEach(function (p) {
    const doc = digitos_(p.id);
    if (!doc || !docValido_(doc)) return;
    if (p.excluido === 1) { pesExcl[doc] = 1; return; }
    const o = garantir('doc:' + doc, doc, '');
    o.nome = String(p.nome || '');
    o.municipio = String(p.municipio || '');
    o.usuario = String(p.usuario || '');
    o.criadoEm = Number(p.criadoEm) || Number(p.atualizadoEm) || 0;
  });
  const propParaChave = {};
  lerLeitura_('Propriedades').forEach(function (p) {
    if (!p.id || p.excluido === 1) return;
    const doc = digitos_(p.doc), valido = !!(doc && docValido_(doc));
    if (valido && pesExcl[doc]) return;
    const chave = valido ? ('doc:' + doc) : ('prop:' + p.id);
    const o = garantir(chave, valido ? doc : '', valido ? '' : p.id);
    o.propriedades.push({ id: p.id, nome: String(p.nome || ''), codigo: String(p.codigo || ''), municipio: String(p.municipio || '') });
    if (!valido && !o.nome) o.nome = String(p.nome || '') || '(Propriedade sem nome)';
    if (!o.municipio && p.municipio) o.municipio = String(p.municipio);
    if (!o.usuario && p.usuario) o.usuario = String(p.usuario);
    if (!o.criadoEm && (p.criadoEm || p.atualizadoEm)) o.criadoEm = Number(p.criadoEm) || Number(p.atualizadoEm) || 0;
    propParaChave[p.id] = chave;
  });
  // pré-conta e coleta vínculos por chave em uma passagem por aba
  const vinc = {};
  const addVinc = function (chave, campo, item) {
    if (!chave || !porChave[chave]) return;
    const v = vinc[chave] || (vinc[chave] = { termosPce: 0, levantamentos: 0, colheitas: 0, cadastrosPce: 0, tfs: 0, itens: [] });
    v[campo]++;
    v.itens.push(item);
  };
  lerLeitura_('TermosPCE').forEach(function (r) {
    if (!r.id || r.excluido === 1) return;
    const doc = digitos_(r.doc), c1 = doc && docValido_(doc) ? ('doc:' + doc) : '', c2 = r.propriedadeId ? (propParaChave[r.propriedadeId] || '') : '';
    const it = { tipo: 'Termo de Fiscalização PCE', tabela: 'TermosPCE', id: r.id, numero: r.numeroTxt || String(r.numero || ''), data: String(r.data || '').slice(0, 10), servidor: r.servidor || r.usuario || '' };
    if (c1) addVinc(c1, 'termosPce', it);
    if (c2 && c2 !== c1) addVinc(c2, 'termosPce', it);
  });
  lerLeitura_('Levantamentos').forEach(function (r) {
    if (!r.id || r.excluido === 1) return;
    const doc = digitos_(r.doc); if (!doc || !docValido_(doc)) return;
    addVinc('doc:' + doc, 'levantamentos', { tipo: 'Levantamento', tabela: 'Levantamentos', id: r.id, numero: r.propriedade || String(r.id).slice(0, 8), data: String(r.data || '').slice(0, 10), servidor: r.servidor || r.usuario || '' });
  });
  lerLeitura_('Colheitas').forEach(function (r) {
    if (!r.id || r.excluido === 1) return;
    const doc = digitos_(r.doc); if (!doc || !docValido_(doc)) return;
    addVinc('doc:' + doc, 'colheitas', { tipo: 'Termo de Colheita', tabela: 'Colheitas', id: r.id, numero: r.numeroTxt || String(r.numero || ''), data: String(r.data || '').slice(0, 10), servidor: r.servidor || r.usuario || '' });
  });
  lerLeitura_('CadastrosPCE').forEach(function (r) {
    if (!r.id || r.excluido === 1) return;
    const doc = digitos_(r.doc), c1 = doc && docValido_(doc) ? ('doc:' + doc) : '', c2 = r.propriedadeId ? (propParaChave[r.propriedadeId] || '') : '';
    const it = { tipo: 'Cadastro de Imóvel PCE', tabela: 'CadastrosPCE', id: r.id, numero: r.numeroTxt || String(r.numero || ''), data: String(r.data || '').slice(0, 10), servidor: r.servidor || r.usuario || '' };
    if (c1) addVinc(c1, 'cadastrosPce', it);
    if (c2 && c2 !== c1) addVinc(c2, 'cadastrosPce', it);
  });
  lerLeitura_('TFs').forEach(function (r) {
    if (!r.id || r.cancelado === 1) return;
    const doc = digitos_(r.doc); if (!doc || !docValido_(doc)) return;
    addVinc('doc:' + doc, 'tfs', { tipo: 'TF de Barreira', tabela: 'TFs', id: r.id, numero: r.numeroTxt || String(r.numero || ''), data: String(r.data || '').slice(0, 10), servidor: r.fiscal || r.usuario || '' });
  });
  const casa = function (txt) { return !pal.length || pal.every(function (w) { return txt.indexOf(w) >= 0; }); };
  const lista = Object.keys(porChave).map(function (chave) {
    const o = porChave[chave], v = vinc[chave] || { termosPce: 0, levantamentos: 0, colheitas: 0, cadastrosPce: 0, tfs: 0, itens: [] };
    v.total = v.termosPce + v.levantamentos + v.colheitas + v.cadastrosPce + v.tfs;
    v.resumo = resumoVinculosProdutor_(v);
    v.itens.sort(function (a, b) { return String(b.data).localeCompare(String(a.data)) || String(a.tipo).localeCompare(String(b.tipo)); });
    o.vinculos = v;
    return o;
  }).filter(function (o) {
    if (mun) {
      const mOk = normPub_(o.municipio) === mun || o.propriedades.some(function (p) { return normPub_(p.municipio) === mun; });
      if (!mOk) return false;
    }
    if (!q) return true;
    const texto = normPub_([o.nome, o.municipio, o.usuario, o.semDoc ? 'sem documento' : ''].concat(o.propriedades.map(function (p) { return p.nome + ' ' + p.codigo; })).join(' '));
    return casa(texto) || (d.length >= 2 && ((o.doc && o.doc.indexOf(d) >= 0) || o.propriedades.some(function (p) { return digitos_(p.codigo).indexOf(d) >= 0; })));
  }).sort(function (a, b) {
    return (b.criadoEm - a.criadoEm) || normPub_(a.nome).localeCompare(normPub_(b.nome));
  });
  return { ok: true, produtores: lista.slice(0, PAINEL_PRODUTORES_MAX), total: lista.length };
}

/**
 * Painel → PCE → Produtores: exclusão lógica (excluido = 1) do produtor e das propriedades dele (ou de uma propriedade sem documento).
 * Só gerência. Se houver registros ligados, exige confirmarComVinculos = true; com excluirVinculos = true, também marca os registros
 * ligados como excluídos (ou cancelado = 1 em TFs). Registra toda a lista excluída em HistoricoDeAlteracoes.
 */
function painelPceExcluirProdutor(token, req) {
  const admin = adminDoToken_(token, true);
  if (!USUARIO_ATUAL_ || !USUARIO_ATUAL_.modulos || !USUARIO_ATUAL_.modulos.pce) throw new Error('Sem autorização para o módulo PCE.');
  const doc = digitos_(req && req.doc);
  const propIdReq = String((req && req.propriedadeId) || '').trim().slice(0, 64);
  const temDoc = !!(doc && docValido_(doc));
  if (!temDoc && !propIdReq) throw new Error('Informe um CPF/CNPJ válido ou o identificador da propriedade.');
  const confirmarComVinculos = !!(req && req.confirmarComVinculos);
  const excluirVinculos = !!(req && req.excluirVinculos);
  return comLock_(function () {
    const pessoa = temDoc ? (lerLinhas_('Pessoas').filter(function (p) { return digitos_(p.id) === doc && p.excluido !== 1; })[0] || null) : null;
    const props = temDoc
      ? lerLinhas_('Propriedades').filter(function (p) { return digitos_(p.doc) === doc && p.excluido !== 1; })
      : lerLinhas_('Propriedades').filter(function (p) { return p.id === propIdReq && p.excluido !== 1; });
    if (!pessoa && !props.length) throw new Error('Produtor ou propriedade não encontrado(a) ou já excluído(a).');
    const propIds = {}; props.forEach(function (p) { propIds[p.id] = 1; });
    const v = vinculosProdutor_(temDoc ? doc : '', propIds);
    if (v.total > 0 && !confirmarComVinculos) {
      throw new Error('Há registros ligados (' + v.resumo + '). Confirme a exclusão explicitamente.');
    }
    const agora = Date.now();
    if (pessoa) atualizar_('Pessoas', pessoa._linha, { excluido: 1, atualizadoEm: agora, srv_ts: agora });
    props.forEach(function (p) { atualizar_('Propriedades', p._linha, { excluido: 1, atualizadoEm: agora, srv_ts: agora }); });
    const vinculosExcluidos = [];
    if (excluirVinculos && v.total > 0) {
      const porTabela = {};
      v.itens.forEach(function (it) { (porTabela[it.tabela] = porTabela[it.tabela] || {})[it.id] = it; });
      Object.keys(porTabela).forEach(function (tab) {
        const alvo = porTabela[tab];
        lerLinhas_(tab).forEach(function (r) {
          if (!alvo[r.id]) return;
          if (tab === 'TFs') {
            atualizar_('TFs', r._linha, { cancelado: 1, motivoCancel: 'Excluído com o produtor no Painel', atualizadoEm: agora, srv_ts: agora });
          } else {
            atualizar_(tab, r._linha, { excluido: 1, atualizadoEm: agora, srv_ts: agora });
          }
          vinculosExcluidos.push({ tabela: tab, id: r.id, numero: alvo[r.id].numero, data: alvo[r.id].data });
        });
      });
    }
    inserir_('HistoricoDeAlteracoes', [{
      id: uuid_(), em: agora, usuarioId: (USUARIO_ATUAL_ && USUARIO_ATUAL_.id) || textoAutor_(admin),
      acao: temDoc ? 'excluir produtor' : 'excluir propriedade sem documento',
      tabela: temDoc ? 'Pessoas' : 'Propriedades',
      registroId: temDoc ? doc : props[0].id,
      antes: JSON.stringify({
        nome: pessoa ? pessoa.nome : (props[0] ? props[0].nome : ''),
        usuario: pessoa ? pessoa.usuario : (props[0] ? props[0].usuario : ''),
        propriedades: props.map(function (p) { return p.id; }),
        vinculosEncontrados: v.itens.map(function (it) { return { tabela: it.tabela, id: it.id, numero: it.numero }; })
      }),
      depois: JSON.stringify({
        excluido: 1,
        propriedadesExcluidas: props.map(function (p) { return p.id; }),
        excluirVinculos: excluirVinculos,
        vinculosExcluidos: vinculosExcluidos
      })
    }]);
    return { ok: true, doc: temDoc ? doc : '', propriedadeId: temDoc ? '' : props[0].id,
             propriedadesExcluidas: props.length, vinculosExcluidos: vinculosExcluidos.length };
  });
}
