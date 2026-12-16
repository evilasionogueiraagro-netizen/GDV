/* ---------- Check-list de veículo oficial (módulo independente, desligado por padrão até a gerência liberar) ----------
 * Folha de inspeção do veículo oficial na saída e na chegada.
 * - Responsável pela inspeção: preenchido automaticamente no servidor com nome e matrícula do usuário logado (USUARIO_ATUAL_), sem edição.
 * - Fotos das avarias: mesmo mecanismo do TF (aba Arquivos, dono = "checklists", pasta GDV - Arquivos/Checklists/<ano>).
 * - Depois de enviado à planilha, o registro é imutável (DOCS_IMUTAVEIS_ em planilha.gs): só o cancelamento (cancelado + motivoCancel) entra.
 */

const CHECKLIST_PARTES_ = ['ladoDireito', 'ladoEsquerdo', 'dianteira', 'traseira', 'superior', 'interior'];
const CHECKLIST_MARCAS_ = ['batido', 'riscado', 'quebrado'];
const CHECKLIST_PNEUS_ = ['dianteiroDireito', 'dianteiroEsquerdo', 'traseiroDireito', 'traseiroEsquerdo', 'step'];
const CHECKLIST_PNEU_VALS_ = ['O', 'B', 'M', 'R'];
const CHECKLIST_COMBUSTIVEL_ = ['vazio', '1/4', '1/2', '3/4', 'cheio'];
const CHECKLIST_ACESSORIOS_ = [
  'Documentos', 'Manual', 'Macaco', 'Extintor', 'Chave de Roda', 'Antena', 'Tapete',
  'Som', 'Caixa de Som', 'Triângulo de Sinalização', 'Amplificador', 'Calotas'
];

function chkTexto_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
function chkTextoMulti_(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }
function chkPlaca_(v) { return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); }
function chkJsonObj_(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  if (typeof v === 'string') { try { const p = JSON.parse(v); if (p && typeof p === 'object' && !Array.isArray(p)) return p; } catch (e) {} }
  return {};
}
function chkJsonArr_(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') { try { const p = JSON.parse(v); if (Array.isArray(p)) return p; } catch (e) {} }
  return [];
}

/** Normaliza um registro de ChecklistsVeiculos antes da gravação no sync. */
function normalizarChecklist_(r) {
  if (!r || typeof r !== 'object') return r;
  r.data = diaValido_(r.data) ? String(r.data).slice(0, 10) : chkTexto_(r.data, 10);
  r.hora = chkTexto_(r.hora, 5);
  r.condutor = chkTexto_(r.condutor, 100);
  r.carro = chkTexto_(r.carro, 60);
  r.modelo = chkTexto_(r.modelo, 80);
  r.placa = chkPlaca_(r.placa);
  r.ano = chkTexto_(r.ano, 9);
  r.kmSaida = chkTexto_(r.kmSaida, 16);
  r.dataSaida = chkTexto_(r.dataSaida, 10);
  r.dataChegada = chkTexto_(r.dataChegada, 10);
  r.telefone = chkTexto_(r.telefone, 30);

  // Avarias por parte do carro: { ladoDireito: { marcas: [...], texto: '...', fotos: [...] }, ... }
  const avIn = chkJsonObj_(r.avarias), avOut = {};
  const todasFotos = [];
  CHECKLIST_PARTES_.forEach(function (parte) {
    const p = avIn[parte] && typeof avIn[parte] === 'object' ? avIn[parte] : {};
    const marcas = [];
    (Array.isArray(p.marcas) ? p.marcas : []).forEach(function (m) {
      const k = String(m || '').toLowerCase();
      if (CHECKLIST_MARCAS_.indexOf(k) >= 0 && marcas.indexOf(k) < 0) marcas.push(k);
    });
    const fotosParte = [];
    (Array.isArray(p.fotos) ? p.fotos : []).forEach(function (fid) {
      const s = String(fid || '').trim().slice(0, 64);
      if (s && fotosParte.indexOf(s) < 0 && fotosParte.length < 10) {
        fotosParte.push(s);
        if (todasFotos.indexOf(s) < 0) todasFotos.push(s);
      }
    });
    avOut[parte] = { marcas: marcas, texto: chkTexto_(p.texto, 300), fotos: fotosParte };
  });
  r.avarias = JSON.stringify(avOut);

  // Lista consolidada de fotos do registro (usada pelo envio de arquivos e pelo painel)
  chkJsonArr_(r.fotos).forEach(function (fid) {
    const s = String(fid || '').trim().slice(0, 64);
    if (s && todasFotos.indexOf(s) < 0 && todasFotos.length < 40) todasFotos.push(s);
  });
  r.fotos = JSON.stringify(todasFotos);

  // Pneus: { dianteiroDireito: 'O'|'B'|'M'|'R'|'', ... }
  const pnIn = chkJsonObj_(r.pneus), pnOut = {};
  CHECKLIST_PNEUS_.forEach(function (k) {
    const v = String(pnIn[k] || '').toUpperCase().trim();
    pnOut[k] = CHECKLIST_PNEU_VALS_.indexOf(v) >= 0 ? v : '';
  });
  r.pneus = JSON.stringify(pnOut);

  // Acessórios fixos marcados (sem Disqueteira)
  const acOut = [];
  chkJsonArr_(r.acessorios).forEach(function (item) {
    const s = chkTexto_(item, 60);
    if (CHECKLIST_ACESSORIOS_.indexOf(s) >= 0 && acOut.indexOf(s) < 0) acOut.push(s);
  });
  r.acessorios = JSON.stringify(acOut);

  // Até 4 linhas livres de acessórios: [{ texto, marcado }]
  const livOut = [];
  chkJsonArr_(r.acessoriosLivres).slice(0, 4).forEach(function (it) {
    if (!it || typeof it !== 'object') return;
    const texto = chkTexto_(it.texto, 80);
    const marcado = Number(it.marcado) === 1 || it.marcado === true ? 1 : 0;
    if (texto || marcado) livOut.push({ texto: texto, marcado: marcado });
  });
  r.acessoriosLivres = JSON.stringify(livOut);

  // Combustível
  const comb = String(r.combustivel || '').toLowerCase().trim();
  r.combustivel = CHECKLIST_COMBUSTIVEL_.indexOf(comb) >= 0 ? comb : '';

  // Observações
  r.obsEstado = chkTextoMulti_(r.obsEstado, 1000);
  r.obsAcessorios = chkTextoMulti_(r.obsAcessorios, 1000);
  r.obsGerais = chkTextoMulti_(r.obsGerais, 1500);
  r.motivoCancel = chkTexto_(r.motivoCancel, 300);

  // Assinaturas (JSON { responsavel, condutor }, vazio quando CONFIG.assinaturaNaTela = false)
  const assIn = chkJsonObj_(r.assinaturas), assOut = {};
  if (assIn.responsavel) assOut.responsavel = String(assIn.responsavel).slice(0, 64);
  if (assIn.condutor) assOut.condutor = String(assIn.condutor).slice(0, 64);
  r.assinaturas = Object.keys(assOut).length ? JSON.stringify(assOut) : '';

  // Responsável pela inspeção: sempre o usuário autenticado (nunca editável pelo app)
  if (USUARIO_ATUAL_) {
    r.responsavelNome = String(USUARIO_ATUAL_.nome || '');
    r.responsavelMatricula = String(USUARIO_ATUAL_.matricula || '');
  }
  return r;
}

