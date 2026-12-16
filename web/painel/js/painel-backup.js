/* Painel gerencial — "Exportar tudo (cópia de segurança)" (só administrador/gerente).
   Baixa todas as abas da planilha em lotes (painelExportarPlano + painelExportarAba) e todos os arquivos do Drive
   um a um (painelExportarArquivo), organiza tudo por ano/mês/módulo/documento com resumos e planilha completa para
   restauração, e monta o pacote .zip no navegador (ZIP store com UTF-8, sem dependência externa; SheetJS sob demanda).
   Contém dados pessoais completos (LGPD): guardar apenas em computador da ADAF. */
(function () {
  'use strict';
  if (typeof Painel === 'undefined') return;
  const P = Painel, esc = P.esc;
  const XLSX_SRC = 'vendor/xlsx/xlsx.mini.min.js';
  const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const ABAS_CADASTRO = new Set([
    'Pessoas', 'Placas', 'Propriedades', 'Usuarios', 'PermissoesDosUsuarios', 'SessoesDosUsuarios',
    'BVAs', 'Barreiras', 'Numeracao', 'Convenios', 'VigConfig',
    'FamiliasDeCulturas', 'Culturas', 'Pragas', 'PragasDasFamilias', 'PragasDasCulturas',
    'Aparelhos', 'Fiscais', 'Permissoes', 'Administrativo', 'AdmSessoes', 'Andamento'
  ]);
  const ABAS_HISTORICO = ['HistoricoDeAlteracoes', 'AcessosADados', 'AdmHistorico', 'Consultas'];

  /* ---------- ZIP (store, UTF-8, CRC-32) ---------- */
  const TAB = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = TAB[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

  function montarZip(arquivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    const d = new Date();
    const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dia = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    let off = 0, tamC = 0;
    arquivos.forEach(a => {
      const nome = enc.encode(a.nome);
      const dados = typeof a.dados === 'string' ? enc.encode(a.dados) : (a.dados instanceof Uint8Array ? a.dados : new Uint8Array(a.dados));
      const crc = crc32(dados);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, hora, true); h.setUint16(12, dia, true);
      h.setUint32(14, crc, true); h.setUint32(18, dados.length, true); h.setUint32(22, dados.length, true);
      h.setUint16(26, nome.length, true); h.setUint16(28, 0, true);
      partes.push(new Uint8Array(h.buffer), nome, dados);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true); c.setUint16(12, hora, true); c.setUint16(14, dia, true);
      c.setUint32(16, crc, true); c.setUint32(20, dados.length, true); c.setUint32(24, dados.length, true);
      c.setUint16(28, nome.length, true); c.setUint16(30, 0, true); c.setUint16(32, 0, true); c.setUint16(34, 0, true);
      c.setUint16(36, 0, true); c.setUint32(38, 0, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), nome);
      off += 30 + nome.length + dados.length;
      tamC += 46 + nome.length;
    });
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(4, 0, true); e.setUint16(6, 0, true);
    e.setUint16(8, arquivos.length, true); e.setUint16(10, arquivos.length, true);
    e.setUint32(12, tamC, true); e.setUint32(16, off, true); e.setUint16(20, 0, true);
    return new Blob(partes.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
  }

  /* ---------- Utilidades de nomes, datas e Excel ---------- */
  function limparNome(s, max) {
    const lim = max || 60;
    let out = String(s == null ? '' : s)
      .replace(/[\x00-\x1F\x7F]/g, ' ')
      .replace(/[\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/g, '');
    if (out.length > lim) out = out.slice(0, lim).replace(/[. -]+$/g, '');
    return out || 'sem-nome';
  }

  function limparNomeArquivo(s, max) {
    const lim = max || 72;
    const bruto = String(s == null ? '' : s).trim();
    const m = /^(.+?)(\.[A-Za-z0-9]{1,6})$/.exec(bruto);
    if (!m) return limparNome(bruto, lim);
    const ext = m[2].toLowerCase();
    const base = limparNome(m[1], Math.max(8, lim - ext.length));
    return base + ext;
  }

  function nomeAbaXlsx(nome, usados) {
    let base = String(nome || 'Aba').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Aba';
    let cand = base, n = 2;
    while (usados.has(cand.toLowerCase())) {
      const suf = ' ' + n++;
      cand = base.slice(0, 31 - suf.length) + suf;
    }
    usados.add(cand.toLowerCase());
    return cand;
  }

  function carregarXlsx() {
    if (typeof window.XLSX !== 'undefined') return Promise.resolve(window.XLSX);
    return new Promise((ok, erro) => {
      const s = document.createElement('script');
      s.src = XLSX_SRC;
      s.onload = () => window.XLSX ? ok(window.XLSX) : erro(new Error('SheetJS não carregou.'));
      s.onerror = () => erro(new Error('Falha ao carregar biblioteca Excel (vendor/xlsx).'));
      document.head.appendChild(s);
    });
  }

  function gerarXlsxBytes(XLSX, abasLista) {
    const wb = XLSX.utils.book_new(), usados = new Set();
    abasLista.forEach(a => {
      const ws = XLSX.utils.aoa_to_sheet(a.matriz);
      if (a.links && a.links.length) {
        a.links.forEach(lk => {
          const ref = XLSX.utils.encode_cell({ r: lk.r, c: lk.c });
          if (ws[ref]) ws[ref].l = { Target: lk.target, Tooltip: lk.tooltip || lk.target };
        });
      }
      XLSX.utils.book_append_sheet(wb, ws, nomeAbaXlsx(a.nome, usados));
    });
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    return new Uint8Array(out);
  }

  /** Extrai { ano, mes, pastaMes } de uma data YYYY-MM-DD ou timestamp (fuso de Manaus, UTC-4). */
  function periodoDe(dataStr, tsFallback) {
    const s = String(dataStr || '').trim();
    let m = /^(\d{4})-(\d{2})/.exec(s);
    if (!m) {
      const n = Number(tsFallback);
      if (n > 946684800000) {
        const d = new Date(n - 4 * 3600 * 1000);
        m = [null, String(d.getUTCFullYear()), String(d.getUTCMonth() + 1).padStart(2, '0')];
      }
    }
    if (!m) return { ano: 'Sem-data', mes: '00', chaveMes: 'Sem-data', pastaMes: 'Sem-data' };
    const ano = m[1], mes = m[2], idx = Number(mes) - 1;
    const nomeMes = MESES[idx] || 'mes';
    return { ano, mes, chaveMes: `${ano}-${mes}`, pastaMes: `${ano}-${mes} ${nomeMes}` };
  }

  function dataHoraManaus(ts) {
    const d = new Date((Number(ts) || Date.now()) - 4 * 3600 * 1000);
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} (Manaus)`;
  }

  function dataIsoManaus(ts) {
    const d = new Date((Number(ts) || Date.now()) - 4 * 3600 * 1000);
    const p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  }

  function base64ParaBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function extensaoMime(mime) {
    const m = String(mime || '').toLowerCase();
    if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
    if (m.includes('png')) return '.png';
    if (m.includes('webp')) return '.webp';
    if (m.includes('pdf')) return '.pdf';
    return '.bin';
  }

  function linhasParaObjetos(abaDados) {
    if (!abaDados || !abaDados.colunas || !abaDados.linhas) return [];
    const cols = abaDados.colunas;
    return abaDados.linhas.map(l => {
      const o = {};
      for (let i = 0; i < cols.length; i++) o[cols[i]] = l[i] === undefined ? '' : l[i];
      return o;
    });
  }

  function idCurto(id) {
    return limparNome(String(id || '').replace(/-/g, '').slice(0, 8), 8) || 'sem-id';
  }

  function nomePastaDocumento(tipo, r) {
    const cancelado = Number(r.cancelado) === 1;
    const suf = cancelado ? ' (CANCELADO)' : '';
    const limBase = 60 - suf.length;
    const curto = idCurto(r.id);
    let base = '';
    if (tipo === 'TF') {
      const numTxt = String(r.numeroTxt || '').trim();
      if (numTxt) base = (/^TF\b/i.test(numTxt) ? numTxt : 'TF ' + numTxt) + (r.barreira && !numTxt.includes(r.barreira) ? ' ' + r.barreira : '');
      else if (Number(r.numero) > 0) base = `TF ${r.numero}-${r.ano || ''} ${r.barreira || ''}`.trim();
      else base = `TF ${curto}`;
    } else if (tipo === 'Turno') {
      const num = String(r.numeroTF || '').trim();
      base = num ? `Turno ${num}` : `Turno ${r.data || ''} ${r.letra || ''} ${r.local || curto}`.trim();
    } else if (tipo === 'Termo PCE') {
      base = `Termo ${String(r.numeroTxt || '').trim() || curto}`;
    } else if (tipo === 'Colheita') {
      base = `Colheita ${String(r.numeroTxt || '').trim() || curto}`;
    } else if (tipo === 'Cadastro PCE') {
      base = `Cadastro ${String(r.numeroTxt || '').trim() || curto}`;
    } else if (tipo === 'Levantamento') {
      base = `Levantamento ${r.data || ''} ${curto}`.trim();
    } else if (tipo === 'Educacao') {
      base = `Educacao ${String(r.numeroTxt || '').trim() || curto}`;
    } else {
      base = `${tipo} ${curto}`;
    }
    return limparNome(base, limBase) + suf;
  }

  function chaveDonoCanon(dono) {
    const d = String(dono || '').trim().toLowerCase();
    if (d === 'tfs' || d === 'tf') return 'tfs';
    if (d === 'turnos' || d === 'turno') return 'turnos';
    if (d === 'levantamentos' || d === 'levantamento') return 'levantamentos';
    if (d === 'colheitas' || d === 'colheita') return 'colheitas';
    if (d === 'cadastros' || d === 'cadastro' || d === 'cadastrospce') return 'cadastros';
    if (d === 'termos' || d === 'termo' || d === 'termospce') return 'termos';
    if (d === 'educacao' || d === 'termoseducacao') return 'educacao';
    return d;
  }

  /**
   * Monta toda a árvore de arquivos do pacote ZIP a partir dos dados baixados (função pura, testável).
   * Retorna { arquivosZip: [{nome, dados}], resumo: { ... } }.
   */
  function montarPacote(XLSX, plano, abasMapa, arquivosBaixados) {
    const raiz = `GDV-copia-${dataIsoManaus(plano.exportadoEm)}`;
    const arquivosZip = [];
    const caminhosUsados = new Set();
    const adicionar = (caminhoRel, dados) => {
      let c = `${raiz}/${caminhoRel}`;
      if (caminhosUsados.has(c.toLowerCase())) {
        const m = /^(.+?)(\.[A-Za-z0-9]{1,6})$/.exec(c);
        let n = 2;
        while (caminhosUsados.has(c.toLowerCase())) {
          c = m ? `${m[1]}-${n++}${m[2]}` : `${c}-${n++}`;
        }
      }
      caminhosUsados.add(c.toLowerCase());
      arquivosZip.push({ nome: c, dados });
      return c.slice(raiz.length + 1);
    };

    // 1. Planilha-completa.xlsx (todas as abas inteiras, iguais à planilha)
    const abasCompletas = Object.keys(abasMapa).map(nome => {
      const a = abasMapa[nome];
      return { nome, matriz: [a.colunas].concat(a.linhas) };
    });
    if (abasCompletas.length) adicionar('Planilha-completa.xlsx', gerarXlsxBytes(XLSX, abasCompletas));

    // 2. Cadastros/Cadastros.xlsx
    const abasCad = Object.keys(abasMapa).filter(n => ABAS_CADASTRO.has(n)).map(nome => {
      const a = abasMapa[nome];
      return { nome, matriz: [a.colunas].concat(a.linhas) };
    });
    if (abasCad.length) adicionar('Cadastros/Cadastros.xlsx', gerarXlsxBytes(XLSX, abasCad));

    // 3. Indexar veículos por turnoId para incluir no dados.json de cada turno
    const veiculosPorTurno = new Map();
    linhasParaObjetos(abasMapa.Veiculos).forEach(v => {
      const tid = String(v.turnoId || '');
      if (!tid) return;
      if (!veiculosPorTurno.has(tid)) veiculosPorTurno.set(tid, []);
      veiculosPorTurno.get(tid).push(v);
    });

    // 4. Documentos por período (ano/mês) e mapa dono|id -> documento
    const anosMapa = new Map();   // ano -> { meses: Map(chaveMes -> { pastaMes, docs: [], historico: {}, semVinculo: [], stats: {} }) }
    const garantirMes = per => {
      if (!anosMapa.has(per.ano)) anosMapa.set(per.ano, { meses: new Map() });
      const anoObj = anosMapa.get(per.ano);
      if (!anoObj.meses.has(per.chaveMes)) {
        anoObj.meses.set(per.chaveMes, {
          pastaMes: per.pastaMes,
          docs: [],
          historico: {},
          semVinculo: [],
          pastasUsadas: new Set(),
          stats: {
            tfEmitidos: 0, tfCancelados: 0, tfRecusas: 0,
            turnos: 0, turnosCancelados: 0, veiculos: 0,
            levantamentos: 0, colheitas: 0, colheitasCanceladas: 0,
            cadastrosPce: 0, termosPce: 0, termosPceCancelados: 0,
            educacao: 0, educacaoCancelados: 0, educacaoPessoas: 0
          }
        });
      }
      return anoObj.meses.get(per.chaveMes);
    };

    const docPorChave = new Map(); // donoCanon|id -> docInfo
    const docsComPdfEsperado = []; // TFs, TermosPCE, Colheitas, TermosEducacao

    const registrarDocumento = (cfgDoc, r) => {
      const per = periodoDe(r.data, r.emitidoEm || r.criadoEm);
      const mesObj = garantirMes(per);
      let nomePasta = nomePastaDocumento(cfgDoc.tipo, r);
      const chaveUnica = `${cfgDoc.pastaModulo}/${nomePasta}`.toLowerCase();
      if (mesObj.pastasUsadas.has(chaveUnica)) {
        const suf = `-${idCurto(r.id)}`;
        nomePasta = nomePasta.slice(0, Math.max(10, 60 - suf.length)) + suf;
      }
      mesObj.pastasUsadas.add(`${cfgDoc.pastaModulo}/${nomePasta}`.toLowerCase());
      const pastaRelMes = `${cfgDoc.pastaModulo}/${nomePasta}`;
      const pastaRelRaiz = `${per.ano}/${per.pastaMes}/${pastaRelMes}`;
      const cancelado = Number(r.cancelado) === 1;
      const recusa = Number(r.recusaAssinatura) === 1;

      const dadosJson = cfgDoc.dono === 'turnos'
        ? Object.assign({}, r, { veiculos: veiculosPorTurno.get(String(r.id || '')) || [] })
        : r;
      adicionar(`${pastaRelRaiz}/dados.json`, JSON.stringify(dadosJson, null, 2));

      const docInfo = {
        modulo: cfgDoc.pastaModulo,
        tipo: cfgDoc.tipo,
        dono: cfgDoc.dono,
        id: String(r.id || ''),
        numero: String(r.numeroTxt || r.numeroTF || r.numero || idCurto(r.id)),
        data: String(r.data || ''),
        servidor: String(r.fiscal || r.servidor || r.usuario || ''),
        local: String(r.local || r.municipio || r.unidade || ''),
        cancelado,
        recusa,
        per,
        pastaRelMes,
        pastaRelRaiz,
        qtdArquivos: 0,
        temPdf: false
      };
      mesObj.docs.push(docInfo);
      if (r.id) docPorChave.set(`${cfgDoc.dono}|${String(r.id)}`, docInfo);
      if (cfgDoc.esperaPdf) docsComPdfEsperado.push(docInfo);

      const st = mesObj.stats;
      if (cfgDoc.dono === 'tfs') {
        st.tfEmitidos++;
        if (cancelado) st.tfCancelados++;
        if (recusa) st.tfRecusas++;
      } else if (cfgDoc.dono === 'turnos') {
        st.turnos++;
        if (cancelado) st.turnosCancelados++;
        st.veiculos += (veiculosPorTurno.get(String(r.id || '')) || []).filter(v => Number(v.excluido) !== 1).length;
      } else if (cfgDoc.dono === 'levantamentos') {
        st.levantamentos++;
      } else if (cfgDoc.dono === 'colheitas') {
        st.colheitas++;
        if (cancelado) st.colheitasCanceladas++;
      } else if (cfgDoc.dono === 'cadastros') {
        st.cadastrosPce++;
      } else if (cfgDoc.dono === 'termos') {
        st.termosPce++;
        if (cancelado) st.termosPceCancelados++;
      } else if (cfgDoc.dono === 'educacao') {
        st.educacao++;
        if (cancelado) st.educacaoCancelados++;
        if (!cancelado) st.educacaoPessoas += Number(r.pessoas) || 0;
      }
    };

    const defsDocs = [
      { aba: 'TFs', dono: 'tfs', pastaModulo: 'TF Barreira', tipo: 'TF', esperaPdf: true },
      { aba: 'Turnos', dono: 'turnos', pastaModulo: 'Transito', tipo: 'Turno', esperaPdf: false },
      { aba: 'TermosPCE', dono: 'termos', pastaModulo: 'PCE', tipo: 'Termo PCE', esperaPdf: true },
      { aba: 'Colheitas', dono: 'colheitas', pastaModulo: 'PCE', tipo: 'Colheita', esperaPdf: true },
      { aba: 'CadastrosPCE', dono: 'cadastros', pastaModulo: 'PCE', tipo: 'Cadastro PCE', esperaPdf: false },
      { aba: 'Levantamentos', dono: 'levantamentos', pastaModulo: 'PCE', tipo: 'Levantamento', esperaPdf: false },
      { aba: 'TermosEducacao', dono: 'educacao', pastaModulo: 'Educacao Sanitaria', tipo: 'Educacao', esperaPdf: true }
    ];
    defsDocs.forEach(def => {
      linhasParaObjetos(abasMapa[def.aba]).forEach(r => registrarDocumento(def, r));
    });

    // 5. Histórico e auditoria por ano/mês
    ABAS_HISTORICO.forEach(abaNome => {
      const a = abasMapa[abaNome];
      if (!a || !a.colunas.length || !a.linhas.length) return;
      const idxEm = a.colunas.indexOf('em');
      a.linhas.forEach(linha => {
        const per = periodoDe('', idxEm >= 0 ? linha[idxEm] : 0);
        const mesObj = garantirMes(per);
        if (!mesObj.historico[abaNome]) mesObj.historico[abaNome] = [a.colunas];
        mesObj.historico[abaNome].push(linha);
      });
    });

    // 6. Alocar arquivos baixados do Drive nas pastas dos documentos (ou Sem vinculo/)
    const indiceLinhas = [['ID', 'Drive ID', 'Modulo', 'Tipo', 'Documento ID', 'Periodo', 'Nome original', 'Caminho no pacote', 'Tamanho (bytes)', 'Situacao']];
    let nBaixados = 0, nSemVinculo = 0, nFaltando = 0;

    arquivosBaixados.forEach(item => {
      const meta = item.meta;
      const dono = chaveDonoCanon(meta.dono);
      const doc = meta.donoId ? docPorChave.get(`${dono}|${meta.donoId}`) : null;
      const per = doc ? doc.per : periodoDe('', meta.criadoEm);
      const mesObj = garantirMes(per);
      const ext = extensaoMime(item.mime || meta.mime);
      const nomeBase = meta.nome || `${meta.tipo || 'arquivo'}_${idCurto(meta.id || meta.driveId)}${ext}`;
      const nomeArq = limparNomeArquivo(nomeBase.includes('.') ? nomeBase : nomeBase + ext, 72);

      let caminhoRel = '';
      let situacao = 'Baixado';
      if (item.ok && item.bytes) {
        const dir = doc ? doc.pastaRelRaiz : `${per.ano}/${per.pastaMes}/Sem vinculo`;
        caminhoRel = adicionar(`${dir}/${nomeArq}`, item.bytes);
        nBaixados++;
        if (doc) {
          doc.qtdArquivos++;
          if (String(meta.tipo) === 'documento' || String(item.mime || meta.mime).toLowerCase().includes('pdf') || nomeArq.toLowerCase().endsWith('.pdf')) {
            doc.temPdf = true;
          }
        } else {
          nSemVinculo++;
          mesObj.semVinculo.push(caminhoRel);
        }
      } else {
        nFaltando++;
        situacao = item.erro || 'Nao encontrado no Drive';
      }
      indiceLinhas.push([
        meta.id || '', meta.driveId || '', doc ? doc.modulo : 'Sem vinculo',
        meta.tipo || '', meta.donoId || '', per.chaveMes,
        meta.nome || '', caminhoRel, item.tamanho || meta.tamanho || 0, situacao
      ]);
    });

    if (indiceLinhas.length > 1) {
      adicionar('Indice-arquivos.xlsx', gerarXlsxBytes(XLSX, [{ nome: 'Indice', matriz: indiceLinhas }]));
    }

    // 7. Resumos por ano e por mês + Historico-<AAAA>-<MM>.xlsx
    const anosOrdenados = [...anosMapa.keys()].sort();
    anosOrdenados.forEach(ano => {
      const anoObj = anosMapa.get(ano);
      const mesesOrd = [...anoObj.meses.keys()].sort();
      const resumoAno = [[
        'Mes', 'TF Barreira - Emitidos', 'TF Barreira - Cancelados', 'TF Barreira - Recusas',
        'Transito - Turnos', 'Transito - Cancelados', 'Transito - Veiculos',
        'PCE - Levantamentos', 'PCE - Colheitas', 'PCE - Colheitas Canceladas',
        'PCE - Cadastros', 'PCE - Termos', 'PCE - Termos Cancelados',
        'Educacao - Termos', 'Educacao - Cancelados', 'Educacao - Pessoas'
      ]];
      const tot = new Array(15).fill(0);

      mesesOrd.forEach(chaveMes => {
        const mObj = anoObj.meses.get(chaveMes);
        const s = mObj.stats;
        const vals = [
          s.tfEmitidos, s.tfCancelados, s.tfRecusas,
          s.turnos, s.turnosCancelados, s.veiculos,
          s.levantamentos, s.colheitas, s.colheitasCanceladas,
          s.cadastrosPce, s.termosPce, s.termosPceCancelados,
          s.educacao, s.educacaoCancelados, s.educacaoPessoas
        ];
        vals.forEach((v, i) => { tot[i] += v; });
        resumoAno.push([mObj.pastaMes].concat(vals));

        // Resumo-<AAAA>-<MM>.xlsx
        if (mObj.docs.length) {
          const matMes = [['Modulo', 'Tipo', 'Numero', 'Data', 'Servidor', 'Local / Municipio', 'Situacao', 'Recusa assinatura', 'Arquivos', 'Pasta']];
          const links = [];
          mObj.docs.forEach((d, idx) => {
            matMes.push([
              d.modulo, d.tipo, d.numero, d.data, d.servidor, d.local,
              d.cancelado ? 'CANCELADO' : 'Ativo', d.recusa ? 'Sim' : 'Nao',
              d.qtdArquivos, d.pastaRelMes
            ]);
            links.push({ r: idx + 1, c: 9, target: d.pastaRelMes, tooltip: 'Abrir pasta do documento' });
          });
          adicionar(`${ano}/${mObj.pastaMes}/Resumo-${chaveMes}.xlsx`, gerarXlsxBytes(XLSX, [{ nome: 'Documentos', matriz: matMes, links }]));
        }

        // Historico-<AAAA>-<MM>.xlsx
        const histAbas = Object.keys(mObj.historico).map(n => ({ nome: n, matriz: mObj.historico[n] }));
        if (histAbas.length) {
          adicionar(`${ano}/${mObj.pastaMes}/Historico-${chaveMes}.xlsx`, gerarXlsxBytes(XLSX, histAbas));
        }
      });

      resumoAno.push([`TOTAL ${ano}`].concat(tot));
      adicionar(`${ano}/Resumo-${ano}.xlsx`, gerarXlsxBytes(XLSX, [{ nome: `Resumo ${ano}`, matriz: resumoAno }]));
    });

    // 8. LEIA-ME.txt
    const docsSemPdf = docsComPdfEsperado.filter(d => !d.temPdf);
    const totalRegistros = Object.values(abasMapa).reduce((s, a) => s + a.linhas.length, 0);
    const linhasLeiaMe = [
      '====================================================================',
      '  e-GDV (ADAF/AM) - COPIA DE SEGURANCA COMPLETA',
      '====================================================================',
      '',
      `Data e hora da exportacao: ${dataHoraManaus(plano.exportadoEm)}`,
      `Exportado por:             ${plano.exportadoPor || 'Gerente'}`,
      `Versao do servidor:        ${plano.versao || ''}`,
      '',
      'AVISO IMPORTANTE (LGPD):',
      'Este pacote contem dados pessoais completos (inclusive CPF, RG,',
      'telefone, endereco, assinaturas e fotografias).',
      'GUARDAR APENAS EM COMPUTADOR DA ADAF.',
      '',
      '--------------------------------------------------------------------',
      'COMO ESTA PASTA ESTA ORGANIZADA',
      '--------------------------------------------------------------------',
      '- Planilha-completa.xlsx : todas as abas inteiras, iguais a planilha',
      '                           do sistema (serve para restauracao).',
      '- Indice-arquivos.xlsx   : lista ligando cada imagem/PDF ao documento.',
      '- Cadastros/             : produtores, propriedades, usuarios, BVAs,',
      '                           catalogo PCE e configuracoes sem periodo.',
      '- <AAAA>/                : pasta por ano, com Resumo-<AAAA>.xlsx.',
      '  - <AAAA>-<MM> <mes>/   : pasta do mes pela data do documento:',
      '      Resumo-<AAAA>-<MM>.xlsx    lista dos documentos com link da pasta',
      '      Historico-<AAAA>-<MM>.xlsx auditoria e acessos daquele mes',
      '      TF Barreira/               uma pasta por TF (dados.json + anexos)',
      '      Transito/                  uma pasta por Turno (dados.json + PDFs)',
      '      PCE/                       uma pasta por Termo/Colheita/Cadastro/Lev.',
      '      Educacao Sanitaria/        uma pasta por Termo de Educacao',
      '      Sem vinculo/               arquivos do Drive sem documento ligado',
      '',
      'Observacao sobre documentos cancelados:',
      'Documentos cancelados permanecem na pasta do mes com " (CANCELADO)" no nome.',
      '',
      'Observacao sobre senhas e sessoes:',
      'Senhas e sessoes nao sao exportadas; ao restaurar, os usuarios precisam de senha nova.',
      '',
      '--------------------------------------------------------------------',
      'TOTAIS POR ABA DA PLANILHA',
      '--------------------------------------------------------------------'
    ];
    Object.keys(abasMapa).forEach(n => {
      linhasLeiaMe.push(`- ${n}: ${abasMapa[n].linhas.length} registro(s)`);
    });
    linhasLeiaMe.push(`Total geral de linhas: ${totalRegistros}`);
    linhasLeiaMe.push('');
    linhasLeiaMe.push('--------------------------------------------------------------------');
    linhasLeiaMe.push('ARQUIVOS DO DRIVE (FOTOS, ASSINATURAS E PDFs)');
    linhasLeiaMe.push('--------------------------------------------------------------------');
    linhasLeiaMe.push(`- Listados para exportacao: ${arquivosBaixados.length}`);
    linhasLeiaMe.push(`- Baixados no pacote:       ${nBaixados}`);
    linhasLeiaMe.push(`- Sem vinculo a documento:  ${nSemVinculo}`);
    linhasLeiaMe.push(`- Faltando ou com erro:     ${nFaltando}`);
    if (nFaltando > 0) {
      linhasLeiaMe.push('');
      linhasLeiaMe.push('Arquivos nao baixados (ver Indice-arquivos.xlsx):');
      arquivosBaixados.filter(x => !x.ok).forEach(x => {
        linhasLeiaMe.push(`  * ${x.meta.nome || x.meta.driveId} (${x.meta.driveId}): ${x.erro}`);
      });
    }
    linhasLeiaMe.push('');
    linhasLeiaMe.push('--------------------------------------------------------------------');
    linhasLeiaMe.push('OBSERVACAO SOBRE PDFs DOS TERMOS');
    linhasLeiaMe.push('--------------------------------------------------------------------');
    if (docsSemPdf.length > 0) {
      linhasLeiaMe.push(`${docsSemPdf.length} documento(s) nao possuem arquivo PDF salvo no Drive.`);
      linhasLeiaMe.push('Conforme a regra da copia de seguranca, nenhum PDF novo foi gerado;');
      linhasLeiaMe.push('todos os dados originais de cada documento estao em dados.json e em');
      linhasLeiaMe.push('Planilha-completa.xlsx.');
    } else {
      linhasLeiaMe.push('Todos os termos listados possuem PDF salvo ou nao ha termos no periodo.');
    }
    adicionar('LEIA-ME.txt', linhasLeiaMe.join('\r\n') + '\r\n');

    return {
      nomeZip: `${raiz}.zip`,
      arquivosZip,
      resumo: {
        abas: Object.keys(abasMapa).length,
        registros: totalRegistros,
        baixados: nBaixados,
        semVinculo: nSemVinculo,
        faltando: nFaltando,
        docsSemPdf: docsSemPdf.length
      }
    };
  }

  /* ---------- Modal e fluxo de progresso no Painel ---------- */
  function fmtTam(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
    if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB';
    return bytes + ' B';
  }

  function baixarBlob(blob, nome) {
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u; a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 30000);
  }

  function abrir() {
    if (!P.gerencia) return;
    const velho = document.getElementById('pn-backup-dlg');
    if (velho) velho.remove();
    const dlg = P.el('dialog', 'pn-dlg pn-backup-dlg');
    dlg.id = 'pn-backup-dlg';
    document.body.appendChild(dlg);

    let cancelado = false, rodando = false;
    dlg.innerHTML = `<form method="dialog" class="pn-dlg-form" novalidate>
      <h3>Exportar tudo (cópia de segurança)</h3>
      <p class="pn-sub">Baixa em um único arquivo <b>.zip</b> todas as abas completas da planilha (para restauração), cadastros, histórico/auditoria, resumos por ano e mês, e todas as fotos, assinaturas e PDFs guardados no Drive, organizados em pastas por documento.</p>
      <div class="pn-backup-lgpd" role="note">
        <b>Atenção (LGPD):</b> este pacote contém dados pessoais completos (inclusive CPF, telefone, endereço e imagens). <b>Guardar só em computador da ADAF.</b>
      </div>
      <div class="pn-backup-prog" id="pn-backup-prog" hidden>
        <div class="pn-backup-etapa" id="pn-backup-etapa">Preparando…</div>
        <div class="pn-backup-barra"><div class="pn-backup-barra-in" id="pn-backup-barra-in" style="width:0%"></div></div>
        <div class="pn-backup-det" id="pn-backup-det"></div>
      </div>
      <div class="pn-backup-ok" id="pn-backup-ok" hidden></div>
      <p class="pn-dlg-erro" id="pn-backup-erro" role="alert"></p>
      <div class="pn-dlg-botoes pn-backup-acoes">
        <div class="pn-backup-btn-wrap">
          <button type="button" class="pn-btn pn-btn-prim" id="pn-backup-iniciar">Exportar tudo (cópia de segurança)</button>
          <span class="pn-backup-dica">Guardar só em computador da ADAF · cada exportação fica registrada na auditoria</span>
        </div>
        <div class="pn-backup-dir">
          <button type="button" class="pn-btn" id="pn-backup-cancelar" hidden>Cancelar</button>
          <button type="button" class="pn-btn" id="pn-backup-fechar">Fechar</button>
        </div>
      </div>
    </form>`;

    const q = s => dlg.querySelector(s);
    const setProg = (pct, etapa, det) => {
      q('#pn-backup-prog').hidden = false;
      q('#pn-backup-etapa').textContent = etapa;
      q('#pn-backup-barra-in').style.width = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;
      q('#pn-backup-det').textContent = det || '';
    };

    q('#pn-backup-fechar').onclick = () => { if (!rodando) dlg.close(); };
    q('#pn-backup-cancelar').onclick = () => {
      cancelado = true;
      q('#pn-backup-cancelar').disabled = true;
      q('#pn-backup-etapa').textContent = 'Cancelando exportação…';
    };

    q('#pn-backup-iniciar').onclick = async () => {
      if (rodando) return;
      rodando = true; cancelado = false;
      q('#pn-backup-iniciar').disabled = true;
      q('#pn-backup-fechar').disabled = true;
      q('#pn-backup-cancelar').hidden = false;
      q('#pn-backup-cancelar').disabled = false;
      q('#pn-backup-erro').textContent = '';
      q('#pn-backup-ok').hidden = true;

      try {
        setProg(2, 'Carregando biblioteca Excel e consultando o plano de exportação…', 'Registrando na auditoria e listando abas e arquivos do Drive.');
        const [XLSX, plano] = await Promise.all([
          carregarXlsx(),
          P.chamar({ action: 'painelExportarPlano' })
        ]);
        if (cancelado) throw new Error('Exportação cancelada pelo usuário.');

        const abas = plano.abas || [];
        const arqs = plano.arquivos || [];
        const limite = Number(plano.limiteLinhas) || 1000;
        const totalPassos = Math.max(1, abas.length + arqs.length + 2);
        let passo = 1;

        // 1. Ler todas as abas em lotes
        const abasMapa = {};
        let totalLinhasLidas = 0;
        for (let i = 0; i < abas.length; i++) {
          if (cancelado) throw new Error('Exportação cancelada pelo usuário.');
          const abaNome = abas[i].nome;
          let inicio = 0, colunas = [], linhas = [];
          while (true) {
            if (cancelado) throw new Error('Exportação cancelada pelo usuário.');
            setProg((passo / totalPassos) * 90, `Lendo aba "${abaNome}" (${i + 1}/${abas.length})…`,
              `${totalLinhasLidas} linha(s) lida(s) até agora · ${arqs.length} arquivo(s) na fila do Drive`);
            const r = await P.chamar({ action: 'painelExportarAba', aba: abaNome, inicio, limite });
            colunas = r.colunas || colunas;
            if (r.linhas && r.linhas.length) {
              linhas = linhas.concat(r.linhas);
              totalLinhasLidas += r.linhas.length;
            }
            if (r.proximo === null || r.proximo === undefined) break;
            inicio = r.proximo;
          }
          abasMapa[abaNome] = { colunas, linhas };
          passo++;
        }

        // 2. Baixar arquivos do Drive um a um
        const baixados = [];
        let okArq = 0, falhasArq = 0;
        for (let i = 0; i < arqs.length; i++) {
          if (cancelado) throw new Error('Exportação cancelada pelo usuário.');
          const meta = arqs[i];
          setProg((passo / totalPassos) * 90, `Baixando arquivo do Drive (${i + 1}/${arqs.length})…`,
            `${meta.nome || meta.driveId} · ${okArq} baixado(s)${falhasArq ? `, ${falhasArq} faltando` : ''}`);
          try {
            const r = await P.chamar({ action: 'painelExportarArquivo', driveId: meta.driveId });
            if (r && r.ok && r.base64) {
              baixados.push({ ok: true, meta, mime: r.mime, tamanho: r.tamanho, bytes: base64ParaBytes(r.base64) });
              okArq++;
            } else {
              baixados.push({ ok: false, meta, erro: (r && r.erro) || 'Não encontrado no Drive' });
              falhasArq++;
            }
          } catch (e) {
            baixados.push({ ok: false, meta, erro: e.message || 'Falha ao baixar' });
            falhasArq++;
          }
          passo++;
        }

        // 3. Montar planilhas e ZIP
        setProg(95, 'Montando planilhas, resumos por período e pacote .zip…', `${abas.length} aba(s), ${totalLinhasLidas} registro(s), ${okArq} arquivo(s)`);
        await new Promise(r => setTimeout(r, 30));
        const pacote = montarPacote(XLSX, plano, abasMapa, baixados);
        const blob = montarZip(pacote.arquivosZip);
        setProg(100, 'Cópia de segurança concluída.', `${pacote.nomeZip} (${fmtTam(blob.size)})`);
        baixarBlob(blob, pacote.nomeZip);

        const r = pacote.resumo;
        q('#pn-backup-ok').hidden = false;
        q('#pn-backup-ok').innerHTML = `<b>Download iniciado: ${esc(pacote.nomeZip)}</b> (${esc(fmtTam(blob.size))})<br>` +
          `${r.abas} abas · ${r.registros} registros · ${r.baixados} arquivo(s) do Drive` +
          (r.semVinculo ? ` · ${r.semVinculo} sem vínculo` : '') +
          (r.faltando ? ` · ${r.faltando} faltando (anotado no LEIA-ME.txt)` : '') +
          `<br><span class="pn-sub">Guarde este arquivo apenas em computador da ADAF.</span>`;
        P.toast(`Cópia de segurança gerada (${pacote.nomeZip}).`);
      } catch (err) {
        q('#pn-backup-erro').textContent = err.message || 'Não foi possível concluir a exportação.';
      } finally {
        rodando = false;
        q('#pn-backup-iniciar').disabled = false;
        q('#pn-backup-fechar').disabled = false;
        q('#pn-backup-cancelar').hidden = true;
      }
    };

    dlg.addEventListener('cancel', ev => { if (rodando) ev.preventDefault(); });
    dlg.addEventListener('close', () => dlg.remove());
    dlg.showModal();
  }

  window.PainelBackup = {
    abrir,
    _: { limparNome, limparNomeArquivo, periodoDe, nomePastaDocumento, montarPacote, montarZip }
  };
})();
