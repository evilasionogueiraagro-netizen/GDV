// gdv:relogio dia=17 hora=11:00
// PCE (novo layout e regressões):
// 1) Hierarquia: Painel do PCE -> Cadastros -> Buscar/Novo/Adicionar propriedade -> Fiscalização -> Termos (3 abas).
// 2) Defeito 7a: atualização automática (gdv-dados) não apaga filtro nem resultado de "Buscar na planilha".
// 3) Defeito 7b: no celular, a barra inferior não cobre o botão "Salvar cadastro" no fim da rolagem.
// 4) Ordem dos termos (data+hora decrescente, depois número decrescente) e Termo de Colheita aninhado com rótulo "Amostra coletada nesta visita".
const amb = require('./lib/amb');
const U = require('./lib/usuarios');
const A = require('./lib/pce-app');
const post = b => fetch(amb.API + '/', { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (c || x === undefined ? '' : ' -> ' + JSON.stringify(x).slice(0, 300))); if (!c) falhas++; };

(async () => {
  const b = await amb.lancar();
  const ANO = 2026, agora = Date.now(), CPF = '52998224725';
  const perm = { permissoes: U.lista({ veiculos: 1, tf: 1, pce: 1, antigo: 1 }) };
  const p = await A.aparelho(b, 'Pessoa Ficticia UX Autora', { conta: perm });
  await p.setViewportSize({ width: 400, height: 820 });
  const autora = p.conta;
  const CARGO = 'Fiscal Agropecuário Engenheiro Agrônomo';
  const mkTermo = (id, num, extra = {}) => ({
    id, unidade: 'MANAUS', ano: ANO, numero: num, numeroTxt: `${String(num).padStart(3, '0')}.${ANO}.MANAUS`,
    numeroOrigem: 'sistema', conflito: 0, propriedadeId: 'P-UX', programa: 'moniliase',
    visitaId: 'V-UX', programaVisita: 'Monilíase do Cacaueiro', doc: CPF, nome: 'FULANO FICTICIO TESTE',
    municipio: 'Manaus', uf: 'AM', data: `${ANO}-12-17`, hora: '10:30', servidor: autora.nome,
    cargo: CARGO, matricula: '88', lotacao: 'Manaus', pragas: '["Monilíase"]', acoes: '["Fiscalização"]',
    culturas: JSON.stringify([{ cultura: 'Cacau', area: 1, pragas: [], coleta: 'Não', fotos: [] }]),
    tipoLocal: '[]', testemunhas: '[]', cancelado: 0, excluido: 0, criadoEm: agora, atualizadoEm: agora,
    registroAntigo: 0, fotos: '[]', assinaturas: '{}', documentos: '[]', hospedeiros: '[]', ...extra
  });
  await post({
    action: 'sync', key: autora.token, since: 0,
    propriedades: [{ id: 'P-UX', nome: 'Sitio UX Ficticio', doc: CPF, municipio: 'Manaus', criadoEm: agora, atualizadoEm: agora }],
    termosPce: [
      mkTermo('ux-t1', 1, { criadoEm: agora + 50, programaVisita: 'Pragas dos Citros', culturas: JSON.stringify([{ cultura: 'Laranja' }]) }),
      mkTermo('ux-t3', 3, { criadoEm: agora + 50, programaVisita: 'Pragas da Bananeira', culturas: JSON.stringify([{ cultura: 'Banana' }]) }),
      mkTermo('ux-t2', 2, { criadoEm: agora + 50, programaVisita: 'Monilíase do Cacaueiro', culturas: JSON.stringify([{ cultura: 'Cacau' }]) })
    ],
    colheitas: [{
      id: 'ux-c1', levantamentoId: 'V-UX', numero: 1, numeroTxt: `001/${ANO}/MANAUS`,
      doc: CPF, nome: 'FULANO FICTICIO TESTE', municipio: 'Manaus', uf: 'AM', data: `${ANO}-12-17`,
      cultura: 'Cacau', quantidade: 2, servidor: autora.nome, cancelado: 0, excluido: 0, criadoEm: agora + 60, atualizadoEm: agora + 60
    }]
  });
  await A.identificar(p);

  console.log('1) Hierarquia e barra inferior (4 atalhos)');
  ok(await p.locator('#pce-inicio').count() === 1 && await p.locator('.pce-mod-card').count() === 3, 'Painel do PCE exibe 3 cartões de área');
  ok(await p.locator('#nav button').count() === 4, 'Celular: barra inferior tem 4 atalhos');
  await p.click('#pce-card-cadastros'); await p.waitForSelector('#pce-cad-novo');
  ok(await p.locator('.pce-act-card').count() === 4, 'Cadastros exibe 4 cartões de ação');

  console.log('2) Defeito 7b: no celular, botão Salvar não fica coberto pela barra inferior');
  await p.click('#pce-cad-novo'); await p.waitForSelector('#pceProdForm');
  ok(await p.locator('.pce-mais-dados:not([open])').count() === 1, 'Mais dados da propriedade começa recolhido');
  await p.click('.pp-addfruto'); await p.waitForSelector('.pce-mais-fruto');
  ok(await p.locator('.pce-mais-fruto:not([open])').count() === 1, 'Mais dados do fruto começa recolhido');
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p.waitForTimeout(100);
  const pos = await p.evaluate(() => {
    const sb = document.querySelector('#pp-salvar').getBoundingClientRect();
    const nv = document.querySelector('#nav').getBoundingClientRect();
    return { salvarBottom: Math.round(sb.bottom), navTop: Math.round(nv.top), folga: Math.round(nv.top - sb.bottom) };
  });
  ok(pos.salvarBottom <= pos.navTop, 'Botão Salvar fica totalmente acima da barra inferior no fim da rolagem', pos);

  console.log('3) Ordem dos termos e colheita aninhada');
  await p.evaluate(async () => {
    const s = await fetch(window.__GDV_API, { method: 'POST', body: JSON.stringify({ action: 'sync', key: localStorage.getItem('gdv.key'), since: 0 }) }).then(r => r.json());
    if (s.termosPce) for (const t of s.termosPce) await Store.gravar('termosPce', { ...t, pendente: 0 });
    if (s.colheitas) for (const c of s.colheitas) await Store.gravar('colheitas', { ...c, pendente: 0 });
  });
  await p.click('nav [data-v=pcetermos]'); await p.waitForSelector('#pceTItens .item');
  const nums = await p.locator('#pceTItens > .item .pce-termo-num').allTextContents();
  const pais = nums.filter(x => /\.2026\./.test(x));
  ok(pais.join(',') === '003.2026.MANAUS,002.2026.MANAUS,001.2026.MANAUS', 'Termos da mesma data/hora ordenados por número decrescente (003, 002, 001)', pais);
  const rotCol = await p.locator('#pceTItens .item[data-termo=ux-t2] .pce-colheita-sub .pce-rotulo-amostra').textContent();
  ok(/Amostra coletada nesta visita/i.test(rotCol || ''), 'Termo de Colheita aninhado no termo do Cacau com rótulo "Amostra coletada nesta visita"', rotCol);

  console.log('4) Defeito 7a: atualização automática não apaga filtro nem resultado de "Buscar na planilha"');
  await p.fill('#pceTQ', 'cacau');
  await p.click('#pce-tab-planilha'); await p.waitForSelector('#pce-g-buscar');
  await p.fill('#pceGQ', 'cacau');
  await p.click('#pce-g-buscar'); await p.waitForSelector('.pce-g-item');
  await p.evaluate(() => { if (document.activeElement) document.activeElement.blur(); window.dispatchEvent(new Event('gdv-dados')); });
  await p.waitForTimeout(300);
  ok(await p.locator('#pce-tab-planilha.ativo').count() === 1, 'Aba "Todos os servidores (planilha)" permanece ativa após gdv-dados');
  ok((await p.inputValue('#pceGQ')) === 'cacau', 'Filtro da planilha (#pceGQ) preservado após gdv-dados');
  ok(await p.locator('#pceGItens .pce-g-item').count() >= 1, 'Resultado de "Buscar na planilha" preservado após gdv-dados');
  await p.click('#pce-tab-meus');
  ok((await p.inputValue('#pceTQ')) === 'cacau', 'Filtro local (#pceTQ) preservado após gdv-dados');

  ok(!p.err.length, 'Console limpo', p.err);
  await p.ctx.close();
  await b.close();
  console.log(falhas ? `FALHOU=${falhas}` : 'FALHOU=0');
  process.exitCode = falhas ? 1 : 0;
})().catch(e => { console.error('  ✗ erro: ' + (e.stack || e)); process.exitCode = 1; });
