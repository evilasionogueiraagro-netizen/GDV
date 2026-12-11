const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// Educação sanitária fora do turno de Fiscalização de Trânsito:
// 1) Turnos novos (inclusive volante em Tabatinga) não têm a caixinha "Só educação sanitária" (soPessoas = 0) e continuam permitindo embarcação (EM).
// 2) Módulo Educação Sanitária sugere local e programa para Tabatinga (CONFIG.volantesSoPessoas) e soma TermosEducacao.pessoas nos agregadores (sem cancelados/excluídos).
// 3) Turnos antigos com soPessoas = 1 e pessoasEducacao continuam abrindo, gerando PDF e somando nos números sem contar em dobro. Dados fictícios.
const { API, APP } = amb;
const get = p => fetch(API + p).then(r => r.json());
const post = b => fetch(API, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const ler = async aba => (await get('/__fn?nome=lerLeitura_&args=' + encodeURIComponent(JSON.stringify([aba])))).r;
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (c || x === undefined ? '' : ' → ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500))); if (!c) falhas++; };
const diaManaus = ms => new Date(ms - 4 * 3600e3).toISOString().slice(0, 10);

(async () => {
  const b = await amb.lancar();
  try {
    const F = await U.fiscal('Fiscal Ficticio Teste', ['campo', 'fiscalizacaoDeTransito', 'termoDeBarreira', 'educacaoSanitaria']);
    const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, timezoneId: 'America/Manaus', permissions: ['geolocation'], geolocation: { latitude: -3.1190, longitude: -60.0217, accuracy: 10 } });
    await ctx.route(u => !/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(String(u)), r => r.abort());
    await ctx.addInitScript(([t, n]) => { try { if (!localStorage.getItem('gdv.key')) { localStorage.setItem('gdv.url', window.__GDV_API); localStorage.setItem('gdv.key', t); localStorage.setItem('gdv.nome', n); localStorage.setItem('gdv.semInstalar', '1'); } } catch (e) {} }, [F.token, 'Fiscal Ficticio Teste']);
    await ctx.addInitScript(() => { if (window !== window.top) window.print = () => { window.top.__prints = window.top.__prints || []; window.top.__prints.push(document.body.innerText.replace(/\s+/g, ' ')); }; });
    const p = await ctx.newPage(); const err = [];
    p.on('pageerror', e => err.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()) && err.push(m.text()));
    p.on('dialog', d => d.accept());
    await p.goto(APP); await p.waitForSelector('.modulo');

    console.log('1) turno volante novo: sem caixinha soPessoas e embarcação (EM) continua disponível');
    await p.click('.modulo[data-v=home]'); await p.waitForSelector('#fTurno');
    await p.fill('#nTF', '3'); await p.selectOption('#nPosto', 'Móvel');
    ok(await p.locator('#nSoPessoas').count() === 0, 'tela Iniciar turno: caixinha "Só educação sanitária" removida');
    await p.fill('#nLocal', 'Porto Hidroviário de Tabatinga');
    await p.fill('#nUnidade', 'TABATINGA');
    await p.click('#fTurno button[type=submit]'); await p.waitForSelector('.contador');
    ok(await p.locator('#pesCont').count() === 0, 'turno volante novo abre no modo normal de veículos (sem contador soPessoas)');
    await p.click('nav [data-v=registrar]'); await p.waitForSelector('#fVeic');
    await p.click('input[name=tipo][value=EM]');
    await p.fill('#embarcacao', 'b/m estrela ficticia');
    await p.fill('#pessoas', '4');
    await p.click('#fVeic button.botao'); await p.waitForTimeout(400);
    ok(/ESTRELA FICTICIA registrada/.test(await p.textContent('#toast')), 'turno móvel normal continua registrando embarcação (tipo EM)', await p.textContent('#toast'));
    await p.click('nav [data-v=home]'); await p.waitForSelector('#encerrar');
    await p.click('#encerrar'); await p.waitForSelector('[data-doc=termo]');
    await p.evaluate(() => Sync.sincronizar()); await p.waitForTimeout(1500);

    const tNovo = (await ler('Turnos')).find(x => x.unidade === 'TABATINGA');
    ok(tNovo && Number(tNovo.soPessoas) === 0 && Number(tNovo.pessoasEducacao) === 0, 'turno novo gravado com soPessoas = 0 e pessoasEducacao = 0', tNovo);

    console.log('2) Educação Sanitária: sugestão de Tabatinga (local e monilíase) + gravação de termo');
    await p.click('nav [data-v=modulos]'); await p.waitForSelector('.modulo[data-v=educacao]');
    await p.click('.modulo[data-v=educacao]'); await p.waitForSelector('#eduServForm, [data-edu=novo]');
    if (await p.locator('#eduServForm').count()) {
      await p.fill('#edu-s-nome', 'Fiscal Ficticio Teste');
      await p.selectOption('#edu-s-cargo', { index: 1 });
      await p.selectOption('#edu-s-lotacao', 'Tabatinga');
      await p.click('#edu-s-salvar'); await p.waitForSelector('[data-edu=novo]');
    }
    await p.click('[data-edu=novo]'); await p.waitForSelector('#eduForm');
    await p.selectOption('#edu-municipio', 'Tabatinga'); await p.waitForTimeout(200);
    const locSug = await p.inputValue('#edu-local');
    const monMarcada = await p.evaluate(() => [...document.querySelectorAll('input[name="edu-programa"]:checked')].some(cb => /Monil/i.test(cb.value)));
    ok(/Porto Hidroviário de Tabatinga/.test(locSug) && monMarcada, 'Educação Sanitária em Tabatinga sugere local do porto e marca Monilíase', { locSug, monMarcada });
    await p.selectOption('#edu-medida', { index: 1 });
    await p.check('input[name="edu-publico"]');
    await p.fill('#edu-descricao', 'Orientação educativa fictícia no porto.');
    await p.fill('#edu-pessoas', '18');
    await p.click('#edu-gravar'); await p.waitForSelector('#edu-termo');

    // Segundo termo cancelado (99 pessoas) não deve entrar em nenhum somatório
    const hoje = diaManaus(Date.now());
    const regCanc = {
      id: 'edu-cancelado-tab', unidade: 'TABATINGA', ano: Number(hoje.slice(0, 4)), numero: 99, numeroTxt: `099.${hoje.slice(0, 4)}.TABATINGA`,
      data: hoje, hora: '10:00', municipio: 'Tabatinga', local: 'Porto Hidroviário de Tabatinga', tipoMedida: 'Palestra',
      publicoAlvo: ['Produtores'], programas: ['Monilíase do Cacaueiro e Cupuaçuzeiro'], descricao: 'Termo cancelado fictício.',
      pessoas: 99, folders: 0, servidor: 'Fiscal Ficticio Teste', cargo: 'Fiscal', lotacao: 'Tabatinga'
    };
    const rCanc = await post({ action: 'educacaoRegistrar', key: F.token, registro: regCanc });
    ok(rCanc.ok, 'termo auxiliar gravado para testar exclusão de cancelados', rCanc);
    await post({ action: 'sync', key: F.token, since: 0, termosEducacao: [{ ...regCanc, cancelado: 1, motivoCancel: 'Teste de cancelamento', atualizadoEm: Date.now() + 5000 }] });

    console.log('3) turno antigo (soPessoas = 1, pessoasEducacao = 12) continua abrindo, gerando PDF e contando');
    const tAntigoId = 'turno-antigo-tabatinga';
    const rAnt = await post({ action: 'sync', key: F.token, since: 0, turnos: [{
      id: tAntigoId, numeroTF: `TF-099-A-${hoje.slice(0, 4)}`, data: hoje, letra: 'A', posto: 'Móvel', inicio: '08:00', fim: '12:00',
      fiscal: 'Fiscal Ficticio Teste', local: 'Porto Hidroviário de Tabatinga', unidade: 'TABATINGA', semPlaca: 1, encerrado: 1,
      soPessoas: 1, pessoasEducacao: 12, criadoEm: Date.now() - 3600000, atualizadoEm: Date.now() - 1800000
    }] });
    ok(rAnt.ok, 'turno antigo com soPessoas=1 e pessoasEducacao=12 gravado no servidor', rAnt);
    await p.evaluate(async () => { await Sync.sincronizar(); }); await p.waitForTimeout(1000);
    await p.click('nav [data-v=modulos]'); await p.waitForSelector('.modulo[data-v=home]');
    await p.click('.modulo[data-v=home]'); await p.waitForSelector('nav [data-v=historico]');
    await p.click('nav [data-v=historico]'); await p.waitForSelector('[data-doc=termo]');
    await p.evaluate(() => { window.__prints = []; });
    const btnAnt = p.locator(`[data-doc=termo][data-id="${tAntigoId}"]`);
    ok(await btnAnt.count() === 1, 'turno antigo aparece no histórico com botão do Termo');
    await btnAnt.click();
    await p.waitForFunction(() => window.__prints && window.__prints.length, null, { timeout: 8000 });
    const termoAnt = await p.evaluate(() => window.__prints[0]);
    ok(/Foram realizadas 12 ações de educação sanitária \(pessoas orientadas\) sobre a Monilíase do Cacaueiro/.test(termoAnt), 'PDF do turno antigo continua funcionando com as 12 pessoas orientadas', termoAnt.slice(0, 400));

    console.log('4) agregadores (painel, VIGIFITO, dashboard público e convênio 1.9) somam TermosEducacao + turnos antigos sem contar em dobro');
    const adm = await amb.gerente('Gestora Ficticia Teste'), TOK = adm.token;
    const PD = await post({ action: 'painelDados', key: TOK, de: hoje, ate: hoje });
    const pesTermosPD = (PD.termosEducacao || []).reduce((s, r) => s + (Number(r.pessoas) || 0), 0);
    const pesTurnosPD = (PD.turnos || []).reduce((s, t) => s + (Number(t.nPessoas) || 0), 0);
    ok(PD.ok && pesTermosPD === 18 && pesTurnosPD === 16, 'painelDados: 18 pessoas dos TermosEducacao (sem cancelado) + 16 dos turnos (4 embarcação + 12 antigo) = 34', { pesTermosPD, pesTurnosPD });

    const VD = await post({ action: 'painelVigDados', key: TOK, ano: Number(hoje.slice(0, 4)) });
    const X = ((VD.apuracao.porMes || {})['tabatinga-volante'] || {})[hoje.slice(0, 7)] || {};
    ok(X.educacao === 34 && X.pessoas === 34 && X.veiculos === 1 && X.turnos === 2, 'VIGIFITO Tabatinga volante: educação 34 (4 + 12 + 18), 1 embarcação, 2 turnos', X);

    const CA = await post({ action: 'painelConvApuracao', key: TOK, convenio: '991272-2025', de: hoje, ate: hoje });
    const e19 = CA.ok && CA.etapas['1.9'], m19 = e19 && (e19.porMunicipio || [])[0];
    ok(CA.ok && m19 && m19.total.turnos === 2 && m19.total.veiculos === 1 && m19.total.educacao === 34, 'convênio 1.9 (Tabatinga): 2 turnos, 1 embarcação, 34 educação sanitária', m19);

    await post({ action: 'painelPublicoSalvar', key: TOK, config: { ativo: true, titulo: 'Teste', texto: 'Teste', periodos: ['30d'], modos: { mapa: true, numeros: true } } });
    const PUB = await post({ action: 'publicoDados', periodo: '30d' });
    ok(PUB.ok && PUB.ativo && PUB.numeros && PUB.numeros.pessoas === 34, 'dashboard público: total de pessoas = 34 (4 + 12 + 18, sem cancelado)', PUB.numeros);

    ok(!err.length, 'sem erros de página', err);
  } finally { await b.close(); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exitCode = falhas ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
