// Dados do servidor uma vez só (aba Status) compartilhados por todos os módulos (PCE, Educação Sanitária) e editáveis por documento. Dados fictícios.
const amb = require('./lib/amb');
const U = require('./lib/usuarios');
const { API, APP } = amb;
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (!c && x !== undefined ? ' -> ' + JSON.stringify(x) : '')); if (!c) falhas++; };
const aba = async nome => { const l = await (await fetch(API + '/__aba?nome=' + nome)).json(); if (!l) return []; return l.slice(1).map(r => Object.fromEntries(l[0].map((k, i) => [k, r[i]]))); };

(async () => {
  const f1 = await U.fiscal('Carlos Ficticio Souza', { permissoes: ['campo', 'pce', 'educacaoSanitaria', 'fiscalizacaoDeTransito'], matricula: 'MAT-9001' });
  const f2 = await U.fiscal('Ana Ficticia Costa', { permissoes: ['campo', 'pce', 'educacaoSanitaria'], matricula: 'MAT-9002' });
  const b = await amb.lancar();
  const c = await b.newContext({ viewport: { width: 400, height: 820 } });
  await c.addInitScript(i => {
    if (!localStorage.getItem('gdv.key')) {
      localStorage.setItem('gdv.url', window.__GDV_API);
      Object.entries(i).forEach(([k, v]) => localStorage.setItem(k, v));
    }
  }, f1.ls);
  const p = await c.newPage();
  const err = [];
  p.on('pageerror', e => err.push(e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()) && err.push(m.text()));

  await p.goto(APP);
  await p.waitForSelector('.modulo');
  await p.evaluate(() => Sync.sincronizar());
  await p.waitForFunction(() => Sync.estado().tipo === 'ok', null, { timeout: 20000 });

  console.log('1. Aba Status: pré-preenchimento do login, validação e salvamento');
  await p.evaluate(() => go('config'));
  await p.waitForSelector('#cfgServForm');
  ok(await p.inputValue('#cfg-s-nome') === 'Carlos Ficticio Souza' && await p.inputValue('#cfg-s-matricula') === 'MAT-9001',
    'Status: nome e matrícula já vêm pré-preenchidos do login',
    [await p.inputValue('#cfg-s-nome'), await p.inputValue('#cfg-s-matricula')]);
  await p.click('#cfg-s-salvar');
  await p.waitForTimeout(200);
  ok(/cargo/i.test(await p.textContent('#toast')), 'Status: sem cargo não salva', await p.textContent('#toast'));

  await p.selectOption('#cfg-s-cargo', 'Fiscal Agropecuário Engenheiro Agrônomo');
  await p.selectOption('#cfg-s-lotacao', 'Manaus');
  await p.click('#cfg-s-salvar');
  await p.waitForTimeout(200);
  ok(/salvos para todos os módulos/i.test(await p.textContent('#toast')), 'Status: salva dados do servidor', await p.textContent('#toast'));

  await p.evaluate(() => go('modulos'));
  await p.waitForSelector('.modulo');
  await p.evaluate(() => go('config'));
  await p.waitForSelector('#cfgServForm');
  ok(await p.inputValue('#cfg-s-nome') === 'Carlos Ficticio Souza' &&
    await p.inputValue('#cfg-s-cargo') === 'Fiscal Agropecuário Engenheiro Agrônomo' &&
    await p.inputValue('#cfg-s-matricula') === 'MAT-9001' &&
    await p.inputValue('#cfg-s-lotacao') === 'Manaus',
    'Status: ao reabrir mantém todos os campos salvos');

  console.log('2. Educação Sanitária: entra direto e permite editar num termo específico');
  await p.evaluate(() => go('modulos'));
  await p.waitForSelector('.modulo[data-v=educacao]');
  await p.click('.modulo[data-v=educacao]');
  await p.waitForSelector('#edu-novo');
  ok(await p.locator('#eduServForm').count() === 0, 'Educação Sanitária: não pede "Meus dados" de novo após salvar no Status');

  await p.click('#edu-novo');
  await p.waitForSelector('#eduForm');
  ok(await p.inputValue('#edu-f-nome') === 'Carlos Ficticio Souza' &&
    await p.inputValue('#edu-f-cargo') === 'Fiscal Agropecuário Engenheiro Agrônomo' &&
    await p.inputValue('#edu-f-matricula') === 'MAT-9001' &&
    await p.inputValue('#edu-f-lotacao') === 'Manaus',
    'Educação Sanitária (Novo termo): campos do servidor já vêm preenchidos com os dados do Status');

  // Edita os dados do servidor apenas neste termo específico
  await p.click('#edu-serv-det > summary');
  await p.fill('#edu-f-nome', 'Joao Ficticio Substituto');
  await p.selectOption('#edu-f-cargo', 'Coordenador de Unidade');
  await p.fill('#edu-f-matricula', 'SUB-42');
  await p.selectOption('#edu-f-lotacao', 'Autazes');
  await p.fill('#edu-local', 'Escola Ficticia Central');
  await p.selectOption('#edu-medida', 'Palestra');
  await p.check('input[name=edu-publico][value="Produtores"]');
  await p.check('input[name=edu-programa][value="Pragas dos Citros"]');
  await p.fill('#edu-descricao', 'Palestra ficticia para teste de servidor editavel.');
  await p.fill('#edu-pessoas', '15');
  await p.click('#edu-gravar');
  await p.waitForSelector('#edu-termo-num');
  const txtTermo = await p.textContent('#edu-termo');
  ok(/AUTAZES/.test(await p.textContent('#edu-termo-num')) && /Joao Ficticio Substituto/.test(txtTermo) && /SUB-42/.test(txtTermo),
    'Educação Sanitária: termo gravado com os dados editados especificamente neste documento', txtTermo);

  const linhasEdu = await aba('TermosEducacao');
  const lEdu = linhasEdu.find(x => x.local === 'Escola Ficticia Central') || {};
  ok(lEdu.servidor === 'Joao Ficticio Substituto' && lEdu.cargo === 'Coordenador de Unidade' && lEdu.matricula === 'SUB-42' && lEdu.lotacao === 'Autazes',
    'Planilha recebe os dados editados do servidor para aquele termo', lEdu);

  // Confere que o padrão global no Status permaneceu intacto
  const padrao = await p.evaluate(() => Sync.dadosServidor());
  ok(padrao.nome === 'Carlos Ficticio Souza' && padrao.lotacao === 'Manaus' && padrao.matricula === 'MAT-9001',
    'Editar num termo específico não altera o padrão salvo na aba Status', padrao);

  console.log('3. PCE: entra direto usando os dados do Status e mantém editabilidade');
  await p.evaluate(() => go('modulos'));
  await p.waitForSelector('.modulo[data-v=pce]');
  await p.click('.modulo[data-v=pce]');
  await p.waitForSelector('#pce-meusdados');
  ok(await p.locator('#pceServForm').count() === 0, 'PCE: não pede "Meus dados" de novo após salvar no Status');
  const cardServPce = await p.textContent('.pce-serv');
  ok(/Carlos Ficticio Souza/.test(cardServPce) && /Fiscal Agropecuário Engenheiro Agrônomo/.test(cardServPce) && /Manaus/.test(cardServPce) && /MAT-9001/.test(cardServPce),
    'PCE: exibe os dados salvos na aba Status', cardServPce);

  await p.click('#pce-meusdados');
  await p.waitForSelector('#pceServForm');
  ok(await p.inputValue('#pce-s-nome') === 'Carlos Ficticio Souza' &&
    await p.inputValue('#pce-s-cargo') === 'Fiscal Agropecuário Engenheiro Agrônomo' &&
    await p.inputValue('#pce-s-matricula') === 'MAT-9001' &&
    await p.inputValue('#pce-s-lotacao') === 'Manaus',
    'PCE ("Meus dados"): campos pré-preenchidos e editáveis');

  console.log('4. Troca de conta no mesmo aparelho não vaza dados do servidor anterior');
  await p.evaluate(ls => {
    Object.entries(ls).forEach(([k, v]) => localStorage.setItem(k, v));
  }, f2.ls);
  const s2 = await p.evaluate(() => Sync.dadosServidor());
  ok(s2.nome === 'Ana Ficticia Costa' && s2.matricula === 'MAT-9002' && s2.cargo === '' && s2.lotacao === '',
    'Outro usuário no mesmo aparelho recebe apenas o próprio nome/matrícula do login (sem vazar cargo/lotação do anterior)', s2);

  ok(err.length === 0, 'sem erros de JavaScript', err);
  await b.close();
  console.log('FALHOU=' + falhas);
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
