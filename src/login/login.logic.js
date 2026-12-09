/* login.logic.js
 * Responsável por toda a lógica de UI do login:
 * - formatação do CIE
 * - mensagens de erro do formulário
 * - login (Supabase online via Edge Function `login` OU demo offline)
 * - primeiro acesso (lookup mascarado → confirmação → ativação)
 * - recuperação de senha (via Escola + CIE, resolvida no servidor)
 * - troca de senha no fluxo de recovery
 * - logout
 *
 * Depende de (carregados antes deste arquivo no HTML):
 *   - auth.js          → window.NEWCLASS_AUTH (inclui signInWithEdge, requestPasswordResetByCie)
 *   - config.js        → window.NC_SUPABASE, LG_DEMOS_INLINE, S, R...
 *   - app.js (ou depois) → draw(), toast()
 */

/* ---------- Helpers de UI ---------- */

function formatLoginCIE(v) {
  const x = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9);
  if (x.length > 6) return x.slice(0, 3) + '-' + x.slice(3, 6) + '-' + x.slice(6);
  if (x.length > 3) return x.slice(0, 3) + '-' + x.slice(3);
  return x;
}

function loginError(msg) {
  const e = $('#lge');
  const m = $('#lgm');
  if (e && m) {
    m.textContent = msg;
    e.classList.add('on');
  }
}

function fillLoginDemo(i) {
  const d = LG_DEMOS_INLINE[i];
  if (!d) return;
  $('#lgc').value = d[1];
  $('#lgcie').value = d[2];
  $('#lgp').value = 'newclass00';
  $('#lgerr')?.classList.remove('on');
  $('#lge').classList.remove('on');
}

/* [PATCH] cieToEmail removida do front.
 * A regra agora vive em resolve_login_email (banco) e nas Edge Functions.
 * Manter aqui criaria divergência: o servidor decide o email a partir do CIE
 * após validar a matrícula ativa. */

/* ---------- Login (online via Edge Function) ---------- */

async function loginSubmit(e) {
  e.preventDefault();

  const pw = $('#lgp').value;
  const school = $('#lgc').value.trim().toUpperCase();
  const cie = formatLoginCIE($('#lgcie').value);

  if (!school || !cie || !pw)
    return loginError('Preencha código da escola, CIE e senha.');

  /* ---- Modo online (Supabase via Edge Function) ---- */
  if (window.NEWCLASS_AUTH?.isConfigured()) {
    const btn = $('#lgf button[type="submit"]');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Conectando…';
    }

    try {
      await NEWCLASS_AUTH.signInWithEdge({ school_code: school, cie, password: pw });
      draw();
    } catch (err) {
      console.error('Falha de autenticação:', err);
      const msg = String(err?.message || '');
      loginError(
        msg === 'PROFILE_NOT_PROVISIONED'
          ? 'Conta criada, mas ainda não foi vinculada a um perfil NEWCLASS. Fale com a administração da escola.'
          : 'Escola, CIE ou senha inválidos.'
      );
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '↪ Entrar na plataforma';
      }
    }
    return;
  }

  /* ---- Modo demo (offline) ---- */
  const d = LG_DEMOS_INLINE.find(x => x[1] == school && x[2] == cie);
  if (!d || pw !== 'newclass00')
    return loginError('Dados inválidos. Use um dos acessos de demonstração ou configure a autenticação.');

  S.login = 0;
  S.role = d[3];
  S.profile = null;
  S.v = 'home';
  S.p = null;
  draw();
}

/* ---------- Recuperação de senha (Escola + CIE) ---------- */

async function forgotPassword() {
  if (!window.NEWCLASS_AUTH?.isConfigured())
    return toast('Procure a secretaria para redefinir a senha.');

  const school = $('#lgc').value.trim().toUpperCase();
  const cie = formatLoginCIE($('#lgcie').value);

  if (!school || !cie)
    return loginError('Preencha código da escola e CIE para receber o link de redefinição.');

  try {
    await NEWCLASS_AUTH.requestPasswordResetByCie({ school_code: school, cie });
    // Resposta é sempre genérica para não revelar existência da conta.
    toast('Se os dados estiverem corretos, você receberá instruções para redefinir a senha.');
  } catch (err) {
    console.error(err);
    loginError('Não foi possível solicitar a redefinição agora. Tente novamente.');
  }
}

