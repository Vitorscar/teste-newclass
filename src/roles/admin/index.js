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
/* ============================================================================
   Criar pré-cadastros de alunos (bulk) — via admin-create-student
   ============================================================================ */

VW.admin.createStudents = () => {
  const isAdmin = S.profile?.role === 'admin';
  const instCode = S.profile?.institution_code || '';

  return `<div class="card">
    <h3>Criar pré-cadastros de alunos</h3>
    <p class="sub">
      Cada aluno recebe um <b>CIE</b> único gerado automaticamente.
      Depois, o aluno ativa a conta sozinho pelo <b>Primeiro acesso</b> com
      <b>escola + matrícula</b>.
    </p>

    ${isAdmin ? `
      <label class="l">Código da instituição</label>
      <input class="fi" id="cs-inst" maxlength="10" placeholder="Ex.: HD-001"
             style="text-transform:uppercase" value="">
    ` : `
      <div class="alert" style="margin:10px 0">
        Instituição: <b>${escapeHtml(instCode || '—')}</b> (fixa pelo seu perfil)
      </div>
    `}

    <label class="l">Alunos (um por linha)</label>
    <p class="sub" style="margin:4px 0 6px;font-size:11px">
      Formato: <code>Nome completo | MATRÍCULA | nível</code><br>
      Níveis: <code>fundamental_1</code>, <code>fundamental_2</code>, <code>medio</code>,
      <code>tecnico</code>, <code>superior</code>, <code>other</code><br>
      Exemplo: <code>Lucas Martins | LUCAS-001 | medio</code>
    </p>
    <textarea class="fi" id="cs-list" rows="8"
              placeholder="Lucas Martins | LUCAS-001 | medio
Ana Souza | ANA-001 | medio
Bruno Lima | BRUNO-002 | medio"></textarea>

    <br><br>
    <span class="btn" onclick="adminCreateStudentsSubmit(this)">Criar pré-cadastros</span>
  </div>

  <div id="cs-result"></div>`;
};

function parseStudentLines(rawText) {
  const lines = String(rawText || '').split('\n').map(l => l.trim()).filter(Boolean);
  const students = [];
  const errors = [];

  lines.forEach((line, i) => {
    const parts = line.split('|').map(x => x.trim());
    if (parts.length < 3) {
      errors.push({ line: i + 1, text: line, error: 'formato inválido (esperado: nome | matrícula | nível)' });
      return;
    }
    const [full_name, enrollment_code, education_level] = parts;
    if (!full_name) { errors.push({ line: i + 1, error: 'nome vazio' }); return; }
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(enrollment_code)) {
      errors.push({ line: i + 1, error: `matrícula inválida: "${enrollment_code}"` });
      return;
    }
    if (!['fundamental_1','fundamental_2','medio','tecnico','superior','other'].includes(education_level)) {
      errors.push({ line: i + 1, error: `nível inválido: "${education_level}"` });
      return;
    }
    students.push({ full_name, enrollment_code: enrollment_code.toUpperCase(), education_level });
  });

  return { students, errors };
}

async function adminCreateStudentsSubmit(btn) {
  const isAdmin = S.profile?.role === 'admin';
  const instCode = isAdmin
    ? ($('#cs-inst')?.value || '').trim()
    : null;

  if (isAdmin && !instCode) return toast('Informe o código da instituição.');

  const parsed = parseStudentLines($('#cs-list')?.value);
  if (parsed.errors.length) {
    return toast(`Corrija ${parsed.errors.length} linha(s) antes de enviar.`);
  }
  if (!parsed.students.length) return toast('Adicione pelo menos 1 aluno.');

  if (btn) { btn.disabled = true; btn.textContent = `Criando ${parsed.students.length}…`; }

  try {
    const result = await NEWCLASS_AUTH.createStudents({
      students: parsed.students,
      institution_code: instCode,
    });

    renderCreateStudentsResult(result, parsed.students);
    toast(`${result.totals.created} criado(s), ${result.totals.failed} erro(s)`);
  } catch (err) {
    console.error('[adminCreateStudentsSubmit]', err);
    const msg = String(err?.message || '');
    const map = {
      forbidden:               'Sem permissão. Faça login como admin ou instituição.',
      unauthorized:            'Sessão inválida. Faça login novamente.',
      institution_required:    'Informe o código da instituição.',
      institution_not_found:   'Instituição não encontrada.',
      institution_inactive:    'Instituição com acesso suspenso.',
      institution_missing:     'Sua conta de instituição não tem instituição vinculada.',
      no_students:             'Nenhum aluno enviado.',
      too_many_students:       'Máximo 200 alunos por vez.',
    };
    toast(map[msg] || `Erro: ${msg || 'desconhecido'}`);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Criar pré-cadastros'; }
  }
}

function renderCreateStudentsResult(result, submitted) {
  const rows = result.created.map(c => `
    <tr>
      <td>${escapeHtml(c.full_name)}</td>
      <td style="font-family:monospace">${escapeHtml(c.enrollment_code)}</td>
      <td style="font-family:monospace;font-weight:700">${escapeHtml(c.cie || '—')}</td>
      <td>${escapeHtml(c.education_level)}</td>
      <td>${chip('wn', 'pending')}</td>
    </tr>`).join('');

  const errRows = result.errors.map(e => `
    <div class="row">
      <div class="gr">
        <b>Linha ${e.index + 1}</b>
        <small>${escapeHtml(JSON.stringify(e.input || {}).slice(0, 80))}</small>
      </div>
      ${chip('er', e.error)}
    </div>`).join('');

  const copyText = result.created
    .map(c => `${c.full_name} | ${c.enrollment_code} | ${c.cie}`)
    .join('\n');

  $('#cs-result').innerHTML = `
    <div class="card" style="margin-top:14px">
      <h3>Resultado
        <span class="btn sm gh" onclick="navigator.clipboard.writeText(${JSON.stringify(copyText).replace(/"/g, '&quot;')});toast('Copiado ✅')">
          Copiar (nome | matrícula | CIE)
        </span>
      </h3>

      <div class="grid g4" style="margin-bottom:12px">
        ${stat('📥','#dff3ff', result.totals.requested, 'Enviados')}
        ${stat('✅','#d9f5e6', result.totals.created,   'Criados')}
        ${stat('⚠️','#fdecc8', result.totals.failed,    'Falhas')}
      </div>

      ${result.created.length ? `
        <div class="scroll">
          <table>
            <tr><th>Nome</th><th>Matrícula</th><th>CIE</th><th>Nível</th><th>Status</th></tr>
            ${rows}
          </table>
        </div>
        <p class="sub" style="font-size:11px;margin-top:8px">
          ⚠️ Guarde os CIEs. O aluno usa <b>escola + matrícula</b> no "Primeiro acesso";
          o CIE é <b>confirmado</b> na segunda tela (parcialmente mascarado).
        </p>
      ` : ''}

      ${errRows ? `<div style="margin-top:12px"><h3>Falhas</h3>${errRows}</div>` : ''}
    </div>`;
}
