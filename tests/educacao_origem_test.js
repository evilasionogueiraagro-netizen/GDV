const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// gdv:relogio dia=15 hora=15:00
// PR #199: origem das pessoas impactadas no Painel (turno antigo + Termo de Educação vivo + Termo cancelado fora da lista).
// App/Painel real + Code.gs real no fakegas. Dados fictícios.
const B = amb.API;
const post = b => fetch(B + '/', { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
let falhas = 0;
const ok = (c, m, x) => {
  console.log((c ? '  [OK] ' : '  [FALHA] ') + m + (c || x === undefined ? '' : ' -> ' + JSON.stringify(x).slice(0, 300)));
  if (!c) falhas++;
};

(async () => {
  const hoje = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
  const ano = Number(hoje.slice(0, 4));
  const agora = Date.now();

  const fiscal = await U.fiscal('Fiscal Origem Ficticio', { permissoes: ['campo', 'fiscalizacaoDeTransito', 'termoDeBarreira', 'pce'] });
  const gerente = await amb.usuario('Gerente Origem Ficticio', { aplicativo: 'painel', permissoes: ['gerencia', 'fiscalizacaoDeTransito', 'pce'] });

  console.log('1) Semear turno antigo (soPessoas=1, 40 pessoas), termo de educação vivo (25 pessoas) e termo cancelado (100 pessoas)');
  const rSync = await post({
    action: 'sync',
    key: fiscal.token,
    since: 0,
    turnos: [{
      id: 't-antigo-origem', numeroTF: '015/' + ano + ' - TABATINGA', data: hoje, letra: 'A', inicio: '08:00', fim: '12:00',
      fiscal: fiscal.usuario.nome, local: 'Porto de Tabatinga', unidade: 'TABATINGA', posto: 'Móvel',
      encerrado: 1, pessoasEducacao: 40, soPessoas: 1, criadoEm: agora, atualizadoEm: agora
    }],
    termosEducacao: [
      {
        id: 'edu-vivo-1', unidade: 'TABATINGA', ano, numero: 7, numeroTxt: '007/' + ano + ' - TABATINGA',
        numeroSugerido: 7, numeroOrigem: 'sistema', conflito: 0, data: hoje, hora: '14:00',
        municipio: 'Tabatinga', local: 'Feira Municipal', servidor: fiscal.usuario.nome,
        pessoas: 25, cancelado: 0, excluido: 0, criadoEm: agora, atualizadoEm: agora
      },
      {
        id: 'edu-canc-1', unidade: 'TABATINGA', ano, numero: 8, numeroTxt: '008/' + ano + ' - TABATINGA',
        numeroSugerido: 8, numeroOrigem: 'sistema', conflito: 0, data: hoje, hora: '15:00',
        municipio: 'Tabatinga', local: 'Porto Cancelado', servidor: fiscal.usuario.nome,
        pessoas: 100, cancelado: 1, motivoCancel: 'Erro de teste', excluido: 0, criadoEm: agora, atualizadoEm: agora
      }
    ]
  });
  ok(rSync.ok, 'sync gravou turno antigo + termo vivo + termo cancelado', rSync);

  console.log('2) Conferir painelDados no servidor: numeroTxt presente e termo cancelado fora');
  const rPainel = await post({ action: 'painelDados', key: gerente.token, de: hoje, ate: hoje });
  ok(rPainel.ok, 'painelDados respondeu ok', rPainel.erro);
  const edus = rPainel.termosEducacao || [];
  const eduVivo = edus.find(e => e.id === 'edu-vivo-1');
  const eduCanc = edus.find(e => e.id === 'edu-canc-1');
  ok(eduVivo && eduVivo.numeroTxt === '007.' + ano + '.TABATINGA' && eduVivo.pessoas === 25,
    'termosEducacaoVivos_ devolve numeroTxt e pessoas do termo vivo', eduVivo);
  ok(!eduCanc, 'termo de educação cancelado fica fora de termosEducacao', eduCanc);

  console.log('3) Abrir Painel no navegador, clicar em Pessoas impactadas e conferir modal de origem');
  const browser = await amb.lancar();
  try {
    const ctx = await browser.newContext();
    await ctx.addInitScript(api => { localStorage.setItem('gdv.url', api); }, amb.API);
    const page = await ctx.newPage();
    await page.goto(amb.PAINEL, { waitUntil: 'networkidle' });
    await page.fill('#pn-matricula', gerente.matricula);
    await page.fill('#pn-senha', gerente.senha);
    await page.click('#pn-entrar-senha');
    await page.waitForSelector('#pn-app:not([hidden])', { timeout: 15000 });
    await page.waitForSelector('[data-kpi="pessoas"]', { timeout: 15000 });

    // garantir filtro do dia de hoje
    const kpiVal = await page.locator('[data-kpi="pessoas"] .pn-kpi-val').first().textContent();
    await page.locator('[data-kpi="pessoas"]').first().click();
    await page.waitForSelector('#pn-origem-pessoas[open]', { timeout: 10000 });

    const modalInfo = await page.evaluate(() => {
      const d = document.querySelector('#pn-origem-pessoas');
      const rows = [...d.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim()));
      const totalCell = d.querySelector('tfoot th.num') ? d.querySelector('tfoot th.num').textContent.trim() : '';
      return { rows, totalCell, txt: d.textContent };
    });
    const somaLinhas = modalInfo.rows.reduce((s, cols) => s + (Number(String(cols[4] || '').replace(/\D/g, '')) || 0), 0);
    const numKpi = Number(String(kpiVal || '').replace(/\D/g, '')) || 0;
    ok(modalInfo.rows.some(r => r[0].includes('015/' + ano) && r[4] === '40'), 'lista traz o turno antigo (TF 015) com 40 pessoas', modalInfo.rows);
    ok(modalInfo.rows.some(r => r[0].includes('007.' + ano) && r[4] === '25'), 'lista traz o Termo de Educação vivo (007) com 25 pessoas', modalInfo.rows);
    ok(!modalInfo.txt.includes('008.' + ano) && !modalInfo.txt.includes('Porto Cancelado'), 'termo cancelado não aparece na lista de origem', modalInfo.rows);
    ok(somaLinhas === numKpi && somaLinhas >= 65, `soma das linhas (${somaLinhas}) bate com o indicador (${numKpi})`, { somaLinhas, numKpi, totalCell: modalInfo.totalCell });
  } finally {
    await browser.close();
  }

  if (falhas) { console.error(falhas + ' falha(s).'); process.exit(1); }
  console.log('Todos os testes de origem de pessoas passaram.');
})().catch(e => { console.error(e); process.exit(1); });