/* ---------- Primeiro acesso (lookup → confirmação → ativação) ---------- */

/* Passo 1: o aluno informa escola + matrícula. O servidor responde com CIE
 * MASCARADO + nome + escola. O CIE completo nunca chega ao front neste passo. */
async function primeiro() {
  const root = $('#root');
  root.innerHTML = `<div class="lgn"><div class="lgn-card">
    <div class="lgn-brand"><div class="lgn-logo">N</div><h1>NEWCLASS</h1><small>PRIMEIRO ACESSO</small></div>
    <h2>Ative sua conta.</h2>
    <p class="lgn-sub">Informe a escola e a matrícula para localizar seu CIE.</p>

    <form id="firstf" novalidate onsubmit="primeiroLookup(event)">
      <div class="lgn-err" id="fge" role="alert"><span>⚠️</span><span id="fgm"></span></div>

      <div class="lgn-f">
        <label for="fgschool">Código da Escola</label>
        <div class="lgn-in"><span>🏫</span>
          <input id="fgschool" placeholder="Ex.: SO-123" maxlength="10"
                 style="text-transform:uppercase" autocomplete="organization" required>
        </div>
      </div>

      <div class="lgn-f">
        <label for="fgmat">Matrícula</label>
        <div class="lgn-in"><span>🔢</span>
          <input id="fgmat" placeholder="Sua matrícula" maxlength="32"
                 autocomplete="off" required>
        </div>
        <p class="lgn-h">A matrícula está no cartão ou no e-mail da escola.</p>
      </div>

      <button class="lgn-btn" type="submit">🔎 Localizar meu CIE</button>
      <p class="lgn-h" style="text-align:center;margin-top:12px">
        <a href="#" onclick="event.preventDefault();draw()">← Voltar ao login</a>
      </p>
    </form>
  </div></div>`;
  setTimeout(() => $('#fgschool')?.focus(), 50);
}

function primeiroError(msg) {
  const e = $('#fge');
  const m = $('#fgm');
  if (e && m) {
    m.textContent = msg;
    e.classList.add('on');
  }
}

async function primeiroLookup(e) {
  e.preventDefault();

  if (!window.NEWCLASS_AUTH?.isConfigured())
    return primeiroError('Primeiro acesso disponível apenas com a plataforma conectada.');

  const school = $('#fgschool').value.trim().toUpperCase();
  const mat = $('#fgmat').value.trim().toUpperCase();
  if (!school || !mat) return primeiroError('Preencha escola e matrícula.');

  const btn = $('#firstf button[type="submit"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Consultando…'; }

  try {
    const ctx = await NEWCLASS_AUTH.activationLookup({ school_code: school, enrollment_code: mat });
    if (!ctx?.masked_cie) throw new Error('not_found');
    primeiroConfirm({ school, mat, ...ctx });
  } catch (err) {
    console.error(err);
    primeiroError('Não encontramos essa matrícula nessa escola. Confira os dados ou procure a secretaria.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🔎 Localizar meu CIE'; }
  }
}

/* Passo 2: mostra o CIE mascarado, pede o CIE completo + nome + senha.
 * O CIE completo é comparado no servidor com o da matrícula. */
