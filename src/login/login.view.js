/* ============================================================================
   login.view.js — telas do fluxo de autenticação (otimizado para mobile)
   Contém APENAS a tela de login e a tela de recovery (link do Supabase).
   As telas de "Primeiro acesso" ficam em login.logic.js (funções primeiro,
   primeiroConfirm e primeiroActivate).

   Depende de:
     - login.logic.js  → loginSubmit, forgotPassword, primeiro,
                         completePasswordReset, formatLoginCIE
     - auth.js         → window.NEWCLASS_AUTH
     - supabase.js     → window.NC_SUPABASE
     - app.js          → $, draw(), toast()

   IMPORTANTE (mobile): o <meta name="viewport"> do app deve ser
     <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
   para que as áreas seguras (notch / barra inferior) funcionem.

   Ajustes mobile desta versão:
     - inputs com fonte de 16px (evita zoom automático no iOS)
     - teclado/atributos corretos (autocapitalize, autocorrect, enterkeyhint)
     - alvos de toque de 44px (olho, "Esqueceu?", botões)
     - botão "Primeiro acesso" com classe própria (.lgn-alt)
     - botão de mostrar/ocultar senha acessível (aria-pressed) e também na
       tela de redefinição
   ============================================================================ */

/**
 * Marca de login (capelo NEWCLASS) — SVG inline, autocontido.
 */
const NEWCLASS_LOGIN_LOGO = `
  <div class="lgn-logo" aria-label="NEWCLASS" role="img"
       style="background:transparent;border-radius:0;font-size:0;padding:0;overflow:visible">
    <svg viewBox="320 365 620 590" width="100%" height="100%"
         xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="lgnLogoGrad" x1="0" y1="0" x2="1" y2="1">
          <stop stop-color="#5b4bf0"/>
          <stop offset="1" stop-color="#0f9d8a"/>
        </linearGradient>
      </defs>
      <path fill="url(#lgnLogoGrad)" d="M600 383Q628 365 656 383L741 465V485H699V540H742V573H805V547H830L915 627Q933 655 915 680L656 935Q628 955 600 935L338 680Q320 655 338 627Z"/>
      <path fill="white" fill-rule="evenodd" d="M630 528L820 621L630 709L492 650L498 727Q498 741 480 741T462 727L470 640L432 616ZM540 628H713L630 590Z"/>
      <path fill="white" d="M528 688L630 735L775 673L833 710L636 843Q630 846 624 842L497 767Q492 752 506 751L628 808L796 712L778 701L628 778L528 732Z"/>
      <g fill="#1484ff">
        <rect x="750" y="498" width="46" height="45" rx="9"/>
        <rect x="789" y="427" width="60" height="60" rx="9"/>
        <rect x="865" y="377" width="60" height="59" rx="9"/>
        <rect x="862" y="487" width="61" height="60" rx="9"/>
      </g>
    </svg>
  </div>`;

/** Mostra/oculta a senha de um campo (usado pelo botão "olho"). */
function lgnTogglePw(inputId, btn){
  const input = document.getElementById(inputId);
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  if (btn) {
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
  }
}

/** Botão "olho" reutilizável. */
function lgnEye(inputId){
  return `<button type="button" class="lgn-eye" aria-label="Mostrar senha" aria-pressed="false"
                  onclick="lgnTogglePw('${inputId}',this)">◉</button>`;
}

