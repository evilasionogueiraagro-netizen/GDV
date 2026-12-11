// Telas de acesso do app de campo: Entrar (matrícula e senha), Criar a senha pelo link da gerência, Trocar senha e Sair. As regras da sessão (token, usuário, registros
// retidos) ficam no sync.js (Sync.entrar, trocarSenha, sair). Só reaproveita as classes do app.css (card, aviso, botao, dica, label).
// Usa funções do app.js em tempo de execução: $, esc, toast, go, view, VIEW, turnoAtual, pegarLocal, ehIOS, instalado.
const Login = (() => {
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  let senhaProvisoria = '';   // guardada só em memória logo após entrar com senha provisória (evita redigitar)
  const campoUrl = () => (CONFIG.servidorUrl() || CONFIG.ehAmbienteTeste()) ? '' : '<label>Endereço do servidor<input id="eUrl" type="url" placeholder="https://script.google.com/macros/s/…/exec" required></label>';
  const avisoTeste = () => CONFIG.ehAmbienteTeste() && !CONFIG.servidorUrl()
    ? `<div class="card aviso" role="alert"><h3>${icone('alerta')} Servidor de teste não configurado</h3><p>Preencha <code>CONFIG.syncTeste.url</code> em <code>web/js/config.js</code> com o endereço <code>/exec</code> do ambiente de teste.</p></div>` : '';

  // campo de senha com o botão de mostrar/ocultar (o fiscal confere o que digitou; o teclado do celular troca letras e põe maiúscula)
  const campoSenha = (id, rotulo, auto) => `<label>${rotulo}<span class="senha-campo"><input id="${id}" type="password" autocomplete="${auto}" autocapitalize="off" autocorrect="off" spellcheck="false" required>
      <button type="button" class="ver-senha" data-ver-senha="${id}" aria-label="Mostrar senha" aria-pressed="false" title="Mostrar senha">${icone('olho')}</button></span></label>`;
  const formEntrar = revogado => `${avisoTeste()}${revogado ? `<div class="card aviso" role="alert"><h3>${icone('proibido')} Acesso revogado</h3>
      <p>O seu acesso a este aparelho foi encerrado. Entre de novo com a sua matrícula e a sua senha; se não conseguir, fale com a gerência. Os registros que não foram enviados continuam guardados aqui.</p></div>` : ''}
    <form class="card" id="fEntrar"><h3>${icone('chave')} Entrar</h3>
      <p>Entre com a sua matrícula e a sua senha. Só esta etapa exige internet; depois o aparelho fica lembrado até você sair.</p>
      ${campoUrl()}
      <label>Matrícula<input id="eMat" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
      ${campoSenha('eSenha', 'Senha', 'current-password')}
      <button class="botao">Entrar</button></form>`;

  const formTrocarSenha = (voluntaria = false) => {
    const u = Sync.usuario(), pedirAtual = voluntaria || !senhaProvisoria;
    const titulo = voluntaria ? 'Trocar minha senha' : (pedirAtual ? 'Trocar senha' : 'Crie a sua senha');
    const desc = voluntaria
      ? `${u ? `Matrícula <b>${esc(u.matricula)}</b>. ` : ''}Escolha uma nova senha com pelo menos 8 caracteres. As outras sessões da sua conta serão encerradas.`
      : `${u ? `Matrícula <b>${esc(u.matricula)}</b>. ` : ''}Troque a senha provisória por uma senha só sua para liberar o app. Mínimo de 8 caracteres. Esta etapa exige internet.`;
    const btnVoltar = voluntaria
      ? '<button type="button" class="botao sec" data-v="config">Voltar</button>'
      : '<button type="button" class="botao sec" data-cancelar-troca="1">Voltar ao login</button>';
    return `<form class="card${voluntaria ? '' : ' aviso'}" id="fTrocarSenha" data-voluntaria="${voluntaria ? '1' : ''}"><h3>${icone('chave')} ${titulo}</h3>
      <p>${desc}</p>
      ${pedirAtual ? campoSenha('tAtual', voluntaria ? 'Senha atual' : 'Senha provisória atual', 'current-password') : ''}
      ${campoSenha('tNova', 'Nova senha', 'new-password')}
      ${campoSenha('tRepete', 'Repita a nova senha', 'new-password')}
      <div class="senha-regras" id="tRegras"><span id="rTam">Mínimo de 8 caracteres</span><span id="rIgual">Confirmação igual à nova senha</span></div>
      <p class="senha-erro" id="tErro" role="alert" hidden></p>
      <button class="botao">${voluntaria ? 'Salvar nova senha' : 'Salvar senha e entrar'}</button>
      ${btnVoltar}</form>`;
  };

  function atualizarRegras() {
    const n = $('#tNova'), r = $('#tRepete'), eTam = $('#rTam'), eIgual = $('#rIgual'), err = $('#tErro');
    if (err) { err.hidden = true; err.textContent = ''; }
    if (!n || !r || !eTam || !eIgual) return;
    eTam.classList.toggle('ok', n.value.length >= 8);
    eIgual.classList.toggle('ok', r.value.length > 0 && n.value === r.value);
  }
  function erroTroca(msg) {
    const err = $('#tErro');
    if (err) { err.textContent = msg; err.hidden = !msg; }
    toast(msg, true);
  }

  /** HTML da tela de acesso para a situação atual (Sync.situacao): Entrar (sem acesso ou acesso recusado) ou Trocar senha. */
  function tela() {
    const sit = Sync.situacao();
    if (sit === 'senha') return formTrocarSenha(false);
    return formEntrar(sit === 'entrar' && !!lsGet('gdv.revogado'));
  }

  /* ---------- Criar a senha pelo link da gerência (…/#senha=<código>) ----------
     O código fica no endereço até a senha ser criada ou a pessoa desistir: recarregar a página não perde o link. */
  const linkDaPagina = () => (/^#senha=(\w+)/.exec(location.hash) || [])[1] || '';
  const tirarLink = () => { if (linkDaPagina()) history.replaceState(null, '', location.pathname + location.search); };
  const cartaoLink = (titulo, texto, acao, rotulo) => view(`<div class="card aviso" id="linkSenha"><h3>${icone('chave')} ${titulo}</h3>${texto}
      ${acao ? `<button type="button" class="botao" data-link-senha="${acao}">${rotulo}</button>` : ''}</div>`);
  async function telaLink() {
    const link = linkDaPagina();
    if (!link) return go('modulos');
    cartaoLink('Crie a sua senha', '<p>Conferindo o link…</p>');
    const aberta = () => VIEW === 'senhalink' && linkDaPagina() === link;      // a pessoa pode ter saído da tela enquanto o servidor respondia
    let d;
    try { d = await Sync.conferirLinkSenha(link); }
    catch (err) {
      if (!aberta()) return;
      if (err.rede) return cartaoLink('Crie a sua senha', `<p>${esc(err.message)}</p>`, 'tentar', 'Tentar de novo');
      return cartaoLink('Link sem validade', `<p>${esc(err.message)}</p><p>Se você já criou a senha por este link, é só entrar com a matrícula e ela.</p>`, 'fechar', 'Continuar');
    }
    if (!aberta()) return;
    const eu = Sync.situacao() === 'ok' ? Sync.usuario() : null;
    if (eu && eu.matricula !== d.matricula) {                                  // aparelho da base: não derruba quem está trabalhando nele
      return cartaoLink('Este link é de outra pessoa', `<p>O link é da matrícula <b>${esc(d.matricula)}</b>, e este aparelho está com o acesso de <b>${esc(eu.nome)}</b>.
        Abra o link em outro aparelho ou saia deste acesso antes (Status, botão Sair).</p>`, 'fechar', 'Continuar');
    }
    view(`<form class="card aviso" id="fSenhaLink"><h3>${icone('chave')} Crie a sua senha</h3>
      <p>Olá, ${esc(d.nome)}! A sua matrícula é <b id="lMat">${esc(d.matricula)}</b>. Escolha uma senha com pelo menos 8 caracteres.</p>
      <input type="text" autocomplete="username" value="${esc(d.matricula)}" readonly hidden>
      ${campoSenha('lNova', 'Senha nova', 'new-password')}
      <p class="senha-erro" id="tErro" role="alert" hidden></p>
      <button class="botao">Salvar e entrar</button></form>`);
    $('#lNova').focus();
  }

  /** Abre o formulário de troca voluntária de senha (a partir da tela Status, com o usuário já logado). */
  function abrirTroca() {
    if (!navigator.onLine) return toast('Sem internet. Trocar a senha precisa de conexão.', true);
    view(formTrocarSenha(true));
    const i = $('#tAtual'); if (i) i.focus();
  }

  /** Desiste da troca obrigatória e volta para Entrar. Com turno em andamento ou registro por enviar, passa pelas conferências do Sair. */
  async function cancelarTroca(botao) {
    if (await turnoAtual() || (await Sync.pendentesMeus()).total) return sair(botao);
    botao.disabled = true;
    try { await Sync.sair(); senhaProvisoria = ''; go('modulos'); }
    catch (err) { toast(err.message, true); botao.disabled = false; }
  }

  /** Sai do app: tenta enviar o que está pendente; se sobrar, explica e pede confirmação (os pendentes continuam sendo de quem os fez). */
  async function sair(botao) {
    if (!navigator.onLine) return toast('Sem internet. Para sair é preciso estar conectado: depois de sair, só se volta a entrar com internet.', true);
    if (await turnoAtual()) return toast('Há um turno em andamento neste aparelho. Encerre o turno antes de sair.', true);
    const rotulo = botao ? botao.textContent : '';
    if (botao) { botao.disabled = true; botao.textContent = 'Verificando…'; }
    try {
      await Promise.race([Sync.sincronizar(), new Promise(ok => setTimeout(ok, 20000))]);   // tenta enviar antes de sair (sem esperar para sempre)
      const { total } = await Sync.pendentesMeus();
      const aviso = total
        ? `Há ${total} registro(s) seu(s) que ainda não foram enviados à planilha.\n\nSe você sair agora, eles ficam guardados neste aparelho, em seu nome, e só serão enviados quando você entrar de novo aqui, com a sua matrícula e com internet. Se outra pessoa entrar neste aparelho, eles não saem no nome dela.\n\nSair mesmo assim?`
        : 'Sair deste aparelho? Para voltar, será preciso entrar de novo com a matrícula e a senha, com internet.';
      if (!confirm(aviso)) return;
      await Sync.sair(); senhaProvisoria = '';
      toast('Você saiu.');
      go('modulos');
    } catch (err) { toast(err.message, true); }
    finally { if (botao && botao.isConnected) { botao.disabled = false; botao.textContent = rotulo; } }
  }

  const trabalhando = (e, texto) => {
    const b = e.target.querySelector('button:not([type=button])'), rotulo = b.textContent;
    b.disabled = true; b.textContent = texto;
    return () => { b.disabled = false; b.textContent = rotulo; };
  };

  document.addEventListener('submit', async e => {
    const id = e.target.id;
    if (id === 'fEntrar') {
      e.preventDefault();
      const senhaDigitada = $('#eSenha').value;
      const fim = trabalhando(e, 'Entrando…');
      try {
        const j = await Sync.entrar($('#eMat').value, senhaDigitada, $('#eUrl') ? $('#eUrl').value : '');
        const trocar = Number(j.trocarSenha) === 1;
        senhaProvisoria = trocar ? senhaDigitada : '';
        toast(trocar ? 'Crie sua nova senha para continuar.' : `Você entrou como ${j.usuario.nome}.`);
        if (!trocar) Sync.sincronizar();
        go(VIEW === 'editar' ? 'home' : VIEW);
        if (trocar) { const n = $('#tNova'); if (n) n.focus(); }
        else pegarLocal();                                                 // pede a permissão de localização uma vez, logo na entrada
      } catch (err) { toast(err.message, true); fim(); const s = $('#eSenha'); if (s) { s.value = ''; s.focus(); } }
    } else if (id === 'fSenhaLink') {
      e.preventDefault();
      const nova = $('#lNova').value;
      if (nova.length < 8) return erroTroca('A senha precisa ter pelo menos 8 caracteres.');
      const fim = trabalhando(e, 'Salvando…');
      try {
        const j = await Sync.senhaPorLink(linkDaPagina(), nova);
        tirarLink(); Sync.sincronizar();
        if (ehIOS && !instalado()) {                                          // no iPhone o app instalado não enxerga o acesso aberto no Safari
          return cartaoLink('Senha criada', `<p>Agora abra o e-GDV pelo <b>ícone</b> na Tela de Início e entre com a matrícula <b>${esc(j.usuario.matricula)}</b> e a senha que você acabou de criar.</p>`,
            'fechar', 'Ainda não instalei o app');
        }
        toast(`Senha criada. Você entrou como ${j.usuario.nome}.`); go('modulos'); pegarLocal();
      } catch (err) { erroTroca(err.message); fim(); }
    } else if (id === 'fTrocarSenha') {
      e.preventDefault();
      const voluntaria = e.target.dataset.voluntaria === '1';
      const elAtual = $('#tAtual'), atual = elAtual ? elAtual.value : senhaProvisoria;
      const nova = $('#tNova').value, repete = $('#tRepete').value;
      if (nova.length < 8) return erroTroca('A nova senha precisa ter pelo menos 8 caracteres.');
      if (nova !== repete) return erroTroca('A repetição não confere com a nova senha.');
      if (nova === atual) return erroTroca('A nova senha não pode ser igual à atual.');
      const fim = trabalhando(e, 'Salvando…');
      try {
        await Sync.trocarSenha(atual, nova);
        senhaProvisoria = '';
        toast('Senha trocada.');
        if (voluntaria) go('config');
        else { Sync.sincronizar(); go(VIEW === 'editar' ? 'home' : VIEW); pegarLocal(); }
      } catch (err) {
        erroTroca(err.message); fim();
        if (/revogado|inv[aá]lido|entre com sua matr[ií]cula/i.test(err.message)) { senhaProvisoria = ''; Sync.marcarRevogado(true); go(VIEW); }   // o acesso caiu: volta para Entrar
      }
    }
  });
  document.addEventListener('input', e => {
    if (e.target && /^(tAtual|tNova|tRepete|lNova)$/.test(e.target.id)) atualizarRegras();
  });
  document.addEventListener('click', e => {
    const v = e.target.closest('[data-ver-senha]');
    if (v) {                                                               // mostrar/ocultar a senha digitada
      const i = document.getElementById(v.dataset.verSenha); if (!i) return;
      const ver = i.type === 'password'; i.type = ver ? 'text' : 'password';
      v.setAttribute('aria-pressed', String(ver)); v.setAttribute('aria-label', ver ? 'Ocultar senha' : 'Mostrar senha'); v.title = v.getAttribute('aria-label');
      v.innerHTML = icone(ver ? 'olho-fechado' : 'olho'); i.focus();
      return;
    }
    const l = e.target.closest('[data-link-senha]');
    if (l) { if (l.dataset.linkSenha === 'tentar') telaLink(); else { tirarLink(); go('modulos'); } return; }
    const ct = e.target.closest('[data-cancelar-troca]');
    if (ct) return cancelarTroca(ct);
    const ts = e.target.closest('[data-trocar-senha]');
    if (ts) return abrirTroca();
    const b = e.target.closest('[data-sair]');
    if (b) sair(b);
  });

  return { tela, sair, abrirTroca, telaLink, linkDaPagina };
})();
