// Navegação pelas 4 pastas do Painel gerencial (Painéis, Operação, Relatórios, Gestão).
const PASTA_DE = {
  geral: 'paineis', barreiras: 'paineis', pce: 'paineis',
  escalas: 'operacao', tf: 'operacao', bvas: 'operacao',
  relatorios: 'relatorios',
  convenios: 'gestao', usuarios: 'gestao', publico: 'gestao'
};

/** Abre a pasta correspondente (se necessário) e seleciona a aba do painel. */
async function abrirAba(page, id) {
  const pasta = PASTA_DE[id];
  if (pasta) {
    const selPasta = `.pn-pasta[data-pasta="${pasta}"]`;
    if (await page.locator(selPasta).count()) {
      const ja = await page.getAttribute(selPasta, 'aria-selected');
      if (ja !== 'true') await page.click(selPasta);
    }
  }
  if (id === 'bvas') {
    await page.waitForSelector('#pn-bva-abrir', { timeout: 15000 });
    await page.click('#pn-bva-abrir');
    return;
  }
  const sel = `.pn-aba[data-aba="${id}"]`;
  await page.waitForSelector(sel, { timeout: 15000 });
  if ((await page.getAttribute(sel, 'aria-selected')) !== 'true') await page.click(sel);
  await page.waitForFunction(i => {
    const b = document.querySelector(`.pn-aba[data-aba="${i}"]`);
    return b && b.getAttribute('aria-selected') === 'true';
  }, id, { timeout: 15000 });
}

/** Percorre todas as pastas visíveis e devolve a lista de ids das abas disponíveis nesta sessão. */
async function listarAbas(page) {
  const pastas = await page.$$eval('.pn-pasta', l => l.map(x => x.dataset.pasta));
  const ativaAntes = await page.$eval('.pn-aba[aria-selected="true"]', x => x.dataset.aba).catch(() => null);
  const todas = [];
  for (const p of pastas) {
    await page.click(`.pn-pasta[data-pasta="${p}"]`);
    const ids = await page.$$eval('.pn-aba[data-aba]', l => l.map(x => x.dataset.aba));
    ids.forEach(id => { if (!todas.includes(id)) todas.push(id); });
  }
  if (ativaAntes) await abrirAba(page, ativaAntes);
  return todas;
}

/** Garante que os controles de camada do mapa estão abertos antes de marcar/desmarcar um checkbox. */
async function abrirCamadasMapa(page, escopo) {
  const btn = page.locator(`${escopo} .pn-mapa-camadas-bt`).first();
  if (await btn.count() && (await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
}

module.exports = { PASTA_DE, abrirAba, listarAbas, abrirCamadasMapa };
