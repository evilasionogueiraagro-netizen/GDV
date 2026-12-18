const amb = require('./lib/amb');
const A = require('./lib/pce-app');
const path = require('path'), { spawn } = require('child_process');
// PCE — aparelho e planilha deixados explícitos: a busca de produtor (Produtores e Novo termo) procura sozinha na planilha com internet e avisa
// sem internet; o Relatório de atividades abre no programa que tem Termo e avisa o Termo que ainda não subiu, com
// "Enviar agora". E o local.js (GDV_LOCAL=1) aponta as páginas para o servidor local sem mudar o fakegas da suíte.
// App real + Code.gs real no fakegas. Dados fictícios.
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (c || x === undefined ? '' : ' -> ' + JSON.stringify(x).slice(0, 300))); if (!c) throw new Error(m); };
const texto = (p, sel) => p.evaluate(s => (document.querySelector(s) || {}).textContent || '', sel);
(async () => {
  const b = await amb.lancar();

  console.log('1) produtor cadastrado só na planilha (outro aparelho)');
  const pA = await A.aparelho(b, 'Pessoa Ficticia Busca Alfa');
  await A.identificar(pA);
  await A.novoProdutor(pA, { doc: '52998224725', nome: 'Fulano Ficticio Teste', propriedade: 'Sitio Busca Ficticio', codigo: 'PRP-BUS-1', municipio: 'Manaus',
    frutos: [{ cultura: 'Laranja', area: 1, quantidade: 50 }] });
  await A.sync(pA);

  console.log('2) Produtores: aparelho na hora, planilha só no botão Buscar / Enter, com filtros recolhidos');
  const pB = await A.aparelho(b, 'Pessoa Ficticia Busca Beta');
  await A.identificar(pB);
  await pB.evaluate(() => go('pceprodutores')); await pB.waitForSelector('#campoQ');
  ok(await pB.locator('#campoFiltros:not([open])').count() === 1 && await pB.locator('#campoBuscar').count() === 1,
    'filtros começam recolhidos e há botão Buscar explícito');
  // menos de 3 letras sem filtro: recusa sem chamar servidor
  await pB.fill('#campoQ', 'ab');
  await pB.click('#campoBuscar');
  await pB.waitForFunction(() => /3 letras/.test(document.querySelector('#campoSrv').textContent), null, { timeout: 5000 });
  ok(true, 'menos de 3 letras sem filtro: orienta sem consultar a planilha');
  // digitar não dispara chamada automática à planilha
  await pB.fill('#campoQ', 'sitio busca');
  await pB.waitForTimeout(350);
  ok(await pB.locator('#campoSrv [data-campo=trazer]').count() === 0 && !/Na planilha/.test(await texto(pB, '#campoSrv')),
    'digitar filtra só o aparelho, sem disparar chamada automática à planilha');
  ok(/Nenhum produtor encontrado neste aparelho/.test(await texto(pB, '#campoRes')) && await pB.locator('#campoRes .tf-novo').count() === 0,
    'com internet, "nada no aparelho" é texto discreto (sem aviso amarelo)', await texto(pB, '#campoRes'));
  // clicar em Buscar traz da planilha
  await pB.click('#campoBuscar');
  await pB.waitForSelector('#campoSrv [data-campo=trazer]', { timeout: 15000 });
  ok(/Na planilha/.test(await texto(pB, '#campoSrv')) && /Fulano Ficticio Teste/i.test(await texto(pB, '#campoSrv')),
    'botão Buscar consulta a planilha e mostra o produtor', await texto(pB, '#campoSrv'));
  // alterar filtro limpa os resultados remotos até novo clique em Buscar
  await pB.click('#campoFiltros summary');
  await pB.selectOption('#campoProg', 'citros');
  ok(!/Na planilha/.test(await texto(pB, '#campoSrv')) && (await texto(pB, '#campoFiltrosQtd')).trim() === '1',
    'mudar filtro limpa resultado remoto e atualiza contagem do selo de filtros');
  await pB.fill('#campoQ', '');
  await pB.selectOption('#campoMun', 'Manaus');
  await pB.selectOption('#campoSit', 'sem_visita');
  await pB.click('#campoBuscar');
  await pB.waitForSelector('#campoSrv [data-campo=trazer]', { timeout: 15000 });
  ok(/Fulano Ficticio Teste/i.test(await texto(pB, '#campoSrv')),
    'busca só por filtros (município + programa citros + sem visita) acha o produtor na planilha');
  await pB.click('#campoSrv [data-campo=trazer]'); await pB.waitForSelector('#pce-produtor');
  ok(/Sitio Busca Ficticio/i.test(await texto(pB, '#view')), 'tocar no resultado da planilha traz o cadastro e abre o produtor');
  await pB.evaluate(() => go('pceprodutores')); await pB.waitForSelector('#campoQ');
  await pB.fill('#campoQ', 'sitio busca');
  await pB.press('#campoQ', 'Enter');
  await pB.waitForFunction(() => /Nada além do que já está neste aparelho/.test(document.querySelector('#campoSrv').textContent), null, { timeout: 15000 });
  ok(await pB.locator('#campoRes [data-campo=abrir]').count() === 1 && await pB.locator('#campoSrv [data-campo=trazer]').count() === 0,
    'Enter dispara busca e produtor já no aparelho aparece uma vez só (a planilha não repete)');
  await pB.fill('#campoQ', 'ninguem ficticio zzz');
  await pB.click('#campoBuscar');
  await pB.waitForFunction(() => /Nenhum produtor encontrado na planilha/.test(document.querySelector('#campoSrv').textContent), null, { timeout: 15000 });
  ok(true, 'sem resultado em nenhum dos dois: a planilha diz que não achou');

  console.log('3) Novo termo: a mesma busca (botão Buscar / Enter)');
  await pB.evaluate(() => go('pcenovotermo')); await pB.waitForSelector('#ntQ');
  await pB.fill('#ntQ', 'sitio busca');
  await pB.click('#ntBuscar');
  await pB.waitForFunction(() => /Nada além do que já está neste aparelho/.test(document.querySelector('#ntSrv').textContent), null, { timeout: 15000 });
  ok(await pB.locator('#ntLocal [data-campo=abrir]').count() === 1 && await pB.locator('#ntBuscar').count() === 1, 'Novo termo: aparelho imediato + planilha sob demanda');

  console.log('4) sem internet: avisa que olhou só o aparelho');
  await pB.ctx.setOffline(true); await pB.evaluate(() => window.dispatchEvent(new Event('offline')));
  await pB.evaluate(() => go('pceprodutores')); await pB.waitForSelector('#campoQ');
  await pB.fill('#campoQ', 'outro ficticio');
  await pB.click('#campoBuscar');
  await pB.waitForSelector('#campo-sem-internet');
  ok(/olhou só este aparelho/.test(await texto(pB, '#campo-sem-internet')) && /Baixe os dados do município/.test(await texto(pB, '#campoRes .tf-novo')),
    'sem internet: aviso amarelo no aparelho e aviso de que a planilha não foi consultada');
  await pB.ctx.setOffline(false); await pB.evaluate(() => window.dispatchEvent(new Event('online')));

  console.log('4b) paginação na planilha: 25 por página e botão Carregar mais');
  const genCpf = i => {
    const base = String(100000000 + i * 137).slice(0, 9).split('').map(Number);
    const dv = (arr, p) => { let s = 0; for (let k = 0; k < arr.length; k++) s += arr[k] * (p - k); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    base.push(dv(base, 10)); base.push(dv(base, 11)); return base.join('');
  };
  const lotePes = [], loteProps = [], tLote = Date.now();
  for (let i = 1; i <= 27; i++) {
    const doc = genCpf(i);
    lotePes.push({ id: doc, tipo: 'PF', nome: `Produtor Pagina ${String(i).padStart(2, '0')}`, municipio: 'Autazes', uf: 'AM', criadoEm: tLote, atualizadoEm: tLote });
    loteProps.push({ id: `PAG-${i}`, codigo: `PAG-${i}`, nome: `Sitio Pagina ${String(i).padStart(2, '0')}`, doc, municipio: 'Autazes', criadoEm: tLote, atualizadoEm: tLote });
  }
  const rLote = await fetch(amb.API, { method: 'POST', body: JSON.stringify({ action: 'sync', key: (await pA.conta).token, since: 9e15, pessoas: lotePes, propriedades: loteProps }) }).then(r => r.json());
  ok(rLote.ok, 'semeados 27 produtores em Autazes para testar paginação');
  await pB.evaluate(() => go('pceprodutores')); await pB.waitForSelector('#campoQ');
  await pB.click('#campoFiltros summary');
  await pB.selectOption('#campoMun', 'Autazes');
  await pB.click('#campoBuscar');
  await pB.waitForSelector('#campoSrv [data-campo-mais="srv"]', { timeout: 15000 });
  ok(await pB.locator('#campoSrv [data-campo=trazer]').count() === 25 && /mostrando 25 de 27/i.test(await texto(pB, '#campoSrv [data-campo-mais="srv"]')),
    'página 1 mostra 25 produtores e botão "Carregar mais (mostrando 25 de 27)"');
  await pB.click('#campoSrv [data-campo-mais="srv"]');
  await pB.waitForFunction(() => document.querySelectorAll('#campoSrv [data-campo=trazer]').length === 27, null, { timeout: 15000 });
  ok(await pB.locator('#campoSrv [data-campo-mais="srv"]').count() === 0,
    'Carregar mais traz os 2 restantes (total 27) e oculta o botão');

  console.log('5) Relatório de atividades: nome, programa do Termo e Termo que não subiu');
  await pA.evaluate(() => go('pcetermos')); await pA.waitForSelector('#mon-ir-rel');
  ok(/^\s*Relatório de atividades\s*$/.test(await pA.locator('#mon-ir-rel').textContent()), 'aba Termos: botão "Relatório de atividades"');
  await A.abrirProdutor(pA, 'sitio busca');
  // visita sem internet: o Termo fica no aparelho, com número provisório; a planilha continua fora quando a internet volta
  await fetch(amb.API + '/__off'); await pA.ctx.setOffline(true); await pA.evaluate(() => window.dispatchEvent(new Event('offline')));
  await A.visita(pA, { frutos: ['Laranja'], padrao: 'nao_detectada' });
  await pA.ctx.setOffline(false); await pA.evaluate(() => window.dispatchEvent(new Event('online')));
  await pA.evaluate(() => go('pcerel')); await pA.waitForSelector('#monRelForm');
  ok(/^\s*Relatório de atividades\s*$/.test(await pA.locator('#monRelForm h3').first().textContent()), 'tela com o título "Relatório de atividades"');
  ok(await pA.inputValue('#mr-praga') === 'citros', 'abre no programa que tem Termo no período (citros), não em Monilíase', await pA.inputValue('#mr-praga'));
  await pA.waitForSelector('#mr-pendentes');
  ok(/1 de 1 Termo\(s\) deste relatório ainda não subiram/.test(await texto(pA, '#mr-pendentes')) && await pA.locator('#mr-enviar').count() === 1,
    'Termo não enviado: aviso com a contagem e "Enviar agora"', await texto(pA, '#mr-pendentes'));
  await pA.click('#mr-enviar'); await pA.waitForSelector('#mr-enviar:not([disabled])', { timeout: 45000 });
  ok(await pA.locator('#mr-pendentes').count() === 1, 'planilha fora do ar: "Enviar agora" não some com o aviso');
  await fetch(amb.API + '/__on');
  if (await pA.locator('#mr-enviar').count()) await pA.click('#mr-enviar').catch(() => {});   // o envio automático pode chegar antes do clique
  await pA.waitForSelector('#mr-enviados', { timeout: 45000 });
  ok(/Todos os 1 Termo\(s\) deste relatório já estão na planilha/.test(await texto(pA, '#mr-enviados')) && await pA.locator('#mr-pendentes').count() === 0,
    'depois do envio: todos os Termos na planilha', await texto(pA, '#mr-enviados'));

  const filtroAnexo = await pA.evaluate(() => {
    const cads = [
      { id: 'cad-mon', programa: 'moniliase', data: '2026-11-10', numero: 3, dados: JSON.stringify({ plantas: { cacau: 10 } }) },
      { id: 'cad-cit', programa: 'citros', data: '2026-11-10', numero: 4, dados: JSON.stringify({ culturas: [{ cultura: 'Laranja', plantas: 50 }] }) }
    ];
    const termos = [
      { id: 't-cit-antigo', data: '2026-11-10', hora: '14:45', municipio: 'Manaus', cadastroId: 'cad-mon', pragas: '["HLB","Cancro Cítrico"]', acoes: '["Levantamento"]', servidor: 'Pessoa Ficticia Alfa', plantasInspecionadas: 0 },
      { id: 't-cit-novo', data: '2026-11-10', hora: '15:00', municipio: 'Manaus', cadastroId: 'cad-cit', pragas: '["HLB"]', acoes: '["Fiscalização"]', servidor: 'Pessoa Ficticia Alfa', plantasInspecionadas: 50 },
      { id: 't-mon', data: '2026-11-10', hora: '16:00', municipio: 'Manaus', cadastroId: 'cad-mon', pragas: '["Monilíase"]', acoes: '["Fiscalização"]', servidor: 'Pessoa Ficticia Alfa', plantasInspecionadas: 10 }
    ];
    const cit = PCEDocs.calcularRelatorio(termos, cads, { programa: 'citros' });
    const mon = PCEDocs.calcularRelatorio(termos, cads, { programa: 'moniliase' });
    return { citTermos: cit.termos.length, citCads: cit.cadastros.map(c => c.programa), citHosp: cit.hospedeiros,
      monTermos: mon.termos.length, monCads: mon.cadastros.map(c => c.programa) };
  });
  ok(filtroAnexo.citTermos === 2 && filtroAnexo.citCads.join() === 'citros' && !filtroAnexo.citHosp.includes('Cacau'),
    'relatório de citros filtra cadastro antigo de monilíase fora dos anexos e hospedeiros', filtroAnexo);
  ok(filtroAnexo.monTermos === 1 && filtroAnexo.monCads.join() === 'moniliase',
    'relatório de monilíase mantém apenas o cadastro de monilíase', filtroAnexo);

  const filtroBorda = await pA.evaluate(() => {
    const cads = [
      { id: 'c-sem', data: '2026-11-10', numero: 1, dados: JSON.stringify({ plantas: { cacau: 10 } }) },
      { id: 'c-prop', programa: 'propriedade', data: '2026-11-10', numero: 2, dados: '{}' },
      { id: 'c-cit', programa: 'citros', data: '2026-11-10', numero: 3, dados: '{}' }
    ];
    const base = { data: '2026-11-10', hora: '10:00', municipio: 'Manaus', acoes: '["Fiscalização"]', servidor: 'Pessoa Ficticia Alfa', plantasInspecionadas: 1 };
    const termos = [
      { ...base, id: 't1', cadastroId: 'c-sem', pragas: '["Monilíase"]' },
      { ...base, id: 't2', cadastroId: 'c-prop', pragas: '["Mosca-da-Carambola"]' },
      { ...base, id: 't3', cadastroId: 'c-cit', pragas: '["HLB"]' }
    ];
    const ids = r => r.cadastros.map(c => c.id).join();
    return { todos: ids(PCEDocs.calcularRelatorio(termos, cads, {})), mon: ids(PCEDocs.calcularRelatorio(termos, cads, { programa: 'moniliase' })),
      mosca: ids(PCEDocs.calcularRelatorio(termos, cads, { programa: 'mosca' })), cit: ids(PCEDocs.calcularRelatorio(termos, cads, { programa: 'citros' })) };
  });
  ok(filtroBorda.todos.split(',').sort().join() === 'c-cit,c-prop,c-sem',
    'relatório sem programa mantém todos os cadastros ligados', filtroBorda);
  ok(filtroBorda.mon === 'c-sem' && filtroBorda.mosca === 'c-prop' && filtroBorda.cit === 'c-cit',
    'cadastro sem programa vale como monilíase; Mosca-da-Carambola usa o cadastro de propriedade', filtroBorda);

  console.log('6) servidor local (local.js) e suíte');
  const html = await (await fetch(amb.APP)).text();
  ok(!/setItem\('gdv\.url'/.test(html), 'fakegas da suíte entrega as páginas sem mudar nada (sem GDV_LOCAL)');
  const srv = spawn(process.execPath, [path.join(__dirname, 'fakegas.js')], { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GDV_LOCAL: '1', GDV_PORTA_WEB: '8191', GDV_PORTA_API: '8192' } });
  try {
    await new Promise((res, rej) => { srv.stdout.on('data', d => { if (String(d).includes('ready')) res(); }); srv.on('exit', c => rej(new Error('fakegas saiu: ' + c))); });
    const loc = await (await fetch('http://localhost:8191/painel/')).text();
    ok(/<head><script>try \{ localStorage\.setItem\('gdv\.url', 'http:\/\/localhost:8192\/'\)/.test(loc), 'com GDV_LOCAL=1 toda página já aponta para a API local (não cai na produção)');
  } finally { srv.kill(); }

  const erros = [...pA.err, ...pB.err].filter(e => !/fetch|rede|network|internet|resposta|offline/i.test(e));   // as quedas de rede são provocadas pelo teste
  ok(!erros.length, 'sem erros de código nos aparelhos', erros);
  await b.close();
})().catch(e => { console.error(e); process.exitCode = 1; process.exit(1); });