function primeiroConfirm(ctx) {
  $('#root').innerHTML = `<div class="lgn"><div class="lgn-card">
    <div class="lgn-brand"><div class="lgn-logo">N</div><h1>NEWCLASS</h1><small>PRIMEIRO ACESSO</small></div>
    <h2>Confirme seu CIE.</h2>
    <p class="lgn-sub">
      Encontramos sua matrícula em <b>${ctx.institution_name}</b>.<br>
      Seu CIE é <b>${ctx.masked_cie}</b>. Digite-o completo (está no seu cartão) para confirmar.
    </p>

    <form id="firstf2" novalidate onsubmit="primeiroActivate(event)">
      <div class="lgn-err" id="fge" role="alert"><span>⚠️</span><span id="fgm"></span></div>

      <div class="lgn-f">
        <label for="fgcie">CIE completo</label>
        <div class="lgn-in"><span>🪪</span>
          <input id="fgcie" placeholder="000-000-AAA" maxlength="11"
                 oninput="this.value=formatLoginCIE(this.value)" required>
        </div>
      </div>

      <div class="lgn-f">
        <label for="fgname">Seu nome completo</label>
        <div class="lgn-in"><span>👤</span>
          <input id="fgname" value="${(ctx.full_name || '').replace(/"/g, '&quot;')}"
                 maxlength="200" required>
        </div>
      </div>

      <div class="lgn-f">
        <label for="fgpw">Criar senha (mín. 10 caracteres)</label>
        <div class="lgn-in"><span>🔒</span>
          <input id="fgpw" type="password" autocomplete="new-password" required>
        </div>
      </div>

      <div class="lgn-f">
        <label for="fgpw2">Confirmar senha</label>
        <div class="lgn-in"><span>🔒</span>
          <input id="fgpw2" type="password" autocomplete="new-password" required>
        </div>
      </div>

      <button class="lgn-btn" type="submit">✅ Ativar minha conta</button>
      <p class="lgn-h" style="text-align:center;margin-top:12px">
        <a href="#" onclick="event.preventDefault();primeiro()">← Voltar</a>
      </p>
    </form>
  </div></div>`;
  window._firstCtx = ctx;
  setTimeout(() => $('#fgcie')?.focus(), 50);
}

async function primeiroActivate(e) {
  e.preventDefault();
  const ctx = window._firstCtx;
  if (!ctx) return primeiro();

  const cie = formatLoginCIE($('#fgcie').value);
  const name = $('#fgname').value.trim();
  const pw = $('#fgpw').value;
  const pw2 = $('#fgpw2').value;

  if (!cie) return primeiroError('Digite seu CIE completo.');
  if (pw.length < 10) return primeiroError('A senha deve ter pelo menos 10 caracteres.');
  if (pw !== pw2) return primeiroError('As senhas não conferem.');
  if (name.length < 2) return primeiroError('Informe seu nome completo.');

  const btn = $('#firstf2 button[type="submit"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Ativando…'; }

  try {
    await NEWCLASS_AUTH.activationComplete({
      school_code: ctx.school,
      enrollment_code: ctx.mat,
      cie,
      password: pw,
      full_name: name,
    });
    toast('Conta ativada! Faça login com sua senha.');
    draw();
  } catch (err) {
    console.error(err);
    const msg = String(err?.message || '');
    const map = {
      invalid_activation: 'CIE, matrícula ou escola não conferem.',
      already_activated: 'Essa matrícula já foi ativada. Use a tela de login.',
      institution_inactive: 'A escola está com acesso suspenso. Fale com a secretaria.',
      rate_limited: 'Muitas tentativas. Aguarde alguns minutos.',
      identity_unavailable: 'Essa matrícula já foi ativada. Use a tela de login.',
    };
    primeiroError(map[msg] || 'Não foi possível ativar agora. Tente novamente.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✅ Ativar minha conta'; }
  }
}

/* ---------- Tela de definição de nova senha (link do Supabase) ---------- */

async function completePasswordReset(e) {
  e.preventDefault();

  const p = $('#lgnewp').value;
  const confirm = $('#lgnewp2').value;

  if (p.length < 10)
    return loginError('A nova senha deve ter pelo menos 10 caracteres.');
  if (p !== confirm)
    return loginError('As senhas não conferem.');

  const btn = $('#resetf button[type=submit]');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Salvando…';
  }

  try {
    await NEWCLASS_AUTH.updatePassword(p);
    await NEWCLASS_AUTH.signOut();
    if (typeof S !== 'undefined') S.passwordRecovery = false;
    toast('Senha atualizada. Entre com sua nova senha.');
  } catch (err) {
    console.error(err);
    loginError('Não foi possível atualizar a senha. Solicite um novo link.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Salvar nova senha';
    }
  }
}

/* ---------- Logout ---------- */

async function doSignOut() {
  if (window.NEWCLASS_AUTH?.isConfigured()) {
    try {
      await NEWCLASS_AUTH.signOut();
    } catch (err) {
      console.error(err);
      toast('Não foi possível encerrar a sessão.');
    }
  } else {
    S.login = 1;
    S.profile = null;
    draw();
  }
}
