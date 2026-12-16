// Módulo Check-list de veículo oficial (carregado sob demanda por app.js).
// Funciona sem internet (IndexedDB store "checklists" + fotos em "arquivos", dono = "checklists").
// Depois de enviado à planilha (!rec.pendente), fica somente leitura — só o cancelamento continua permitido.
const ChecklistUI = (() => {
  const PARTES = [
    ['ladoDireito', 'Lado Direito'],
    ['ladoEsquerdo', 'Lado Esquerdo'],
    ['dianteira', 'Dianteira'],
    ['traseira', 'Traseira'],
    ['superior', 'Superior'],
    ['interior', 'Interior']
  ];
  const MARCAS = [
    ['batido', '○ Batido'],
    ['riscado', '△ Riscado'],
    ['quebrado', '✕ Quebrado']
  ];
  const PNEUS = [
    ['dianteiroDireito', 'Dianteiro Direito'],
    ['dianteiroEsquerdo', 'Dianteiro Esquerdo'],
    ['traseiroDireito', 'Traseiro Direito'],
    ['traseiroEsquerdo', 'Traseiro Esquerdo'],
    ['step', 'Step']
  ];
  const PNEU_OPTS = [['O', 'Ótimo'], ['B', 'Bom'], ['M', 'Médio'], ['R', 'Regular']];
  const ACESSORIOS = [
    'Documentos', 'Manual', 'Macaco', 'Extintor', 'Chave de Roda', 'Antena', 'Tapete',
    'Som', 'Caixa de Som', 'Triângulo de Sinalização', 'Amplificador', 'Calotas'
  ];
  const COMBUSTIVEL = [['vazio', 'Vazio'], ['1/4', '1/4'], ['1/2', '1/2'], ['3/4', '3/4'], ['cheio', 'Cheio']];
  const RASCUNHO_KEY = 'chkRascunho';

  const lerJSON = (v, pad) => {
    if (v && typeof v === 'object') return v;
    try { const p = JSON.parse(v); return p != null ? p : pad; } catch (e) { return pad; }
  };
  const normPlaca = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
  const placaValida = p => /^[A-Z]{3}[0-9]{4}$/.test(p) || /^[A-Z]{3}[0-9][A-Z][0-9]{2}$/.test(p);
  const fmtPlaca = p => {
    const s = normPlaca(p);
    return s.length === 7 ? s.slice(0, 3) + '-' + s.slice(3) : s;
  };
  const respAtual = () => {
    const u = (typeof Sync.usuario === 'function' && Sync.usuario()) || {};
    return { nome: u.nome || Sync.nome() || '', matricula: u.matricula || '' };
  };

  function avariasVazias() {
    const o = {};
    PARTES.forEach(([k]) => { o[k] = { marcas: [], texto: '', fotos: [] }; });
    return o;
  }

  /* ---------- Lista de check-lists ---------- */
  async function lista() {
    const mostrar = tela();
    const todos = (await Store.todos('checklists'))
      .filter(x => x && !x.excluido)
      .sort((a, b) => (String(b.data || '') + String(b.hora || '')).localeCompare(String(a.data || '') + String(a.hora || '')) || (Number(b.criadoEm) || 0) - (Number(a.criadoEm) || 0));
    const pend = todos.filter(x => x.pendente).length;
    const itens = todos.length ? todos.map(r => {
      const canc = Number(r.cancelado) === 1;
      const st = canc ? '<span class="badge erro">CANCELADO</span>'
        : r.pendente ? `<span class="badge pend">${icone('pendente')} Aguardando envio</span>`
        : `<span class="badge ok">${icone('ok')} Enviado</span>`;
      const fotos = lerJSON(r.fotos, []);
      return `<button type="button" class="item-lista chk-item" data-chk-ver="${esc(r.id)}">
        <div class="item-topo"><b>${esc(fmtPlaca(r.placa) || 'Sem placa')} · ${esc([r.carro, r.modelo].filter(Boolean).join(' ') || 'Veículo')}</b>${st}</div>
        <div class="item-sub">${esc(dBR(r.data || r.dataSaida || ''))}${r.hora ? ' ' + esc(r.hora) : ''} · Condutor: ${esc(r.condutor || '—')}${fotos.length ? ` · ${fotos.length} foto(s)` : ''}</div>
      </button>`;
    }).join('') : '<p class="dica">Nenhum check-list registrado neste aparelho ainda.</p>';

    mostrar(`<div class="card">
        <h3>${icone('formulario')} Check-list de veículo</h3>
        <p class="dica" style="text-align:left">Folha de inspeção do veículo oficial na saída e na chegada.${pend ? ` <b>${pend} aguardando envio.</b>` : ''}</p>
        <button type="button" class="botao" id="chkBtnNovo">${icone('mais')} Novo check-list</button>
      </div>
      <div class="card">${itens}</div>`);
    if (!mostrar.viva()) return;
    $('#chkBtnNovo').onclick = () => go('checklistnovo');
    document.querySelectorAll('[data-chk-ver]').forEach(b => { b.onclick = () => go('checklistver', b.dataset.chkVer); });
  }

  /* ---------- Formulário de novo check-list ---------- */
  async function novo() {
    const mostrar = tela();
    const resp = respAtual();
    const salvo = (await Store.meta(RASCUNHO_KEY)) || null;
    const r = salvo || {
      id: Store.novoId(),
      data: hojeISO(), hora: agoraHM(),
      condutor: '', carro: '', modelo: '', placa: '', ano: '', kmSaida: '',
      dataSaida: hojeISO(), dataChegada: '', telefone: '',
      avarias: avariasVazias(),
      pneus: { dianteiroDireito: '', dianteiroEsquerdo: '', traseiroDireito: '', traseiroEsquerdo: '', step: '' },
      acessorios: [],
      acessoriosLivres: [{ texto: '', marcado: 0 }, { texto: '', marcado: 0 }, { texto: '', marcado: 0 }, { texto: '', marcado: 0 }],
      combustivel: '',
      obsEstado: '', obsAcessorios: '', obsGerais: ''
    };
    if (!r.id) r.id = Store.novoId();
    if (!r.avarias) r.avarias = avariasVazias();
    PARTES.forEach(([k]) => {
      if (!r.avarias[k]) r.avarias[k] = { marcas: [], texto: '', fotos: [] };
      if (!Array.isArray(r.avarias[k].marcas)) r.avarias[k].marcas = [];
      if (!Array.isArray(r.avarias[k].fotos)) r.avarias[k].fotos = [];
    });
    if (!r.pneus) r.pneus = {};
    if (!Array.isArray(r.acessorios)) r.acessorios = [];
    if (!Array.isArray(r.acessoriosLivres)) r.acessoriosLivres = [];
    while (r.acessoriosLivres.length < 4) r.acessoriosLivres.push({ texto: '', marcado: 0 });

    const htmlPartes = PARTES.map(([k, rot]) => {
      const av = r.avarias[k];
      const checks = MARCAS.map(([mk, mrot]) =>
        `<label class="chk-pill"><input type="checkbox" data-av-marca="${k}" value="${mk}" ${av.marcas.includes(mk) ? 'checked' : ''}><span>${mrot}</span></label>`
      ).join('');
      return `<div class="chk-parte" data-parte="${k}">
        <div class="chk-parte-tit">${esc(rot)}</div>
        <div class="chk-pills">${checks}</div>
        <input type="text" data-av-texto="${k}" maxlength="300" placeholder="Descreva avarias em ${esc(rot.toLowerCase())} (opcional)" value="${esc(av.texto || '')}">
        <div class="chk-fotos-wrap">
          <label class="botao sec pq chk-foto-btn">${icone('camera')} Foto (${esc(rot)})
            <input type="file" accept="image/*" capture="environment" data-av-foto="${k}" hidden>
          </label>
          <div class="chk-thumbs" id="chk-thumbs-${k}"></div>
        </div>
      </div>`;
    }).join('');

    const htmlPneus = PNEUS.map(([k, rot]) => {
      const atual = r.pneus[k] || '';
      const opts = PNEU_OPTS.map(([v, title]) =>
        `<label class="chk-pneu-opt" title="${title}"><input type="radio" name="pneu_${k}" value="${v}" ${atual === v ? 'checked' : ''}><span>${v}</span></label>`
      ).join('');
      return `<div class="chk-pneu-linha"><span class="chk-pneu-lbl">${esc(rot)}</span><div class="chk-pneu-opts">${opts}</div></div>`;
    }).join('');

    const htmlAcess = ACESSORIOS.map(item =>
      `<label class="chk"><input type="checkbox" data-acess value="${esc(item)}" ${r.acessorios.includes(item) ? 'checked' : ''}> ${esc(item)}</label>`
    ).join('');

    const htmlLivres = r.acessoriosLivres.slice(0, 4).map((it, idx) =>
      `<div class="chk-livre-linha">
        <input type="checkbox" data-livre-chk="${idx}" ${it.marcado ? 'checked' : ''} aria-label="Marcar acessório livre ${idx + 1}">
        <input type="text" data-livre-txt="${idx}" maxlength="80" placeholder="Outro acessório ${idx + 1} (opcional)" value="${esc(it.texto || '')}">
      </div>`
    ).join('');

    const htmlComb = COMBUSTIVEL.map(([v, rot]) =>
      `<label class="chk-pill"><input type="radio" name="chkComb" value="${v}" ${r.combustivel === v ? 'checked' : ''}><span>${rot}</span></label>`
    ).join('');

    mostrar(`<form id="chkForm" class="chk-form" novalidate>
      <div class="card">
        <h3>${icone('formulario')} Novo Check-list de veículo</h3>
        <div class="chk-resp-box">
          <b>Responsável pela inspeção:</b> ${esc(resp.nome || 'Usuário logado')}${resp.matricula ? ` · Mat. ${esc(resp.matricula)}` : ''}
          <small>Preenchido automaticamente pelo seu login (não editável).</small>
        </div>
        <label>Condutor *<input id="chkCondutor" maxlength="100" required value="${esc(r.condutor || '')}" placeholder="Nome completo do condutor"></label>
        <div class="duas">
          <label>Data *<input id="chkData" type="date" required value="${esc(r.data || hojeISO())}"></label>
          <label>Telefone<input id="chkTel" type="tel" maxlength="30" value="${esc(r.telefone || '')}" placeholder="(92) 99999-9999"></label>
        </div>
        <div class="duas">
          <label>Carro (marca) *<input id="chkCarro" maxlength="60" required value="${esc(r.carro || '')}" placeholder="Ex.: Chevrolet, Toyota"></label>
          <label>Modelo *<input id="chkModelo" maxlength="80" required value="${esc(r.modelo || '')}" placeholder="Ex.: Onix 1.0, Hilux"></label>
        </div>
        <div class="duas">
          <label>Placa *<input id="chkPlaca" maxlength="8" required autocapitalize="characters" value="${esc(r.placa || '')}" placeholder="ABC1D23 ou ABC1234"></label>
          <label>Ano<input id="chkAno" maxlength="9" inputmode="numeric" value="${esc(r.ano || '')}" placeholder="Ex.: 2024"></label>
        </div>
        <div class="duas">
          <label>Km saída<input id="chkKm" maxlength="16" inputmode="numeric" value="${esc(r.kmSaida || '')}" placeholder="Ex.: 45210"></label>
          <label>Data saída<input id="chkDataSaida" type="date" value="${esc(r.dataSaida || '')}"></label>
        </div>
        <label>Data chegada<input id="chkDataChegada" type="date" value="${esc(r.dataChegada || '')}"></label>
      </div>

      <div class="card">
        <h3>Avarias por parte do veículo</h3>
        <p class="dica" style="text-align:left">Marque ○ Batido, △ Riscado e/ou ✕ Quebrado, descreva se precisar e tire fotos.</p>
        ${htmlPartes}
      </div>

      <div class="card">
        <h3>Estado dos pneus</h3>
        <p class="dica" style="text-align:left"><b>O</b> Ótimo · <b>B</b> Bom · <b>M</b> Médio · <b>R</b> Regular</p>
        ${htmlPneus}
      </div>

      <div class="card">
        <h3>Acessórios do automóvel</h3>
        <div class="chk-acess-grid">${htmlAcess}</div>
        <div class="chk-livres-wrap">
          <p class="dica" style="text-align:left;margin:10px 0 4px">Outros itens (até 4 linhas livres):</p>
          ${htmlLivres}
        </div>
      </div>

      <div class="card">
        <h3>Nível de combustível</h3>
        <div class="chk-pills">${htmlComb}</div>
      </div>

      <div class="card">
        <h3>Observações</h3>
        <label>Obs. estado do automóvel<textarea id="chkObsEstado" rows="3" maxlength="1000">${esc(r.obsEstado || '')}</textarea></label>
        <label>Obs. acessórios<textarea id="chkObsAcess" rows="3" maxlength="1000">${esc(r.obsAcessorios || '')}</textarea></label>
        <label>Obs. gerais<textarea id="chkObsGerais" rows="3" maxlength="1500">${esc(r.obsGerais || '')}</textarea></label>
      </div>

      <div class="card">
        <p class="dica" style="text-align:left">Após enviado à planilha, o check-list não poderá ser alterado (apenas cancelado).</p>
        <button type="submit" class="botao" id="chkSalvar">${icone('ok')} Gerar Check-list</button>
        <button type="button" class="botao sec" id="chkLimpar">Limpar rascunho</button>
      </div>
    </form>`);
    if (!mostrar.viva()) return;

    const form = $('#chkForm');
    let tRasc = null;
    function coletar() {
      const av = {};
      PARTES.forEach(([k]) => {
        const marcas = [...form.querySelectorAll(`input[data-av-marca="${k}"]:checked`)].map(x => x.value);
        const texto = (form.querySelector(`input[data-av-texto="${k}"]`) || {}).value || '';
        av[k] = { marcas, texto: texto.trim(), fotos: (r.avarias[k] && r.avarias[k].fotos) ? r.avarias[k].fotos.slice() : [] };
      });
      const pneus = {};
      PNEUS.forEach(([k]) => {
        const sel = form.querySelector(`input[name="pneu_${k}"]:checked`);
        pneus[k] = sel ? sel.value : '';
      });
      const acessorios = [...form.querySelectorAll('input[data-acess]:checked')].map(x => x.value);
      const acessoriosLivres = [0, 1, 2, 3].map(i => ({
        marcado: form.querySelector(`input[data-livre-chk="${i}"]`).checked ? 1 : 0,
        texto: form.querySelector(`input[data-livre-txt="${i}"]`).value.trim()
      }));
      const combSel = form.querySelector('input[name="chkComb"]:checked');
      return {
        id: r.id,
        data: $('#chkData').value || hojeISO(),
        hora: r.hora || agoraHM(),
        condutor: $('#chkCondutor').value.trim(),
        carro: $('#chkCarro').value.trim(),
        modelo: $('#chkModelo').value.trim(),
        placa: normPlaca($('#chkPlaca').value),
        ano: $('#chkAno').value.trim(),
        kmSaida: $('#chkKm').value.trim(),
        dataSaida: $('#chkDataSaida').value || '',
        dataChegada: $('#chkDataChegada').value || '',
        telefone: $('#chkTel').value.trim(),
        avarias: av,
        pneus,
        acessorios,
        acessoriosLivres,
        combustivel: combSel ? combSel.value : '',
        obsEstado: $('#chkObsEstado').value.trim(),
        obsAcessorios: $('#chkObsAcess').value.trim(),
        obsGerais: $('#chkObsGerais').value.trim()
      };
    }

    function agendarRascunho() {
      form.dataset.mexido = '1';
      clearTimeout(tRasc);
      tRasc = setTimeout(() => { if (form.isConnected) Store.setMeta(RASCUNHO_KEY, coletar()).catch(() => {}); }, 350);
    }

    async function desenharMiniaturas(parteKey) {
      const box = document.getElementById('chk-thumbs-' + parteKey);
      if (!box) return;
      const ids = (r.avarias[parteKey] && r.avarias[parteKey].fotos) || [];
      if (!ids.length) { box.innerHTML = ''; return; }
      const arqs = await Promise.all(ids.map(id => Store.obter('arquivos', id)));
      box.innerHTML = ids.map((id, i) => {
        const a = arqs[i];
        return `<span class="chk-thumb">${a && a.dados ? `<img src="${a.dados}" alt="Foto">` : '<span>Foto</span>'}
          <button type="button" class="chk-thumb-del" data-del-foto="${esc(id)}" data-del-parte="${esc(parteKey)}" aria-label="Remover foto">×</button></span>`;
      }).join('');
      box.querySelectorAll('[data-del-foto]').forEach(btn => {
        btn.onclick = async () => {
          const fid = btn.dataset.delFoto, pk = btn.dataset.delParte;
          r.avarias[pk].fotos = r.avarias[pk].fotos.filter(x => x !== fid);
          await Anexos.apagarSeNaoEnviado([fid]);
          await desenharMiniaturas(pk);
          agendarRascunho();
        };
      });
    }

    for (const [k] of PARTES) await desenharMiniaturas(k);

    form.addEventListener('input', agendarRascunho);
    form.addEventListener('change', agendarRascunho);
    $('#chkPlaca').addEventListener('input', e => {
      const p = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8);
      if (e.target.value !== p) e.target.value = p;
    });

    form.querySelectorAll('input[data-av-foto]').forEach(inp => {
      inp.onchange = async () => {
        const file = inp.files && inp.files[0];
        inp.value = '';
        if (!file) return;
        const pk = inp.dataset.avFoto;
        const rot = (PARTES.find(x => x[0] === pk) || [pk, pk])[1];
        try {
          const dados = await Anexos.reduzirFoto(file);
          const arq = Anexos.novoArquivo('checklists', r.id, 'foto', '', 'image/jpeg', dados);
          arq.rotulo = rot;
          await Store.gravar('arquivos', arq);
          r.avarias[pk].fotos.push(arq.id);
          await desenharMiniaturas(pk);
          agendarRascunho();
        } catch (err) {
          toast('Não foi possível salvar a foto: ' + (err.message || err), true);
        }
      };
    });

    $('#chkLimpar').onclick = async () => {
      const todasFotos = PARTES.flatMap(([k]) => r.avarias[k].fotos || []);
      await Anexos.apagarSeNaoEnviado(todasFotos);
      await Store.apagar('meta', [RASCUNHO_KEY]);
      toast('Rascunho limpo.');
      go('checklistnovo', null, { substituir: true });
    };

    form.onsubmit = async ev => {
      ev.preventDefault();
      clearTimeout(tRasc);
      const d = coletar();
      if (!d.condutor) { toast('Informe o nome do condutor.', true); $('#chkCondutor').focus(); return; }
      if (!d.carro) { toast('Informe o carro (marca).', true); $('#chkCarro').focus(); return; }
      if (!d.modelo) { toast('Informe o modelo do veículo.', true); $('#chkModelo').focus(); return; }
      if (!d.placa || !placaValida(d.placa)) { toast('Informe uma placa válida (ex.: ABC1D23 ou ABC1234).', true); $('#chkPlaca').focus(); return; }
      const todasFotos = PARTES.flatMap(([k]) => d.avarias[k].fotos || []);
      const reg = {
        id: d.id,
        data: d.data,
        hora: d.hora || agoraHM(),
        condutor: d.condutor,
        carro: d.carro,
        modelo: d.modelo,
        placa: d.placa,
        ano: d.ano,
        kmSaida: d.kmSaida,
        dataSaida: d.dataSaida,
        dataChegada: d.dataChegada,
        telefone: d.telefone,
        avarias: JSON.stringify(d.avarias),
        pneus: JSON.stringify(d.pneus),
        acessorios: JSON.stringify(d.acessorios),
        acessoriosLivres: JSON.stringify(d.acessoriosLivres.filter(x => x.texto || x.marcado)),
        combustivel: d.combustivel,
        obsEstado: d.obsEstado,
        obsAcessorios: d.obsAcessorios,
        obsGerais: d.obsGerais,
        responsavelNome: resp.nome,
        responsavelMatricula: resp.matricula,
        fotos: JSON.stringify(todasFotos),
        assinaturas: '',
        cancelado: 0,
        motivoCancel: '',
        excluido: 0
      };
      await Store.salvar('checklists', reg);
      await Store.apagar('meta', [RASCUNHO_KEY]);
      toast('Check-list salvo.');
      if (typeof Sync.sincronizar === 'function') Sync.sincronizar().catch(() => {});
      go('checklistver', reg.id, { substituir: true });
    };
  }

  /* ---------- Visualização / Impressão / Cancelamento ---------- */
  async function ver(id) {
    const mostrar = tela();
    const rec = id ? await Store.obter('checklists', id) : null;
    if (!rec || rec.excluido) { go('checklist', null, { substituir: true }); return; }
    const av = lerJSON(rec.avarias, {});
    const pneus = lerJSON(rec.pneus, {});
    const acess = lerJSON(rec.acessorios, []);
    const livres = lerJSON(rec.acessoriosLivres, []);
    const fotosIds = lerJSON(rec.fotos, []);
    const arqs = fotosIds.length ? await Anexos.arquivosPorId(rec) : {};
    if (!mostrar.viva()) return;

    const canc = Number(rec.cancelado) === 1;
    const enviado = !rec.pendente;
    const avisoTravado = enviado
      ? `<div class="card aviso" id="chkAvisoTravado">${icone('ok')} Check-list já enviado: não pode ser alterado.${canc ? '' : ' Apenas o cancelamento continua permitido.'}</div>`
      : `<div class="card aviso">${icone('pendente')} Aguardando envio para a planilha.</div>`;

    const resumoAvarias = PARTES.map(([k, rot]) => {
      const p = av[k] || { marcas: [], texto: '', fotos: [] };
      const tags = (p.marcas || []).map(m => (MARCAS.find(x => x[0] === m) || [m, m])[1]).join(', ');
      const imgs = (p.fotos || []).map(fid => arqs[fid] && arqs[fid].dados ? `<img class="chk-ver-foto" src="${arqs[fid].dados}" alt="${esc(rot)}">` : '').join('');
      if (!tags && !p.texto && !imgs) return '';
      return `<div class="chk-ver-bloco"><b>${esc(rot)}:</b> ${esc([tags, p.texto].filter(Boolean).join(' — '))}${imgs ? `<div class="chk-ver-fotos">${imgs}</div>` : ''}</div>`;
    }).filter(Boolean).join('') || '<p class="dica" style="text-align:left">Nenhuma avaria registrada.</p>';

    const resumoPneus = PNEUS.map(([k, rot]) => `${rot}: <b>${esc(pneus[k] || '—')}</b>`).join(' · ');
    const resumoAcess = [
      ...acess,
      ...livres.filter(x => x && (x.marcado || x.texto)).map(x => (x.marcado ? '☑ ' : '☐ ') + (x.texto || ''))
    ].join(', ') || 'Nenhum marcado';

    mostrar(`${canc ? `<div class="card aviso erro"><b>CANCELADO</b>${rec.motivoCancel ? ': ' + esc(rec.motivoCancel) : ''}</div>` : ''}
      ${avisoTravado}
      <div class="card">
        <h3>${icone('formulario')} Check-list · ${esc(fmtPlaca(rec.placa))}</h3>
        <div class="chk-ver-grid">
          <div><b>Condutor:</b> ${esc(rec.condutor || '—')}</div>
          <div><b>Data:</b> ${esc(dBR(rec.data || ''))}${rec.hora ? ' ' + esc(rec.hora) : ''}</div>
          <div><b>Veículo:</b> ${esc([rec.carro, rec.modelo, rec.ano].filter(Boolean).join(' '))}</div>
          <div><b>Km saída:</b> ${esc(rec.kmSaida || '—')}</div>
          <div><b>Saída / Chegada:</b> ${esc(dBR(rec.dataSaida || '') || '—')} / ${esc(dBR(rec.dataChegada || '') || '—')}</div>
          <div><b>Telefone:</b> ${esc(rec.telefone || '—')}</div>
          <div><b>Combustível:</b> ${esc(rec.combustivel || '—')}</div>
          <div><b>Responsável:</b> ${esc(rec.responsavelNome || rec.usuario || '—')}${rec.responsavelMatricula ? ` (Mat. ${esc(rec.responsavelMatricula)})` : ''}</div>
        </div>
        <div class="acoes" style="margin-top:12px">
          <button type="button" class="botao" id="chkImprimir">${icone('imprimir')} Imprimir / Salvar PDF</button>
          ${canc ? '' : `<button type="button" class="botao sec perigo-sec" id="chkCancelar">${icone('fechar')} Cancelar check-list</button>`}
          <button type="button" class="botao sec" id="chkVoltar">${icone('voltar')} Voltar à lista</button>
        </div>
      </div>
      <div class="card"><h4>Avarias</h4>${resumoAvarias}</div>
      <div class="card"><h4>Pneus e Acessórios</h4>
        <p>${resumoPneus}</p>
        <p><b>Acessórios:</b> ${esc(resumoAcess)}</p>
        ${rec.obsEstado ? `<p><b>Obs. estado:</b> ${esc(rec.obsEstado)}</p>` : ''}
        ${rec.obsAcessorios ? `<p><b>Obs. acessórios:</b> ${esc(rec.obsAcessorios)}</p>` : ''}
        ${rec.obsGerais ? `<p><b>Obs. gerais:</b> ${esc(rec.obsGerais)}</p>` : ''}
      </div>`);
    if (!mostrar.viva()) return;

    $('#chkVoltar').onclick = () => go('checklist');
    $('#chkImprimir').onclick = async () => {
      try {
        const imgs = await Anexos.arquivosPorId(rec);
        await Docs.checklistVeiculo(rec, imgs);
      } catch (err) {
        toast('Não foi possível abrir o PDF: ' + (err.message || err), true);
      }
    };
    const btnCanc = $('#chkCancelar');
    if (btnCanc) {
      btnCanc.onclick = async () => {
        const motivo = prompt('Motivo do cancelamento deste check-list:');
        if (motivo === null) return;
        const m = motivo.trim();
        if (!m) { toast('Informe o motivo do cancelamento.', true); return; }
        await Store.salvar('checklists', { ...rec, cancelado: 1, motivoCancel: m.slice(0, 300) });
        toast('Check-list cancelado.');
        if (typeof Sync.sincronizar === 'function') Sync.sincronizar().catch(() => {});
        go('checklistver', rec.id, { substituir: true });
      };
    }
  }

  return { lista, novo, ver, PARTES, MARCAS, PNEUS, ACESSORIOS, COMBUSTIVEL };
})();
if (typeof window !== 'undefined') window.ChecklistUI = ChecklistUI;
