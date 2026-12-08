function login(){
  const root = $('#root');
  const online = Boolean(window.NEWCLASS_AUTH?.isConfigured());
  const recovery = online && Boolean(window.NC_SUPABASE?.passwordRecovery);

  if (recovery) {
    root.innerHTML = `<div class="lgn"><div class="lgn-card">
      <div class="lgn-brand"><div class="lgn-logo">N</div><h1>NEWCLASS</h1></div>
      <h2>Defina uma nova senha</h2>
      <p class="lgn-sub">Use uma senha forte com pelo menos 10 caracteres.</p>
      <form id="resetf" novalidate onsubmit="completePasswordReset(event)">
        <div class="lgn-err" id="lge" role="alert"><span>⚠️</span><span id="lgm"></span></div>
        <div class="lgn-f"><label for="lgnewp">Nova senha</label>
          <div class="lgn-in"><input id="lgnewp" type="password" autocomplete="new-password" required></div></div>
        <div class="lgn-f"><label for="lgnewp2">Confirmar senha</label>
          <div class="lgn-in"><input id="lgnewp2" type="password" autocomplete="new-password" required></div></div>
        <button class="lgn-btn" type="submit">Salvar nova senha</button>
      </form></div></div>`;
    setTimeout(() => $('#lgnewp')?.focus(), 50);
    return;
  }

  root.innerHTML = `<div class="lgn"><div class="lgn-card">
    <div class="lgn-brand">
      <div class="lgn-logo">N</div>
      <h1>NEWCLASS</h1>
      <small>EDUCATION · CONNECT · EVOLVE</small>
    </div>
    <h2>Bem-vindo de volta.</h2>
    <p class="lgn-sub">Use seu CIE para acessar sua conta.</p>

    <form id="lgf" novalidate onsubmit="loginSubmit(event)">
      <div class="lgn-err" id="lge" role="alert"><span>⚠️</span><span id="lgm"></span></div>

      <div class="lgn-f">
        <label for="lgc">Código da Escola</label>
        <div class="lgn-in"><span>🏫</span>
          <input id="lgc" placeholder="Ex.: SO-123" maxlength="10"
                 autocomplete="organization" style="text-transform:uppercase">
        </div>
        <p class="lgn-h">Código exclusivo da sua escola.</p>
      </div>

      <div class="lgn-f">
        <label for="lgcie">CIE (Código de Identificação)</label>
        <div class="lgn-in"><span>🪪</span>
          <input id="lgcie" placeholder="000-000-AAA" maxlength="11"
                 autocomplete="username" oninput="this.value=formatLoginCIE(this.value)">
        </div>
        <p class="lgn-h">Seu identificador permanente no NEWCLASS.</p>
      </div>

      <div class="lgn-f">
        <label for="lgp">Senha
          <a href="#" onclick="event.preventDefault();forgotPassword()">Esqueceu?</a>
        </label>
        <div class="lgn-in"><span>🔒</span>
          <input id="lgp" type="password" placeholder="Sua senha"
                 autocomplete="current-password" required>
          <button type="button" class="lgn-eye" aria-label="Mostrar senha"
                  onclick="const x=$('#lgp');x.type=x.type=='password'?'text':'password'">◉</button>
        </div>
      </div>

      <button class="lgn-btn" type="submit">↪ Entrar na plataforma</button>
    </form>

    ${online ? '' : `
      <details class="lgn-demo"><summary>Acessos de demonstração</summary>
        <p style="text-align:center;margin:7px 0">Senha: <b>newclass</b></p>
        ${LG_DEMOS_INLINE.map((d,i)=>`<div class="demo-row" onclick="fillLoginDemo(${i})">
          <span>${d[0]}</span><b>${d[1]} · ${d[2]}</b></div>`).join('')}
      </details>`}

    <div style="margin-top:16px;text-align:center">
      <button class="btn gh sm" style="width:100%" onclick="primeiro()">Primeiro acesso (Ativar meu CIE)</button>
    </div>

    <p class="lgn-h" style="text-align:center;margin-top:12px">
      ${online ? 'Autenticação segura via Supabase.' : 'Demonstração local · configure o Supabase para habilitar contas reais.'}
    </p>
  </div>
  <p class="lgn-foot">NEWCLASS · Uma plataforma, toda a comunidade escolar.</p></div>`;

  setTimeout(() => $('#lgc')?.focus(), 50);
}