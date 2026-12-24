const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// App de campo em tablet e computador: menu embaixo (celular/tablet) ou na lateral (PC), sem rolagem horizontal, módulos em grade.
const { API, APP } = amb;
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (x !== undefined ? ' -> ' + JSON.stringify(x) : '')); if (!c) falhas++; };
(async () => {
  const b = await amb.lancar();
  const r = await U.fiscal('Pessoa Ficticia Alfa');
  const c = await b.newContext({ viewport: { width: 390, height: 844 } });
  await c.addInitScript(([t]) => { if (!localStorage.getItem('gdv.key')) { localStorage.setItem('gdv.url', window.__GDV_API); localStorage.setItem('gdv.key', t); localStorage.setItem('gdv.nome', 'Pessoa Ficticia Alfa'); localStorage.setItem('gdv.semInstalar', '1'); } }, [r.token]);
  const p = await c.newPage(); const err = []; p.on('pageerror', e => err.push(e.message));
  await p.goto(APP); await p.waitForSelector('.modulo[data-v=pce]');
  const semRolagem = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const navInfo = () => p.evaluate(() => { const n = document.querySelector('#nav').getBoundingClientRect(), m = document.querySelector('#view').getBoundingClientRect();
    return { navW: Math.round(n.width), navH: Math.round(n.height), navTop: Math.round(n.top), mainL: Math.round(m.left), mainW: Math.round(m.width) }; });
  const colunasModulos = () => p.evaluate(() => new Set([...document.querySelectorAll('.modulos .modulo')].map(e => Math.round(e.getBoundingClientRect().left))).size);

  let n = await navInfo();
  ok(n.navTop > 700 && n.navW === 390 && await colunasModulos() === 1 && await semRolagem(), 'celular: menu embaixo, módulos em 1 coluna, sem rolagem horizontal', n);

  await p.setViewportSize({ width: 820, height: 1180 }); await p.waitForTimeout(200);
  n = await navInfo();
  ok(n.navTop > 1000 && n.mainW >= 740 && await colunasModulos() === 2 && await semRolagem(), 'tablet: conteúdo mais largo, módulos em 2 colunas, menu embaixo', n);
  await p.screenshot({ path: amb.saida('responsivo_tablet_modulos.png') });

  await p.setViewportSize({ width: 1366, height: 768 }); await p.waitForTimeout(200);
  n = await navInfo();
  ok(n.navW === 216 && n.navH > 600 && n.mainL >= 216 && n.mainW > 900 && await semRolagem(), 'PC: menu na lateral esquerda, conteúdo largo ao lado', n);
  ok(await colunasModulos() === 3, 'PC: módulos em 3 colunas', await colunasModulos());
  await p.screenshot({ path: amb.saida('responsivo_pc_modulos.png') });

  await p.click('.modulo[data-v=pce]'); await p.waitForSelector('#pceServForm');
  await p.selectOption('#pce-s-cargo', { index: 1 }); await p.selectOption('#pce-s-lotacao', 'Manaus'); await p.click('#pce-s-salvar'); await p.waitForSelector('#pce-inicio');
  const pcePc = await p.evaluate(() => {
    const topo = document.querySelector('#pceTopo'), nav = document.querySelector('#nav'), v = document.querySelector('#view').getBoundingClientRect();
    return { topoVis: !!topo && !topo.hidden && topo.getBoundingClientRect().height >= 48, navOculto: getComputedStyle(nav).display === 'none', mainW: Math.round(v.width) };
  });
  ok(pcePc.topoVis && pcePc.navOculto && pcePc.mainW >= 900 && pcePc.mainW <= 1140 && await semRolagem(), 'PC (PCE): cabeçalho fixo sem barra lateral, conteúdo centralizado (~1120 px)', pcePc);
  await p.click('#pce-card-cadastros'); await p.waitForSelector('#pce-cad-novo'); await p.click('#pce-cad-novo'); await p.waitForSelector('#pceProdForm');
  const fw = await p.evaluate(() => Math.round(document.querySelector('#view').getBoundingClientRect().width));
  ok(fw >= 800 && fw <= 1140 && await semRolagem(), 'PC: formulário do produtor centralizado com largura confortável (≤ 1120 px)', fw);
  await p.screenshot({ path: amb.saida('responsivo_pc_produtor.png') });
  await p.setViewportSize({ width: 820, height: 1180 }); await p.waitForTimeout(200);
  ok(await semRolagem(), 'tablet: formulário do produtor sem rolagem horizontal');
  await p.screenshot({ path: amb.saida('responsivo_tablet_produtor.png') });
  ok(err.length === 0, 'sem erros de JavaScript', err);
  await b.close(); process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
