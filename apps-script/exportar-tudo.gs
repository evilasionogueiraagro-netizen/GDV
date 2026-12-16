/* ---------- Exportação completa (cópia de segurança do sistema) ----------
 * Só administrador/gerente (adminDoToken_(token, true)).
 * Baixa a planilha inteira em lotes (painelExportarPlano + painelExportarAba) e os arquivos do Drive um a um (painelExportarArquivo),
 * para respeitar o limite de tempo e de tamanho de resposta do Apps Script. O navegador organiza as pastas por ano/mês/documento e monta o ZIP.
 * Toda exportação fica registrada na auditoria (HistoricoDeAlteracoes e AcessosADados).
 */

const EXPORT_LIMITE_LINHAS_ = 1000;
const EXPORT_MAX_ARQUIVO_BYTES_ = 15 * 1024 * 1024;   // 15 MB por arquivo individual (limite seguro de base64 no Apps Script)

/**
 * Colunas de credenciais/segredos que NUNCA devem sair na cópia de segurança.
 * O cabeçalho da coluna permanece intacto para preservar a estrutura da planilha; apenas os valores saem vazios.
 */
const EXPORT_COLUNAS_SENSIVEIS_ = {
  Usuarios: ['senhaHash', 'senhaSal', 'linkSenhaHash'],
  SessoesDosUsuarios: ['tokenHash'],
  AdmSessoes: ['hash'],
  Fiscais: ['token', 'codigo'],
  Administrativo: ['codigo'],
  Aparelhos: ['cred']
};
const EXPORT_COLUNAS_PRESERVAR_ = { senhaProvisoria: 1, senhaAlteradaEm: 1 };

function colunaSensivelExport_(aba, nomeColuna) {
  const col = String(nomeColuna || '').trim();
  if (!col || EXPORT_COLUNAS_PRESERVAR_[col]) return false;
  const listaAba = EXPORT_COLUNAS_SENSIVEIS_[aba];
  if (listaAba && listaAba.indexOf(col) >= 0) return true;
  return /hash|token|senhasal|segredo|secret/i.test(col);
}

/** Serializa um valor de célula para JSON preservando datas e tipos simples. */
function valorCelulaExport_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString();
  return v;
}

/** Percorre a pasta "GDV - Arquivos" (se disponível) para incluir eventuais arquivos órfãos que não estejam na aba Arquivos. */
function listarArquivosExtrasDrive_(idsConhecidos) {
  const extras = [];
  const pastaId = PropertiesService.getScriptProperties().getProperty('PASTA_ARQUIVOS');
  if (!pastaId) return extras;
  let raiz;
  try { raiz = DriveApp.getFolderById(pastaId); if (!raiz || raiz.isTrashed()) return extras; } catch (e) { return extras; }
  const visitar = function (pasta, caminho) {
    if (typeof pasta.getFiles === 'function') {
      const itF = pasta.getFiles();
      while (itF.hasNext()) {
        const f = itF.next();
        if (typeof f.isTrashed === 'function' && f.isTrashed()) continue;
        const fid = f.getId();
        if (idsConhecidos[fid]) continue;
        idsConhecidos[fid] = 1;
        const criado = typeof f.getDateCreated === 'function' ? f.getDateCreated().getTime() : 0;
        let mime = '', tamanho = 0;
        try { if (typeof f.getMimeType === 'function') mime = f.getMimeType() || ''; } catch (e) { /* segue sem mime */ }
        try { if (typeof f.getSize === 'function') tamanho = Number(f.getSize()) || 0; } catch (e) { /* segue sem tamanho */ }
        extras.push({
          id: 'drive-' + fid, dono: '', donoId: '', tipo: 'arquivo', papel: '',
          nome: f.getName(), mime: mime, tamanho: tamanho, driveId: fid,
          criadoEm: criado, rotulo: caminho
        });
      }
    }
    if (typeof pasta.getFolders === 'function') {
      const itP = pasta.getFolders();
      while (itP.hasNext()) {
        const sub = itP.next();
        if (typeof sub.isTrashed === 'function' && sub.isTrashed()) continue;
        visitar(sub, caminho ? caminho + '/' + sub.getName() : sub.getName());
      }
    }
  };
  try { visitar(raiz, ''); } catch (e) { /* melhor esforço */ }
  return extras;
}

/** Verifica se o driveId está listado na aba Arquivos ou dentro da árvore da pasta "GDV - Arquivos". */
function arquivoPertenceAoSistema_(driveId) {
  const regs = lerLeitura_('Arquivos');
  for (let i = 0; i < regs.length; i++) {
    if (String(regs[i].driveId || '') === driveId) return regs[i];
  }
  const pastaId = PropertiesService.getScriptProperties().getProperty('PASTA_ARQUIVOS');
  if (!pastaId) return null;
  try {
    const f = DriveApp.getFileById(driveId);
    if (!f || (typeof f.isTrashed === 'function' && f.isTrashed())) return null;
    if (typeof f.getParents === 'function') {
      const fila = [];
      const it = f.getParents();
      while (it.hasNext()) fila.push(it.next());
      let passos = 0;
      while (fila.length && passos < 20) {
        passos++;
        const p = fila.shift();
        if (p.getId() === pastaId) return { driveId: driveId, nome: f.getName() };
        if (typeof p.getParents === 'function') {
          const itp = p.getParents();
          while (itp.hasNext()) fila.push(itp.next());
        }
      }
    }
  } catch (e) { return null; }
  return null;
}

