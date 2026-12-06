const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// Mesmo login em dois aparelhos (PC e celular da BVA): o turno aberto num chega ao outro na tela "Iniciar turno" (turnosAbertos.meus),
// e a edição mais velha que a da planilha não fica presa no aparelho (a versão da planilha volta). Code.gs real (fakegas). Dados fictícios.
const B = amb.API;
const post = b => fetch(B + '/', { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 400))); if (!c) falhas++; };
const M = ms => new Date(ms - 4 * 3600e3);
const diaM = ms => M(ms).toISOString().slice(0, 10), hmM = ms => M(ms).toISOString().slice(11, 16);
const T = (id, ini, extra = {}) => ({ id, numeroTF: 'TF-' + id, data: diaM(ini), letra: 'A', inicio: hmM(ini), fim: '', fiscal: 'Fulano Ficticio Teste', local: 'Barreira Login ' + id,
  unidade: 'MANAUS', posto: 'Volante', encerrado: 0, criadoEm: ini, atualizadoEm: ini, ...extra });

(async () => {
  const F = await U.fiscal('Fulano Ficticio Teste'), O = await U.fiscal('Pessoa Ficticia Outra');
  const ag = Date.now();

  console.log('1) turno aberto no PC aparece no celular ao abrir "Iniciar turno"');
  let cel = await post({ action: 'sync', key: F.token, since: 0, aparelho: { id: 'login-cel' } });
  const pc = await post({ action: 'sync', key: F.token, since: 0, aparelho: { id: 'login-pc' }, turnos: [T('login-t1', ag - 60e3)] });
  ok(pc.ok, 'PC grava o turno', pc.erro);
  await post({ action: 'sync', key: O.token, since: 0, aparelho: { id: 'login-outro' }, turnos: [T('login-t9', ag - 60e3, { fiscal: 'Pessoa Ficticia Outra' })] });
  const ab = await post({ action: 'turnosAbertos', key: F.token });
  ok(ab.ok && Array.isArray(ab.meus) && ab.meus.some(t => t.id === 'login-t1'), 'turnosAbertos traz o turno do próprio login (meus)', ab);
  ok(ab.meus.every(t => t.id !== 'login-t9'), 'turno de outro login não vem em meus', ab.meus.map(t => t.id));
  const t1 = ab.meus.find(t => t.id === 'login-t1') || {};
  ok(t1.numeroTF === 'TF-login-t1' && t1.atualizadoEm && t1.criadoEm && !('_linha' in t1), 'linha completa, como o sync entrega', t1);
  await post({ action: 'sync', key: F.token, since: 0, aparelho: { id: 'login-pc' }, turnos: [T('login-t1', ag - 60e3, { encerrado: 1, fim: hmM(ag), atualizadoEm: ag + 1000 })] });
  const ab2 = await post({ action: 'turnosAbertos', key: F.token });
  ok(!ab2.meus.some(t => t.id === 'login-t1'), 'turno encerrado não vem mais', ab2.meus.map(t => t.id));

  console.log('2) edição mais velha que a da planilha: a versão da planilha volta ao aparelho');
  await post({ action: 'sync', key: F.token, since: 0, aparelho: { id: 'login-pc' }, turnos: [T('login-t2', ag, { local: 'Barreira Versao PC', atualizadoEm: ag + 5000 })] });
  cel = await post({ action: 'sync', key: F.token, since: 0, aparelho: { id: 'login-cel' } });
  const since = cel.agora;
  // celular com relógio atrasado: edita depois, mas com atualizadoEm menor
  cel = await post({ action: 'sync', key: F.token, since, aparelho: { id: 'login-cel' }, turnos: [T('login-t2', ag, { local: 'Barreira Versao Celular', atualizadoEm: ag + 2000 })] });
  const volta = (cel.turnos || []).find(t => t.id === 'login-t2');
  ok(volta && volta.local === 'Barreira Versao PC', 'a resposta traz a versão da planilha para o celular adotar', cel.turnos);
  const pc2 = await post({ action: 'sync', key: F.token, since, aparelho: { id: 'login-pc' } });
  ok((pc2.turnos || []).some(t => t.id === 'login-t2' && t.local === 'Barreira Versao PC'), 'planilha manteve a edição mais nova', pc2.turnos);

  console.log('3) app no celular, na tela "Iniciar turno", com a sincronização sem responder: a consulta da tela entra no turno do PC');
  const G = await U.fiscal('Ciclano Ficticio Teste'), TG = (id, ini, extra) => T(id, ini, { fiscal: 'Ciclano Ficticio Teste', ...extra });
  const b = await amb.lancar();
  try {
    const c = await b.newContext({ viewport: { width: 400, height: 860 }, timezoneId: 'America/Manaus' });
    await c.route(u => !/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(String(u)), r => r.abort());
    await c.addInitScript(i => { if (!localStorage.getItem('gdv.key')) { localStorage.setItem('gdv.url', window.__GDV_API); Object.entries(i).forEach(([k, v]) => localStorage.setItem(k, v)); } }, G.ls);
    const p = await c.newPage(); const erros = []; p.on('pageerror', e => erros.push(e.message)); p.on('dialog', d => d.accept());
    await p.goto(amb.APP); await p.waitForSelector('.modulo'); await p.evaluate(() => Sync.sincronizar()); await p.evaluate(() => go('home')); await p.waitForSelector('#fTurno');
    // daqui em diante o sync do celular falha (rede lenta/fila do servidor): só a consulta da tela pode trazer o turno do PC
    await c.route(u => /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(String(u)), async r => {
      const corpo = r.request().postData() || '';
      if (/"action":"sync"/.test(corpo)) return r.abort(); return r.continue();
    });
    const ini = Date.now() - 30e3;
    await post({ action: 'sync', key: G.token, since: 0, aparelho: { id: 'login-pc2' }, turnos: [TG('login-t3', ini, { local: 'Barreira Aberta No PC' })] });
    await p.evaluate(() => go('home'));                                            // a tela "Iniciar turno" abre de novo e consulta o servidor
    await p.waitForFunction(() => !document.querySelector('#fTurno') && /TF-login-t3/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    const [txt, form] = await p.evaluate(() => [document.body.innerText, !!document.querySelector('#fTurno')]);
    ok(/TF-login-t3/.test(txt) && !form, 'o celular passa direto para o turno aberto no PC', txt.slice(0, 300));
    const atual = await p.evaluate(() => Store.meta('turnoAtual'));
    ok(atual === 'login-t3', 'o turno do PC vira o turno atual do celular', atual);
    ok(!erros.length, 'sem erro de script', erros);
  } finally { await b.close(); }

  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exitCode = falhas ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
