/* ---------- Abas sem mudança: o sync não relê ----------
 * Cada gravação deixa no cache a hora em que a aba mudou (um marcador por aba e planilha). Ponto único: toda aba aberta por aba_()
 * com o lock na mão (lockMedido_) conta como mudada quando o lock é solto. Vale para inserir_/atualizar_/gravar_ e para o código antigo
 * que grava com getRange direto, sem marcar gravação por gravação. Abrir a aba sem gravar só faz o sync reler (custo, nunca dado perdido).
 * Uso: (1) lerMudancas_: marcador ≤ since = nenhuma linha com srv_ts > since → não lê a aba;
 *      (2) resultados derivados (último nº por barreira/unidade, BVAs, catálogo do PCE) guardados com os marcadores das abas de origem:
 *          marcadores iguais = o resultado ainda vale (no máximo DER_SEG; edição feita à mão na planilha aparece nesse prazo).
 * Marcador ausente (cache expirou ou foi descartado) = lê a aba como antes. O sync cria os que faltam dentro do lock, com a hora atual:
 * nada é gravado sem passar pelo lock. Desligar sem publicar código: propriedade do script CACHE_ABAS_DESLIGADO = 1. */

const MUD_SEG = 6 * 3600;                  // validade do marcador (máximo do CacheService)
const DER_SEG = 10 * 60;                   // validade de um resultado derivado
// abas que a resposta do sync lê: os marcadores que faltam são criados no lock do sync
const ABAS_MARCADAS_SYNC_ = ['Turnos', 'Veiculos', 'TFs', 'Levantamentos', 'Colheitas', 'CadastrosPCE', 'TermosPCE', 'TermosEducacao',
  'Barreiras', 'Numeracao', 'BVAs', 'FamiliasDeCulturas', 'Culturas', 'Pragas', 'PragasDasFamilias', 'PragasDasCulturas'];
let LOCK_PROF_ = 0;                        // locks em aberto nesta execução (lock dentro de lock conta uma vez)
let ABAS_TOCADAS_ = {};                    // abas abertas por aba_() com o lock na mão

function cacheAbasDesligado_() { return prop_('CACHE_ABAS_DESLIGADO') === '1'; }
function prefixoMud_() { return 'mud_' + prop_('SHEET_ID') + '_'; }

/** lockMedido_: lock obtido / lock solto. Ao soltar o último, grava a hora nos marcadores das abas abertas com ele. */
function lockObtido_() { if (LOCK_PROF_++ === 0) ABAS_TOCADAS_ = {}; }
function lockSolto_() {
  if (LOCK_PROF_ > 0) LOCK_PROF_--;
  if (LOCK_PROF_ > 0) return;
  const abas = Object.keys(ABAS_TOCADAS_);
  ABAS_TOCADAS_ = {};
  if (!abas.length) return;
  const pre = prefixoMud_(), agora = Date.now(), o = {};
  abas.forEach(function (a) { o[pre + a] = String(agora); });
  try { cacheGravarVarios_(o, MUD_SEG); }
  catch (e) { try { cacheApagarVarios_(Object.keys(o)); } catch (e2) { /* sem cache: os marcadores expiram e a aba volta a ser lida */ } }
}
/** aba_(): com o lock na mão, a aba conta como mudada. */
function abaTocada_(nome) { if (LOCK_PROF_ > 0) ABAS_TOCADAS_[nome] = 1; }

/** Sync, dentro do lock: marcador que falta (expirou, planilha nova) começa agora. */
function iniciarMarcadoresSync_() {
  if (cacheAbasDesligado_()) return;
  const pre = prefixoMud_(), tem = cacheLerVarios_(ABAS_MARCADAS_SYNC_.map(function (a) { return pre + a; })), agora = String(Date.now()), falta = {};
  ABAS_MARCADAS_SYNC_.forEach(function (a) { if (!tem[pre + a]) falta[pre + a] = agora; });
  if (Object.keys(falta).length) cacheGravarVarios_(falta, MUD_SEG);
}

/** A aba não mudou desde `since` (ms): nenhuma linha dela tem srv_ts > since. Sem marcador, false (lê a aba). */
function abaSemMudancaDesde_(nome, since) {
  if (!(since > 0) || cacheAbasDesligado_()) return false;
  const m = Number(cacheLer_(prefixoMud_() + nome)) || 0;
  return m > 0 && m <= since;
}

/** Resultado de fn() guardado no cache com os marcadores das abas de origem (lidos ANTES de fn: gravação durante o cálculo muda o
 *  marcador e o próximo pedido recalcula). Sem algum marcador, calcula sem guardar. */
function derivadoEmCache_(nome, abas, fn) {
  if (cacheAbasDesligado_()) return fn();
  const pre = prefixoMud_(), ms = cacheLerVarios_(abas.map(function (a) { return pre + a; }));
  const marcas = abas.map(function (a) { return Number(ms[pre + a]) || 0; });
  if (marcas.some(function (m) { return !m; })) return fn();
  const chave = 'der_' + VERSAO_CODIGO + '_' + prop_('SHEET_ID') + '_' + nome, assinatura = marcas.join(',');
  const g = lerJSONSeguro_(cacheLer_(chave), null);
  if (g && g.m === assinatura && g.v !== undefined) return g.v;
  const v = fn();
  try { cacheGravar_(chave, JSON.stringify({ m: assinatura, v: v }), DER_SEG); } catch (e) { /* grande demais para o cache: calcula sempre */ }
  return v;
}
