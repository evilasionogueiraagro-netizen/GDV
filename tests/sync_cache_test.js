const amb = require('./lib/amb');
const U = require('./lib/usuarios');
// Abas sem mudança (mudancas-abas.gs): o sync não relê a aba que não mudou desde a última sincronização do aparelho e guarda os resultados
// derivados (último nº, BVAs, catálogo). O que importa: com mudança, tudo chega (outro aparelho, rotina automática, emissão no servidor).
// Code.gs real (fakegas). Dados fictícios.
const B = amb.API;
const post = b => fetch(B + '/', { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const get = p => fetch(B + p).then(r => r.json());
const fn = (nome, ...args) => get('/__fn?nome=' + nome + '&args=' + encodeURIComponent(JSON.stringify(args)));
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 400))); if (!c) falhas++; };
const M = ms => new Date(ms - 4 * 3600e3);
const diaM = ms => M(ms).toISOString().slice(0, 10), hmM = ms => M(ms).toISOString().slice(11, 16);
// leituras de aba da última chamada (amostra da medição de desempenho)
const leiturasUltima = async () => { const a = JSON.parse((await fn('cacheLer_', 'des_amostras')).r || '[]'); return a.length ? a[a.length - 1][6] : -1; };
const T = (id, ini, extra = {}) => ({ id, numeroTF: 'TF-' + id, data: diaM(ini), letra: 'A', inicio: hmM(ini), fim: '', fiscal: 'Fulano Ficticio Teste', local: 'Barreira Cache ' + id,
  unidade: 'MANAUS', posto: 'Fixa', encerrado: 0, criadoEm: ini, atualizadoEm: ini, ...extra });

(async () => {
  const F = await U.fiscal('Fulano Ficticio Teste');
  await fn('cacheApagar_', 'des_amostras');

  console.log('1) sem mudança: a segunda sincronização seguida lê menos abas e não devolve nada novo');
  let r = await post({ action: 'sync', key: F.token, since: 0, aparelho: { id: 'cache-a1' } });
  r = await post({ action: 'sync', key: F.token, since: r.agora, aparelho: { id: 'cache-a1' } });
  const l1 = await leiturasUltima();
  r = await post({ action: 'sync', key: F.token, since: r.agora, aparelho: { id: 'cache-a1' } });
  const l2 = await leiturasUltima();
  console.log('  (leituras de aba: ' + l1 + ' → ' + l2 + ')');
  ok(r.ok && l2 >= 0 && l2 < l1, 'aba sem mudança não é relida', [l1, l2]);
  ok(!r.turnos.length && !r.veiculos.length && !r.tfs.length && !r.levantamentos.length, 'resposta sem registros novos', r);
  ok(r.ultimos && typeof r.ultimos === 'object' && Array.isArray(r.barreiras) && r.barreiras.length && Array.isArray(r.bvas), 'último nº, barreiras e BVAs continuam na resposta', r.ultimos);

  console.log('2) outro aparelho do mesmo fiscal grava: o primeiro recebe');
  const ag = Date.now(), since = r.agora;
  const g = await post({ action: 'sync', key: F.token, since: 0, aparelho: { id: 'cache-a2' }, turnos: [T('cache-t1', ag - 60e3)] });
  ok(g.ok, 'turno gravado pelo segundo aparelho', g.erro);
  r = await post({ action: 'sync', key: F.token, since, aparelho: { id: 'cache-a1' } });
  ok(r.turnos.some(t => t.id === 'cache-t1'), 'o primeiro aparelho recebe o turno novo', r.turnos.map(t => t.id));

  console.log('3) gravação fora do sync (rotina automática com lock): o aparelho recebe');
  const velho = Date.now() - 13 * 3600e3;
  await post({ action: 'sync', key: F.token, since: 0, aparelho: { id: 'cache-a2' }, turnos: [T('cache-t2', velho)] });
  r = await post({ action: 'sync', key: F.token, since: r.agora, aparelho: { id: 'cache-a1' } });
  const s3 = r.agora;
  r = await post({ action: 'sync', key: F.token, since: s3, aparelho: { id: 'cache-a1' } });             // nada novo: marcador ≤ since
  await fetch(B + '/__cache?del=auto_encerrar');
  const e = await fn('encerrarTurnosAutomatico');
  ok(e.r && e.r.encerrados && e.r.encerrados.some(x => x.id === 'cache-t2'), 'rotina encerrou o turno esquecido', e);
  r = await post({ action: 'sync', key: F.token, since: r.agora, aparelho: { id: 'cache-a1' } });
  const t2 = r.turnos.find(t => t.id === 'cache-t2');
  ok(t2 && Number(t2.encerrado) === 1, 'o aparelho recebe o encerramento feito pela rotina', r.turnos);

  console.log('4) resultado derivado: o último nº muda quando a aba de origem muda');
  const ano = new Date().getFullYear(), bar = r.barreiras[0].id, antes = Number(r.ultimos[bar + '|' + ano]) || 0;
  const tf = { id: 'cache-tf1', barreira: bar, ano, numero: antes + 1, numeroTxt: String(antes + 1), data: diaM(Date.now()), hora: hmM(Date.now()), turnoId: 'cache-t1', placa: 'ABC1D23' };
  const gt = await post({ action: 'sync', key: F.token, since: 0, aparelho: { id: 'cache-a2' }, tfs: [tf] });
  ok(gt.ok && !(gt.recusados.tfs || []).length, 'TF gravado pelo segundo aparelho', gt.recusados);
  r = await post({ action: 'sync', key: F.token, since: r.agora, aparelho: { id: 'cache-a1' } });
  ok(Number(r.ultimos[bar + '|' + ano]) === antes + 1, 'último nº da barreira atualizado na resposta', [antes, r.ultimos]);
  ok(r.tfs.some(t => t.id === 'cache-tf1'), 'o primeiro aparelho recebe o TF', r.tfs.map(t => t.id));

  console.log('5) desligar pela propriedade do script');
  await fn('setProp_', 'CACHE_ABAS_DESLIGADO', '1');
  r = await post({ action: 'sync', key: F.token, since: r.agora, aparelho: { id: 'cache-a1' } });
  r = await post({ action: 'sync', key: F.token, since: r.agora, aparelho: { id: 'cache-a1' } });
  const l3 = await leiturasUltima();
  ok(r.ok && l3 > l2, 'com CACHE_ABAS_DESLIGADO = 1 lê todas as abas', [l2, l3]);
  await fn('delProp_', 'CACHE_ABAS_DESLIGADO');

  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exitCode = falhas ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