/**
 * Etapa 1 da exportação completa: devolve a lista de todas as abas (com contagem de linhas) e de todos os arquivos no Drive.
 * Registra obrigatoriamente a exportação na auditoria (HistoricoDeAlteracoes).
 */
function painelExportarPlano(token) {
  const admin = adminDoToken_(token, true);
  const ss = planilha_();
  const abas = ss.getSheets().map(function (sh) {
    return { nome: sh.getName(), linhas: Math.max(0, sh.getLastRow() - 1) };
  });
  const idsConhecidos = {};
  const arquivos = lerLeitura_('Arquivos').filter(function (r) {
    return r && String(r.driveId || '').trim();
  }).map(function (r) {
    const did = String(r.driveId).trim();
    idsConhecidos[did] = 1;
    return {
      id: String(r.id || ''), dono: String(r.dono || ''), donoId: String(r.donoId || ''),
      tipo: String(r.tipo || ''), papel: String(r.papel || ''), nome: String(r.nome || ''),
      mime: String(r.mime || ''), tamanho: Number(r.tamanho) || 0, driveId: did,
      criadoEm: Number(r.criadoEm) || 0, rotulo: String(r.rotulo || '')
    };
  });
  const extras = listarArquivosExtrasDrive_(idsConhecidos);
  const todosArquivos = arquivos.concat(extras);
  const agora = Date.now();
  comLock_(function () {
    historicoAcesso_([{
      usuarioId: USUARIO_ATUAL_ ? USUARIO_ATUAL_.id : admin,
      acao: 'exportacao_completa',
      tabela: 'Sistema',
      registroId: 'copia-seguranca',
      antes: null,
      depois: { exportadoPor: admin, abas: abas.length, arquivos: todosArquivos.length }
    }]);
  });
  return {
    ok: true,
    exportadoEm: agora,
    exportadoPor: admin,
    versao: VERSAO_CODIGO,
    limiteLinhas: EXPORT_LIMITE_LINHAS_,
    abas: abas,
    arquivos: todosArquivos
  };
}

/**
 * Etapa 2 da exportação completa: lê uma fatia de linhas de uma aba da planilha (todos os campos, sem mascaramento).
 */
function painelExportarAba(token, req) {
  adminDoToken_(token, true);
  const nome = String((req && req.aba) || '').trim();
  if (!nome) throw new Error('Aba não informada.');
  const sh = planilha_().getSheetByName(nome);
  if (!sh) throw new Error('Aba não encontrada: ' + nome);
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow <= 0 || lastCol <= 0) {
    return { ok: true, aba: nome, colunas: [], linhas: [], total: 0, proximo: null };
  }
  const colunas = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (c) { return String(c === null || c === undefined ? '' : c); });
  const total = Math.max(0, lastRow - 1);
  const inicio = Math.max(0, Number(req && req.inicio) || 0);
  const limite = Math.min(EXPORT_LIMITE_LINHAS_, Math.max(1, Number(req && req.limite) || EXPORT_LIMITE_LINHAS_));
  if (inicio >= total) {
    return { ok: true, aba: nome, colunas: colunas, linhas: [], total: total, proximo: null };
  }
  const sensiveis = colunas.map(function (c) { return colunaSensivelExport_(nome, c); });
  const qtd = Math.min(limite, total - inicio);
  const brutas = sh.getRange(2 + inicio, 1, qtd, lastCol).getValues();
  const linhas = brutas.map(function (l) {
    return l.map(function (v, idx) { return sensiveis[idx] ? '' : valorCelulaExport_(v); });
  });
  const proximo = inicio + qtd < total ? inicio + qtd : null;
  return { ok: true, aba: nome, colunas: colunas, linhas: linhas, total: total, proximo: proximo };
}

/**
 * Etapa 3 da exportação completa: baixa UM arquivo do Drive (foto, assinatura ou PDF) em base64.
 * Se o arquivo não existir mais no Drive ou exceder o limite, devolve ok: false com faltando/grandeDemais para não abortar o pacote.
 */
function painelExportarArquivo(token, req) {
  adminDoToken_(token, true);
  const driveId = String((req && req.driveId) || '').trim();
  if (!driveId || driveId.length > 128) throw new Error('Identificador de arquivo inválido.');
  const reg = arquivoPertenceAoSistema_(driveId);
  if (!reg) throw new Error('Arquivo não pertence ao sistema.');
  let f;
  try {
    f = DriveApp.getFileById(driveId);
    if (!f || (typeof f.isTrashed === 'function' && f.isTrashed())) {
      return { ok: false, faltando: true, driveId: driveId, erro: 'Arquivo na lixeira ou não encontrado no Drive.' };
    }
  } catch (e) {
    return { ok: false, faltando: true, driveId: driveId, erro: 'Arquivo não encontrado no Drive.' };
  }
  try {
    const blob = f.getBlob();
    const bytes = blob.getBytes();
    if (bytes.length > EXPORT_MAX_ARQUIVO_BYTES_) {
      return { ok: false, grandeDemais: true, driveId: driveId, tamanho: bytes.length, erro: 'Arquivo excede o limite de 15 MB por arquivo.' };
    }
    return {
      ok: true,
      driveId: driveId,
      nome: f.getName() || reg.nome || driveId,
      mime: blob.getContentType() || reg.mime || 'application/octet-stream',
      tamanho: bytes.length,
      base64: Utilities.base64Encode(bytes)
    };
  } catch (e) {
    return { ok: false, faltando: true, driveId: driveId, erro: 'Falha ao ler arquivo do Drive: ' + String(e.message || e) };
  }
}
