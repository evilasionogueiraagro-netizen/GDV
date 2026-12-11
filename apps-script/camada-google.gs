/* ---------- Acesso ao Google (camada portátil) ----------
 * Única seção (com "Planilha" abaixo) que fala com os serviços do Google; nomes iguais aos do porte (docs/PORTABILIDADE.md).
 * Código novo usa só estas funções. O lock vem de lockMedido_ (desempenho.gs); o código antigo ainda chama getRange direto e vai sendo migrado seção por seção. */

/** Roda fn() com o lock do script (gravações concorrentes) e devolve o resultado. Valide tudo antes da primeira gravação. */
function comLock_(fn) {
  const lock = lockMedido_();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/** Linhas da aba como objetos (paraObjeto_), cada uma com _linha = número da linha na planilha (só vale dentro do mesmo lock). */
function lerLinhas_(nome) {
  const t = lerTudo_(nome);
  return t.valores.map(function (l, i) { const o = paraObjeto_(t.cols, l); o._linha = i + 2; return o; });
}

/** Converte qualquer valor de célula para gravação segura na planilha (texto nunca vira fórmula). */
function celulaSegura_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'boolean' || v instanceof Date) return v;
  return textoPlanilha_(String(v));
}

/** Grava uma única célula na aba aplicando proteção contra injeção de fórmula. */
function gravarCelula_(sh, linha, col, valor) {
  sh.getRange(linha, col).setValue(celulaSegura_(valor));
}

/** Grava uma matriz retangular na aba a partir de (linha, col), protegendo todas as células. */
function gravarLinhas_(sh, linha, col, matriz) {
  if (!matriz || !matriz.length || !matriz[0] || !matriz[0].length) return;
  const seguras = matriz.map(function (l) { return l.map(celulaSegura_); });
  sh.getRange(linha, col, seguras.length, seguras[0].length).setValues(seguras);
}

/** Acrescenta linhas (matriz) no fim da aba, protegendo todas as células. */
function acrescentarLinhas_(sh, matriz) {
  if (!matriz || !matriz.length) return;
  gravarLinhas_(sh, sh.getLastRow() + 1, 1, matriz);
}

/** Grava só as colunas informadas (por nome) na linha `linha` da aba. Coluna que não existe em TABELAS é recusada. */
function atualizar_(nome, linha, campos) {
  const sh = aba_(nome), cols = TABELAS[nome];
  Object.keys(campos).forEach(function (c) {
    const i = cols.indexOf(c);
    if (i < 0) throw new Error('Coluna desconhecida em ' + nome + ': ' + c);
    gravarCelula_(sh, linha, i + 1, campos[c]);
  });
}

/** Acrescenta objetos no fim da aba (colunas por nome; coluna ausente fica vazia). Uma escrita só. */
function inserir_(nome, objs) {
  if (!objs || !objs.length) return;
  const sh = aba_(nome), cols = TABELAS[nome];
  const linhas = objs.map(function (o) { return cols.map(function (c) { return o[c]; }); });
  acrescentarLinhas_(sh, linhas);
}

/** Grava o mesmo valor na coluna `coluna` (por nome) das linhas informadas: lê a coluna e grava de volta numa escrita só. */
function atualizarColuna_(nome, coluna, linhas, valor) {
  if (!linhas || !linhas.length) return;
  const sh = aba_(nome), j = TABELAS[nome].indexOf(coluna);
  if (j < 0) throw new Error('Coluna desconhecida em ' + nome + ': ' + coluna);
  const de = Math.min.apply(null, linhas), ate = Math.max.apply(null, linhas), v = sh.getRange(de, j + 1, ate - de + 1, 1).getValues();
  linhas.forEach(function (l) { v[l - de][0] = valor; });
  gravarLinhas_(sh, de, j + 1, v);
}

/** UUID aleatório (texto de 36 caracteres). */
function uuid_() { return Utilities.getUuid(); }

/** Propriedades do script (configuração que não vai no código). prop_ devolve '' se não existir. */
function prop_(nome) { return PropertiesService.getScriptProperties().getProperty(nome) || ''; }
function setProp_(nome, valor) { PropertiesService.getScriptProperties().setProperty(nome, String(valor)); }
function delProp_(nome) { PropertiesService.getScriptProperties().deleteProperty(nome); }

/** Cache de curta duração (contadores de tentativas e afins). cacheLer_ devolve o texto guardado ou null; seg = validade em segundos. */
function cacheLer_(chave) { return CacheService.getScriptCache().get(chave); }
function cacheGravar_(chave, valor, seg) { CacheService.getScriptCache().put(chave, String(valor), seg); }
function cacheApagar_(chave) { CacheService.getScriptCache().remove(chave); }
/** Vários de uma vez: cacheLerVarios_ devolve {chave: texto} (só as que existem); cacheGravarVarios_({chave: valor}, seg). */
function cacheLerVarios_(chaves) { return chaves.length ? CacheService.getScriptCache().getAll(chaves) : {}; }
function cacheGravarVarios_(obj, seg) { CacheService.getScriptCache().putAll(obj, seg); }
function cacheApagarVarios_(chaves) { CacheService.getScriptCache().removeAll(chaves); }
