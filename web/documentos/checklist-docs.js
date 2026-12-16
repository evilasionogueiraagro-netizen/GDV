// Montador do PDF "Check-list de Veículo" (ADAF/AM).
// Desenha as 5 vistas do carro em SVG próprio (com marcas ○ batido, △ riscado, ✕ quebrado nas partes marcadas)
// e o medidor semicircular de nível de combustível (Vazio, 1/4, 1/2, 3/4, Cheio).
const ChecklistDocs = (() => {
  const PNEUS = [
    ['dianteiroDireito', 'Dianteiro Direito:'],
    ['dianteiroEsquerdo', 'Dianteiro Esquerdo:'],
    ['traseiroDireito', 'Traseiro Direito:'],
    ['traseiroEsquerdo', 'Traseiro Esquerdo:'],
    ['step', 'Step:']
  ];
  const ACESS_ESQ = ['Documentos', 'Manual', 'Macaco', 'Extintor', 'Chave de Roda', 'Antena', 'Tapete'];
  const ACESS_DIR = ['Som', 'Caixa de Som', 'Triângulo de Sinalização', 'Amplificador', 'Calotas'];
  const MARCA_SIMB = { batido: '○', riscado: '△', quebrado: '✕' };
  const MARCA_NOME = { batido: 'Batido', riscado: 'Riscado', quebrado: 'Quebrado' };
  const PARTES_NOME = {
    ladoDireito: 'Lado Direito', ladoEsquerdo: 'Lado Esquerdo',
    dianteira: 'Dianteira', traseira: 'Traseira', superior: 'Superior', interior: 'Interior'
  };

  const lerJSON = (v, pad) => {
    if (v && typeof v === 'object') return v;
    try { const p = JSON.parse(v); return p != null ? p : pad; } catch (e) { return pad; }
  };
  const dataBR = iso => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
  };
  const fmtPlaca = p => {
    const s = String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return s.length === 7 ? s.slice(0, 3) + '-' + s.slice(3) : s;
  };

  /** Desenha um badge de marcação (○, △, ✕) na posição (cx, cy) sobre uma vista do carro. */
  function svgMarcas(marcas, cx, cy) {
    if (!Array.isArray(marcas) || !marcas.length) return '';
    const esp = 22;
    const x0 = cx - ((marcas.length - 1) * esp) / 2;
    return marcas.map((m, i) => {
      const x = x0 + i * esp;
      if (m === 'batido') {
        return `<g transform="translate(${x},${cy})"><circle r="8" fill="#fff" fill-opacity="0.92" stroke="#b91c1c" stroke-width="2.2"/></g>`;
      }
      if (m === 'riscado') {
        return `<g transform="translate(${x},${cy})"><polygon points="0,-8 8,7 -8,7" fill="#fff" fill-opacity="0.92" stroke="#b91c1c" stroke-width="2.2"/></g>`;
      }
      if (m === 'quebrado') {
        return `<g transform="translate(${x},${cy})"><circle r="8.5" fill="#fff" fill-opacity="0.88" stroke="none"/><line x1="-6" y1="-6" x2="6" y2="6" stroke="#b91c1c" stroke-width="2.4"/><line x1="6" y1="-6" x2="-6" y2="6" stroke="#b91c1c" stroke-width="2.4"/></g>`;
      }
      return '';
    }).join('');
  }

  /** SVG próprio com as 5 vistas do veículo (Lado Esquerdo, Lado Direito, Dianteira, Superior, Traseira). */
  function svgVistasCarro(av) {
    const mEsq = (av.ladoEsquerdo && av.ladoEsquerdo.marcas) || [];
    const mDir = (av.ladoDireito && av.ladoDireito.marcas) || [];
    const mDia = (av.dianteira && av.dianteira.marcas) || [];
    const mSup = (av.superior && av.superior.marcas) || [];
    const mTra = (av.traseira && av.traseira.marcas) || [];

    return `<svg viewBox="0 0 640 215" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Cinco vistas do veículo">
      <g stroke="#222" stroke-width="1.5" fill="none" stroke-linejoin="round" stroke-linecap="round">
        <!-- 1. Lado Esquerdo (topo esquerda, frente para esquerda) -->
        <g transform="translate(30,10)">
          <path d="M18,52 L22,34 L62,28 L96,10 L176,10 L214,28 L236,34 L240,52 L236,64 L214,64 A18,18 0 0,0 178,64 L80,64 A18,18 0 0,0 44,64 L22,64 Z" fill="#f8fafc"/>
          <path d="M74,28 L100,15 L136,15 L136,28 Z M142,15 L172,15 L202,28 L142,28 Z" fill="#e2e8f0"/>
          <line x1="138" y1="28" x2="138" y2="62" stroke-width="1"/>
          <line x1="88" y1="30" x2="88" y2="62" stroke-width="0.9"/>
          <circle cx="62" cy="64" r="14" fill="#fff"/><circle cx="62" cy="64" r="7"/>
          <circle cx="196" cy="64" r="14" fill="#fff"/><circle cx="196" cy="64" r="7"/>
          <text x="128" y="90" text-anchor="middle" font-size="9.5" fill="#444" stroke="none">Lado Esquerdo</text>
          ${svgMarcas(mEsq, 128, 42)}
        </g>

        <!-- 2. Lado Direito (topo direita, frente para direita) -->
        <g transform="translate(360,10)">
          <path d="M240,52 L236,34 L196,28 L162,10 L82,10 L44,28 L22,34 L18,52 L22,64 L44,64 A18,18 0 0,1 80,64 L178,64 A18,18 0 0,1 214,64 L236,64 Z" fill="#f8fafc"/>
          <path d="M184,28 L158,15 L122,15 L122,28 Z M116,15 L86,15 L56,28 L116,28 Z" fill="#e2e8f0"/>
          <line x1="120" y1="28" x2="120" y2="62" stroke-width="1"/>
          <line x1="170" y1="30" x2="170" y2="62" stroke-width="0.9"/>
          <circle cx="62" cy="64" r="14" fill="#fff"/><circle cx="62" cy="64" r="7"/>
          <circle cx="196" cy="64" r="14" fill="#fff"/><circle cx="196" cy="64" r="7"/>
          <text x="128" y="90" text-anchor="middle" font-size="9.5" fill="#444" stroke="none">Lado Direito</text>
          ${svgMarcas(mDir, 128, 42)}
        </g>

        <!-- 3. Dianteira (inferior esquerda) -->
        <g transform="translate(38,112)">
          <rect x="14" y="68" width="16" height="14" rx="3" fill="#333"/>
          <rect x="96" y="68" width="16" height="14" rx="3" fill="#333"/>
          <path d="M12,68 L14,42 L26,12 L100,12 L112,42 L114,68 Z" fill="#f8fafc"/>
          <path d="M29,17 L97,17 L105,38 L21,38 Z" fill="#e2e8f0"/>
          <rect x="20" y="45" width="20" height="9" rx="2" fill="#fff"/>
          <rect x="86" y="45" width="20" height="9" rx="2" fill="#fff"/>
          <rect x="46" y="47" width="34" height="7" rx="1"/>
          <rect x="44" y="59" width="38" height="6" rx="1"/>
          <text x="63" y="97" text-anchor="middle" font-size="9.5" fill="#444" stroke="none">Dianteira</text>
          ${svgMarcas(mDia, 63, 46)}
        </g>

        <!-- 4. Superior (inferior centro) -->
        <g transform="translate(206,114)">
          <rect x="8" y="8" width="212" height="72" rx="24" fill="#f8fafc"/>
          <rect x="52" y="16" width="114" height="56" rx="10" fill="#e2e8f0"/>
          <rect x="80" y="21" width="60" height="46" rx="6" fill="#fff"/>
          <line x1="110" y1="8" x2="110" y2="16"/><line x1="110" y1="72" x2="110" y2="80"/>
          <text x="114" y="95" text-anchor="middle" font-size="9.5" fill="#444" stroke="none">Superior</text>
          ${svgMarcas(mSup, 114, 44)}
        </g>

        <!-- 5. Traseira (inferior direita) -->
        <g transform="translate(476,112)">
          <rect x="14" y="68" width="16" height="14" rx="3" fill="#333"/>
          <rect x="96" y="68" width="16" height="14" rx="3" fill="#333"/>
          <path d="M12,68 L14,42 L24,12 L102,12 L112,42 L114,68 Z" fill="#f8fafc"/>
          <path d="M28,17 L98,17 L104,36 L22,36 Z" fill="#e2e8f0"/>
          <rect x="18" y="42" width="22" height="10" rx="2" fill="#fff"/>
          <rect x="86" y="42" width="22" height="10" rx="2" fill="#fff"/>
          <rect x="48" y="46" width="30" height="10" rx="1"/>
          <line x1="14" y1="60" x2="112" y2="60"/>
          <text x="63" y="97" text-anchor="middle" font-size="9.5" fill="#444" stroke="none">Traseira</text>
          ${svgMarcas(mTra, 63, 46)}
        </g>
      </g>
    </svg>`;
  }

  /** SVG do medidor semicircular de combustível com ponteiro apontando para o nível escolhido. */
  function svgCombustivel(nivel) {
    const angulos = { vazio: -165, '1/4': -130, '1/2': -90, '3/4': -50, cheio: -15 };
    const ang = angulos[String(nivel || '').toLowerCase()];
    let ponteiro = '';
    if (ang !== undefined) {
      const rad = (ang * Math.PI) / 180;
      const x2 = (65 + Math.cos(rad) * 38).toFixed(1);
      const y2 = (62 + Math.sin(rad) * 38).toFixed(1);
      ponteiro = `<line x1="65" y1="62" x2="${x2}" y2="${y2}" stroke="#b91c1c" stroke-width="2.6" stroke-linecap="round"/>
                  <circle cx="65" cy="62" r="4" fill="#b91c1c"/>`;
    } else {
      ponteiro = `<circle cx="65" cy="62" r="3" fill="#333"/>`;
    }
    return `<svg viewBox="0 0 130 74" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Medidor de combustível">
      <path d="M 15 62 A 50 50 0 0 1 115 62 Z" fill="#f8fafc" stroke="#111" stroke-width="1.3"/>
      <line x1="65" y1="62" x2="30" y2="27" stroke="#666" stroke-width="0.9"/>
      <line x1="65" y1="62" x2="65" y2="12" stroke="#666" stroke-width="0.9"/>
      <line x1="65" y1="62" x2="100" y2="27" stroke="#666" stroke-width="0.9"/>
      <text x="27" y="57" text-anchor="middle" font-size="8" font-weight="700">Vazio</text>
      <text x="31" y="23" text-anchor="middle" font-size="8">1/4</text>
      <text x="65" y="9" text-anchor="middle" font-size="8">1/2</text>
      <text x="100" y="23" text-anchor="middle" font-size="8">3/4</text>
      <text x="101" y="57" text-anchor="middle" font-size="8" font-weight="700">Cheio</text>
      ${ponteiro}
    </svg>`;
  }

  function montar(doc, rec, op) {
    op = op || {};
    const pg = doc.querySelector('.chk-doc');
    const av = lerJSON(rec.avarias, {});
    const pneus = lerJSON(rec.pneus, {});
    const acess = lerJSON(rec.acessorios, []);
    const livres = lerJSON(rec.acessoriosLivres, []);
    const assin = lerJSON(rec.assinaturas, {});
    const arquivos = op.arquivos || {};

    const respTxt = [rec.responsavelNome || rec.usuario || '', rec.responsavelMatricula ? 'Mat. ' + rec.responsavelMatricula : ''].filter(Boolean).join(' · ');
    const canc = Number(rec.cancelado) === 1;
    const vals = {
      condutor: rec.condutor || '',
      dataTxt: dataBR(rec.data || ''),
      carro: rec.carro || '',
      modelo: rec.modelo || '',
      dataSaidaTxt: dataBR(rec.dataSaida || ''),
      dataChegadaTxt: dataBR(rec.dataChegada || ''),
      placaTxt: fmtPlaca(rec.placa || ''),
      kmSaida: rec.kmSaida || '',
      ano: rec.ano || '',
      telefone: rec.telefone || '',
      obsEstado: rec.obsEstado || '',
      obsAcessorios: rec.obsAcessorios || '',
      obsGerais: rec.obsGerais || '',
      responsavelTxt: respTxt,
      canceladoTxt: canc ? 'CANCELADO' + (rec.motivoCancel ? ': ' + rec.motivoCancel : '') : '',
      resumoCabFotos: `${fmtPlaca(rec.placa || '')} · ${dataBR(rec.data || '')} · ${rec.condutor || ''}`
    };

    doc.querySelectorAll('[data-c]').forEach(el => {
      const k = el.getAttribute('data-c');
      el.textContent = vals[k] == null ? '' : String(vals[k]);
    });
    const faixa = pg.querySelector('.cancelado-faixa');
    if (faixa) faixa.hidden = !canc;

    // 5 vistas + combustível
    const vBox = doc.getElementById('chkVistasSvg');
    if (vBox) vBox.innerHTML = svgVistasCarro(av);
    const cBox = doc.getElementById('chkCombSvg');
    if (cBox) cBox.innerHTML = svgCombustivel(rec.combustivel);

    // 6 linhas de avarias
    doc.querySelectorAll('[data-av]').forEach(el => {
      const k = el.getAttribute('data-av');
      const p = av[k] || { marcas: [], texto: '' };
      const tags = (p.marcas || []).map(m => `${MARCA_SIMB[m] || ''} ${MARCA_NOME[m] || m}`.trim()).join('  ');
      el.textContent = [tags, p.texto].filter(Boolean).join(' — ');
    });

    // Pneus
    const pBody = doc.getElementById('chkPneusBody');
    if (pBody) {
      pBody.innerHTML = PNEUS.map(([k, rot]) => {
        const val = String(pneus[k] || '').toUpperCase();
        const cols = ['O', 'B', 'M', 'R'].map(o => `<td class="pneu-cx"><span class="cx-box">${val === o ? 'X' : ''}</span></td>`).join('');
        return `<tr><td class="pneu-lbl">${rot}</td>${cols}</tr>`;
      }).join('');
    }

    // Acessórios (2 colunas: esquerda 7 fixos, direita 5 fixos + 4 linhas livres)
    const acEsq = doc.getElementById('chkAcessEsq');
    const acDir = doc.getElementById('chkAcessDir');
    const mkItem = (label, on) => `<div class="chk-ac-item"><span class="cx-box">${on ? 'X' : ''}</span><span>${label}</span></div>`;
    if (acEsq) acEsq.innerHTML = ACESS_ESQ.map(it => mkItem(it, acess.includes(it))).join('');
    if (acDir) {
      const fixos = ACESS_DIR.map(it => mkItem(it, acess.includes(it))).join('');
      const liv = [0, 1, 2, 3].map(i => {
        const it = livres[i] || { texto: '', marcado: 0 };
        const t = String(it.texto || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
        return `<div class="chk-ac-item"><span class="cx-box">${it.marcado ? 'X' : ''}</span><span class="chk-ac-livre-txt">${t}</span></div>`;
      }).join('');
      acDir.innerHTML = fixos + liv;
    }

    // Assinaturas (se houver imagem salva quando assinaturaNaTela estiver ligada; hoje fica linha para assinar no papel)
    const porAss = (idEl, fid) => {
      const box = doc.getElementById(idEl);
      if (!box) return;
      const a = fid && arquivos[fid];
      box.innerHTML = a && a.dados ? `<img src="${a.dados}" alt="Assinatura">` : '';
    };
    porAss('chkAssResp', assin.responsavel);
    porAss('chkAssCond', assin.condutor);

    // Compacta automaticamente se houver muito texto
    const totalChars = (rec.obsEstado || '').length + (rec.obsAcessorios || '').length + (rec.obsGerais || '').length;
    if (totalChars > 400) pg.classList.add('compacta');

    // Página 2 de fotos (somente se houver fotos com dados disponíveis)
    const fotosLista = [];
    Object.keys(PARTES_NOME).forEach(k => {
      const p = av[k];
      if (!p || !Array.isArray(p.fotos)) return;
      p.fotos.forEach((fid, idx) => {
        const a = arquivos[fid];
        if (a && a.dados) fotosLista.push({ parte: PARTES_NOME[k], idx: idx + 1, dados: a.dados });
      });
    });
    const pgFotos = doc.getElementById('chkFotosPagina');
    const gridFotos = doc.getElementById('chkFotosGrid');
    if (pgFotos && gridFotos && fotosLista.length) {
      pgFotos.hidden = false;
      gridFotos.innerHTML = fotosLista.map(f =>
        `<div class="chk-foto-card"><img src="${f.dados}" alt="${f.parte}"><div class="chk-foto-leg">${f.parte} — Foto ${f.idx}</div></div>`
      ).join('');
    }
    return pg;
  }

  return { montar, svgVistasCarro, svgCombustivel };
})();
if (typeof window !== 'undefined') window.ChecklistDocs = ChecklistDocs;
