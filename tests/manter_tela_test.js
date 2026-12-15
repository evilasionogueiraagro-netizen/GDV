const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// Testa manter a tela ao recarregar (sessionStorage gdv.tela) e o botão Voltar (history/popstate):
// - recarregar em lista, tfpronto, pceprodutor e offline mantém a mesma tela e o mesmo registro
// - registro apagado/inexistente cai de volta na lista segura
// - sem permissão vai para Módulos; sair limpa a tela salva; senhalink tem prioridade e não é salvo
// - formulários com rascunho (TF novo, Educação) recuperam o que foi digitado ao recarregar
// - redesenhar() da sincronização não regrava gdv.tela nem empilha no history
// - botão Voltar (goBack) volta para a tela anterior sem fechar o app
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (c || x === undefined ? '' : ' -> ' + JSON.stringify(x).slice(0, 260))); if (!c) throw new Error(m); };

(async () => {
  const b = await amb.lancar();
  const f = await U.fiscal('Fiscal Tela Recarregar');
  const c = await b.newContext({ viewport: { width: 400, height: 900 } });
  await c.route('https://nominatim.openstreetmap.org/**', rt => rt.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await c.addInitScript(ls => {
    try {
      if (!localStorage.getItem('gdv.key') && !sessionStorage.getItem('__teste_saiu')) {
        localStorage.setItem('gdv.url', window.__GDV_API);
        Object.entries(ls).forEach(([k, v]) => localStorage.setItem(k, v));
        localStorage.setItem('gdv.semInstalar', '1');
      }
    } catch (e) {}
  }, f.ls);
  const p = await c.newPage(); p.err = [];
  p.on('pageerror', e => p.err.push(e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()) && p.err.push(m.text()));
  p.on('dialog', d => d.accept());

  await p.goto(amb.APP);
  await p.waitForSelector('.modulo[data-v=tf]');

  console.log('1) lista de TFs e botão Voltar (popstate)');
  await p.click('.modulo[data-v=tf]');
  await p.waitForSelector('button[data-tf=novo]');
  await p.reload();
  await p.waitForSelector('button[data-tf=novo]');
  ok(await p.evaluate(() => VIEW) === 'tf', 'recarregar na lista de TFs mantém a lista');

  await p.click('button[data-tf=novo]');
  await p.waitForSelector('#tfForm');
  await p.goBack();
  await p.waitForSelector('button[data-tf=novo]');
  ok(await p.evaluate(() => VIEW) === 'tf', 'botão Voltar volta de tfnovo para a lista de TFs');

  console.log('2) TF novo com rascunho: recarregar mantém tela e texto digitado');
  await p.click('button[data-tf=novo]');
  await p.waitForSelector('#tfForm');
  await p.fill('#tf-nome', 'PRODUTOR RASCUNHO RELOAD');
  await amb.esperar(p, () => Store.meta('tfRascunho').then(r => r && r.dados && r.dados.nome === 'PRODUTOR RASCUNHO RELOAD'), null, 5000);
  await p.reload();
  await p.waitForSelector('#tfForm');
  ok((await p.inputValue('#tf-nome')) === 'PRODUTOR RASCUNHO RELOAD', 'recarregar em tfnovo mantém o formulário e recupera o rascunho');
  await p.click('[data-tf=descartar]');
  await p.waitForSelector('button[data-tf=novo]');

  console.log('3) tfpronto: recarregar online, offline e com registro apagado');
  const tfId = 'tf-reload-1';
  await p.evaluate(async id => {
    await Store.gravar('tfs', {
      id, numero: 1, ano: 2026, barreira: 'BVA-CEASA', numeroTxt: '0001/2026 - BVA - CEASA',
      data: '2026-12-15', hora: '10:00', nome: 'PESSOA FICTICIA RELOAD', doc: '52998224725',
      procedimento: 'liberacao', usuario: Sync.nome(), pendente: 1, criadoEm: Date.now(), atualizadoEm: Date.now()
    });
    go('tfpronto', id);
  }, tfId);
  await p.waitForSelector('.tf-num');
  await p.reload();
  await p.waitForSelector('.tf-num');
  ok(await p.evaluate(() => VIEW === 'tfpronto' && EDIT === 'tf-reload-1') && /0001\/2026/.test(await p.textContent('.tf-num')), 'recarregar em tfpronto mantém o mesmo TF');

  // sem internet: precisa continuar na mesma tela
  await c.setOffline(true);
  await p.reload();
  await p.waitForSelector('.tf-num');
  ok(await p.evaluate(() => VIEW === 'tfpronto' && EDIT === 'tf-reload-1'), 'recarregar offline em tfpronto mantém o mesmo TF');
  await c.setOffline(false);

  // registro apagado: cai na lista segura
  await p.evaluate(id => Store.apagar('tfs', [id]), tfId);
  await p.reload();
  await p.waitForSelector('button[data-tf=novo]');
  ok(await p.evaluate(() => VIEW === 'tf'), 'tfpronto de registro apagado cai na lista de TFs');

  console.log('4) PCE (tela do produtor) e Educação Sanitária (rascunho)');
  await p.evaluate(async () => {
    await Store.setMeta('pceServidor', { nome: Sync.nome(), cargo: 'Fiscal', matricula: '12345', lotacao: 'Manaus' });
    await Store.gravar('pessoas', { id: '52998224725', doc: '52998224725', nome: 'RAIMUNDO RELOAD', telefone: '', atualizadoEm: Date.now() });
    await Store.gravar('propriedades', { id: 'prop-reload-1', doc: '52998224725', nome: 'Sitio Reload', municipio: 'Manaus', uf: 'AM', frutos: '[]', excluido: 0, atualizadoEm: Date.now() });
    go('pceprodutor', '52998224725');
  });
  await p.waitForSelector('#pce-produtor');
  await p.reload();
  await p.waitForSelector('#pce-produtor');
  ok(/RAIMUNDO RELOAD/.test(await p.textContent('#pce-produtor')), 'recarregar em pceprodutor mantém o mesmo produtor');

  await p.evaluate(async () => {
    await Store.setMeta('educacaoServidor', { nome: Sync.nome(), cargo: 'Fiscal', matricula: '12345', lotacao: 'Manaus' });
    go('educacaonovo');
  });
  await p.waitForSelector('#eduForm');
  await p.fill('#edu-local', 'ESCOLA MUNICIPAL RELOAD');
  await amb.esperar(p, () => Store.meta('educacaoRascunho').then(r => r && r.v && r.v.local === 'ESCOLA MUNICIPAL RELOAD'), null, 5000);
  await p.reload();
  await p.waitForSelector('#eduForm');
  ok((await p.inputValue('#edu-local')) === 'ESCOLA MUNICIPAL RELOAD', 'recarregar em educacaonovo mantém a tela e o rascunho');

  console.log('5) redesenhar() não regrava sessionStorage nem empilha no history');
  await p.evaluate(() => go('tf'));
  await p.waitForSelector('button[data-tf=novo]');
  const hAntes = await p.evaluate(() => {
    const origSet = Storage.prototype.setItem;
    window.__setCount = 0;
    Storage.prototype.setItem = function (k, v) { if (k === 'gdv.tela') window.__setCount++; return origSet.call(this, k, v); };
    const len = history.length;
    redesenhar();
    return len;
  });
  await p.waitForTimeout(250);
  const { setCount, hDepois } = await p.evaluate(() => ({ setCount: window.__setCount, hDepois: history.length }));
  ok(setCount === 0 && hDepois === hAntes, 'redesenhar() da sincronização não regrava gdv.tela nem empilha no history', { setCount, hAntes, hDepois });

  console.log('6) sem permissão vai para Módulos; senhalink não é salvo; sair limpa gdv.tela');
  await p.evaluate(async () => {
    await Store.setMeta('permissoes', { veiculos: true, tf: false, pce: true, educacao: true, escala: false });
    sessionStorage.setItem('gdv.tela', JSON.stringify({ v: 'tf', e: null, m: 'tf' }));
  });
  await p.reload();
  await p.waitForSelector('.modulo[data-v=pce]');
  ok(await p.evaluate(() => VIEW === 'modulos'), 'módulo sem permissão ao recarregar vai para Módulos');

  // link de senha tem prioridade e não grava senhalink em gdv.tela
  await p.evaluate(() => {
    sessionStorage.setItem('gdv.tela', JSON.stringify({ v: 'config', e: null, m: 'hub' }));
    location.hash = '#senha=abc123456';
  });
  await p.waitForSelector('#linkSenha, #fSenhaLink');
  const salvaLink = await p.evaluate(() => sessionStorage.getItem('gdv.tela'));
  ok(salvaLink && JSON.parse(salvaLink).v === 'config', 'senhalink não sobrescreve gdv.tela', salvaLink);
  await p.evaluate(() => history.replaceState(null, '', location.pathname + location.search));

  // sair limpa gdv.tela e recarregar mostra login
  await p.evaluate(async () => {
    sessionStorage.setItem('__teste_saiu', '1');
    sessionStorage.setItem('gdv.tela', JSON.stringify({ v: 'config', e: null, m: 'hub' }));
    await Sync.sair();
  });
  const aposSair = await p.evaluate(() => sessionStorage.getItem('gdv.tela'));
  ok(aposSair === null, 'Sync.sair() limpa gdv.tela', aposSair);
  await p.reload();
  await p.waitForSelector('#fEntrar');
  ok(await p.locator('#fEntrar').count() === 1, 'sessão encerrada vai para a tela de entrada ao recarregar');

  ok(p.err.length === 0, 'sem erros de console/página', p.err);
  console.log('OK');
  await b.close();
})().catch(e => { console.error('FALHOU', e.message); process.exit(1); });
