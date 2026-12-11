const amb = require('./lib/amb');
const sincronizar = require('./lib/sincronizar');
const { chromium } = require('playwright-core');
const assert = require('assert');
const U = require('./lib/usuarios');
(async () => {
  const b = await amb.lancar();
  const FU = await U.fiscal('Fiscal Fim a Fim'), TOKEN = FU.token;   // só o token no aparelho (sem nome): o Fiscal 1 do turno fica editável
  const ctx = await b.newContext({ viewport: { width: 400, height: 800 }, permissions: ['geolocation'], geolocation: { latitude: -3.1190275, longitude: -60.0217314, accuracy: 12 } });
  const page = await ctx.newPage();
  await page.clock.install();   // relógio do navegador: o fim do turno só precisa passar 1 minuto (sem esperar de verdade)
  const erros = []; page.on('pageerror', e => erros.push(e.message)); page.on('console', m => m.type() === 'error' && erros.push(m.text()));
  page.on('dialog', d => d.accept());
  const dump = async () => (await fetch(amb.API + '/__dump')).json();
  await ctx.addInitScript(() => { if (window !== window.top) { window.print = () => { window.top.__prints = window.top.__prints || []; window.top.__prints.push(document.body.innerText.replace(/\s+/g, ' ')); window.top.__titulo = window.top.document.title; }; } });
  await ctx.addInitScript(t => { try { if (!localStorage.getItem('gdv.key')) { localStorage.setItem('gdv.url', window.__GDV_API); localStorage.setItem('gdv.key', t); } } catch (e) {} }, TOKEN);
  await fetch(amb.API + '/__off');                      // começa SEM servidor
  await page.goto(amb.APP);
  await page.waitForSelector('.modulo'); console.log('módulos após ativar:', await page.locator('.modulo').count(), '| nav:', (await page.$$eval('#nav button', bs => bs.map(x => x.textContent.trim()))).join(' / '));
  await page.click('.modulo[data-v=home]'); await page.waitForSelector('#fTurno');
  // configura sync (servidor fora do ar) – só salva
  await page.evaluate(t => { localStorage.setItem('gdv.url', window.__GDV_API); localStorage.setItem('gdv.key', t); }, TOKEN);
  await page.fill('#nTF', '7'); let t0; await page.selectOption('#nPosto', 'Fixa'); 
  await page.selectOption('#nLocal', 'BVA - CEASA'); 
  await page.click('#fTurno button[type=submit]');
  console.log('sem fiscal ->', await page.textContent('#toast'));
  await page.fill('#nFiscal1', 'Joao'); await page.click('#fTurno button[type=submit]');
  console.log('nome curto ->', await page.textContent('#toast'));
  await page.fill('#nFiscal1', 'João  Silva');
  console.log('campo Fiscal 2 (o colega entra com o próprio login)?', await page.locator('#nFiscal2').count());
  await page.click('#fTurno button[type=submit]'); await page.waitForSelector('.contador');
  // registra 3 veículos
  for (const [pl, tipo] of [['ABC1D23', 'PA'], ['XYZ9K88', 'ON'], ['QQQ1A11', 'CC']]) {
    await page.evaluate(() => { const f = document.querySelector('#fVeic'); if (f) f.dataset.velho = '1'; });
    await page.click('nav [data-v=registrar]');
    await page.waitForFunction(() => { const f = document.querySelector('#fVeic'); return f && !f.dataset.velho && document.querySelector('#placa') && document.querySelector('#placa').value === ''; });
    await page.fill('#placa', pl.toLowerCase()); await page.check(`input[value=${tipo}]`);
    await page.evaluate(() => { const f = document.querySelector('#fVeic'); if (f) f.dataset.velho = '1'; });
    await page.click('#fVeic > button');
    await page.waitForFunction(p => document.querySelector('#toast').textContent.includes(p), pl, {timeout:4000}).catch(async e => { console.log('TOAST=', await page.textContent('#toast'), 'URL erros=', erros); throw e; });
    await page.waitForFunction(() => { const f = document.querySelector('#fVeic'); return f && !f.dataset.velho; }).catch(() => {});
  }
  // edita um e exclui outro
  await page.click('nav [data-v=lista]'); await page.waitForSelector('.item');
  assert.equal(await page.locator('.item').count(), 3);
  await page.locator('[data-del]').first().click(); await page.waitForFunction(() => document.querySelectorAll('.item').length === 2);
  await page.locator('[data-edit]').first().click(); await page.waitForSelector('#fVeic');
  await page.fill('#obs', 'carga de frutas'); await page.click('#fVeic > button'); await page.waitForSelector('.item');
  console.log('offline: 2 veículos ativos, pendentes ->', (await page.locator('.pend').count()));
  // resumo (dentro da aba Turno)
  await page.click('nav [data-v=home]'); await page.waitForSelector('[data-go=resumo]'); await page.click('[data-go=resumo]'); await page.waitForSelector('.total');
  console.log('resumo total:', (await page.textContent('.total')).replace(/\s+/g, ' '));
  // ficha (turno aberto) e encerramento
  const docs = {};
  const cap = async (sel) => { await page.click(sel); await page.waitForFunction(() => window.__prints && window.__prints.length > 0, null, { timeout: 8000 });
    return page.evaluate(() => { const t = window.__prints.pop(); window.__prints.length = 0; return t; }); };
  assert.equal(await page.locator('[data-doc=termo]').count(), 0, 'Termo não deve aparecer antes de encerrar');
  docs.ficha = await cap('[data-doc=ficha]');
  await page.clock.fastForward(61000);                                // garante fim > início (o app grava HH:MM)
  await page.click('#encerrar'); await page.waitForSelector('[data-doc=termo]');
  console.log('tela encerrado:', (await page.textContent('main')).replace(/\s+/g, ' ').slice(0, 120), '| início capturado:', t0);
  t0 = await page.evaluate(async () => { const ts = await Store.todos('turnos'); return ts.sort((a, b) => b.criadoEm - a.criadoEm)[0].inicio; });   // início real gravado pelo app
  docs.termo = await cap('[data-doc=termo]');
  const m = docs.termo.match(/das (\d\d:\d\d) às (\d\d:\d\d) hora\(s\)/); console.log('TERMO horários:', m && m[1], m && m[2]);
  assert.equal(m[1], t0); assert.ok(m[2] > m[1]);
  // coordenadas NÃO podem aparecer em nenhuma tela do app
  const vazou = async pg => { const t = await pg.evaluate(() => document.body.innerText); return /-3\.1190|-60\.0217|📍 (Início|Encerramento|Local)|Local de início/.test(t); };
  const telas = {}; telas.encerrado = await vazou(page);
  for (const v of ['home', 'registrar', 'lista', 'historico', 'config']) {
    if (v === 'config') { await page.click('nav [data-v=modulos]'); await page.waitForSelector('.modulo'); }
    await page.evaluate(() => { const f = document.querySelector('#fTurno'); if (f) f.dataset.velho = '1'; });
    await page.click(`nav [data-v=${v}]`);
    if (v === 'historico') await page.waitForSelector('#hOut .kpis');
    else if (v === 'config') await page.waitForSelector('#cEst');
    else await page.waitForFunction(() => document.querySelector('#fTurno') && !document.querySelector('#fTurno[data-velho]'));
    telas[v] = await vazou(page);
  }
  console.log('coordenadas visíveis em alguma tela? ->', JSON.stringify(telas));
  assert.ok(!Object.values(telas).some(Boolean), 'coordenadas não devem aparecer no app');
  assert.equal(await page.locator('#reabrir').count(), 0, 'não deve haver botão de reabrir');
  assert.ok(docs.termo.includes('-3.11903, -60.02173'), 'Termo deve ter a coordenada final');
  console.log('título na impressão:', await page.evaluate(() => window.__titulo), '| título depois:', await page.evaluate(() => document.title));
  console.log('TERMO:', docs.termo.match(/Foram fiscalizados .*?orientadas\)/)?.[0]);
  console.log('FICHA tem placas:', /ABC1D23|XYZ9K88|QQQ1A11/.test(docs.ficha), '| total:', docs.ficha.match(/Total de ve.culos parados:\s*(\d+)/)?.[1]);
  // servidor ainda vazio?
  console.log('servidor off, linhas na planilha:', (await dump().catch(() => 'sem resposta (esperado)')));
  // volta a internet → sincroniza
  await fetch(amb.API + '/__on');
  await page.evaluate(() => Sync.sincronizar()); await page.click('nav [data-v=modulos]'); await page.click('nav [data-v=config]'); console.log('botão sincronizar existe?', await page.locator('#cSync').count(), '| campos URL/chave visíveis?', await page.locator('#cUrl, #cKey').count());
  await page.waitForFunction(() => /pendentes de envio: 0/.test((document.querySelector('#cEst')?.textContent || '')), null, { timeout: 8000 }).catch(async e => { console.log('EST=', await page.textContent('#cEst'), await page.textContent('#toast'), erros); throw e; });
  const s = await dump();
  console.log('cabeçalho Turnos:', JSON.stringify(s.T[0].slice(13)));
  console.log('linha antiga preservada:', JSON.stringify(s.T[1].slice(0, 6)));
  console.log('planilha Turnos (novo):', JSON.stringify(s.T[2]));
  console.log('planilha Veiculos linhas:', s.V.length - 1, '| excluídos:', s.V.slice(1).filter(r => r[7] === 1).length);
  // segundo aparelho: contexto limpo, baixa tudo da planilha
  const c2 = await b.newContext(); const p2 = await c2.newPage(); p2.on('dialog', d => d.accept());
  await p2.goto(amb.APP);
  await p2.evaluate(t => { localStorage.setItem('gdv.url', window.__GDV_API); localStorage.setItem('gdv.key', t); }, TOKEN);
  await p2.reload(); await p2.waitForSelector('.modulo'); await p2.click('.modulo[data-v=home]');
  await p2.click('nav [data-v=historico]');
  await p2.waitForFunction(() => /veículos/.test(document.querySelector('#hOut')?.textContent || '') && document.querySelector('.kpi b')?.textContent !== '0', null, { timeout: 10000 });
  console.log('aparelho 2 histórico KPIs:', (await p2.locator('.kpi').allTextContents()).join(' | '));
  // limpar histórico no aparelho 2 (tudo sincronizado)
  await p2.click('nav [data-v=historico]'); await p2.waitForSelector('#limpar');
  await p2.waitForFunction(() => document.querySelector('.kpi b')?.textContent !== '0', null, { timeout: 8000 });
  await p2.click('#limpar'); await p2.waitForFunction(() => document.querySelector('.kpi b')?.textContent === '0', null, { timeout: 8000 });
  console.log('após limpar: KPIs =', (await p2.locator('.kpi').allTextContents()).join(' | '));
  await sincronizar(p2);
  await p2.click('nav [data-v=lista]'); await p2.click('nav [data-v=historico]'); await p2.waitForSelector('#limpar');
  console.log('após novo sync, histórico volta? KPIs =', (await p2.locator('.kpi').allTextContents()).join(' | '));
  console.log('planilha intacta: veículos =', ((await dump()).V.length - 1));
  // GPS negado: turno deve iniciar mesmo assim
  const c3 = await b.newContext({ permissions: [] }); const p3 = await c3.newPage(); p3.on('dialog', d => d.accept());
  await p3.goto(amb.APP); await p3.waitForSelector('#fEntrar');
  console.log('sem entrar -> formulário de turno?', await p3.locator('#fTurno').count(), '| texto antigo presente?', (await p3.textContent('main')).includes('ficam salvos'));
  await p3.evaluate(t => { localStorage.setItem('gdv.url', window.__GDV_API); localStorage.setItem('gdv.key', t); }, TOKEN);
  await p3.reload(); await p3.waitForSelector('.modulo'); await p3.click('.modulo[data-v=home]'); await p3.waitForSelector('#fTurno');
  await p3.fill('#nTF', '9'); await p3.selectOption('#nPosto', 'Móvel'); await p3.fill('#nLocal', 'X'); await p3.fill('#nUnidade', 'MANAUS'); await p3.fill('#nFiscal1', 'Pessoa Ficticia Alfa');
  await p3.click('#fTurno button[type=submit]'); await p3.waitForSelector('.contador', { timeout: 20000 });
  console.log('GPS negado -> turno iniciou | toast:', (await p3.textContent('#toast')).slice(0, 60));
  // ---------- entrar com matrícula e senha (tela real, servidor real) ----------
  const URLGS = /sync: \{ url: '([^']+)'/.exec(require('fs').readFileSync(require('path').join(amb.RAIZ, 'web/js/config.js'), 'utf8'))[1];   // endereço oficial do config.js
  const rota = async pg => pg.route(URLGS, async route => {
    const r = await fetch(amb.API + '/', { method: 'POST', body: route.request().postData() });
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  const nomeF = 'Maria das Graças Souza';
  const cm = await U.criar(nomeF);
  const c6 = await b.newContext({ permissions: ['geolocation'], geolocation: { latitude: -3.1, longitude: -60.0, accuracy: 10 } });
  const p6 = await c6.newPage(); p6.on('dialog', d => d.accept()); await rota(p6);
  await p6.goto(amb.APP); await p6.waitForSelector('#fEntrar');
  console.log('sem acesso -> formulário de turno?', await p6.locator('#fTurno').count(), '| campo do código de ativação?', await p6.locator('#fAtivar, #aCod').count());
  await p6.fill('#eMat', cm.usuario.matricula); await p6.fill('#eSenha', 'senha-errada-1'); await p6.click('#fEntrar button:not([type=button])');
  await p6.waitForFunction(() => document.querySelector('#toast').textContent.includes('incorreta'), null, { timeout: 8000 });
  console.log('senha errada ->', await p6.textContent('#toast'));
  await p6.fill('#eSenha', cm.senhaProvisoria); await p6.click('#fEntrar button:not([type=button])');
  await p6.waitForSelector('#fTrocarSenha', { timeout: 8000 });
  console.log('senha provisória -> troca obrigatória; módulos antes da troca:', await p6.locator('.modulo').count());
  await p6.fill('#tNova', U.SENHA); await p6.fill('#tRepete', U.SENHA); await p6.click('#fTrocarSenha button:not([type=button])');
  await p6.waitForSelector('.modulo', { timeout: 8000 }); console.log('após trocar a senha -> tela de módulos:', (await p6.locator('.modulo b').allTextContents()).join(' | '));
  await p6.click('.modulo[data-v=home]'); await p6.waitForSelector('#fTurno', { timeout: 8000 }); await p6.waitForSelector('#nFiscal1');
  console.log('após entrar -> Fiscal 1:', await p6.inputValue('#nFiscal1'), '| somente leitura:', await p6.getAttribute('#nFiscal1', 'readonly') !== null, '| formulário de entrada some:', await p6.locator('#fEntrar').count() === 0);
  assert.ok(await p6.evaluate(() => /^u\.[0-9a-f]{64}$/.test(localStorage.getItem('gdv.key'))), 'a credencial guardada é o token de sessão');
  await p6.fill('#nTF', '21'); await p6.selectOption('#nPosto', 'Móvel'); await p6.fill('#nLocal', 'BR-174'); await p6.fill('#nUnidade', 'MANAUS');
  await p6.click('#fTurno button[type=submit]'); await p6.waitForSelector('.contador');
  await p6.click('nav [data-v=registrar]'); await p6.waitForFunction(() => VIEW === 'registrar' && document.querySelector('#placa') && document.querySelector('#placa').value === ''); await p6.fill('#placa', 'MMM1A11'); await p6.click('#fVeic > button');
  await p6.waitForFunction(() => document.querySelector('#toast').textContent.includes('registrado'));
  await sincronizar(p6);
  const d2 = await dump();
  const linhaT = d2.T.find(r => r[1] === 'TF-021-' + 'B-2026' || String(r[1]).startsWith('TF-021'));
  console.log('planilha: turno do fiscal -> fiscal:', linhaT && linhaT[6], '| usuario:', linhaT && linhaT[linhaT.length - 1]);
  console.log('planilha: veículo -> usuario:', d2.V.find(r => r[3] === 'MMM1A11')?.slice(-1)[0]);
  // revogação: a gerência encerra a sessão; o app pede para entrar de novo e o que estava pendente continua no aparelho
  await p6.evaluate(() => Store.salvar('veiculos', { id: 'v-pendente-rev', turnoId: 'x', placa: 'PEN1D11', tipo: 'PA', pessoas: 1, criadoEm: Date.now(), atualizadoEm: Date.now(), pendente: 1 }));
  await U.revogar(cm.usuario.id);
  await sincronizar(p6);
  await p6.click('nav [data-v=modulos]').catch(() => {}); await p6.waitForSelector('#fEntrar');
  console.log('após revogar -> selo:', await p6.textContent('#sync'), '| cartão:', (await p6.locator('.card.aviso h3').first().textContent()), '| pendente guardado:', await p6.evaluate(async () => !!(await Store.obter('veiculos', 'v-pendente-rev'))));
  assert.ok(await p6.evaluate(async () => !!(await Store.obter('veiculos', 'v-pendente-rev'))), 'revogado: o registro pendente continua no aparelho');
  assert.ok(await p6.locator('#fAtivar, #aCod').count() === 0, 'sem campo de código de ativação');
  // bloqueio por tentativas
  const c8 = await b.newContext(); const p8 = await c8.newPage(); await rota(p8);
  await p8.goto(amb.APP); await p8.waitForSelector('#fEntrar');
  const cb = await U.criar('Carlos Eduardo Lima');
  for (let i = 0; i < 10; i++) {
    await p8.fill('#eMat', cb.usuario.matricula); await p8.fill('#eSenha', 'errada-numero-' + i);
    await Promise.all([p8.waitForResponse(r => r.url() === URLGS && r.request().method() === 'POST'), p8.click('#fEntrar button:not([type=button])')]);
  }
  await p8.fill('#eMat', cb.usuario.matricula); await p8.fill('#eSenha', cb.senhaProvisoria);
  await Promise.all([p8.waitForResponse(r => r.url() === URLGS && r.request().method() === 'POST'), p8.click('#fEntrar button:not([type=button])')]);
  await p8.waitForFunction(() => /Muitas tentativas/.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 5000 });
  console.log('após 10 erros, senha CERTA ->', await p8.textContent('#toast'));
  assert.ok(/Muitas tentativas/.test(await p8.textContent('#toast')), 'depois de 10 erros nem a senha certa entra');
  // chave errada
  const r = await fetch(amb.API + '/', { method: 'POST', body: JSON.stringify({ action: 'sync', key: 'x' }) }).then(r => r.json());
  console.log('chave errada ->', JSON.stringify(r));
  // offline reload (service worker)
  await page.goto(amb.APP);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => page.reload().then(() => page.evaluate(() => navigator.serviceWorker.ready)));
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector('nav');
  console.log('abre offline (SW): ok; sync badge =', await page.textContent('#sync'));
  console.log('erros de console/página:', erros.filter(e => !/Failed to load resource|net::ERR|Failed to fetch/.test(e)));
  await b.close();
})().catch(e => { console.error('FALHOU', e); process.exit(1); });
