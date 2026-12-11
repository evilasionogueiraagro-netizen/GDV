const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// Acesso ao manual de uso como ícone discreto no canto direito da faixa azul do topo (header),
// sem entrar na barra de navegação inferior (nav), sem emoji e sem sobrepor título, #sync ou banner de instalação.
const { APP } = amb;
const EMO = /[\u{1F300}-\u{1FAFF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (x !== undefined ? ' -> ' + JSON.stringify(x) : '')); if (!c) falhas++; };

(async () => {
  const b = await amb.lancar();
  const u = await U.fiscal('Fiscal Manual Teste');
  const err = [];

  async function conferirTopo(p, rotulo) {
    const info = await p.evaluate(() => {
      const h = document.querySelector('header.barra-topo');
      const a = h && h.querySelector('a#btnManualTopo');
      const h1 = h && h.querySelector('h1');
      const sync = document.querySelector('#sync');
      const inst = document.querySelector('#bInstalar');
      const nav = document.querySelector('#nav');
      const svg = a && a.querySelector('svg.ico.ico-manual');
      const rect = el => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
      };
      // Simula #sync visível para conferir que não há sobreposição caso o selo volte a ser exibido
      const syncEstavaOculto = sync ? sync.hidden : true;
      if (sync) sync.hidden = false;
      const syncRect = rect(sync);
      const aRectComSync = rect(a);
      if (sync) sync.hidden = syncEstavaOculto;

      return {
        existe: !!a,
        href: a && a.getAttribute('href'),
        ariaLabel: a && a.getAttribute('aria-label'),
        title: a && a.getAttribute('title'),
        texto: a ? a.textContent.trim() : '',
        temSvgLucide: !!svg,
        navTemManual: !!(nav && (nav.querySelector('a[href*="manual"]') || /manual/i.test(nav.textContent || ''))),
        semRolagem: document.documentElement.scrollWidth <= window.innerWidth + 1,
        hdr: rect(h),
        h1: rect(h1),
        a: rect(a),
        syncComSync: syncRect,
        aComSync: aRectComSync,
        inst: inst && inst.offsetHeight > 0 ? rect(inst) : null
      };
    });

    const sobrepoe = (x, y) => !!(x && y && x.l < y.r && x.r > y.l && x.t < y.b && x.b > y.t);
    ok(info.existe && info.href === 'manual.html', `${rotulo}: link do manual no cabeçalho aponta para manual.html`, { existe: info.existe, href: info.href });
    ok(info.ariaLabel === 'Manual de uso' && info.title === 'Manual de uso', `${rotulo}: aria-label e title acessíveis`, { ariaLabel: info.ariaLabel, title: info.title });
    ok(info.temSvgLucide && !EMO.test(info.texto + (info.ariaLabel || '') + (info.title || '')), `${rotulo}: usa ícone SVG Lucide sem emoji`, { temSvgLucide: info.temSvgLucide, texto: info.texto });
    ok(!info.navTemManual, `${rotulo}: manual não está na barra de navegação inferior`, info.navTemManual);
    ok(info.a && info.a.w >= 44 && info.a.h >= 44, `${rotulo}: alvo de toque >= 44px`, info.a);
    ok(info.hdr && info.a && info.h1 && info.a.l >= info.h1.r && info.a.r <= info.hdr.r && info.a.t >= info.hdr.t && info.a.b <= info.hdr.b,
      `${rotulo}: ícone no canto direito dentro da faixa azul do topo, sem sobrepor o título`, { hdr: info.hdr, h1: info.h1, a: info.a });
    ok(!sobrepoe(info.aComSync, info.syncComSync), `${rotulo}: não sobrepõe #sync quando visível`, { a: info.aComSync, sync: info.syncComSync });
    ok(!info.inst || !sobrepoe(info.a, info.inst), `${rotulo}: não sobrepõe o banner de instalação`, { a: info.a, inst: info.inst });
    ok(info.semRolagem, `${rotulo}: sem rolagem horizontal`);
  }

  // 1) Tela de login (sem credencial) em celular estreito (360px)
  const cLogin = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'pt-BR', serviceWorkers: 'block' });
  await cLogin.addInitScript(() => { localStorage.setItem('gdv.url', window.__GDV_API); localStorage.setItem('gdv.semInstalar', '1'); });
  const pLogin = await cLogin.newPage();
  pLogin.on('pageerror', e => err.push(e.message));
  await pLogin.goto(APP);
  await pLogin.waitForSelector('#fEntrar');
  await conferirTopo(pLogin, 'login 360px');
  await cLogin.close();

  // 2) Logado na tela inicial (400px e desktop 1366px) + navegação até manual.html
  const c = await b.newContext({ viewport: { width: 400, height: 820 }, locale: 'pt-BR', serviceWorkers: 'block' });
  await c.addInitScript(([t]) => {
    if (!localStorage.getItem('gdv.key')) {
      localStorage.setItem('gdv.url', window.__GDV_API);
      localStorage.setItem('gdv.key', t);
      localStorage.setItem('gdv.nome', 'Fiscal Manual Teste');
      localStorage.setItem('gdv.semInstalar', '1');
    }
  }, [u.token]);
  const p = await c.newPage();
  p.on('pageerror', e => err.push(e.message));
  await p.goto(APP);
  await p.waitForSelector('.modulo[data-v=home]');
  await conferirTopo(p, 'módulos 400px');

  await p.setViewportSize({ width: 1366, height: 768 });
  await p.waitForTimeout(150);
  await conferirTopo(p, 'módulos 1366px');

  await p.setViewportSize({ width: 400, height: 820 });
  await p.waitForTimeout(150);
  await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }), p.click('#btnManualTopo')]);
  ok(/\/manual\.html$/.test(p.url()), 'clicar no ícone abre manual.html', p.url());
  ok((await p.locator('h1').textContent() || '').trim().length > 0, 'página manual.html carregou com conteúdo');
  ok(err.length === 0, 'sem erros de JavaScript', err);

  await b.close();
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
