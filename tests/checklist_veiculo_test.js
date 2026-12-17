'use strict';
// E2E do módulo "Check-list de veículo":
// - Módulo liberado para todos (com ou sem a permissão antiga checklistVeiculo); sync aceito de conta sem essa permissão
// - Carregamento sob demanda no app de campo e no Painel (0 KB na abertura)
// - Preenchimento completo (avarias + fotos + pneus + acessórios sem Disqueteira + combustível + obs)
// - Responsável automático (nome + matrícula do usuário logado, não editável e carimbado no servidor)
// - Offline -> online, imutabilidade pós-envio (só cancelamento permitido)
// - PDF em modo celular (caso curto 1 folha e caso longo + foto 2 folhas)
// - Aba "Check-list de veículos" no Painel com filtros por placa e por data
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const amb = require('./lib/amb');

const { API, APP: WEB, PAINEL } = amb;
const post = b => fetch(API + '/', { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const get = p => fetch(API + p).then(r => r.json());
let falhas = 0;
const ok = (cond, msg, extra) => {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg + (extra !== undefined ? ' -> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  if (!cond) falhas++;
};

// JPEG válido 100x80 para testar upload de foto de avaria
const JPEG_BYTES = Buffer.from([
  0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xFF, 0xDB, 0x00, 0x43, 0x00, 0x03, 0x02, 0x02, 0x03, 0x02, 0x02, 0x03,
  0x03, 0x03, 0x03, 0x04, 0x03, 0x03, 0x04, 0x05, 0x08, 0x05, 0x05, 0x04, 0x04, 0x05, 0x0A, 0x07,
  0x07, 0x06, 0x08, 0x0C, 0x0A, 0x0C, 0x0C, 0x0B, 0x0A, 0x0B, 0x0B, 0x0D, 0x0E, 0x12, 0x10, 0x0D,
  0x0E, 0x11, 0x0E, 0x0B, 0x0B, 0x10, 0x16, 0x10, 0x11, 0x13, 0x14, 0x15, 0x15, 0x15, 0x0C, 0x0F,
  0x17, 0x18, 0x16, 0x14, 0x18, 0x12, 0x14, 0x15, 0x14, 0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xFF, 0xC4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xFF, 0xC4, 0x00, 0x14,
  0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xFF, 0xDA, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3F, 0x00, 0x37, 0xFF, 0xD9
]);

(async () => {
  const printDir = process.env.GDV_PRINTS_CHK || '';
  if (printDir) fs.mkdirSync(printDir, { recursive: true });

  console.log('1. Permissões e API do Check-list...');
  const semPerm = await amb.usuario('Fiscal Sem Checklist', { aplicativo: 'campo', matricula: 'fisc.semchk' });
  const comPerm = await amb.usuario('Inspetor Ficticio Um', {
    aplicativo: 'campo',
    permissoes: ['campo', 'fiscalizacaoDeTransito', 'checklistVeiculo'],
    matricula: 'insp.chk01'
  });
  const gerente = await amb.usuario('Gerente Checklist', { aplicativo: 'painel', permissoes: ['gerencia'], matricula: 'ger.chk01' });

  ok(semPerm.modulos && semPerm.modulos.checklist === 1, 'módulo checklist liberado para todos, mesmo sem a permissão antiga checklistVeiculo', semPerm.modulos);
  ok(comPerm.modulos && comPerm.modulos.checklist === 1, 'módulo checklist continua ligado com a permissão antiga checklistVeiculo');

  // Conta sem a permissão antiga: o envio é aceito (módulo liberado para todos)
  const idNeg = crypto.randomUUID();
  const rNeg = await post({
    action: 'sync', key: semPerm.token, since: 0,
    checklists: [{ id: idNeg, data: '2026-12-14', condutor: 'Teste', carro: 'Fiat', modelo: 'Strada', placa: 'AAA1234', criadoEm: Date.now(), atualizadoEm: Date.now() }]
  });
  ok(rNeg.ok && !((rNeg.recusados && rNeg.recusados.checklists) || []).includes(idNeg), 'servidor aceita check-list de conta sem a permissão antiga checklistVeiculo', rNeg.recusados);

  // Envio com permissão: servidor carimba responsável automaticamente (ignora falsificação), bloqueia alteração posterior e aceita cancelamento
  const idApi = crypto.randomUUID(), ts1 = Date.now();
  const rOk = await post({
    action: 'sync', key: comPerm.token, since: 0,
    checklists: [{
      id: idApi, data: '2026-12-15', hora: '08:30', condutor: 'Condutor Ficticio Api',
      carro: 'Toyota', modelo: 'Hilux 4x4', placa: 'NOP-4567', ano: '2023', kmSaida: '32100',
      dataSaida: '2026-12-15', dataChegada: '2026-12-16', telefone: '92 98888-0001',
      avarias: JSON.stringify({ dianteira: { marcas: ['riscado'], texto: 'Risco leve no para-choque', fotos: [] } }),
      pneus: JSON.stringify({ dianteiroDireito: 'O', dianteiroEsquerdo: 'O', traseiroDireito: 'B', traseiroEsquerdo: 'B', step: 'M' }),
      acessorios: JSON.stringify(['Documentos', 'Macaco', 'Extintor']),
      acessoriosLivres: JSON.stringify([{ texto: 'Rádio comunicador', marcado: 1 }]),
      combustivel: '3/4', obsEstado: 'Limpo', obsAcessorios: 'Completos', obsGerais: 'Saída para missão.',
      responsavelNome: 'FALSIFICADO', responsavelMatricula: '999999',
      cancelado: 0, motivoCancel: '', excluido: 0, criadoEm: ts1, atualizadoEm: ts1
    }]
  });
  ok(rOk.ok && !(rOk.recusados && rOk.recusados.checklists), 'usuário com permissão grava check-list na planilha');

  const abaChk1 = await get('/__aba?nome=ChecklistsVeiculos');
  const cab = abaChk1[0] || [];
  const linhaApi = abaChk1.slice(1).find(l => l[0] === idApi);
  ok(!!linhaApi, 'registro salvo na aba ChecklistsVeiculos');
  ok(linhaApi[cab.indexOf('placa')] === 'NOP4567', 'placa normalizada (sem hífen, maiúscula)');
  ok(linhaApi[cab.indexOf('responsavelNome')] === 'Inspetor Ficticio Um' && linhaApi[cab.indexOf('responsavelMatricula')] === 'insp.chk01',
    'servidor carimba nome e matrícula do usuário logado ignorando falsificação');

  // Tenta alterar o condutor e a placa depois de enviado (deve ser ignorado pelo servidor!)
  const rAlt = await post({
    action: 'sync', key: comPerm.token, since: 0,
    checklists: [{
      id: idApi, condutor: 'ALTERADO INDEVIDAMENTE', placa: 'ZZZ9999',
      cancelado: 0, motivoCancel: '', atualizadoEm: ts1 + 5000
    }]
  });
  const abaChk2 = await get('/__aba?nome=ChecklistsVeiculos');
  const linhaApi2 = abaChk2.slice(1).find(l => l[0] === idApi);
  ok(rAlt.ok && linhaApi2[cab.indexOf('condutor')] === 'Condutor Ficticio Api' && linhaApi2[cab.indexOf('placa')] === 'NOP4567',
    'check-list enviado é imutável no servidor (alteração de conteúdo ignorada)');

  // Cancelamento continua permitido depois de enviado
  const rCanc = await post({
    action: 'sync', key: comPerm.token, since: 0,
    checklists: [{
      id: idApi, condutor: 'TENTA MUDAR NO CANCEL', cancelado: 1, motivoCancel: 'Viagem adiada', atualizadoEm: ts1 + 10000
    }]
  });
  const abaChk3 = await get('/__aba?nome=ChecklistsVeiculos');
  const linhaApi3 = abaChk3.slice(1).find(l => l[0] === idApi);
  ok(rCanc.ok && Number(linhaApi3[cab.indexOf('cancelado')]) === 1 && linhaApi3[cab.indexOf('motivoCancel')] === 'Viagem adiada'
    && linhaApi3[cab.indexOf('condutor')] === 'Condutor Ficticio Api',
    'cancelamento pós-envio aceito sem alterar o conteúdo do check-list');

  console.log('2. App de campo (sob demanda, offline, foto, PDF curto e longo)...');
  const browser = await amb.lancar();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(u => {
      localStorage.setItem('gdv.url', u);
      localStorage.setItem('gdv.semInstalar', '1');
      localStorage.setItem('gdv.imprimirNaPagina', '1');
      window.print = () => { window.__imprimiu = (window.__imprimiu || 0) + 1; };
    }, API + '/');
    const page = await ctx.newPage();
    const errosApp = [];
    page.on('pageerror', e => errosApp.push(e.message));
    await page.goto(WEB, { waitUntil: 'networkidle' });

    // Login no app com o usuário com permissão
    await page.waitForSelector('#fEntrar');
    await page.fill('#eMat', comPerm.matricula);
    await page.fill('#eSenha', comPerm.senha);
    await page.click('#fEntrar button:not([type=button])');
    await page.waitForSelector('button.modulo[data-v="checklist"]');

    // Carregamento sob demanda: antes de abrir o módulo, ChecklistUI ainda não foi carregado
    const carregadoAntes = await page.evaluate(() => typeof window.ChecklistUI !== 'undefined');
    ok(!carregadoAntes, 'app não carrega checklist.js na abertura (0 KB para quem não usa)');

    // Abre o módulo sob demanda
    await page.click('button.modulo[data-v="checklist"]');
    await page.waitForSelector('#chkBtnNovo');
    const carregadoDepois = await page.evaluate(() => typeof window.ChecklistUI !== 'undefined');
    ok(carregadoDepois, 'checklist.js carregado sob demanda ao abrir o módulo');

    // Novo check-list (Caso 1: texto curto, sem fotos -> 1 folha A4)
    await page.click('#chkBtnNovo');
    await page.waitForSelector('#chkForm');
    const temDisqueteira = await page.locator('#chkForm').innerText().then(t => /disqueteira/i.test(t));
    ok(!temDisqueteira, 'formulário não contém o item obsoleto "Disqueteira"');
    const respBox = await page.locator('.chk-resp-box').innerText();
    ok(respBox.includes('Inspetor Ficticio Um') && respBox.includes('insp.chk01'), 'responsável preenchido automaticamente com nome e matrícula');

    await page.fill('#chkCondutor', 'Osvaldo Ficticio Neto');
    await page.fill('#chkData', '2026-12-16');
    await page.fill('#chkTel', '(92) 99123-4567');
    await page.fill('#chkCarro', 'CHEVROLET');
    await page.fill('#chkModelo', 'ONIX 1.0 MT');
    await page.fill('#chkPlaca', 'QZA8B64');
    await page.fill('#chkAno', '2024');
    await page.fill('#chkKm', '45210');
    await page.fill('#chkDataSaida', '2026-12-16');
    await page.fill('#chkDataChegada', '2026-12-18');
    await page.check('input[data-av-marca="dianteira"][value="batido"]');
    await page.check('input[data-av-marca="dianteira"][value="quebrado"]');
    await page.fill('input[data-av-texto="dianteira"]', 'Para-choque dianteiro com avaria/colado');
    await page.check('input[data-av-marca="ladoDireito"][value="riscado"]');
    await page.fill('input[data-av-texto="ladoDireito"]', 'Risco superficial na porta direita');
    await page.check('input[name="pneu_dianteiroDireito"][value="M"]');
    await page.check('input[name="pneu_dianteiroEsquerdo"][value="M"]');
    await page.check('input[name="pneu_traseiroDireito"][value="B"]');
    await page.check('input[name="pneu_traseiroEsquerdo"][value="B"]');
    await page.check('input[name="pneu_step"][value="M"]');
    for (const ac of ['Macaco', 'Extintor', 'Chave de Roda', 'Antena', 'Tapete', 'Triângulo de Sinalização', 'Calotas']) {
      await page.check(`input[data-acess][value="${ac}"]`);
    }
    await page.check('input[data-livre-chk="0"]');
    await page.fill('input[data-livre-txt="0"]', 'Cartão combustível');
    await page.check('input[name="chkComb"][value="1/2"]');
    await page.fill('#chkObsEstado', 'Acabamento interno da tampa do porta-malas quebrado.');
    await page.fill('#chkObsAcess', 'Chave reserva entregue na base.');
    await page.fill('#chkObsGerais', 'Veículo liberado para fiscalização no interior.');

    if (printDir) await page.screenshot({ path: path.join(printDir, '01-celular-formulario.png'), fullPage: true });

    // Salva OFFLINE primeiro para validar funcionamento sem internet
    await fetch(`${API}/__off`);
    await page.click('#chkSalvar');
    await page.waitForSelector('#chkImprimir');
    const txtOffline = await page.locator('#view').innerText();
    ok(txtOffline.includes('Aguardando envio'), 'check-list funciona sem internet e marca aguardando envio');

    // Gera PDF do Caso 1 (texto curto, sem foto) em modo celular
    await page.click('#chkImprimir');
    await page.waitForFunction(() => !!document.getElementById('gdv-impressao'));
    if (printDir) {
      await page.pdf({ path: path.join(printDir, 'pdf-caso1-curto.pdf'), format: 'A4', printBackground: true });
    }

    // Volta online, sincroniza e verifica trava pós-envio
    await fetch(`${API}/__on`);
    await page.evaluate(() => Sync.sincronizar());
    await page.waitForSelector('#chkAvisoTravado', { timeout: 10000 });
    const txtTrav = await page.locator('#chkAvisoTravado').innerText();
    ok(txtTrav.includes('Check-list já enviado: não pode ser alterado'), 'após envio, tela exibe aviso de documento travado');
    if (printDir) await page.screenshot({ path: path.join(printDir, '02-celular-enviado-travado.png'), fullPage: true });

    // Caso 2: texto longo em MAIÚSCULAS + foto de avaria -> 2 folhas (folha 1 formulário + folha 2 fotos)
    await page.click('button[data-v="checklistnovo"]');
    await page.waitForSelector('#chkForm');
    const fotoTmp = path.join('/tmp', 'chk-foto-teste.jpg');
    fs.writeFileSync(fotoTmp, JPEG_BYTES);
    await page.fill('#chkCondutor', 'MARIA ANTONIETA DOS SANTOS PEREIRA DA SILVA');
    await page.fill('#chkData', '2026-12-16');
    await page.fill('#chkTel', '(92) 99999-8888');
    await page.fill('#chkCarro', 'MITSUBISHI');
    await page.fill('#chkModelo', 'L200 TRITON SPORT GLS 4X4');
    await page.fill('#chkPlaca', 'PHX9D21');
    await page.fill('#chkAno', '2025');
    await page.fill('#chkKm', '128450');
    await page.fill('#chkDataSaida', '2026-12-16');
    await page.fill('#chkDataChegada', '2026-12-20');
    for (const parte of ['ladoDireito', 'ladoEsquerdo', 'dianteira', 'traseira', 'superior', 'interior']) {
      await page.check(`input[data-av-marca="${parte}"][value="batido"]`);
      await page.check(`input[data-av-marca="${parte}"][value="riscado"]`);
      await page.check(`input[data-av-marca="${parte}"][value="quebrado"]`);
      await page.fill(`input[data-av-texto="${parte}"]`, 'AVARIA DETALHADA EM MAIUSCULAS PARA TESTAR QUEBRA DE LINHA E LIMITE VISUAL DA FOLHA A4');
    }
    await page.setInputFiles('input[data-av-foto="dianteira"]', fotoTmp);
    await page.waitForSelector('#chk-thumbs-dianteira .chk-thumb');
    await page.check('input[name="pneu_dianteiroDireito"][value="O"]');
    await page.check('input[name="pneu_dianteiroEsquerdo"][value="B"]');
    await page.check('input[name="pneu_traseiroDireito"][value="M"]');
    await page.check('input[name="pneu_traseiroEsquerdo"][value="R"]');
    await page.check('input[name="pneu_step"][value="O"]');
    await page.check('input[name="chkComb"][value="3/4"]');
    const txtLongo = 'OBSERVACAO LONGA EM MAIUSCULAS PARA VALIDAR MARGENS, CAIXA DE TEXTO, QUEBRA DE LINHA E RODAPE DE ASSINATURAS SEM CORTAR NENHUM ELEMENTO DA PAGINA A4. ';
    await page.fill('#chkObsEstado', txtLongo.repeat(3));
    await page.fill('#chkObsAcess', txtLongo.repeat(3));
    await page.fill('#chkObsGerais', txtLongo.repeat(3));

    await page.click('#chkSalvar');
    await page.waitForSelector('#chkAvisoTravado', { timeout: 10000 });
    await page.click('#chkImprimir');
    await page.waitForFunction(() => !!document.getElementById('gdv-impressao'));
    if (printDir) {
      await page.pdf({ path: path.join(printDir, 'pdf-caso2-longo-com-foto.pdf'), format: 'A4', printBackground: true });
    }
    try { fs.unlinkSync(fotoTmp); } catch (e) {}

    // Conferir que a foto subiu para a aba Arquivos com dono = checklists
    await page.waitForFunction(async () => (await Store.chaves('arquivos', 'enviado', 0)).length === 0, { timeout: 10000 }).catch(() => {});
    const arqsAba = await get('/__aba?nome=Arquivos');
    ok(arqsAba.slice(1).some(r => r[1] === 'checklists'), 'foto de avaria enviada ao Drive com dono = checklists');
    ok(errosApp.length === 0, 'nenhum erro de console no app de campo', errosApp);
    await ctx.close();

    console.log('3. Painel gerencial (aba Check-list de veículos sob demanda + filtros)...');
    const ctxP = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctxP.addInitScript(u => { localStorage.setItem('gdv.url', u); }, API + '/');
    const pgP = await ctxP.newPage();
    const errosP = [];
    pgP.on('pageerror', e => errosP.push(e.message));
    await pgP.goto(PAINEL, { waitUntil: 'networkidle' });
    await pgP.fill('#pn-matricula', gerente.matricula);
    await pgP.fill('#pn-senha', gerente.senha);
    await pgP.click('#pn-entrar-senha');
    await pgP.waitForSelector('#pn-app:not([hidden])');

    // Carregamento sob demanda no Painel
    const painelAntes = await pgP.evaluate(() => typeof window.PainelChecklist !== 'undefined');
    ok(!painelAntes, 'Painel não carrega painel-checklist.js na abertura (0 KB para quem não abre a aba)');

    await pgP.click('#pn-pasta-operacao');
    await pgP.click('#pn-aba-checklist');
    await pgP.waitForSelector('#pn-chk-filtros');
    await pgP.waitForSelector('.pn-tab tbody tr');
    const txtPainel = await pgP.locator('#pn-chk-resultado').innerText();
    ok(txtPainel.includes('QZA-8B64') && txtPainel.includes('PHX-9D21') && txtPainel.includes('NOP-4567'), 'aba Check-list de veículos lista os 3 registros');
    ok(!txtPainel.includes('99123-4567'), 'aba do Painel omite telefone do condutor (LGPD)');
    if (printDir) await pgP.screenshot({ path: path.join(printDir, '03-painel-aba-checklist.png') });

    // Filtro por placa
    await pgP.fill('#pn-chk-placa', 'QZA8B64');
    await pgP.click('#pn-chk-filtrar');
    await pgP.waitForFunction(() => document.querySelectorAll('#pn-chk-resultado .pn-tab tbody tr').length === 2); // 1 linha + 1 detalhe oculto
    const txtFiltPlaca = await pgP.locator('#pn-chk-resultado').innerText();
    ok(txtFiltPlaca.includes('QZA-8B64') && !txtFiltPlaca.includes('PHX-9D21'), 'filtro por placa funciona');

    // Filtro por data
    await pgP.click('#pn-chk-limpar');
    await pgP.waitForFunction(() => document.querySelectorAll('#pn-chk-resultado .pn-tab tbody tr').length === 8);   // 4 registros (com o da conta sem a permissão antiga) + detalhes ocultos
    await pgP.fill('#pn-chk-de', '2026-12-16');
    await pgP.fill('#pn-chk-ate', '2026-12-16');
    await pgP.click('#pn-chk-filtrar');
    await pgP.waitForFunction(() => document.querySelectorAll('#pn-chk-resultado .pn-tab tbody tr').length === 4);
    const txtFiltData = await pgP.locator('#pn-chk-resultado').innerText();
    ok(txtFiltData.includes('QZA-8B64') && !txtFiltData.includes('NOP-4567'), 'filtro por data funciona');

    ok(errosP.length === 0, 'nenhum erro de console no Painel', errosP);
    await ctxP.close();
  } finally {
    await browser.close();
  }
  console.log(falhas ? `\nFALHOU (${falhas})` : '\nTUDO VERDE');
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
