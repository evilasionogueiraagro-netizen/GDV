const { abrirAba } = require('./lib/painel-nav');
const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// O mesmo login com a barreira aberta em dois aparelhos (o PC e o celular da BVA). App: o segundo aparelho já abre no turno em
// andamento (sem formulário de novo turno); os veículos dos dois vão para o mesmo turno (uma linha em Turnos). Painel: turnos do mesmo login na mesma barreira com
// horários sobrepostos (lançados antes desta mudança) são uma barreira em andamento só, com os veículos somados, e o "Encerrar turno"
// encerra os dois. Dados fictícios.
const { API, PAINEL: WEB, APP } = amb;
const post = b => fetch(API + '/', { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const get = p => fetch(API + p).then(r => r.json());
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (c || x === undefined ? '' : ' → ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500))); if (!c) falhas++; };
const M = ms => new Date(ms - 4 * 3600e3), diaM = ms => M(ms).toISOString().slice(0, 10), hmM = ms => M(ms).toISOString().slice(11, 16);
const aba = async n => { const rows = await get('/__aba?nome=' + n); const cab = rows[0]; return rows.slice(1).map(r => Object.fromEntries(cab.map((c, i) => [c, r[i]]))); };

(async () => {
  const b = await amb.lancar();
  try {
    const F = await U.fiscal('Fulano Ficticio Teste');
    const e2 = await post({ action: 'entrar', matricula: F.matricula, senha: F.senha, aplicativo: 'campo', aparelhoId: 'aparelho-teste-pc-' + process.pid });
    ok(e2.ok, 'o mesmo login entra no segundo aparelho', e2.erro);
    const abrirApp = async ls => {
      const c = await b.newContext({ viewport: { width: 400, height: 860 }, timezoneId: 'America/Manaus', permissions: ['geolocation'], geolocation: { latitude: -3.1190, longitude: -60.0217, accuracy: 10 } });
      await c.route(u => !/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(String(u)), r => r.abort());
      await c.addInitScript(i => { if (!localStorage.getItem('gdv.key')) { localStorage.setItem('gdv.url', window.__GDV_API); Object.entries(i).forEach(([k, v]) => localStorage.setItem(k, v)); } }, ls);
      const p = await c.newPage(); p.erros = []; p.on('pageerror', e => p.erros.push(e.message)); p.on('dialog', d => d.accept());
      await p.goto(APP); await p.waitForSelector('.modulo'); await p.evaluate(() => Sync.sincronizar());
      await p.click('.modulo[data-v=home]'); return p;
    };
    const registrar = async (p, placa) => { await p.click('nav [data-v=registrar]'); await p.waitForSelector('#fVeic'); await p.fill('#placa', placa); await p.click('#fVeic > button'); await p.waitForTimeout(500); };
    const sinc = p => p.evaluate(() => Sync.sincronizar());

    console.log('1) app: o segundo aparelho abre direto no turno em andamento');
    const cel = await abrirApp(F.ls);
    await cel.waitForSelector('#fTurno'); await cel.fill('#nTF', '7'); await cel.selectOption('#nPosto', 'Fixa'); await cel.selectOption('#nLocal', 'BVA - CEASA');
    await cel.click('#fTurno button[type=submit]'); await cel.waitForSelector('#encerrar');
    await registrar(cel, 'ABC1D23'); await sinc(cel);
    const pc = await abrirApp({ ...F.ls, 'gdv.key': e2.token });
    await pc.waitForSelector('#encerrar', { timeout: 10000 }).catch(() => {});
    ok(await pc.locator('#encerrar').count() === 1 && !(await pc.locator('#fTurno').count()) && /BVA - CEASA/.test(await pc.textContent('main')) && !/Continuar neste turno/.test(await pc.textContent('main')),
      'PC: abre no turno em andamento do celular (sem "Iniciar turno" nem botão de continuar)', await pc.textContent('main'));
    await registrar(pc, 'ABC1D24'); await sinc(pc); await sinc(cel);
    await cel.click('nav [data-v=home]'); await cel.waitForSelector('.contador h1');
    ok((await cel.textContent('.contador h1')).trim() === '2', 'celular: o turno mostra os 2 veículos (1 de cada aparelho)', await cel.textContent('.contador h1'));
    await pc.click('nav [data-v=home]'); await pc.waitForSelector('.contador h1');
    ok((await pc.textContent('.contador h1')).trim() === '2', 'PC: o mesmo turno com os 2 veículos', await pc.textContent('.contador h1'));
    const ts = (await aba('Turnos')).filter(t => t.usuario === F.nome), vs = await aba('Veiculos');
    ok(ts.length === 1 && vs.filter(v => v.turnoId === ts[0].id).length === 2, 'planilha: 1 turno com os 2 veículos', [ts.length, vs.filter(v => ts[0] && v.turnoId === ts[0].id).length]);

    console.log('1b) app: versão na tela de Status');
    const status = async () => { await pc.click('nav [data-v=modulos]'); await pc.click('[data-v=config]'); await pc.waitForSelector('#cVer');
      await pc.waitForFunction(() => !/conferindo/.test(document.querySelector('#cVer').textContent), null, { timeout: 8000 }).catch(() => {}); return pc.textContent('main'); };
    let st = await status();
    ok(/Versão do app:\s*v13\s*· atualizada/.test(st), 'Status: versão do app em uso e "atualizada"', st);
    // a publicação nova: o arquivo de versão no servidor muda (a requisição passa pelo service worker; troca-se a resposta na página)
    await pc.evaluate(() => { const f0 = window.fetch; window.__fetch0 = f0;
      window.fetch = (u, o) => /js\/versao\.js/.test(String(u)) ? Promise.resolve(new Response("const VERSAO_APP = 'gdv-abc1234';", { status: 200 })) : f0(u, o); });
    st = await status();
    ok(/há versão nova \(abc1234\)/.test(st) && await pc.locator('#cVerAtualizar').count() === 1, 'publicada outra versão: "há versão nova" com o botão Atualizar agora', st);
    await pc.evaluate(() => { window.fetch = window.__fetch0; }); await pc.click('nav [data-v=modulos]'); await pc.click('.modulo[data-v=home]');

    console.log('2) app: encerrou num aparelho, o outro sai do turno');
    await cel.click('#encerrar'); await cel.waitForSelector('[data-doc=termo]'); await sinc(cel); await sinc(pc);
    await pc.click('nav [data-v=home]'); await pc.waitForSelector('#fTurno', { timeout: 8000 }).catch(() => {});
    ok(await pc.locator('#fTurno').count() === 1 && /encerrado fora deste aparelho/.test(await pc.textContent('main')), 'PC: aviso de turno encerrado e formulário de novo turno', await pc.textContent('main'));

    console.log('2b) app: novo turno com o mesmo nº na mesma BVA vira a letra seguinte');
    await cel.click('[data-go=home]'); await cel.waitForSelector('#fTurno'); await cel.fill('#nTF', '7'); await cel.selectOption('#nPosto', 'Fixa'); await cel.selectOption('#nLocal', 'BVA - CEASA');
    await cel.click('#fTurno button[type=submit]'); await cel.waitForSelector('#encerrar');
    ok(/TF-007-B-/.test(await cel.textContent('main')), 'mesmo nº 7 na BVA - CEASA depois do turno A: TF-007-B', (await cel.textContent('main')).slice(0, 200));
    await cel.click('#encerrar'); await cel.waitForSelector('[data-doc=termo]'); await sinc(cel);

    console.log('3) painel: dois turnos do mesmo login abertos na mesma barreira contam como um');
    const K = await amb.carga(), AG = Date.now(), ini1 = AG - 3 * 3600e3, ini2 = AG - 40 * 60e3;
    const T = (id, ini) => ({ id, numeroTF: 'TF-' + id, data: diaM(ini), letra: 'A', inicio: hmM(ini), fim: '', fiscal: 'Beltrano Ficticio Teste', local: 'BVA - JUNDIÁ', unidade: 'BVA - JUNDIÁ',
      posto: 'Fixa', encerrado: 0, criadoEm: ini, atualizadoEm: ini, latIni: '-1.0', lngIni: '-60.5', precIni: '9' });
    const V = (id, turnoId) => ({ id, turnoId, hora: hmM(AG - 10 * 60e3), placa: 'ABC1D' + id.slice(-2), tipo: 'PA', pessoas: 1, obs: '', excluido: 0, criadoEm: AG, atualizadoEm: AG });
    // troca de turno no Aeroporto: o turno de ontem (20 h atrás) foi encerrado há 6 h, 2 h depois de o turno novo (8 h atrás) ser aberto
    const iniV = AG - 20 * 3600e3, iniN = AG - 8 * 3600e3, fimV = AG - 6 * 3600e3;
    const TA = (id, ini, extra) => ({ ...T(id, ini), local: 'BVA - AEROPORTO', unidade: 'BVA - AEROPORTO', ...extra });
    const r = await post({ action: 'sync', key: K, since: 0, turnos: [T('dj1', ini1), T('dj2', ini2), TA('da1', iniV, { fim: hmM(fimV), encerrado: 1, atualizadoEm: fimV }), TA('da2', iniN)],
      veiculos: [V('vj11', 'dj1'), V('vj12', 'dj1'), V('vj21', 'dj2'), V('va11', 'da1'), V('va21', 'da2')] });
    ok(r.ok, 'dois turnos abertos na BVA - JUNDIÁ (mesmo login) e uma troca de turno na BVA - AEROPORTO', r.erro);
    const c = await b.newContext({ viewport: { width: 1366, height: 900 }, timezoneId: 'America/Manaus' });
    await c.route(u => !/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(String(u)), rt => rt.abort());
    await c.addInitScript(t => { if (!sessionStorage.getItem('__init')) { sessionStorage.setItem('__init', 1); localStorage.setItem('gdv.url', window.__GDV_API);
      localStorage.setItem('gdv.painel.token', t); localStorage.setItem('gdv.painel.nome', 'Carga Dados Teste'); } }, K);
    const p = await c.newPage(), err = []; p.on('pageerror', e => err.push(e.message)); p.on('dialog', d => d.accept());
    await p.goto(WEB); await p.waitForSelector('#pn-conteudo .pn-kpi', { timeout: 20000 }); await p.waitForTimeout(500);
    const cards = await p.$$eval('.pn-vivo .pn-vivo-item', x => x.map(e => ({ id: e.dataset.turno, txt: e.textContent.replace(/\s+/g, ' ') })));
    const jun = cards.filter(x => /JUNDIÁ/.test(x.txt));
    ok(jun.length === 1 && jun[0].id === 'dj1' && /\b3\s*veículos/.test(jun[0].txt), 'Visão geral: um cartão da BVA - JUNDIÁ, com os 3 veículos dos dois turnos', cards);
    const aer = cards.filter(x => /AEROPORTO/.test(x.txt));
    ok(aer.length === 1 && aer[0].id === 'da2' && /\b1\s*veículo/.test(aer[0].txt) && !/mais de 12 h/.test(aer[0].txt),
      'troca de turno: só o turno novo do Aeroporto em andamento (o de ontem, encerrado, não entra nem vira "aberta há mais de 12 h")', aer);
    const kpi = await p.evaluate(() => { const k = [...document.querySelectorAll('#pn-conteudo .pn-kpi')].find(k => /Barreiras em andamento agora/.test(k.textContent)); return k && k.querySelector('.pn-kpi-val').textContent.trim(); });
    ok(kpi === '2', '"Barreiras em andamento agora" = 2 (Jundiá e Aeroporto: o turno da CEASA foi encerrado)', kpi);
    await p.click('[data-encerrar=dj1]'); await p.waitForSelector('#pn-encerrar[open]'); await p.fill('#pn-enc-fim', hmM(AG - 60 * 60e3));
    await p.click('#pn-enc-ok'); await p.waitForSelector('#pn-toast.on', { timeout: 10000 });
    const tj = (await aba('Turnos')).filter(t => /^dj/.test(t.id));
    ok(tj.length === 2 && tj.every(t => String(t.encerrado) === '1'), 'Encerrar turno encerra os dois turnos da planilha', tj.map(t => [t.id, t.encerrado, t.fim]));
    ok(tj.find(t => t.id === 'dj2').fim === hmM(ini2), 'o turno que começou depois do horário escolhido fecha no próprio início (não vira o dia seguinte)', tj.map(t => [t.id, t.inicio, t.fim]));
    console.log('4) painel → Usuários: versão do app em cada aparelho');
    const rv = await post({ action: 'sync', key: F.token, since: 9e15, turnos: [], veiculos: [], aparelho: { id: 'aparelho-antigo-teste', versao: 'gdv-0000000', plataforma: 'android', standalone: 1, online: 1 } });
    ok(rv.ok, 'um terceiro aparelho do mesmo login manda sinal com uma versão antiga do app', rv.erro);
    await abrirAba(p, 'usuarios'); await p.waitForSelector('#pn-us-lista table', { timeout: 20000 });
    await p.click('#pn-us-lista button[data-us]').catch(() => {}); await p.keyboard.press('Escape').catch(() => {});
    const linha = await p.evaluate(n => { const tr = [...document.querySelectorAll('#pn-us-lista tbody tr')].find(x => x.textContent.includes(n)); return tr ? tr.textContent.replace(/\s+/g, ' ') : ''; }, F.nome);
    ok(/Atualizado/.test(linha) && /Desatualizado/.test(linha) && /v\. 0000000/.test(linha) && /Android/.test(linha), 'linha do usuário: aparelhos atualizados e o antigo como "Desatualizado" (versão e plataforma)', linha);
    { const tx = await p.textContent('#pn-us-lista'); ok(/\d+ aparelho\(s\) com o app desatualizado/.test(tx), 'resumo acima da lista: aparelhos com o app desatualizado', tx.slice(0, 300)); }
    ok(!err.length && !cel.erros.length && !pc.erros.length, 'sem erros de página', err.concat(cel.erros, pc.erros));
  } finally { await b.close(); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exitCode = falhas ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