/**
 * Painel gerencial — aba "Check-list de veículos" (carregada sob demanda).
 * Lista os check-lists com filtro opcional por placa e por período (de / ate).
 * Sem telefone do condutor (LGPD no painel).
 */
function painelChecklists(token, req) {
  adminDoToken_(token);
  req = req || {};
  const placaFiltro = chkPlaca_(req.placa || '');
  const de = diaValido_(req.de) ? String(req.de).slice(0, 10) : '';
  const ate = diaValido_(req.ate) ? String(req.ate).slice(0, 10) : '';
  const todos = lerLeitura_('ChecklistsVeiculos').filter(function (r) {
    if (!r || !r.id || Number(r.excluido) === 1) return false;
    if (placaFiltro && chkPlaca_(r.placa).indexOf(placaFiltro) < 0) return false;
    const dia = String(r.data || r.dataSaida || '').slice(0, 10);
    if (de && (!dia || dia < de)) return false;
    if (ate && (!dia || dia > ate)) return false;
    return true;
  });
  todos.sort(function (a, b) {
    const da = String(a.data || '') + ' ' + String(a.hora || '');
    const db = String(b.data || '') + ' ' + String(b.hora || '');
    if (da !== db) return db.localeCompare(da);
    return (Number(b.criadoEm) || 0) - (Number(a.criadoEm) || 0);
  });
  const itens = todos.map(function (r) {
    const fotos = chkJsonArr_(r.fotos);
    return {
      id: r.id, data: r.data, hora: r.hora, condutor: r.condutor,
      carro: r.carro, modelo: r.modelo, placa: r.placa, ano: r.ano,
      kmSaida: r.kmSaida, dataSaida: r.dataSaida, dataChegada: r.dataChegada,
      avarias: chkJsonObj_(r.avarias), pneus: chkJsonObj_(r.pneus),
      acessorios: chkJsonArr_(r.acessorios), acessoriosLivres: chkJsonArr_(r.acessoriosLivres),
      combustivel: r.combustivel, obsEstado: r.obsEstado, obsAcessorios: r.obsAcessorios, obsGerais: r.obsGerais,
      responsavelNome: r.responsavelNome || r.usuario || '', responsavelMatricula: r.responsavelMatricula || '',
      qtdFotos: fotos.length, cancelado: Number(r.cancelado) === 1 ? 1 : 0, motivoCancel: r.motivoCancel || '',
      criadoEm: Number(r.criadoEm) || 0
    };
  });
  return { ok: true, itens: itens, total: itens.length };
}
