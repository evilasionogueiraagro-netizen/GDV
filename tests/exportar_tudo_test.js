'use strict';
// E2E da exportação completa ("Exportar tudo (cópia de segurança)"):
// - Permissões (só gerente) e recusa de driveId alheio
// - Auditoria obrigatória (HistoricoDeAlteracoes + AcessosADados)
// - Paginação de abas sem mascarar CPF
// - UI do Painel (botão na pasta Gestão, aviso LGPD, progresso, download do .zip)
// - Inspeção completa do .zip gerado: LEIA-ME.txt, Planilha-completa.xlsx, Cadastros/, Indice-arquivos.xlsx,
//   pastas por ano/mês/módulo/documento, cancelados, sem vínculo, nomes Windows-safe e sem PDF fantasma.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { chromium } = require('playwright-core');
const amb = require('./lib/amb');
const XLSX = require(path.join(amb.RAIZ, 'web/painel/vendor/xlsx/xlsx.mini.min.js'));

const { API, PAINEL: WEB } = amb;
const post = b => fetch(API + '/', { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const get = p => fetch(API + p).then(r => r.json());
let falhas = 0;
const ok = (cond, msg, extra) => {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg + (extra !== undefined ? ' -> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  if (!cond) falhas++;
};

// Leitor simples de ZIP STORE (mesmo formato gerado por painel-backup.js)
function lerZipStore(buf) {
  const entradas = new Map();
  let off = 0;
  while (off + 30 <= buf.length && buf.readUInt32LE(off) === 0x04034b50) {
    const tamDados = buf.readUInt32LE(off + 18);
    const tamNome = buf.readUInt16LE(off + 26);
    const tamExtra = buf.readUInt16LE(off + 28);
    const nome = buf.subarray(off + 30, off + 30 + tamNome).toString('utf8');
    const inicioDados = off + 30 + tamNome + tamExtra;
    const dados = buf.subarray(inicioDados, inicioDados + tamDados);
    entradas.set(nome, dados);
    off = inicioDados + tamDados;
  }
  return entradas;
}

// 1x1 JPEG mínimo válido (começa com FF D8 FF)
const JPEG_B64 = Buffer.from([
  0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xFF, 0xD9
]).toString('base64');
// 1x1 PNG mínimo válido (começa com 89 50 4E 47)
const PNG_B64 = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xDE, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82
]).toString('base64');

(async () => {
  console.log('1. Contas e dados fictícios...');
    const gerente = await amb.usuario('Gerente Exportacao', { aplicativo: 'painel', permissoes: ['gerencia'], matricula: 'gerente.exp' });
    const leitor = await amb.usuario('Leitor Painel', { aplicativo: 'painel', permissoes: ['painel'], matricula: 'leitor.exp' });
    const fiscal = await amb.usuario('Fiscal Campo Export', { aplicativo: 'campo', matricula: 'fiscal.exp' });

    const agora = Date.now();
    const tfAtivoId = crypto.randomUUID();
    const tfCancelId = crypto.randomUUID();
    const termoPceId = crypto.randomUUID();
    const eduId = crypto.randomUUID();
    const turnoId = 'turno-exp-1';

    const rSync = await post({
      action: 'sync', key: fiscal.token, since: 0,
      turnos: [{
        id: turnoId, numeroTF: 'TF-010-A-2026', data: '2026-12-10', letra: 'A', inicio: '06:00', fim: '14:00',
        fiscal: 'Fiscal Campo Export', local: 'BVA - CEASA', unidade: 'MANAUS', posto: 'Fixa', encerrado: 1,
        criadoEm: agora, atualizadoEm: agora
      }],
      veiculos: [{
        id: 'veic-exp-1', turnoId, hora: '07:30', placa: 'AAA1A11', tipo: 'PA', pessoas: 2, obs: '',
        excluido: 0, criadoEm: agora, atualizadoEm: agora
      }],
      tfs: [
        {
          id: tfAtivoId, barreira: 'BVA-Humaita', ano: 2026, numero: 123, numeroTxt: 'TF 123-2026', turnoId,
          data: '2026-12-12', hora: '09:15', fiscal: 'Fiscal Campo Export', local: 'BVA - Humaitá', placa: 'AAA1A11',
          origem: 'Humaitá', destino: 'Manaus', doc: '12345678909', nome: 'Fiscalizado Ficticio Um',
          endereco: 'Rua Teste, 10', municipio: 'Humaitá', uf: 'AM', telefone: '92 90000-0001', relacao: 'Motorista',
          inspecao: 1, procedimento: 'liberacao', produtos: JSON.stringify(['BANANA - 100 Kg']),
          constatacao: 'Sem irregularidades.', cancelado: 0, recusaAssinatura: 0, criadoEm: agora, atualizadoEm: agora
        },
        {
          id: tfCancelId, barreira: 'BVA-Humaita', ano: 2026, numero: 124, numeroTxt: 'TF 124/2026:Teste*', turnoId,
          data: '2026-12-13', hora: '10:00', fiscal: 'Fiscal Campo Export', local: 'BVA - Humaitá', placa: 'BBB2B22',
          origem: 'Humaitá', destino: 'Manaus', doc: '98765432100', nome: 'Fiscalizado Ficticio Dois',
          endereco: 'Rua Teste, 20', municipio: 'Humaitá', uf: 'AM', telefone: '92 90000-0002', relacao: 'Motorista',
          inspecao: 1, procedimento: 'apreensao', produtos: JSON.stringify(['CITROS - 50 Kg']),
          constatacao: 'Cancelado por erro.', cancelado: 1, motivoCancel: 'Erro de preenchimento', recusaAssinatura: 1,
          criadoEm: agora, atualizadoEm: agora
        }
      ],
      pessoas: [{
        id: '12345678909', tipo: 'CPF', nome: 'Fiscalizado Ficticio Um', municipio: 'Humaitá', uf: 'AM',
        telefone: '92 90000-0001', criadoEm: agora, atualizadoEm: agora
      }],
      termosPce: [{
        id: termoPceId, unidade: 'AUTAZES', ano: 2026, numero: 1, numeroTxt: '001.2026.AUTAZES',
        programa: 'Monilíase', doc: '12345678909', nome: 'Produtor Ficticio', municipio: 'Autazes', uf: 'AM',
        data: '2026-12-14', hora: '11:00', servidor: 'Fiscal Campo Export', cancelado: 0, excluido: 0,
        criadoEm: agora, atualizadoEm: agora
      }],
      termosEducacao: [{
        id: eduId, unidade: 'MANAUS', ano: 2026, numero: 5, numeroTxt: '005.2026.MANAUS',
        data: '2026-11-20', hora: '15:00', municipio: 'Manaus', local: 'Feira Ficticia',
        tipoMedida: 'Palestra', pessoas: 25, folders: 20, servidor: 'Fiscal Campo Export',
        cancelado: 0, excluido: 0, criadoEm: agora, atualizadoEm: agora
      }]
    });
    ok(rSync.ok === true, 'dados fictícios gravados via sync');

    // Enviar anexos reais no Drive falso: foto + assinatura no TF ativo, foto no Termo PCE, e 1 foto órfã (Sem vinculo)
    const arqTfFoto = await post({
      action: 'arquivoEnviar', key: fiscal.token, base64: JPEG_B64,
      arquivo: { id: crypto.randomUUID(), dono: 'tfs', donoId: tfAtivoId, tipo: 'foto', mime: 'image/jpeg' }
    });
    const arqTfAss = await post({
      action: 'arquivoEnviar', key: fiscal.token, base64: PNG_B64,
      arquivo: { id: crypto.randomUUID(), dono: 'tfs', donoId: tfAtivoId, tipo: 'assinatura', papel: 'servidor', mime: 'image/png' }
    });
    const arqPceFoto = await post({
      action: 'arquivoEnviar', key: fiscal.token, base64: JPEG_B64,
      arquivo: { id: crypto.randomUUID(), dono: 'termosPce', donoId: termoPceId, tipo: 'foto', mime: 'image/jpeg' }
    });
    const arqOrfao = await post({
      action: 'arquivoEnviar', key: fiscal.token, base64: JPEG_B64,
      arquivo: { id: crypto.randomUUID(), dono: 'tfs', donoId: 'id-inexistente-orfao', tipo: 'foto', mime: 'image/jpeg' }
    });
    ok(arqTfFoto.ok && arqTfAss.ok && arqPceFoto.ok && arqOrfao.ok, 'arquivos fictícios enviados ao Drive simulado', [arqTfFoto.erro, arqTfAss.erro, arqPceFoto.erro, arqOrfao.erro]);

    // Adicionar uma linha na aba Arquivos apontando para um driveId inexistente (simula arquivo apagado no Drive)
    const tsDez2026 = Date.parse('2026-12-15T12:00:00-04:00');
    await fetch(`${API}/__append?aba=Arquivos&row=${encodeURIComponent(JSON.stringify([
      crypto.randomUUID(), 'tfs', tfAtivoId, 'foto', '', 'foto-apagada.jpg', 'image/jpeg', 123, 'arq-inexistente-999', '', 'Fiscal Campo Export', tsDez2026, ''
    ]))}`);

    // Garantir criação dos cabeçalhos oficiais antes de inserir linhas fictícias com credenciais/segredos
    for (const nomeAba of ['Fiscais', 'AdmSessoes', 'Administrativo', 'Aparelhos']) {
      await get(`/__fn?nome=aba_&args=${encodeURIComponent(JSON.stringify([nomeAba]))}`);
    }
    const SEGREDOS_TESTE = {
      fiscalToken: 'TOK-FISCAL-SEGREDO-99999',
      fiscalCodigo: 'COD-ATIV-FISCAL-88888',
      admSessaoHash: 'HASH-ADMSESSAO-77777',
      admCodigo: 'COD-PORTAL-ADM-66666',
      aparelhoCred: 'CRED-APARELHO-55555'
    };
    await fetch(`${API}/__append?aba=Fiscais&row=${encodeURIComponent(JSON.stringify([
      'Fiscal Legado', SEGREDOS_TESTE.fiscalCodigo, 0, 1, SEGREDOS_TESTE.fiscalToken, agora, 'campo', 'Sistema', 0, '', 0
    ]))}`);
    await fetch(`${API}/__append?aba=AdmSessoes&row=${encodeURIComponent(JSON.stringify([
      'adms-1', SEGREDOS_TESTE.admSessaoHash, 'adm-1', 'web', agora, agora + 10000, agora, 0
    ]))}`);
    await fetch(`${API}/__append?aba=Administrativo&row=${encodeURIComponent(JSON.stringify([
      'adm-1', 'adm@teste.local', 'Adm Legado', 1, agora, 'Sistema', agora, SEGREDOS_TESTE.admCodigo, agora + 10000, agora, 'Sistema', 0, '', 0
    ]))}`);
    await fetch(`${API}/__append?aba=Aparelhos&row=${encodeURIComponent(JSON.stringify([
      'ap-1', 'Fiscal Campo Export', '1.0', 'Android', 1, 1, agora, '{}', '', '[]', '{}', '', 0, 'pwa', 'ok', SEGREDOS_TESTE.aparelhoCred, agora
    ]))}`);
    // Coletar hashes reais gravados em Usuarios e SessoesDosUsuarios para checar que não vazam
    const usuariosRaw = await get('/__aba?nome=Usuarios');
    const sessoesRaw = await get('/__aba?nome=SessoesDosUsuarios');
    const hashesReais = [
      ...usuariosRaw.slice(1).map(r => String(r[3] || '')).filter(Boolean),   // senhaHash
      ...sessoesRaw.slice(1).map(r => String(r[2] || '')).filter(Boolean)     // tokenHash
    ];
    ok(hashesReais.length >= 4, 'planilha contém hashes reais de senha e sessão para validar a filtragem', hashesReais.length);

    console.log('2. Permissões, paginação e auditoria na API...');
    const negLeitor = await post({ action: 'painelExportarPlano', key: leitor.token });
    ok(!negLeitor.ok, 'leitor sem gerência é recusado em painelExportarPlano', negLeitor.erro);

    const negCampo = await post({ action: 'painelExportarPlano', key: fiscal.token });
    ok(!negCampo.ok, 'fiscal de campo é recusado em painelExportarPlano', negCampo.erro);

    const negDrive = await post({ action: 'painelExportarArquivo', key: gerente.token, driveId: 'fake' });
    ok(!negDrive.ok, 'painelExportarArquivo recusa driveId fora do sistema', negDrive.erro);

    const planoApi = await post({ action: 'painelExportarPlano', key: gerente.token });
    ok(planoApi.ok && Array.isArray(planoApi.abas) && planoApi.abas.length >= 5, 'gerente obtém plano de exportação');
    ok(Array.isArray(planoApi.arquivos) && planoApi.arquivos.length === 5, 'plano lista os 5 arquivos registrados (4 reais + 1 faltando)');

    const histRows = await get('/__aba?nome=HistoricoDeAlteracoes');
    const temAuditoria = (histRows || []).some(r => String(r[3] || '') === 'exportacao_completa');
    ok(temAuditoria, 'exportação registrada na auditoria (HistoricoDeAlteracoes)');

    const p1 = await post({ action: 'painelExportarAba', key: gerente.token, aba: 'TFs', inicio: 0, limite: 1 });
    const p2 = await post({ action: 'painelExportarAba', key: gerente.token, aba: 'TFs', inicio: p1.proximo, limite: 1 });
    ok(p1.ok && p1.linhas.length === 1 && p1.proximo === 1 && p2.ok && p2.linhas.length === 1 && p2.proximo === null, 'paginação de aba em lotes funciona');
    const idxDoc = p1.colunas.indexOf('doc');
    const cpfs = [p1.linhas[0][idxDoc], p2.linhas[0][idxDoc]].map(String);
    ok(cpfs.includes('12345678909') && cpfs.includes('98765432100'), 'CPF sai completo na exportação (sem mascaramento)');

    console.log('3. Fluxo completo no Painel (Playwright + download real do .zip)...');
    const browser = await amb.lancar();
    try {
      // 3a. Conferir que usuário só leitura NÃO vê o botão
      const ctxLeitor = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctxLeitor.addInitScript(u => { localStorage.setItem('gdv.url', u); }, API + '/');
      const pgL = await ctxLeitor.newPage();
      await pgL.goto(WEB, { waitUntil: 'networkidle' });
      await pgL.fill('#pn-matricula', leitor.matricula);
      await pgL.fill('#pn-senha', leitor.senha);
      await pgL.click('#pn-entrar-senha');
      await pgL.waitForSelector('#pn-app:not([hidden])');
      const temPastaGestaoL = await pgL.locator('#pn-pasta-gestao').isVisible().catch(() => false);
      if (temPastaGestaoL) await pgL.click('#pn-pasta-gestao');
      const temBtnL = await pgL.locator('#pn-exportar-abrir').isVisible().catch(() => false);
      ok(!temBtnL, 'usuário só leitura não vê o botão Exportar tudo');
      await ctxLeitor.close();

      // 3b. Gerente abre pasta Gestão, vê botão, abre modal, inicia exportação e baixa o .zip
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
      await ctx.addInitScript(u => { localStorage.setItem('gdv.url', u); }, API + '/');
      const page = await ctx.newPage();
      const errosConsole = [];
      page.on('pageerror', e => errosConsole.push(e.message));
      await page.goto(WEB, { waitUntil: 'networkidle' });
      await page.fill('#pn-matricula', gerente.matricula);
      await page.fill('#pn-senha', gerente.senha);
      await page.click('#pn-entrar-senha');
      await page.waitForSelector('#pn-app:not([hidden])');

      await page.click('#pn-pasta-gestao');
      await page.waitForSelector('#pn-exportar-abrir');
      const printDir = process.env.GDV_PRINTS_EXPORT || '';
      if (printDir) {
        fs.mkdirSync(printDir, { recursive: true });
        await page.screenshot({ path: path.join(printDir, '01-botao-gestao.png') });
      }
      await page.click('#pn-exportar-abrir');
      await page.waitForSelector('#pn-backup-dlg[open]');

      const txtModal = await page.locator('#pn-backup-dlg').innerText();
      ok(txtModal.includes('Guardar só em computador da ADAF'), 'modal exibe aviso LGPD "Guardar só em computador da ADAF"');
      if (printDir) await page.screenshot({ path: path.join(printDir, '02-modal-aviso.png') });

      const dlPromise = page.waitForEvent('download', { timeout: 30000 });
      await page.click('#pn-backup-iniciar');
      const download = await dlPromise;
      await page.waitForSelector('#pn-backup-ok:not([hidden])');
      if (printDir) await page.screenshot({ path: path.join(printDir, '03-progresso-concluido.png') });

      const zipNome = download.suggestedFilename();
      ok(/^GDV-copia-\d{4}-\d{2}-\d{2}\.zip$/.test(zipNome), 'nome do arquivo .zip segue GDV-copia-AAAA-MM-DD.zip', zipNome);
      const zipPath = amb.saida(zipNome);
      await download.saveAs(zipPath);
      const zipBuf = fs.readFileSync(zipPath);
      const entradas = lerZipStore(zipBuf);
      const caminhos = [...entradas.keys()];
      console.log(`  Pacote gerado: ${zipNome} (${zipBuf.length} bytes, ${caminhos.length} arquivos)`);
      if (printDir) fs.writeFileSync(path.join(printDir, 'lista-pacote.txt'), caminhos.sort().join('\n') + '\n');

      // Validações da estrutura do ZIP
      const raiz = zipNome.replace(/\.zip$/, '');
      const tem = sufixo => caminhos.some(c => c.endsWith(sufixo));
      const achar = pred => caminhos.find(pred);

      ok(entradas.has(`${raiz}/LEIA-ME.txt`), 'contém LEIA-ME.txt na raiz');
      ok(entradas.has(`${raiz}/Planilha-completa.xlsx`), 'contém Planilha-completa.xlsx na raiz');
      ok(entradas.has(`${raiz}/Indice-arquivos.xlsx`), 'contém Indice-arquivos.xlsx na raiz');
      ok(entradas.has(`${raiz}/Cadastros/Cadastros.xlsx`), 'contém Cadastros/Cadastros.xlsx');
      ok(entradas.has(`${raiz}/2026/Resumo-2026.xlsx`), 'contém 2026/Resumo-2026.xlsx');
      ok(entradas.has(`${raiz}/2026/2026-12 dezembro/Resumo-2026-12.xlsx`), 'contém 2026/2026-12 dezembro/Resumo-2026-12.xlsx');
      ok(entradas.has(`${raiz}/2026/2026-12 dezembro/Historico-2026-12.xlsx`), 'contém Historico-2026-12.xlsx');

      // Pasta do TF ativo com dados.json + foto + assinatura
      const pastaTfAtivo = achar(c => c.includes('/2026/2026-12 dezembro/TF Barreira/TF 123-2026 BVA-Humaita/dados.json'));
      ok(!!pastaTfAtivo, 'TF ativo tem pasta própria pelo número oficial com dados.json', pastaTfAtivo);
      const anexosTfAtivo = caminhos.filter(c => c.includes('/TF Barreira/TF 123-2026 BVA-Humaita/') && !c.endsWith('dados.json'));
      ok(anexosTfAtivo.length === 2, 'TF ativo tem foto e assinatura na própria pasta', anexosTfAtivo.length);

      // Pasta do TF cancelado com " (CANCELADO)" e sem caracteres proibidos no Windows
      const pastaTfCancel = achar(c => c.includes('/TF Barreira/') && c.includes(' (CANCELADO)/dados.json'));
      ok(!!pastaTfCancel, 'TF cancelado tem " (CANCELADO)" no nome da pasta', pastaTfCancel);

      // Pasta do Termo PCE com foto
      const pastaPce = achar(c => c.includes('/2026/2026-12 dezembro/PCE/Termo 001.2026.AUTAZES/dados.json'));
      ok(!!pastaPce, 'Termo PCE tem pasta própria em PCE/', pastaPce);
      const anexosPce = caminhos.filter(c => c.includes('/PCE/Termo 001.2026.AUTAZES/') && !c.endsWith('dados.json'));
      ok(anexosPce.length === 1, 'Termo PCE tem foto na própria pasta');

      // Pasta do Termo de Educação no mês 11
      const pastaEdu = achar(c => c.includes('/2026/2026-11 novembro/Educacao Sanitaria/Educacao 005.2026.MANAUS/dados.json'));
      ok(!!pastaEdu, 'Termo de Educação fica em 2026-11 novembro/Educacao Sanitaria/', pastaEdu);

      // Arquivo órfão em Sem vinculo/
      const arqSemVinc = achar(c => c.includes('/Sem vinculo/'));
      ok(!!arqSemVinc, 'arquivo sem documento ligado vai para Sem vinculo/', arqSemVinc);

      // Nomes Windows-safe e caminho < 260 chars
      const proibidoWin = caminhos.filter(c => /[\\:*?"<>|]/.test(c));
      ok(proibidoWin.length === 0, 'nenhum caminho tem caractere proibido no Windows', proibidoWin);
      const longoDemais = caminhos.filter(c => c.length >= 220);
      ok(longoDemais.length === 0, 'todos os caminhos ficam bem abaixo do limite de 260 chars do Windows', longoDemais);

      // Conteúdo do LEIA-ME.txt
      const leiaMe = entradas.get(`${raiz}/LEIA-ME.txt`).toString('utf8');
      ok(leiaMe.includes('Gerente Exportacao'), 'LEIA-ME.txt traz quem exportou');
      ok(leiaMe.includes('GUARDAR APENAS EM COMPUTADOR DA ADAF'), 'LEIA-ME.txt traz aviso LGPD');
      ok(leiaMe.includes('Senhas e sessoes nao sao exportadas; ao restaurar, os usuarios precisam de senha nova.'), 'LEIA-ME.txt avisa que senhas e sessões não são exportadas');
      ok(leiaMe.includes('foto-apagada.jpg'), 'LEIA-ME.txt lista arquivo faltando no Drive');
      ok(leiaMe.includes('nenhum PDF novo foi gerado'), 'LEIA-ME.txt anota ausência de PDFs sem gerar novos');

      // Conteúdo do Planilha-completa.xlsx (CPF sem mascaramento e ZERO credenciais!)
      const wbFull = XLSX.read(entradas.get(`${raiz}/Planilha-completa.xlsx`), { type: 'buffer' });
      ok(wbFull.SheetNames.includes('TFs') && wbFull.SheetNames.includes('HistoricoDeAlteracoes'), 'Planilha-completa.xlsx tem abas TFs e HistoricoDeAlteracoes');
      const linhasTfXlsx = XLSX.utils.sheet_to_json(wbFull.Sheets.TFs);
      ok(linhasTfXlsx.some(r => String(r.doc) === '12345678909'), 'Planilha-completa.xlsx preserva CPF completo sem mascaramento');

      // Segurança: colunas sensíveis vazias (cabeçalhos preservados), senhaProvisoria/senhaAlteradaEm mantidos, e nenhum segredo em nenhum .xlsx ou arquivo do .zip
      const matUsr = XLSX.utils.sheet_to_json(wbFull.Sheets.Usuarios, { header: 1 });
      ok(matUsr[0].includes('senhaHash') && matUsr[0].includes('senhaSal'), 'Usuarios mantém cabeçalhos senhaHash e senhaSal');
      const idxSH = matUsr[0].indexOf('senhaHash'), idxSS = matUsr[0].indexOf('senhaSal');
      const idxSP = matUsr[0].indexOf('senhaProvisoria'), idxSA = matUsr[0].indexOf('senhaAlteradaEm');
      ok(matUsr.slice(1).every(l => !l[idxSH] && !l[idxSS]), 'Usuarios exporta senhaHash e senhaSal vazios');
      ok(matUsr.slice(1).some(l => l[idxSP] !== '' && l[idxSP] !== undefined) && matUsr.slice(1).some(l => Number(l[idxSA]) > 0), 'Usuarios preserva senhaProvisoria e senhaAlteradaEm');

      const todosSegredos = [...hashesReais, ...Object.values(SEGREDOS_TESTE)];
      const textoPlanilhas = [
        entradas.get(`${raiz}/Planilha-completa.xlsx`),
        entradas.get(`${raiz}/Cadastros/Cadastros.xlsx`)
      ].map(buf => {
        const wb = XLSX.read(buf, { type: 'buffer' });
        return wb.SheetNames.map(s => JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1 }))).join('\n');
      }).join('\n');
      const textoZipResto = [...entradas.entries()]
        .filter(([k]) => !k.endsWith('.xlsx'))
        .map(([, b]) => b.toString('utf8')).join('\n');
      const vazados = todosSegredos.filter(s => textoPlanilhas.includes(s) || textoZipResto.includes(s));
      ok(vazados.length === 0, 'nenhum hash, token ou código de ativação aparece no .zip', vazados);

      // Conteúdo do Resumo-2026.xlsx (emitidos, cancelados, recusas)
      const wbAno = XLSX.read(entradas.get(`${raiz}/2026/Resumo-2026.xlsx`), { type: 'buffer' });
      const matAno = XLSX.utils.sheet_to_json(wbAno.Sheets[wbAno.SheetNames[0]], { header: 1 });
      const linhaDez = matAno.find(l => String(l[0] || '').startsWith('2026-12'));
      ok(!!linhaDez && linhaDez[1] === 2 && linhaDez[2] === 1 && linhaDez[3] === 1, 'Resumo-2026.xlsx conta 2 TFs emitidos, 1 cancelado e 1 recusa em dez/2026', linhaDez);

      ok(errosConsole.length === 0, 'nenhum erro de console no navegador', errosConsole);
      await ctx.close();
    } finally {
      await browser.close();
    }
  console.log(falhas ? `\nFALHOU (${falhas})` : '\nTUDO VERDE');
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
