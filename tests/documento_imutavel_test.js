// Documento já enviado à planilha não muda mais (TF de Barreira e Termo de Educação Sanitária): o que está na planilha é o que vale, para o
// celular e a planilha nunca ficarem diferentes. Só o cancelamento entra, uma vez (cancelado + motivo), e cancelado não volta.
// Servidor (Code.gs real no fakegas: planilha.gs gravar_, DOCS_IMUTAVEIS_) + app (Chromium: tela do TF gerado travada). Dados fictícios.
const amb = require('./lib/amb');
const sincronizar = require('./lib/sincronizar');
const U = require('./lib/usuarios');
const { API, APP } = amb;
const ANO = new Date(Date.now() - 4 * 3600e3).getUTCFullYear();
const HOJE = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
const get = p => fetch(API + p).then(r => r.json());
const post = b => fetch(API + '/', { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const fn = (nome, ...args) => get('/__fn?nome=' + nome + '&args=' + encodeURIComponent(JSON.stringify(args)));
const linhas = async aba => (await fn('lerLeitura_', aba)).r;
const linha = async (aba, id) => (await linhas(aba)).filter(x => x.id === id);
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (!c && x !== undefined ? ' -> ' + JSON.stringify(x) : '')); if (!c) falhas++; };

(async () => {
  const t0 = Date.now();
  const fiscal = await U.fiscal('Pessoa Ficticia Imutavel', { permissoes: U.lista({ veiculos: 1, tf: 1, educacao: 1 }) });
  const K = fiscal.token;
  const TF = (id, numero, extra = {}) => ({ id, barreira: 'BVA-CEASA', ano: ANO, numero, numeroTxt: String(numero).padStart(4, '0') + '/' + ANO + ' - BVA - CEASA', data: HOJE, hora: '09:00',
    fiscal: 'x', local: 'BR-319 PORTO DA CEASA', placa: 'ABC1D23', doc: '52998224725', nome: 'JOSE DA SILVA', procedimento: 'apreensao', auto: 0, advertencia: 0,
    constatacao: 'Carga de manga sem documento.', produtos: '["MANGA - 10 Kg"]', cancelado: 0, motivoCancel: '', conflito: 0, numeroSugerido: numero, numeroOrigem: 'sistema',
    fotos: '["foto-1"]', assinaturas: '{"servidor":"ass-1"}', recusaAssinatura: 0, criadoEm: t0, atualizadoEm: t0, ...extra });

  console.log('1) TF já na planilha: o app não altera conteúdo, fotos, assinatura, recusa, número nem emissão');
  let r = await post({ action: 'tfEmitir', key: K, tf: TF('tf-imut-1', 1) });
  ok(r.ok && r.emitido === true, 'TF emitido online (vai direto para a planilha)', r);
  const antes = (await linha('TFs', 'tf-imut-1'))[0];
  const mexido = TF('tf-imut-1', 9, { constatacao: 'TEXTO TROCADO DEPOIS', nome: 'OUTRO NOME', fotos: '["foto-1","foto-2"]', assinaturas: '{"servidor":"ass-2","fiscalizado":"ass-3"}',
    recusaAssinatura: 1, numeroTxt: '0009/' + ANO + ' - BVA - CEASA', emitidoEm: 1, atualizadoEm: t0 + 60000 });
  r = await post({ action: 'sync', key: K, since: 0, tfs: [mexido] });
  let depois = await linha('TFs', 'tf-imut-1');
  ok(r.ok && depois.length === 1, 'envio alterado é aceito sem erro (o app não fica reenviando para sempre) e não duplica a linha', r.erro);
  const campos = ['constatacao', 'nome', 'fotos', 'assinaturas', 'recusaAssinatura', 'numero', 'numeroTxt', 'emitidoEm', 'atualizadoEm', 'usuario'];
  ok(campos.every(c => String(depois[0][c]) === String(antes[c])), 'planilha continua igual ao TF gerado: ' + campos.join(', '), campos.filter(c => String(depois[0][c]) !== String(antes[c])));
  const volta = (r.tfs || []).find(t => t.id === 'tf-imut-1');
  ok(volta && volta.constatacao === antes.constatacao && volta.assinaturas === antes.assinaturas && Number(volta.srv_ts) > Number(antes.srv_ts),
    'a versão da planilha volta ao aparelho (srv_ts novo): o celular fica igual à planilha', volta);

  console.log('2) reenvio igual (resposta perdida) é idempotente');
  r = await post({ action: 'sync', key: K, since: 0, tfs: [TF('tf-imut-1', 1, { atualizadoEm: antes.atualizadoEm })] });
  r = await post({ action: 'tfEmitir', key: K, tf: TF('tf-imut-1', 1) });
  depois = await linha('TFs', 'tf-imut-1');
  ok(r.ok && depois.length === 1 && depois[0].emitidoEm === antes.emitidoEm && depois[0].constatacao === antes.constatacao, 'reenviar o mesmo TF (sync e tfEmitir) não duplica nem muda nada', depois);

  console.log('3) cancelamento: entra uma vez (só cancelado + motivo); cancelado não volta');
  r = await post({ action: 'sync', key: K, since: 0, tfs: [{ ...mexido, cancelado: 1, motivoCancel: 'Lançado por engano (teste)', atualizadoEm: t0 + 120000 }] });
  depois = (await linha('TFs', 'tf-imut-1'))[0];
  ok(depois.cancelado === 1 && depois.motivoCancel === 'Lançado por engano (teste)' && depois.constatacao === antes.constatacao && depois.assinaturas === antes.assinaturas && depois.numero === 1,
    'cancelar grava cancelado = 1 e o motivo; o resto que veio junto (texto, assinaturas, número) é ignorado', depois);
  r = await post({ action: 'sync', key: K, since: 0, tfs: [TF('tf-imut-1', 1, { cancelado: 0, motivoCancel: '', atualizadoEm: t0 + 180000 })] });
  r = await post({ action: 'sync', key: K, since: 0, tfs: [TF('tf-imut-1', 1, { cancelado: 1, motivoCancel: 'Outro motivo', atualizadoEm: t0 + 240000 })] });
  depois = (await linha('TFs', 'tf-imut-1'))[0];
  ok(depois.cancelado === 1 && depois.motivoCancel === 'Lançado por engano (teste)', 'cancelado não volta a valer e o motivo do cancelamento não é trocado', depois);

  console.log('4) TF ainda não enviado (pendente no aparelho): a primeira chegada grava tudo, com assinatura e recusa');
  r = await post({ action: 'sync', key: K, since: 0, tfs: [TF('tf-imut-2', 2, { numeroOrigem: 'provisorio', assinaturas: '{"fiscalizado":"ass-9"}', recusaAssinatura: 0, atualizadoEm: t0 + 5 })] });
  depois = (await linha('TFs', 'tf-imut-2'))[0];
  ok(depois && depois.assinaturas === '{"fiscalizado":"ass-9"}' && depois.emitidoEm > 0, 'TF novo entra inteiro (assinatura feita antes do envio vale)', depois);

  console.log('5) Termo de Educação Sanitária: mesma trava');
  const edu = (id, o = {}) => ({ id, unidade: 'Manaus', ano: ANO, numero: 1, data: HOJE, hora: '09:30', municipio: 'Manaus', local: 'Escola Municipal Fictícia', tipoMedida: 'Palestra',
    publicoAlvo: ['Estudantes'], programas: ['Pragas dos Citros'], descricao: 'Palestra sobre pragas dos citros.', pessoas: 30, folders: 12, servidor: 'Pessoa Ficticia Imutavel',
    cargo: 'Fiscal Agropecuário Engenheiro Agrônomo', matricula: '12345', lotacao: 'Manaus', criadoEm: t0, atualizadoEm: t0, ...o });
  r = await post({ action: 'educacaoRegistrar', key: K, registro: edu('edu-imut-1') });
  ok(r.ok && r.emitido === true, 'termo registrado', r);
  const eAntes = (await linha('TermosEducacao', 'edu-imut-1'))[0];
  r = await post({ action: 'sync', key: K, since: 0, termosEducacao: [edu('edu-imut-1', { descricao: 'Trocado depois', pessoas: 99, numero: 5, atualizadoEm: t0 + 60000 })] });
  let eDep = await linha('TermosEducacao', 'edu-imut-1');
  ok(r.ok && eDep.length === 1 && eDep[0].descricao === eAntes.descricao && eDep[0].pessoas === eAntes.pessoas && eDep[0].numero === eAntes.numero,
    'termo já na planilha: descrição, pessoas e número não mudam', eDep);
  r = await post({ action: 'sync', key: K, since: 0, termosEducacao: [edu('edu-imut-1', { descricao: 'Trocado de novo', cancelado: 1, motivoCancel: 'Duplicado (teste)', atualizadoEm: t0 + 120000 })] });
  eDep = (await linha('TermosEducacao', 'edu-imut-1'))[0];
  ok(eDep.cancelado === 1 && eDep.motivoCancel === 'Duplicado (teste)' && eDep.descricao === eAntes.descricao, 'cancelamento do termo continua permitido (só cancelado + motivo)', eDep);
  r = await post({ action: 'sync', key: K, since: 0, termosEducacao: [edu('edu-imut-1', { cancelado: 0, atualizadoEm: t0 + 180000 })] });
  eDep = (await linha('TermosEducacao', 'edu-imut-1'))[0];
  ok(eDep.cancelado === 1, 'termo cancelado não volta', eDep);

  console.log('6) app: tela do TF gerado');
  const b = await amb.lancar();
  const c = await b.newContext({ viewport: { width: 400, height: 900 } });
  await c.addInitScript(([t, n]) => { try { if (!localStorage.getItem('gdv.key')) { localStorage.setItem('gdv.url', window.__GDV_API); localStorage.setItem('gdv.key', t); localStorage.setItem('gdv.nome', n); localStorage.setItem('gdv.semInstalar', '1'); } } catch (e) {} }, [K, 'Pessoa Ficticia Imutavel']);
  await c.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { if (window === window.top && typeof CONFIG !== 'undefined') CONFIG.assinaturaNaTela = true; }));
  const p = await c.newPage(); const erros = [];
  p.on('pageerror', e => erros.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()) && erros.push(m.text()));
  p.on('dialog', d => d.type() === 'prompt' ? d.accept('digitação errada') : d.accept());
  await p.route(/nominatim/, r2 => r2.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  await p.goto(APP); await p.waitForSelector('.modulo');
  const irTF = async () => {
    if (await p.locator('nav [data-v=tf]').count()) await p.click('nav [data-v=tf]');
    else { if (!(await p.locator('.modulo').count())) await p.click('nav [data-v=modulos]'); await p.click('.modulo[data-v=tf]'); }
    await p.waitForSelector('button[data-tf=novo]');
  };
  const novoTF = async (doc, nome) => {
    await p.click('button[data-tf=novo]'); await p.waitForSelector('#tfForm'); await p.waitForFunction(() => document.querySelector('#tf-numero b'), null, { timeout: 10000 });
    await p.fill('#tf-doc', doc); await p.waitForFunction(() => /Novo cadastro|Cadastro encontrado/.test(document.querySelector('#tf-st-doc').textContent), null, { timeout: 8000 });
    await p.fill('#tf-nome', nome); await p.fill('#tf-endereco', 'RUA DAS FLORES 10'); await p.fill('#tf-municipio', 'MANAUS'); await p.fill('#tf-uf', 'am');
    await p.fill('#tf-telefone', '92999990000'); await p.fill('#tf-local', 'BR-319'); await p.check('input[name=tf-proc][value=liberacao]');
    await p.click('#tfForm button[type=submit]'); await p.waitForSelector('#tf-num-m', { timeout: 15000 }); await p.click('#tf-m-ok');
    await p.waitForSelector('text=TF gerado', { timeout: 10000 });
  };
  // sem internet de verdade: o servidor simulado também para de responder (o envio em segundo plano do service worker não passa)
  const offline = async v => {
    if (v) { await c.setOffline(true); await fetch(API + '/__off'); } else { await fetch(API + '/__on'); await c.setOffline(false); }
    await p.evaluate(x => window.dispatchEvent(new Event(x ? 'offline' : 'online')), v);
  };
  const travada = async () => await p.locator('[data-tf=assinar], [data-tf=delass]').count() === 0 && await p.locator('#tf-recusa').isDisabled()
    && /TF já enviado: não pode ser alterado/.test(await p.locator('#tf-travado').textContent().catch(() => ''));

  await irTF(); await novoTF('111.444.777-35', 'Maria Souza');
  ok(await travada(), 'TF gerado com internet (já na planilha): sem "Assinar"/"Remover", recusa travada e aviso "TF já enviado: não pode ser alterado"');
  const idOn = await p.evaluate(async () => (await Store.todos('tfs')).find(t => t.doc === '11144477735').id);
  // mesmo que a tela seja burlada, o app não grava: gravarAssinatura recusa TF enviado
  await p.evaluate(() => { const i = document.querySelector('#tf-recusa'); i.disabled = false; i.checked = true; i.dispatchEvent(new Event('change')); });
  await p.waitForTimeout(400);
  const loc = await p.evaluate(async id => await Store.obter('tfs', id), idOn);
  ok(Number(loc.recusaAssinatura) === 0 && !loc.pendente, 'recusa forçada na tela de TF enviado não muda o TF no aparelho', loc);

  await irTF(); await offline(true); await novoTF('529.982.247-25', 'Jose da Silva');
  ok(await p.locator('#tf-travado').count() === 0 && await p.locator('[data-tf=assinar][data-papel=fiscalizado]').count() === 1 && !(await p.locator('#tf-recusa').isDisabled()),
    'TF gerado sem internet (pendente): ainda dá para assinar na tela e marcar a recusa');
  await p.check('#tf-recusa'); await p.waitForTimeout(400);
  const idOff = await p.evaluate(async () => (await Store.todos('tfs')).find(t => t.doc === '52998224725').id);
  await offline(false); await sincronizar(p, { ateZero: true });
  ok(Number(((await linha('TFs', idOff))[0] || {}).recusaAssinatura) === 1, 'a recusa marcada antes do envio chegou à planilha');
  await p.evaluate(id => go('tfpronto', id), idOff); await p.waitForSelector('#tf-ass-card');
  ok(await travada(), 'depois de enviado, o mesmo TF fica travado na tela');

  // edição forçada no aparelho (versão antiga do app, por exemplo): a sincronização devolve a versão da planilha
  await p.evaluate(async id => { const t = await Store.obter('tfs', id); await Store.salvar('tfs', { ...t, constatacao: 'MEXIDO NO APARELHO', recusaAssinatura: 0 }); }, idOff);
  await sincronizar(p, { ateZero: true });
  const lp = (await linha('TFs', idOff))[0], la = await p.evaluate(async id => await Store.obter('tfs', id), idOff);
  ok(lp.constatacao !== 'MEXIDO NO APARELHO' && Number(lp.recusaAssinatura) === 1, 'planilha não aceitou a edição forçada', lp);
  ok(la.constatacao === lp.constatacao && Number(la.recusaAssinatura) === 1 && !la.pendente, 'o aparelho voltou a ficar igual à planilha (sem pendência)', la);
  ok(!erros.length, 'sem erros no console', erros);
  await b.close();
  console.log('FALHOU=' + falhas);
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error('FALHOU', e.stack || e.message); process.exit(1); });
