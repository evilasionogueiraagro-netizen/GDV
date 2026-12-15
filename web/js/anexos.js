// Fotos e assinaturas colhidas no aparelho (PCE e TF): store "arquivos", redução das fotos, miniaturas e assinatura na tela (canvas).
// Os arquivos ficam no aparelho e sobem ao Drive na sincronização (envio.js → action arquivoEnviar).
const Anexos = (() => {
  const lerJSON = (v, pad) => { try { return JSON.parse(v) || pad; } catch (e) { return pad; } };
  const escA = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** Ids de arquivos ligados a um registro (fotos, PDFs escaneados e assinaturas). */
  const idsArquivos = rec => new Set(rec ? [...lerJSON(rec.fotos, []), ...(Array.isArray(lerJSON(rec.documentos, null)) ? lerJSON(rec.documentos, []) : []),
    ...(Array.isArray(lerJSON(rec.pdfs, null)) ? lerJSON(rec.pdfs, []) : []),                      // TF digitado do papel: PDFs escaneados
    ...Object.values(lerJSON(rec.assinaturas, {}))].filter(x => typeof x === 'string' && x) : []);
  /** Ids de imagens (fotos e assinaturas) ligadas a um registro — usadas na impressão e elegíveis para download do Drive. */
  const idsImagens = rec => new Set(rec ? [...(Array.isArray(lerJSON(rec.fotos, null)) ? lerJSON(rec.fotos, []) : []),
    ...Object.values(lerJSON(rec.assinaturas, {}))].filter(x => typeof x === 'string' && x) : []);
  /** Apaga do aparelho os arquivos ainda não enviados (os já enviados ficam: o Drive guarda para auditoria). */
  async function apagarSeNaoEnviado(ids) {
    const fora = [];
    for (const id of ids) { const a = await Store.obter('arquivos', id); if (a && !a.enviado) fora.push(id); }
    await Store.apagar('arquivos', fora);
  }
  const emVoo = new Map();
  /**
   * Baixa uma foto/assinatura do Drive quando ela não está no aparelho (ex.: limpeza do navegador ou outro aparelho)
   * e guarda de volta no IndexedDB usando Store.mesclar (sem sobrescrever cópia local nem disputar com o envio).
   * Deduplica chamadas simultâneas para o mesmo id e aplica tempo-limite sem travar o documento.
   */
  async function baixarDoDrive(id, limiteMs) {
    if (!id) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    if (typeof Sync === 'undefined' || !Sync.ativado || !Sync.ativado() || typeof Sync.baixarArquivo !== 'function') return null;
    if (emVoo.has(id)) return emVoo.get(id);
    const p = (async () => {
      try {
        const r = await Sync.baixarArquivo(id, limiteMs || 15000);
        if (!r || !r.ok || typeof r.base64 !== 'string' || !r.base64 || !/^image\/(jpeg|png|webp|gif)$/i.test(r.mime || '')) return null;
        const dados = `data:${r.mime};base64,${r.base64}`;
        const baixado = {
          id: r.id || id, dono: r.dono || '', donoId: r.donoId || '', tipo: r.tipo || 'foto', papel: r.papel || '',
          mime: r.mime, dados, tamanho: Number(r.tamanho) || tamanhoDataURL(dados), criadoEm: Date.now(),
          enviado: 1, url: r.url || '', driveId: r.driveId || '', rotulo: r.rotulo || ''
        };
        let resultado = baixado;
        await Store.mesclar('arquivos', [baixado], (atual, novo) => {
          if (atual && atual.dados) {
            resultado = { ...atual, url: atual.url || novo.url, driveId: atual.driveId || novo.driveId };
            return resultado;
          }
          resultado = { ...(atual || {}), ...novo, enviado: 1 };
          return resultado;
        });
        if (Store.pedirPersistencia) Store.pedirPersistencia();
        return resultado;
      } catch (e) { return null; }
    })();
    emVoo.set(id, p);
    try { return await p; } finally { emVoo.delete(id); }
  }
  /** {id: arquivo} dos arquivos do registro (para imprimir): lê do aparelho e, se faltar alguma foto/assinatura e houver internet, baixa do Drive e salva no aparelho. */
  async function arquivosPorId(rec, opts) {
    const m = {}, ids = [...idsArquivos(rec)], imgs = idsImagens(rec);
    const locais = await Promise.all(ids.map(id => Store.obter('arquivos', id)));
    const faltando = [];
    ids.forEach((id, i) => {
      const a = locais[i];
      if (a) m[id] = a;
      if (imgs.has(id) && (!a || (!a.dados && a.tipo !== 'documento'))) faltando.push(id);
    });
    if (faltando.length && !(opts && opts.soLocal)) {
      const baixados = await Promise.all(faltando.map(id => baixarDoDrive(id, opts && opts.limiteMs)));
      faltando.forEach((id, i) => { if (baixados[i]) m[id] = baixados[i]; });
    }
    return m;
  }
  const tamanhoDataURL = d => Math.round((String(d).length - String(d).indexOf(',') - 1) * 3 / 4);
  const novoArquivo = (dono, donoId, tipo, papel, mime, dados) => ({ id: Store.novoId(), dono, donoId, tipo, papel: papel || '', mime, dados,
    tamanho: tamanhoDataURL(dados), criadoEm: Date.now(), enviado: 0, url: '', driveId: '' });

  /** Reduz a foto no aparelho: lado maior até `lado` px (padrão 1600), JPEG com qualidade `q` (padrão 0,7). */
  async function reduzirFoto(file, lado, q) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Não foi possível ler a imagem ' + (file.name || ''))); i.src = url; });
      const f = Math.min(1, (lado || 1600) / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * f)); cv.height = Math.max(1, Math.round(img.naturalHeight * f));
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
      return cv.toDataURL('image/jpeg', q || 0.7);
    } finally { URL.revokeObjectURL(url); }
  }

  /** Miniaturas (grade .pce-fotos). attrs = atributos do botão de remover, ex.: 'data-pce="delfoto"' (recebe também data-id). */
  async function miniaturas(el, ids, attrs) {
    if (!el) return;
    const itens = await Promise.all(ids.map(id => Store.obter('arquivos', id)));
    if (!el.isConnected) return;
    const desenhar = lista => {
      el.innerHTML = ids.length ? ids.map((id, i) => { const a = lista[i];
        return `<div class="pce-foto" data-id="${escA(id)}">${a && a.dados ? `<img src="${escA(a.dados)}" alt="Foto ${i + 1}">` : '<span>Foto no Drive (conecte à internet)</span>'}
          <button type="button" class="pce-foto-del" ${attrs} data-id="${escA(id)}" aria-label="Remover foto ${i + 1}">${icone('fechar')}</button></div>`; }).join('')
        : '<div class="dica" style="grid-column:1/-1">Nenhuma foto.</div>';
    };
    desenhar(itens);
    const faltando = ids.map((id, i) => (!itens[i] || !itens[i].dados ? i : -1)).filter(i => i >= 0);
    if (faltando.length) {
      const baixados = await Promise.all(faltando.map(i => baixarDoDrive(ids[i])));
      if (!el.isConnected) return;
      let mudou = false;
      faltando.forEach((idx, k) => { if (baixados[k]) { itens[idx] = baixados[k]; mudou = true; } });
      if (mudou) desenhar(itens);
    }
  }

  /**
   * Assinatura com o dedo num canvas: desenha a assinatura inicial (dataURL, se houver) e chama aoTerminar(dataURL PNG) a cada traço.
   * Um dedo por vez (segundo dedo/palma é ignorado); o toque é convertido para a escala do bitmap se a tela mudar de tamanho.
   */
  function ligarCanvas(cv, inicial, aoTerminar) {
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 300, h = cv.clientHeight || 140;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = ctx.fillStyle = '#0b1f4a';
    if (inicial) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, w, h); img.src = inicial; }
    let ativo = false, ult = null, idAtivo = null;
    const pos = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * w / (r.width || w), y: (e.clientY - r.top) * h / (r.height || h) }; };
    cv.addEventListener('pointerdown', e => {
      e.preventDefault(); if (ativo) return;
      ativo = true; idAtivo = e.pointerId; try { cv.setPointerCapture(e.pointerId); } catch (x) { /* sem captura */ }
      ult = pos(e); ctx.beginPath(); ctx.arc(ult.x, ult.y, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
    });
    cv.addEventListener('pointermove', e => {
      if (!ativo || e.pointerId !== idAtivo) return; e.preventDefault();
      const p = pos(e); ctx.beginPath(); ctx.moveTo(ult.x, ult.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ult = p;
    });
    const fim = e => { if (!ativo || (e && e.pointerId !== idAtivo)) return; ativo = false; idAtivo = null; aoTerminar(cv.toDataURL('image/png')); };
    cv.addEventListener('pointerup', fim); cv.addEventListener('pointercancel', fim); cv.addEventListener('lostpointercapture', fim);
  }
  const limparCanvas = cv => { if (cv) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); };

  /** Assinaturas: F.ass (papel → id já salvo) + F.assNovas (papel → dataURL desenhada agora) viram o mapa final e os arquivos PNG a gravar. */
  function prepararAssinaturas(F) {
    const mapa = {}, novos = [];
    Object.keys(F.ass || {}).forEach(p => { if (F.ass[p]) mapa[p] = F.ass[p]; });
    Object.keys(F.assNovas || {}).forEach(p => { const a = novoArquivo(F.dono, F.id, 'assinatura', p, 'image/png', F.assNovas[p]); novos.push(a); mapa[p] = a.id; });
    return { mapa, novos };
  }

  return { idsArquivos, apagarSeNaoEnviado, baixarDoDrive, arquivosPorId, tamanhoDataURL, novoArquivo, reduzirFoto, miniaturas, ligarCanvas, limparCanvas, prepararAssinaturas };
})();
