const amb = require('./lib/amb'); const U = require('./lib/usuarios');
// Modelo próprio do Termo de Fiscalização da BVA - AEROPORTO: formulário no app (#fTermoAero), gravação em Turnos.termoDados
// e impressão do PDF com caixinhas marcadas, Educação Sanitária, pessoas abordadas, coordenadas fixas e portarias. Dados fictícios.
const { API, APP } = amb;
const linhas = async aba => { const d = await (await fetch(API + '/__tudo')).json(); const l = d[aba] || []; return l.slice(1).map(r => Object.fromEntries(l[0].map((k, i) => [k, r[i]]))); };
let falhas = 0;
const ok = (c, m, extra) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); if (!c) falhas++; };

(async () => {
  const b = await amb.lancar(), A = await U.fiscal('Fulano Ficticio Teste');
  const c = await b.newContext({ viewport: { width: 420, height: 860 }, permissions: ['geolocation'], geolocation: { latitude: -3.031, longitude: -60.045, accuracy: 10 } });
  await c.addInitScript(([t, n]) => { try { if (!localStorage.getItem('gdv.key')) { localStorage.setItem('gdv.url', window.__GDV_API); localStorage.setItem('gdv.key', t); localStorage.setItem('gdv.nome', n); localStorage.setItem('gdv.semInstalar', '1'); } } catch (e) {} }, [A.token, A.nome]);
  await c.addInitScript(() => {
    window.print = function () {
      const h = document.getElementById('gdv-impressao'), r = (h && h.shadowRoot) || document;
      const pag = r && r.getElementById('pagina');
      (window.top.__prints = window.top.__prints || []).push({
        titulo: document.title,
        fonte: r && r.getElementById('descricaoTexto') ? r.getElementById('descricaoTexto').style.fontSize : '',
        folga: r && r.getElementById('vias') ? Math.round(r.getElementById('rodape').getBoundingClientRect().top - r.getElementById('vias').getBoundingClientRect().bottom) : null,
        aero: !!(pag && pag.classList.contains('aeroporto')),
        unidade: r && r.getElementById('unidade') ? r.getElementById('unidade').textContent.trim() : '',
        nome: r && r.getElementById('idNome') ? r.getElementById('idNome').textContent.trim() : '',
        endereco: r && r.getElementById('idEndereco') ? r.getElementById('idEndereco').textContent.trim() : '',
        municipio: r && r.getElementById('idMunicipio') ? r.getElementById('idMunicipio').textContent.trim() : '',
        uf: r && r.getElementById('idUf') ? r.getElementById('idUf').textContent.trim() : '',
        coord: r && r.getElementById('idCoordenadas') ? r.getElementById('idCoordenadas').textContent.trim() : '',
        desc: r && r.getElementById('descricaoTexto') ? r.getElementById('descricaoTexto').textContent.replace(/\s+/g, ' ').trim() : '',
        enq: r && r.getElementById('enquadramentoTexto') ? r.getElementById('enquadramentoTexto').textContent.replace(/\s+/g, ' ').trim() : ''
      });
    };
  });

  const p = await c.newPage(), err = []; p.on('pageerror', e => err.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(APP); await p.waitForSelector('.modulo', { timeout: 15000 });

  // 1. CONFIG.aplicarBvas preserva modeloTermo/coordFixa da BVA - AEROPORTO mesmo após atualização vinda da planilha
  const bvaPreservada = await p.evaluate(() => {
    CONFIG.aplicarBvas([{ nome: 'BVA - AEROPORTO', municipio: 'Manaus', endereco: 'Av. Santos Dumont, 1350', placa: 0, ficha: 0, ativo: 1 }]);
    const bva = CONFIG.bvas.find(x => x.nome === 'BVA - AEROPORTO') || {};
    return { modeloTermo: bva.modeloTermo, termoUnidade: bva.termoUnidade, termoNome: bva.termoNome, coordFixa: bva.coordFixa };
  });
  ok(bvaPreservada.modeloTermo === 'aeroporto' && bvaPreservada.termoUnidade === 'MAO' && bvaPreservada.coordFixa && bvaPreservada.coordFixa.lat === -3.031174,
    'CONFIG.aplicarBvas preserva modeloTermo, unidade MAO e coordFixa do Aeroporto', bvaPreservada);

  // 2. Abre turno na BVA - AEROPORTO e encerra
  await p.click('.modulo[data-v=home]'); await p.waitForSelector('#fTurno');
  await p.fill('#nTF', '71'); await p.selectOption('#nPosto', 'Fixa'); await p.selectOption('#nLocal', 'BVA - AEROPORTO');
  await p.click('#fTurno button[type=submit]'); await p.waitForSelector('.contador');
  await p.click('#encerrar'); await p.waitForSelector('[data-doc=termo]');

  // 3. Caso CONSTATEI: frase da apreensão aparece no PDF e grava kg/contendo
  await p.click('[data-doc=termo]'); await p.waitForSelector('#fTermoAero');
  ok(await p.isVisible('#fTermoAero') && await p.isVisible('#taKg') && await p.isVisible('#taContendo'), 'BVA - AEROPORTO: clicar em Termo abre #fTermoAero com campos de apreensão visíveis');

  await p.check('#taConstatei');
  await p.check('#taMosca');
  ok(await p.isChecked('#taEnqMosca'), 'marcar Mosca da Carambola sugere a portaria correspondente');

  await p.fill('#taKg', '4,5');
  await p.fill('#taContendo', 'carambola e jambo');
  await p.check('#taEducacao');
  await p.fill('#taEduTexto', 'orientação no desembarque');
  await p.fill('#taPessoas', '32');

  // Alternar para NÃO CONSTATEI esconde kg/contendo; voltar para CONSTATEI restaura sem perder o digitado
  await p.check('#taNaoConstatei');
  ok(!(await p.isChecked('#taConstatei')) && await p.isChecked('#taNaoConstatei'), 'CONSTATEI e NÃO CONSTATEI são mutuamente exclusivos');
  ok(!(await p.isVisible('#taKg')) && !(await p.isVisible('#taContendo')), 'NÃO CONSTATEI esconde os campos de peso e conteúdo');
  await p.check('#taConstatei');
  ok(await p.isVisible('#taKg') && await p.inputValue('#taKg') === '4,5' && await p.inputValue('#taContendo') === 'carambola e jambo',
    'voltar para CONSTATEI reexibe peso e conteúdo sem perder o que foi digitado');

  await p.evaluate(() => { window.__prints = []; });
  await p.click('#fTermoAero button[type=submit]');
  await p.waitForFunction(() => window.__prints && window.__prints.length, null, { timeout: 15000 });
  const pr = await p.evaluate(() => window.__prints[0]);
  ok(pr.aero && pr.unidade === 'MAO', 'Termo do Aeroporto usa layout próprio e unidade fixa MAO', { aero: pr.aero, unidade: pr.unidade });
  ok(pr.nome === 'Aeroporto Internacional Eduardo Gomes A.I.E.G - TPS' && pr.endereco === 'Aeroporto Internacional de Manaus', 'identificação com nome TPS e endereço do Aeroporto', { nome: pr.nome, endereco: pr.endereco });
  ok(pr.municipio === 'Manaus' && pr.uf === 'AM' && pr.coord === '-3.031174 / -60.045847', 'município Manaus, UF AM e coordenadas fixas com 6 casas', { municipio: pr.municipio, uf: pr.uf, coord: pr.coord });
  ok(/X\s*CONSTATEI/.test(pr.desc) && /X\s*Mosca da Carambola/.test(pr.desc) && /aproximadamente\s+4,5\s*kg,\s*contendo\s+carambola e jambo\s+os mesmos foram apreendidos para posterior destruição\./.test(pr.desc),
    'CONSTATEI: descrição traz constatação, praga e frase da apreensão', pr.desc);
  ok(/X\s*Educação Sanitária:\s*orientação no desembarque/.test(pr.desc) && /Quantidade de pessoas abordadas:\s*32/.test(pr.desc), 'descrição com Educação Sanitária e pessoas abordadas', pr.desc);
  ok(/1\.569, de 13 de março de 2026/.test(pr.enq) && /1\.675, de 26 de agosto de 2026/.test(pr.enq) && /703, de 24 de julho de 2024/.test(pr.enq) && /818, de 21 de julho de 2025/.test(pr.enq),
    'enquadramento com Portarias 1.569/2026, 1.675/2026, 703/2024 e 818/2025', pr.enq);
  const enqExato = await p.evaluate(() => CONFIG.termoAeroporto.portarias.map(x => CONFIG.termoAeroporto.texto(x)).join(' '));
  ok(enqExato === 'PORTARIA SDA/MAPA nº 1.569, de 13 de março de 2026 (Mosca-da-Carambola); PORTARIA SDA/MAPA nº 1.675, de 26 de agosto de 2026 (Mosca-da-Carambola); PORTARIA MAPA nº 703, de 24 de julho de 2024 (Declaração de Emergência Fitossanitária para Monilíase); PORTARIA MAPA nº 818, de 21 de julho de 2025 (Prorrogação da Emergência Fitossanitária para Monilíase).',
    'portarias do Aeroporto vêm de CONFIG.termoAeroporto sem alterar o texto impresso', enqExato);

  // 4. Caso NÃO CONSTATEI: omite frase da apreensão no PDF, grava kg/contendo vazios e mantém campos escondidos ao reabrir
  await p.check('#taNaoConstatei');
  await p.evaluate(() => { window.__prints = []; });
  await p.click('#fTermoAero button[type=submit]');
  await p.waitForFunction(() => window.__prints && window.__prints.length, null, { timeout: 15000 });
  const prNao = await p.evaluate(() => window.__prints[0]);
  ok(/X\s*NÃO CONSTATEI/.test(prNao.desc) && !/apreendidos para posterior destruição|aproximadamente/.test(prNao.desc)
    && /X\s*Mosca da Carambola/.test(prNao.desc) && /X\s*Educação Sanitária:\s*orientação no desembarque/.test(prNao.desc) && /Quantidade de pessoas abordadas:\s*32/.test(prNao.desc),
    'NÃO CONSTATEI: PDF omite a frase de apreensão mantendo pragas, Educação Sanitária e pessoas abordadas', prNao.desc);

  await p.waitForTimeout(800);
  const turnos = await linhas('Turnos');
  const tAero = turnos.find(x => x.local === 'BVA - AEROPORTO');
  let tdSrv = null; try { tdSrv = JSON.parse((tAero && tAero.termoDados) || 'null'); } catch (e) {}
  ok(!!tAero && tdSrv && tdSrv.constatacao === 'nao_constatei' && tdSrv.kg === '' && tdSrv.contendo === '' && tdSrv.educacao === true && Number(tAero.pessoasEducacao) === 32,
    'NÃO CONSTATEI: servidor grava termoDados com kg e contendo vazios e pessoasEducacao', { pessoasEducacao: tAero && tAero.pessoasEducacao, tdSrv });

  // Reabrir o termo salvo com NÃO CONSTATEI já traz os campos de apreensão escondidos
  await p.click('#taVoltar'); await p.waitForSelector('[data-doc=termo]');
  await p.click('[data-doc=termo]'); await p.waitForSelector('#fTermoAero');
  ok(await p.isChecked('#taNaoConstatei') && !(await p.isVisible('#taKg')) && !(await p.isVisible('#taContendo')),
    'reabrir termo salvo com NÃO CONSTATEI mantém peso e conteúdo escondidos');

  // 5. Caso nenhum marcado: desmarcar NÃO CONSTATEI reexibe campos e PDF volta a trazer a frase da apreensão
  await p.uncheck('#taNaoConstatei');
  ok(await p.isVisible('#taKg') && await p.isVisible('#taContendo'), 'desmarcar NÃO CONSTATEI volta a mostrar peso e conteúdo');
  await p.evaluate(() => { window.__prints = []; });
  await p.click('#fTermoAero button[type=submit]');
  await p.waitForFunction(() => window.__prints && window.__prints.length, null, { timeout: 15000 });
  const prVazio = await p.evaluate(() => window.__prints[0]);
  ok(!/X\s*CONSTATEI/.test(prVazio.desc) && !/X\s*NÃO CONSTATEI/.test(prVazio.desc) && /aproximadamente\s+.*?kg,\s*contendo\s+.*?os mesmos foram apreendidos para posterior destruição\./.test(prVazio.desc),
    'nenhum marcado: PDF mantém a frase da apreensão para preenchimento', prVazio.desc);

  // Texto no limite dos campos: a letra da descrição diminui e o termo não passa por cima do rodapé; texto curto não muda
  ok(pr.fonte === '' && pr.folga > 0, 'texto curto: letra original e termo acima do rodapé', { fonte: pr.fonte, folga: pr.folga });
  await p.check('#taConstatei');
  await p.fill('#taContendo', 'CARAMBOLA, JAMBO E GOIABA EM BAGAGEM DE MÃO, '.repeat(9).slice(0, 300));
  await p.fill('#taEduTexto', 'ORIENTAÇÃO A PASSAGEIROS SOBRE PRAGAS QUARENTENÁRIAS, '.repeat(9).slice(0, 400));
  await p.evaluate(() => { window.__prints = []; });
  await p.click('#fTermoAero button[type=submit]');
  await p.waitForFunction(() => window.__prints && window.__prints.length, null, { timeout: 15000 });
  const prLongo = await p.evaluate(() => window.__prints[0]);
  ok(prLongo.fonte !== '' && prLongo.folga > 0, 'texto no limite: letra menor e termo acima do rodapé', { fonte: prLongo.fonte, folga: prLongo.folga });

  // 6. Outra BVA (CEASA) continua imprimindo o modelo padrão direto sem abrir #fTermoAero
  await p.click('#taVoltar'); await p.waitForSelector('[data-go=home]');
  await p.click('[data-go=home]'); await p.waitForSelector('#fTurno');
  await p.fill('#nTF', '72'); await p.selectOption('#nPosto', 'Fixa'); await p.selectOption('#nLocal', 'BVA - CEASA');
  await p.click('#fTurno button[type=submit]'); await p.waitForSelector('.contador');
  await p.click('#encerrar'); await p.waitForSelector('[data-doc=termo]');
  await p.evaluate(() => { window.__prints = []; });
  await p.click('[data-doc=termo]');
  await p.waitForFunction(() => window.__prints && window.__prints.length, null, { timeout: 15000 });
  const prCeasa = await p.evaluate(() => window.__prints[0]);
  ok(!prCeasa.aero && prCeasa.nome === 'BVA - CEASA', 'BVA - CEASA continua usando o modelo padrão direto', { aero: prCeasa.aero, nome: prCeasa.nome });

  ok(!err.length, 'sem erros de página', err);
  await b.close(); console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.'); process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
