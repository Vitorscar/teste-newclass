/* JOVEMODERNO */
const I0=VW.admin.insts;
VW.admin.insts=TB([['Lista',I0],['Nova instituição',VW.admin.novo]]);
VW.admin.ops=TB([['Suporte',VW.admin.sup],['Monitoramento',()=>`<div class="card"><h3>Monitoramento</h3>${tbl(['Serviço','Disponibilidade','Estado'],[['API','99,98%',chip('ok','Operacional')],['Banco de dados','99,95%',chip('ok','Operacional')],['Armazenamento','62% usado',chip('wn','Atenção')]])}</div>`]]);
VW.admin.fin=()=>{const tot=D.ins.filter(i=>i[2]=='Ativa'&&i[1]!='Trial').reduce((a,i)=>a+i[3]*10,0);return `<div class="card"><h3>Planos e assinaturas</h3>${tbl(['Instituição','Plano','Alunos','Receita/ano (hipótese)'],D.ins.map(i=>[i[0],chip('pr',i[1]),i[3],i[1]=='Trial'?'—':'R$ '+(i[3]*10).toLocaleString('pt-BR')]))}<p class="sub">Total estimado (ativas, pagas): <b>R$ ${tot.toLocaleString('pt-BR')}</b>. Referência de R$ 10/aluno/ano, a validar com custos reais.</p></div>`};
/* ============================================================================
   Criar conta (teacher / family / inst / admin) — via admin-provision
   ============================================================================ */

VW.admin.provision = () => `<div class="card">
  <h3>Criar conta</h3>
  <p class="sub">Apenas administradores podem criar contas. Alunos usam o fluxo de matrícula (Primeiro acesso).</p>

  <label class="l">Nome completo</label>
  <input class="fi" id="prov-name" maxlength="200" placeholder="Ex.: Carlos Lima">

  <label class="l">E-mail</label>
  <input class="fi" id="prov-email" type="email" maxlength="254" placeholder="professor@escola.com">

  <label class="l">Senha (mín. 10 caracteres)</label>
  <input class="fi" id="prov-password" type="password" autocomplete="new-password">

  <label class="l">Tipo de conta</label>
  <select class="fi" id="prov-role">
    <option value="">— Selecione —</option>
    <option value="teacher">Professor</option>
    <option value="family">Responsável</option>
    <option value="inst">Instituição</option>
    <option value="admin">Administrador</option>
  </select>

  <label class="l">Código da instituição <small class="sub">(obrigatório exceto para admin)</small></label>
  <input class="fi" id="prov-inst" maxlength="10" placeholder="Ex.: HD-001" style="text-transform:uppercase">

  <br><br>
  <span class="btn" onclick="adminProvisionSubmit()">Criar conta</span>
</div>
<div id="prov-result"></div>`;

async function adminProvisionSubmit() {
  const payload = {
    full_name:        ($('#prov-name')?.value || '').trim(),
    email:            ($('#prov-email')?.value || '').trim(),
    password:         ($('#prov-password')?.value || ''),
    role:             ($('#prov-role')?.value || '').trim(),
    institution_code: ($('#prov-inst')?.value || '').trim() || null,
  };

  if (!payload.full_name || !payload.email || !payload.password || !payload.role) {
    return toast('Preencha nome, e-mail, senha e tipo de conta.');
  }
  if (payload.role !== 'admin' && !payload.institution_code) {
    return toast('Informe o código da instituição.');
  }

  const btn = event?.target;
  if (btn) { btn.disabled = true; btn.textContent = 'Criando…'; }

  try {
    const result = await NEWCLASS_AUTH.provisionAccount(payload);
    const loginHint = result.login_method === 'cie'
      ? 'Escola + CIE + senha'
      : 'E-mail + senha';

    $('#prov-result').innerHTML = `<div class="card" style="margin-top:14px">
      <h3>✅ Conta criada</h3>
      <div class="row"><div class="gr">Nome</div><b>${escapeHtml(result.full_name)}</b></div>
      <div class="row"><div class="gr">E-mail</div><b>${escapeHtml(result.email)}</b></div>
      <div class="row"><div class="gr">Tipo</div><b>${result.role}</b></div>
      ${result.cie ? `<div class="row"><div class="gr">CIE</div><b style="font-family:monospace;font-size:15px">${result.cie}</b></div>` : ''}
      <div class="row"><div class="gr">Como entrar</div><b>${loginHint}</b></div>
    </div>`;
    toast('Conta criada ✅');
    draw();
  } catch (err) {
    console.error('[adminProvisionSubmit]', err);
    const msg = String(err?.message || '');
    const map = {
      invalid_email:          'E-mail inválido.',
      invalid_password:       'Senha deve ter ≥ 10 caracteres.',
      invalid_role:           'Tipo de conta inválido.',
      invalid_full_name:      'Nome inválido.',
      institution_required:   'Informe o código da instituição.',
      institution_not_found:  'Instituição não encontrada.',
      institution_inactive:   'Instituição com acesso suspenso.',
      email_already_in_use:   'E-mail já está em uso.',
      forbidden:              'Sem permissão. Faça login como admin.',
      unauthorized:           'Sessão inválida. Faça login novamente.',
    };
    toast(map[msg] || `Erro: ${msg || 'desconhecido'}`);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Criar conta'; }
  }
}
