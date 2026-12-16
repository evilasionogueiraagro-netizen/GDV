/* Painel gerencial do GDV — aba "Check-list de veículos" (carregada sob demanda por painel.js).
   Consulta a action painelChecklists sob demanda com filtros por placa e por data (de / até). */
(() => {
  const P = typeof Painel !== 'undefined' ? Painel : window.Painel;
  if (!P) return;
  const { esc, el } = P;

  const PARTES = {
    ladoDireito: 'Lado Dir.', ladoEsquerdo: 'Lado Esq.',
    dianteira: 'Dianteira', traseira: 'Traseira', superior: 'Superior', interior: 'Interior'
  };
  const MARCAS = { batido: '○', riscado: '△', quebrado: '✕' };
  const PNEUS = [
    ['dianteiroDireito', 'Diant. Dir.'], ['dianteiroEsquerdo', 'Diant. Esq.'],
    ['traseiroDireito', 'Tras. Dir.'], ['traseiroEsquerdo', 'Tras. Esq.'], ['step', 'Step']
  ];

  const dataBR = iso => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '—');
  };
  const fmtPlaca = p => {
    const s = String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return s.length === 7 ? s.slice(0, 3) + '-' + s.slice(3) : (s || '—');
  };
  function resumoAvarias(av) {
    if (!av || typeof av !== 'object') return 'Sem avarias';
    const partes = [];
    Object.keys(PARTES).forEach(k => {
      const p = av[k];
      if (!p) return;
      const ms = (p.marcas || []).map(m => MARCAS[m] || m).join('');
      if (ms || p.texto) partes.push(`${PARTES[k]}${ms ? ' ' + ms : ''}`);
    });
    return partes.length ? partes.join(' · ') : 'Sem avarias';
  }

  let filtro = { placa: '', de: '', ate: '' };
  let listaCache = null;

  async function carregar(raiz) {
    const corpo = raiz.querySelector('#pn-chk-resultado');
    if (!corpo) return;
    corpo.innerHTML = '<p class="pn-sub">Buscando check-lists…</p>';
    try {
      const r = await P.chamar({ action: 'painelChecklists', placa: filtro.placa, de: filtro.de, ate: filtro.ate });
      listaCache = Array.isArray(r.itens) ? r.itens : [];
      desenharLista(raiz, listaCache);
    } catch (e) {
      corpo.innerHTML = `<div class="pn-falha" role="alert">${esc(e.message || 'Erro ao carregar check-lists.')}</div>`;
    }
  }

  function desenharLista(raiz, itens) {
    const corpo = raiz.querySelector('#pn-chk-resultado');
    if (!corpo) return;
    if (!itens.length) {
      corpo.innerHTML = '<p class="pn-sub">Nenhum check-list encontrado para os filtros informados.</p>';
      return;
    }
    const linhas = itens.map((it, idx) => {
      const canc = Number(it.cancelado) === 1;
      const resp = [it.responsavelNome, it.responsavelMatricula ? `Mat. ${it.responsavelMatricula}` : ''].filter(Boolean).join(' · ');
      const pneusTxt = PNEUS.map(([k, rot]) => `${rot}: ${(it.pneus && it.pneus[k]) || '—'}`).join(' · ');
      const acessTxt = [
        ...(it.acessorios || []),
        ...(it.acessoriosLivres || []).filter(x => x && (x.marcado || x.texto)).map(x => (x.marcado ? '☑ ' : '☐ ') + (x.texto || ''))
      ].join(', ') || 'Nenhum';
      const avDet = Object.keys(PARTES).map(k => {
        const p = it.avarias && it.avarias[k];
        if (!p || (!(p.marcas || []).length && !p.texto)) return '';
        const ms = (p.marcas || []).map(m => MARCAS[m] || m).join(' ');
        return `<div><b>${PARTES[k]}:</b> ${esc([ms, p.texto].filter(Boolean).join(' — '))}</div>`;
      }).filter(Boolean).join('') || '<div>Sem avarias registradas.</div>';

      return `<tr class="${canc ? 'pn-chk-canc' : ''}">
        <td>${esc(dataBR(it.data))}${it.hora ? '<br><small>' + esc(it.hora) + '</small>' : ''}</td>
        <td><b>${esc(fmtPlaca(it.placa))}</b></td>
        <td>${esc([it.carro, it.modelo, it.ano].filter(Boolean).join(' '))}</td>
        <td>${esc(it.condutor || '—')}</td>
        <td>${esc(it.kmSaida || '—')}</td>
        <td>${esc(it.combustivel || '—')}</td>
        <td>${esc(resumoAvarias(it.avarias))}${it.qtdFotos ? ` <small>(${it.qtdFotos} foto(s))</small>` : ''}</td>
        <td>${esc(resp || '—')}</td>
        <td>${canc ? `<span class="pn-tag pn-tag-alerta">Cancelado</span>` : '<span class="pn-tag">Ativo</span>'}</td>
        <td><button type="button" class="pn-btn" data-chk-det="${idx}">Ver</button></td>
      </tr>
      <tr id="pn-chk-det-${idx}" hidden>
        <td colspan="10" style="background:#f8fafc;padding:10px 12px">
          <div style="display:grid;gap:6px;font-size:13px">
            <div><b>Saída / Chegada:</b> ${esc(dataBR(it.dataSaida))} / ${esc(dataBR(it.dataChegada))}</div>
            <div><b>Pneus:</b> ${esc(pneusTxt)}</div>
            <div><b>Acessórios:</b> ${esc(acessTxt)}</div>
            <div><b>Avarias:</b> ${avDet}</div>
            ${it.obsEstado ? `<div><b>Obs. estado:</b> ${esc(it.obsEstado)}</div>` : ''}
            ${it.obsAcessorios ? `<div><b>Obs. acessórios:</b> ${esc(it.obsAcessorios)}</div>` : ''}
            ${it.obsGerais ? `<div><b>Obs. gerais:</b> ${esc(it.obsGerais)}</div>` : ''}
            ${canc && it.motivoCancel ? `<div><b>Motivo do cancelamento:</b> ${esc(it.motivoCancel)}</div>` : ''}
          </div>
        </td>
      </tr>`;
    }).join('');

    corpo.innerHTML = `<p class="pn-sub" style="margin-bottom:8px"><b>${itens.length}</b> check-list(s) encontrado(s).</p>
      <div class="pn-tab-wrap">
        <table class="pn-tab">
          <thead><tr>
            <th>Data</th><th>Placa</th><th>Veículo</th><th>Condutor</th><th>Km saída</th>
            <th>Combustível</th><th>Avarias</th><th>Responsável</th><th>Situação</th><th></th>
          </tr></thead>
          <tbody>${linhas}</tbody>
        </table>
      </div>`;

    corpo.querySelectorAll('[data-chk-det]').forEach(btn => {
      btn.onclick = () => {
        const tr = corpo.querySelector('#pn-chk-det-' + btn.dataset.chkDet);
        if (!tr) return;
        tr.hidden = !tr.hidden;
        btn.textContent = tr.hidden ? 'Ver' : 'Fechar';
      };
    });
  }

  function render(c) {
    const box = el('section', { class: 'pn-cartao' });
    box.innerHTML = `<h2>Check-list de veículos</h2>
      <p class="pn-sub">Inspeções de saída e chegada dos veículos oficiais (sem telefone do condutor, conforme LGPD).</p>
      <form id="pn-chk-filtros" style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin:12px 0">
        <label style="display:flex;flex-direction:column;gap:4px;font-size:13px">Placa
          <input id="pn-chk-placa" type="text" maxlength="8" placeholder="Ex.: ABC1D23" value="${esc(filtro.placa)}" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;text-transform:uppercase">
        </label>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:13px">De
          <input id="pn-chk-de" type="date" value="${esc(filtro.de)}" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px">
        </label>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:13px">Até
          <input id="pn-chk-ate" type="date" value="${esc(filtro.ate)}" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px">
        </label>
        <button type="submit" class="pn-btn pn-btn-prim" id="pn-chk-filtrar">Filtrar</button>
        <button type="button" class="pn-btn" id="pn-chk-limpar">Limpar</button>
      </form>
      <div id="pn-chk-resultado"></div>`;
    c.appendChild(box);

    const form = box.querySelector('#pn-chk-filtros');
    form.onsubmit = ev => {
      ev.preventDefault();
      filtro = {
        placa: box.querySelector('#pn-chk-placa').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''),
        de: box.querySelector('#pn-chk-de').value || '',
        ate: box.querySelector('#pn-chk-ate').value || ''
      };
      carregar(box);
    };
    box.querySelector('#pn-chk-limpar').onclick = () => {
      filtro = { placa: '', de: '', ate: '' };
      box.querySelector('#pn-chk-placa').value = '';
      box.querySelector('#pn-chk-de').value = '';
      box.querySelector('#pn-chk-ate').value = '';
      carregar(box);
    };
    carregar(box);
  }

  window.PainelChecklist = { render };
})();
