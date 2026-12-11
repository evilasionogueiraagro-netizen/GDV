const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// Painel -> PCE -> Produtores: exclusão lógica (excluido = 1 em Pessoas e Propriedades),
// bloqueio por vínculos (termo/visita, levantamento, colheita, cadastro PCE, TF), permissão só para gerência,
// remoção de pceBuscarTexto, pceBaixarMunicipio e pceConsultar, e auditoria em HistoricoDeAlteracoes. Dados fictícios.
const B = amb.API;
const post = b => fetch(B + '/', { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const get = p => fetch(B + p).then(r => r.json());
const fn = (nome, ...args) => get('/__fn?nome=' + nome + '&args=' + encodeURIComponent(JSON.stringify(args)));
let falhas = 0;
const ok = (c, m, x) => {
  console.log((c ? '  [OK] ' : '  [FALHA] ') + m + (c || x === undefined ? '' : ' -> ' + JSON.stringify(x).slice(0, 300)));
  if (!c) falhas++;
};

(async () => {
  const ANO = new Date().getFullYear();
  const agora = Date.now();
  const CPF_LIVRE = '52998224725';
  const CPF_TERMO = '11144477735';
  const CPF_LEV = '39053344705';
  const CPF_COL = '71428793860';
  const CPF_CAD = '87748248800';
  const CPF_TF = '16899535009';

  const fiscal = await U.fiscal('Fiscal Ficticio Cadastro', { permissoes: ['campo', 'fiscalizacaoDeTransito', 'termoDeBarreira', 'pce'] });
  const leitorPainel = await amb.usuario('Leitor Painel Ficticio', { aplicativo: 'painel', permissoes: ['painel', 'pce'] });
  const gerente = await amb.usuario('Gerente Ficticio Teste', { aplicativo: 'painel', permissoes: ['gerencia', 'pce'] });

  const lerAba = async n => (await fn('lerLeitura_', n)).r;
  const sync = (key, c) => post({ action: 'sync', key, since: 0, ...c });

  console.log('1) Semear produtores fictícios (1 livre e 5 com vínculos distintos)');
  const pessoa = (doc, nome) => ({ id: doc, tipo: 'CPF', nome, municipio: 'Autazes', uf: 'AM', criadoEm: agora, atualizadoEm: agora });
  const prop = (id, doc, nome) => ({ id, codigo: 'COD-' + id, nome, doc, municipio: 'Autazes', criadoEm: agora, atualizadoEm: agora });

  const s1 = await sync(fiscal.token, {
    pessoas: [
      pessoa(CPF_LIVRE, 'Produtor Teste Livre'),
      pessoa(CPF_TERMO, 'Produtor Com Termo PCE'),
      pessoa(CPF_LEV, 'Produtor Com Levantamento'),
      pessoa(CPF_COL, 'Produtor Com Colheita'),
      pessoa(CPF_CAD, 'Produtor Com Cadastro PCE'),
      pessoa(CPF_TF, 'Produtor Com TF Barreira')
    ],
    propriedades: [
      prop('P-LIV-1', CPF_LIVRE, 'Sitio Teste Livre 1'),
      prop('P-LIV-2', CPF_LIVRE, 'Sitio Teste Livre 2'),
      prop('P-TER-1', CPF_TERMO, 'Sitio Termo PCE'),
      prop('P-CAD-1', CPF_CAD, 'Sitio Cadastro PCE')
    ],
    termosPce: [{
      id: 'TP-1', unidade: 'AUTAZES', ano: ANO, numero: 1, numeroTxt: '001.' + ANO + '.AUTAZES', numeroSugerido: 1, numeroOrigem: 'sistema', conflito: 0,
      propriedadeId: 'P-TER-1', programa: 'moniliase', doc: CPF_TERMO, nome: 'Produtor Com Termo PCE', municipio: 'Autazes',
      data: ANO + '-03-10', hora: '10:00', servidor: fiscal.usuario.nome, pragas: '[]', acoes: '[]', tipoLocal: '["Sitio"]',
      testemunhas: '[]', cancelado: 0, excluido: 0, criadoEm: agora, atualizadoEm: agora, visitaId: 'v-1', programaVisita: 'Moniliase', culturas: '[]'
    }],
    levantamentos: [{
      id: 'LEV-1', data: ANO + '-03-10', hora: '10:00', servidor: fiscal.usuario.nome, doc: CPF_LEV, nome: 'Produtor Com Levantamento',
      propriedade: 'Sitio Lev', municipio: 'Autazes', culturas: '[]', fotos: '[]', assinaturas: '{}', excluido: 0, criadoEm: agora, atualizadoEm: agora
    }],
    colheitas: [{
      id: 'COL-1', unidade: 'AUTAZES', ano: ANO, numero: 1, numeroTxt: '001/' + ANO + ' - AUTAZES', numeroSugerido: 1, numeroOrigem: 'sistema', conflito: 0,
      data: ANO + '-03-10', hora: '10:00', servidor: fiscal.usuario.nome, municipio: 'Autazes', doc: CPF_COL, nome: 'Produtor Com Colheita',
      cultura: 'Cacau', quantidade: '2', analise: 'Fungos', cancelado: 0, excluido: 0, criadoEm: agora, atualizadoEm: agora
    }],
    cadastrosPce: [{
      id: 'CAD-1', programa: 'moniliase', unidade: 'AUTAZES', ano: ANO, numero: 1, numeroTxt: '001-' + ANO + '-AUTAZES', numeroSugerido: 1, numeroOrigem: 'sistema', conflito: 0,
      propriedadeId: 'P-CAD-1', doc: CPF_CAD, nome: 'Produtor Com Cadastro PCE', propriedade: 'Sitio Cadastro PCE', municipio: 'Autazes',
      data: ANO + '-03-10', hora: '10:00', servidor: fiscal.usuario.nome, dados: '{}', fotos: '[]', assinaturas: '{}', documentos: '[]', excluido: 0, criadoEm: agora, atualizadoEm: agora
    }],
    tfs: [{
      id: 'TF-1', barreira: 'BVA-CEASA', ano: ANO, numero: 1, numeroTxt: '0001/' + ANO + ' - BVA - CEASA', data: ANO + '-03-10', hora: '09:00',
      fiscal: fiscal.usuario.nome, local: 'BR-319', placa: 'ABC1D23', doc: CPF_TF, nome: 'Produtor Com TF Barreira', procedimento: 'liberacao',
      auto: 0, advertencia: 0, constatacao: 'ok', produtos: '[]', cancelado: 0, conflito: 0, numeroSugerido: 1, numeroOrigem: 'sistema', criadoEm: agora, atualizadoEm: agora
    }]
  });
  ok(s1.ok, 'sync inicial gravou produtores e vínculos', s1);

  console.log('2) Permissões: somente gerência lista e exclui');
  const rLeitorList = await post({ action: 'painelPceProdutores', key: leitorPainel.token });
  ok(!rLeitorList.ok, 'leitor sem gerência não lista produtores para exclusão', rLeitorList);
  const rLeitorDel = await post({ action: 'painelPceExcluirProdutor', key: leitorPainel.token, doc: CPF_LIVRE });
  ok(!rLeitorDel.ok, 'leitor sem gerência não exclui produtor', rLeitorDel);
  const rCampoDel = await post({ action: 'painelPceExcluirProdutor', key: fiscal.token, doc: CPF_LIVRE });
  ok(!rCampoDel.ok, 'fiscal de campo não exclui produtor pelo endpoint do painel', rCampoDel);

  console.log('3) Listagem e filtros no Painel (nome, documento, usuario, criadoEm)');
  const rLista = await post({ action: 'painelPceProdutores', key: gerente.token });
  ok(rLista.ok && rLista.total >= 6, 'gerência lista os produtores ativos', { ok: rLista.ok, total: rLista.total });
  const prodLivre = (rLista.produtores || []).find(p => p.doc === CPF_LIVRE);
  ok(prodLivre && prodLivre.usuario && prodLivre.criadoEm > 0 && prodLivre.propriedades.length === 2 && prodLivre.vinculos.total === 0,
    'produtor livre traz usuario, criadoEm, 2 propriedades e 0 vínculos', prodLivre);

  const rFiltroNome = await post({ action: 'painelPceProdutores', key: gerente.token, q: 'Teste Livre' });
  ok(rFiltroNome.ok && rFiltroNome.produtores.length === 1 && rFiltroNome.produtores[0].doc === CPF_LIVRE,
    'filtro por nome encontra produtor específico', rFiltroNome);
  const rFiltroDoc = await post({ action: 'painelPceProdutores', key: gerente.token, q: CPF_LIVRE.slice(0, 6) });
  ok(rFiltroDoc.ok && rFiltroDoc.produtores.length === 1 && rFiltroDoc.produtores[0].doc === CPF_LIVRE,
    'filtro por documento encontra produtor específico', rFiltroDoc);

  console.log('4) Bloqueio por vínculos (termo, levantamento, colheita, cadastro, TF)');
  for (const [doc, esperado, rotulo] of [
    [CPF_TERMO, /termo\/visita do PCE/i, 'termo/visita do PCE'],
    [CPF_LEV, /levantamento/i, 'levantamento'],
    [CPF_COL, /termo de colheita/i, 'termo de colheita'],
    [CPF_CAD, /cadastro de imóvel do PCE/i, 'cadastro de imóvel do PCE'],
    [CPF_TF, /TF de barreira/i, 'TF de barreira']
  ]) {
    const rBloq = await post({ action: 'painelPceExcluirProdutor', key: gerente.token, doc });
    ok(!rBloq.ok && esperado.test(rBloq.erro || ''), 'bloqueia exclusão com ' + rotulo + ' e informa o motivo', rBloq);
  }

  console.log('5) Exclusão lógica de produtor livre e efeitos nas buscas e download');
  const rDel = await post({ action: 'painelPceExcluirProdutor', key: gerente.token, doc: CPF_LIVRE });
  ok(rDel.ok && rDel.propriedadesExcluidas === 2, 'exclui produtor livre e suas 2 propriedades', rDel);

  const pessoasAba = await lerAba('Pessoas');
  const linhaPessoa = pessoasAba.find(p => p.id === CPF_LIVRE);
  ok(linhaPessoa && linhaPessoa.excluido === 1, 'linha continua na aba Pessoas com excluido = 1 (nada apagado)', linhaPessoa);

  const propsAba = await lerAba('Propriedades');
  const linhasProp = propsAba.filter(p => p.doc === CPF_LIVRE);
  ok(linhasProp.length === 2 && linhasProp.every(p => p.excluido === 1), 'propriedades continuam na aba com excluido = 1', linhasProp);

  const hist = (await lerAba('HistoricoDeAlteracoes')).filter(h => h.acao === 'excluir produtor' && h.registroId === CPF_LIVRE);
  ok(hist.length === 1, 'registrou a exclusão em HistoricoDeAlteracoes', hist);

  const rBusca = await post({ action: 'pceBuscarTexto', key: fiscal.token, q: 'Teste Livre' });
  ok(rBusca.ok && rBusca.resultados.length === 0, 'produtor excluído sumiu de pceBuscarTexto', rBusca);

  const rBaixar = await post({ action: 'pceBaixarMunicipio', key: fiscal.token, municipios: ['Autazes'] });
  ok(rBaixar.ok && !rBaixar.pessoas.some(p => p.id === CPF_LIVRE) && !rBaixar.propriedades.some(p => p.doc === CPF_LIVRE),
    'produtor e propriedades excluídos sumiram de pceBaixarMunicipio', { nPes: (rBaixar.pessoas || []).length, nProps: (rBaixar.propriedades || []).length });

  const rCons = await post({ action: 'pceConsultar', key: fiscal.token, doc: CPF_LIVRE });
  ok(rCons.ok && !rCons.pessoa && rCons.propriedades.length === 0, 'produtor excluído sumiu de pceConsultar', rCons);

  const rLista2 = await post({ action: 'painelPceProdutores', key: gerente.token, q: CPF_LIVRE });
  ok(rLista2.ok && rLista2.produtores.length === 0, 'produtor excluído sumiu da lista do Painel', rLista2);

  const rDelDup = await post({ action: 'painelPceExcluirProdutor', key: gerente.token, doc: CPF_LIVRE });
  ok(!rDelDup.ok, 'tentar excluir novamente retorna erro de já excluído', rDelDup);

  if (falhas) { console.error(falhas + ' falha(s).'); process.exit(1); }
  console.log('Todos os testes de exclusão lógica de produtor passaram.');
})().catch(e => { console.error(e); process.exit(1); });
