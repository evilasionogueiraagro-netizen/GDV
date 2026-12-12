const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// Painel -> PCE -> Produtores: exclusão lógica (excluido = 1 em Pessoas e Propriedades),
// alerta de vínculos com confirmação explícita + opção "Excluir também os registros ligados",
// propriedades sem documento (vazio ou 00000000000), permissão só para gerência,
// remoção de pceBuscarTexto/pceBaixarMunicipio/pceConsultar e auditoria em HistoricoDeAlteracoes. Dados fictícios.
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
  const hoje = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
  const ANO = Number(hoje.slice(0, 4));
  const agora = Date.now();
  const CPF_LIVRE = '52998224725';
  const CPF_MANTER_VINC = '11144477735';
  const CPF_EXCLUIR_VINC = '39053344705';

  const fiscal = await U.fiscal('Fiscal Ficticio Cadastro', { permissoes: ['campo', 'fiscalizacaoDeTransito', 'termoDeBarreira', 'pce'] });
  const leitorPainel = await amb.usuario('Leitor Painel Ficticio', { aplicativo: 'painel', permissoes: ['painel', 'pce'] });
  const gerente = await amb.usuario('Gerente Ficticio Teste', { aplicativo: 'painel', permissoes: ['gerencia', 'pce'] });

  const lerAba = async n => (await fn('lerLeitura_', n)).r;
  const sync = (key, c) => post({ action: 'sync', key, since: 0, ...c });

  console.log('1) Semear produtores fictícios (1 livre, 2 com vínculos, 2 propriedades sem documento)');
  const pessoa = (doc, nome) => ({ id: doc, tipo: 'CPF', nome, municipio: 'Autazes', uf: 'AM', criadoEm: agora, atualizadoEm: agora });
  const prop = (id, doc, nome) => ({ id, codigo: 'COD-' + id, nome, doc, municipio: 'Autazes', criadoEm: agora, atualizadoEm: agora });

  const s1 = await sync(fiscal.token, {
    pessoas: [
      pessoa(CPF_LIVRE, 'Produtor Teste Livre'),
      pessoa(CPF_MANTER_VINC, 'Produtor Manter Vinculos'),
      pessoa(CPF_EXCLUIR_VINC, 'Produtor Excluir Vinculos')
    ],
    propriedades: [
      prop('P-LIV-1', CPF_LIVRE, 'Sitio Teste Livre 1'),
      prop('P-LIV-2', CPF_LIVRE, 'Sitio Teste Livre 2'),
      prop('P-MAN-1', CPF_MANTER_VINC, 'Sitio Manter Vinculos'),
      prop('P-EXC-1', CPF_EXCLUIR_VINC, 'Sitio Excluir Vinculos'),
      prop('P-SEMDOC-1', '', 'Sitio Sem Doc Vazio'),
      prop('P-SEMDOC-2', '00000000000', 'Sitio Sem Doc Zerado')
    ],
    termosPce: [
      {
        id: 'TP-MAN', unidade: 'AUTAZES', ano: ANO, numero: 1, numeroTxt: '001.' + ANO + '.AUTAZES', numeroSugerido: 1, numeroOrigem: 'sistema', conflito: 0,
        propriedadeId: 'P-MAN-1', programa: 'moniliase', doc: CPF_MANTER_VINC, nome: 'Produtor Manter Vinculos', municipio: 'Autazes',
        data: hoje, hora: '10:00', servidor: fiscal.usuario.nome, pragas: '[]', acoes: '[]', tipoLocal: '["Sitio"]',
        testemunhas: '[]', cancelado: 0, excluido: 0, criadoEm: agora, atualizadoEm: agora, visitaId: 'v-man', programaVisita: 'Moniliase', culturas: '[]'
      },
      {
        id: 'TP-EXC', unidade: 'AUTAZES', ano: ANO, numero: 2, numeroTxt: '002.' + ANO + '.AUTAZES', numeroSugerido: 2, numeroOrigem: 'sistema', conflito: 0,
        propriedadeId: 'P-EXC-1', programa: 'moniliase', doc: CPF_EXCLUIR_VINC, nome: 'Produtor Excluir Vinculos', municipio: 'Autazes',
        data: hoje, hora: '10:30', servidor: fiscal.usuario.nome, pragas: '[]', acoes: '[]', tipoLocal: '["Sitio"]',
        testemunhas: '[]', cancelado: 0, excluido: 0, criadoEm: agora, atualizadoEm: agora, visitaId: 'v-exc', programaVisita: 'Moniliase', culturas: '[]'
      },
      {
        id: 'TP-SEMDOC', unidade: 'AUTAZES', ano: ANO, numero: 3, numeroTxt: '003.' + ANO + '.AUTAZES', numeroSugerido: 3, numeroOrigem: 'sistema', conflito: 0,
        propriedadeId: 'P-SEMDOC-2', programa: 'moniliase', doc: '00000000000', nome: 'Sem Doc', municipio: 'Autazes',
        data: hoje, hora: '11:00', servidor: fiscal.usuario.nome, pragas: '[]', acoes: '[]', tipoLocal: '["Sitio"]',
        testemunhas: '[]', cancelado: 0, excluido: 0, criadoEm: agora, atualizadoEm: agora, visitaId: 'v-sd', programaVisita: 'Moniliase', culturas: '[]'
      }
    ],
    levantamentos: [{
      id: 'LEV-EXC', data: hoje, hora: '10:30', servidor: fiscal.usuario.nome, doc: CPF_EXCLUIR_VINC, nome: 'Produtor Excluir Vinculos',
      propriedade: 'Sitio Excluir Vinculos', municipio: 'Autazes', culturas: '[]', fotos: '[]', assinaturas: '{}', excluido: 0, criadoEm: agora, atualizadoEm: agora
    }],
    colheitas: [{
      id: 'COL-EXC', unidade: 'AUTAZES', ano: ANO, numero: 1, numeroTxt: '001/' + ANO + ' - AUTAZES', numeroSugerido: 1, numeroOrigem: 'sistema', conflito: 0,
      data: hoje, hora: '10:30', servidor: fiscal.usuario.nome, municipio: 'Autazes', doc: CPF_EXCLUIR_VINC, nome: 'Produtor Excluir Vinculos',
      cultura: 'Cacau', quantidade: '2', analise: 'Fungos', cancelado: 0, excluido: 0, criadoEm: agora, atualizadoEm: agora
    }],
    cadastrosPce: [{
      id: 'CAD-EXC', programa: 'moniliase', unidade: 'AUTAZES', ano: ANO, numero: 1, numeroTxt: '001-' + ANO + '-AUTAZES', numeroSugerido: 1, numeroOrigem: 'sistema', conflito: 0,
      propriedadeId: 'P-EXC-1', doc: CPF_EXCLUIR_VINC, nome: 'Produtor Excluir Vinculos', propriedade: 'Sitio Excluir Vinculos', municipio: 'Autazes',
      data: hoje, hora: '10:30', servidor: fiscal.usuario.nome, dados: '{}', fotos: '[]', assinaturas: '{}', documentos: '[]', excluido: 0, criadoEm: agora, atualizadoEm: agora
    }],
    tfs: [{
      id: 'TF-EXC', barreira: 'BVA-CEASA', ano: ANO, numero: 1, numeroTxt: '0001/' + ANO + ' - BVA - CEASA', data: hoje, hora: '09:00',
      fiscal: fiscal.usuario.nome, local: 'BR-319', placa: 'ABC1D23', doc: CPF_EXCLUIR_VINC, nome: 'Produtor Excluir Vinculos', procedimento: 'liberacao',
      auto: 0, advertencia: 0, constatacao: 'ok', produtos: '[]', cancelado: 0, conflito: 0, numeroSugerido: 1, numeroOrigem: 'sistema', criadoEm: agora, atualizadoEm: agora
    }]
  });
  ok(s1.ok, 'sync inicial gravou produtores, propriedades sem documento e vínculos', s1);

  console.log('2) Permissões: somente gerência lista e exclui');
  ok(!(await post({ action: 'painelPceProdutores', key: leitorPainel.token })).ok, 'leitor sem gerência não lista produtores');
  ok(!(await post({ action: 'painelPceExcluirProdutor', key: leitorPainel.token, doc: CPF_LIVRE })).ok, 'leitor sem gerência não exclui produtor');
  ok(!(await post({ action: 'painelPceExcluirProdutor', key: fiscal.token, doc: CPF_LIVRE })).ok, 'fiscal de campo não exclui pelo endpoint do painel');

  console.log('3) Listagem traz produtores, propriedades sem documento e lista detalhada de vínculos');
  const rLista = await post({ action: 'painelPceProdutores', key: gerente.token });
  ok(rLista.ok && rLista.total >= 5, 'gerência lista produtores e propriedades sem documento', { ok: rLista.ok, total: rLista.total });
  const itemExc = rLista.produtores.find(p => p.doc === CPF_EXCLUIR_VINC);
  ok(itemExc && itemExc.vinculos.total === 5 && itemExc.vinculos.itens.length === 5 && itemExc.vinculos.itens.every(i => i.tipo && i.data && i.servidor),
    'produtor com 5 vínculos traz lista detalhada (tipo, número, data, servidor)', itemExc && itemExc.vinculos);
  const itemSemDoc1 = rLista.produtores.find(p => p.propriedadeId === 'P-SEMDOC-1');
  const itemSemDoc2 = rLista.produtores.find(p => p.propriedadeId === 'P-SEMDOC-2');
  ok(itemSemDoc1 && itemSemDoc1.semDoc && itemSemDoc1.vinculos.total === 0, 'propriedade sem documento (vazio) aparece na lista', itemSemDoc1);
  ok(itemSemDoc2 && itemSemDoc2.semDoc && itemSemDoc2.vinculos.total === 1, 'propriedade sem documento (00000000000) aparece com seu vínculo', itemSemDoc2);

  console.log('4) Exclusão com vínculo exige confirmação explícita');
  const rSemConf = await post({ action: 'painelPceExcluirProdutor', key: gerente.token, doc: CPF_MANTER_VINC });
  ok(!rSemConf.ok && /Confirme a exclusão/i.test(rSemConf.erro || ''), 'recusa excluir produtor com vínculo sem confirmarComVinculos', rSemConf);

  console.log('5) Exclusão com vínculo SEM marcar excluirVinculos: produtor sai, vínculos continuam nos números');
  const rManter = await post({ action: 'painelPceExcluirProdutor', key: gerente.token, doc: CPF_MANTER_VINC, confirmarComVinculos: true, excluirVinculos: false });
  ok(rManter.ok && rManter.vinculosExcluidos === 0, 'excluiu produtor mantendo vínculos', rManter);
  const rBuscaMan = await post({ action: 'pceBuscarTexto', key: fiscal.token, q: 'Manter Vinculos' });
  ok(rBuscaMan.ok && rBuscaMan.resultados.length === 0, 'produtor sumiu de pceBuscarTexto', rBuscaMan);
  const pAntes = await post({ action: 'painelDados', key: gerente.token, de: hoje, ate: hoje });
  ok((pAntes.termosPce || []).some(t => t.id === 'TP-MAN'), 'termo ligado ao produtor excluído SEM excluirVinculos continua contando no painel');

  console.log('6) Exclusão com vínculo MARCANDO excluirVinculos: produtor e vínculos somem dos números');
  const rExcTudo = await post({ action: 'painelPceExcluirProdutor', key: gerente.token, doc: CPF_EXCLUIR_VINC, confirmarComVinculos: true, excluirVinculos: true });
  ok(rExcTudo.ok && rExcTudo.vinculosExcluidos === 5, 'excluiu produtor e os 5 registros ligados', rExcTudo);
  const pDepois = await post({ action: 'painelDados', key: gerente.token, de: hoje, ate: hoje });
  ok(!(pDepois.termosPce || []).some(t => t.id === 'TP-EXC'), 'TermoPCE excluído sumiu do painel');
  ok(!(pDepois.levantamentos || []).some(l => l.id === 'LEV-EXC'), 'Levantamento excluído sumiu do painel');
  ok(!(pDepois.colheitas || []).some(c => c.id === 'COL-EXC'), 'Colheita excluída sumiu do painel');
  ok(!(pDepois.cadastrosPce || []).some(c => c.id === 'CAD-EXC'), 'CadastroPCE excluído sumiu do painel');
  const tfExc = (pDepois.tfs || []).find(t => t.id === 'TF-EXC');
  ok(!tfExc || tfExc.cancelado === 1, 'TF de barreira ligado foi marcado cancelado=1 (fora dos ativos)', tfExc);
  const histExc = (await lerAba('HistoricoDeAlteracoes')).find(h => h.acao === 'excluir produtor' && h.registroId === CPF_EXCLUIR_VINC);
  const depoisHist = histExc ? JSON.parse(histExc.depois) : null;
  ok(depoisHist && depoisHist.excluirVinculos === true && depoisHist.vinculosExcluidos.length === 5,
    'HistoricoDeAlteracoes registrou a lista completa dos 5 vínculos excluídos', depoisHist);

  console.log('7) Propriedades sem documento: excluir livre e excluir com vínculo (excluirVinculos=true)');
  const rSd1 = await post({ action: 'painelPceExcluirProdutor', key: gerente.token, propriedadeId: 'P-SEMDOC-1' });
  ok(rSd1.ok && rSd1.propriedadesExcluidas === 1, 'excluiu propriedade sem documento livre', rSd1);
  const rSd2 = await post({ action: 'painelPceExcluirProdutor', key: gerente.token, propriedadeId: 'P-SEMDOC-2', confirmarComVinculos: true, excluirVinculos: true });
  ok(rSd2.ok && rSd2.propriedadesExcluidas === 1 && rSd2.vinculosExcluidos === 1, 'excluiu propriedade sem documento (zerado) e seu termo ligado', rSd2);
  const pFinal = await post({ action: 'painelDados', key: gerente.token, de: hoje, ate: hoje });
  ok(!(pFinal.termosPce || []).some(t => t.id === 'TP-SEMDOC'), 'TermoPCE ligado à propriedade sem documento sumiu do painel');
  const rBaixar = await post({ action: 'pceBaixarMunicipio', key: fiscal.token, municipios: ['Autazes'] });
  ok(rBaixar.ok && !rBaixar.propriedades.some(p => p.id === 'P-SEMDOC-1' || p.id === 'P-SEMDOC-2' || p.doc === CPF_EXCLUIR_VINC),
    'propriedades excluídas (com e sem doc) sumiram de pceBaixarMunicipio');

  console.log('8) Exclusão lógica de produtor livre (sem vínculos)');
  const rLiv = await post({ action: 'painelPceExcluirProdutor', key: gerente.token, doc: CPF_LIVRE });
  ok(rLiv.ok && rLiv.propriedadesExcluidas === 2 && rLiv.vinculosExcluidos === 0, 'excluiu produtor livre e suas 2 propriedades', rLiv);
  const pesLinha = (await lerAba('Pessoas')).find(p => p.id === CPF_LIVRE);
  ok(pesLinha && pesLinha.excluido === 1, 'linha mantida na planilha com excluido = 1 (nada apagado)', pesLinha);

  if (falhas) { console.error(falhas + ' falha(s).'); process.exit(1); }
  console.log('Todos os testes de exclusão lógica de produtor passaram.');
})().catch(e => { console.error(e); process.exit(1); });