function login(){
  const root = $('#root');
  const online = Boolean(window.NEWCLASS_AUTH?.isConfigured());
  const recovery = online && Boolean(window.NC_SUPABASE?.passwordRecovery);

  /* -------- Fluxo de redefinição de senha (link do Supabase) -------- */
  if (recovery) {
    root.innerHTML = `<div class="lgn"><div class="lgn-card">
      <div class="lgn-brand">
        ${NEWCLASS_LOGIN_LOGO}
        <h1>NEWCLASS</h1>
      </div>
      <h2>Defina uma nova senha</h2>
      <p class="lgn-sub">Use uma senha forte com pelo menos 10 caracteres.</p>
      <form id="resetf" novalidate onsubmit="completePasswordReset(event)">
        <div class="lgn-err" id="lge" role="alert"><span aria-hidden="true">⚠️</span><span id="lgm"></span></div>

        <div class="lgn-f"><label for="lgnewp">Nova senha</label>
          <div class="lgn-in">
            <input id="lgnewp" type="password" autocomplete="new-password"
                   autocapitalize="none" autocorrect="off" spellcheck="false"
                   enterkeyhint="next" required>
            ${lgnEye('lgnewp')}
          </div></div>

        <div class="lgn-f"><label for="lgnewp2">Confirmar senha</label>
          <div class="lgn-in">
            <input id="lgnewp2" type="password" autocomplete="new-password"
                   autocapitalize="none" autocorrect="off" spellcheck="false"
                   enterkeyhint="done" required>
            ${lgnEye('lgnewp2')}
          </div></div>

        <button class="lgn-btn" type="submit">Salvar nova senha</button>
      </form></div></div>`;
    setTimeout(() => $('#lgnewp')?.focus(), 50);
    return;
  }

  /* -------- Login normal -------- */
  root.innerHTML = `<div class="lgn"><div class="lgn-card">
    <div class="lgn-brand">
      ${NEWCLASS_LOGIN_LOGO}
      <h1>NEWCLASS</h1>
      <small>EDUCATION · CONNECT · EVOLVE</small>
    </div>
    <h2>Bem-vindo de volta.</h2>
    <p class="lgn-sub">Use seu CIE para acessar sua conta.</p>

    <form id="lgf" novalidate onsubmit="loginSubmit(event)">
      <div class="lgn-err" id="lge" role="alert"><span aria-hidden="true">⚠️</span><span id="lgm"></span></div>

      <div class="lgn-f">
        <label for="lgc">Código da Escola</label>
        <div class="lgn-in"><span class="lgn-ico" aria-hidden="true">🏫</span>
          <input id="lgc" class="lgn-upper" placeholder="Ex.: SO-123" maxlength="10"
                 autocomplete="organization" autocapitalize="characters"
                 autocorrect="off" spellcheck="false" enterkeyhint="next">
        </div>
        <p class="lgn-h">Código exclusivo da sua escola.</p>
      </div>

      <div class="lgn-f">
        <label for="lgcie">CIE (Código de Identificação)</label>
        <div class="lgn-in"><span class="lgn-ico" aria-hidden="true">🪪</span>
          <input id="lgcie" class="lgn-upper" placeholder="000-000-AAA" maxlength="11"
                 autocomplete="username" autocapitalize="characters"
                 autocorrect="off" spellcheck="false" enterkeyhint="next"
                 oninput="this.value=formatLoginCIE(this.value)">
        </div>
        <p class="lgn-h">Seu identificador permanente no NEWCLASS.</p>
      </div>

      <div class="lgn-f">
        <label for="lgp"><span>Senha</span>
          <a href="#" onclick="event.preventDefault();forgotPassword()">Esqueceu?</a>
        </label>
        <div class="lgn-in"><span class="lgn-ico" aria-hidden="true">🔒</span>
          <input id="lgp" type="password" placeholder="Sua senha"
                 autocomplete="current-password" autocapitalize="none"
                 autocorrect="off" spellcheck="false" enterkeyhint="go" required>
          ${lgnEye('lgp')}
        </div>
      </div>

      <button class="lgn-btn" type="submit">↪ Entrar na plataforma</button>
    </form>

    <div class="lgn-alt-wrap">
      <button type="button" class="lgn-alt" onclick="primeiro()">Primeiro acesso (Ativar meu CIE)</button>
    </div>

    ${online ? '' : `<p class="lgn-h lgn-warn">
      ⚠️ Supabase não configurado — contate o administrador.
    </p>`}
  </div>
  <p class="lgn-foot">NEWCLASS · Uma plataforma, toda a comunidade escolar.</p></div>`;

  /* No celular, focar automático abre o teclado e cobre o formulário;
     só foca sozinho em telas com mouse/ponteiro preciso. */
  if (window.matchMedia('(hover:hover) and (pointer:fine)').matches) {
    setTimeout(() => $('#lgc')?.focus(), 50);
  }
}
