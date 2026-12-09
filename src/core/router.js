/* v4: navegação simplificada (poucos destinos, abas por dentro) */
Object.assign(S, { et: 'Leitura', kid: 0 });

D.notif = [
  ['Atividade corrigida: Resenha crítica', 'há 1 dia'],
  ['Novo comunicado: Feira de Ciências',   'há 2 dias'],
  ['Plantão de Matemática aberto',         'hoje 14h'],
  ['Clara comentou sua publicação',        'hoje']
];
D.pf  = { a: 1, b: 1, c: 0 };
D.rep = [
  ['Comentário em publicação de @davi.r', 'Linguagem ofensiva'],
  ['Foto em #geral',                      'Conteúdo inadequado']
];

/* ============================================================================
   Construtor de abas
   ============================================================================ */
const TB = a => () => {
  if (!a.some(x => x[0] == S.tab)) S.tab = a[0][0];
  return tabs(a.map(x => x[0])) + a.find(x => x[0] == S.tab)[1]();
};

/* ============================================================================
   Definições de rota por papel
   - teacher/student: fonte de verdade é drawShell (hardcoded); as entradas
     aqui ficam só para referência em menus internos ("Mais", "Planejamento")
   - family/inst/admin: fonte de verdade é o shell genérico abaixo
   ============================================================================ */
R.student.m = [
  ['home','🏠','Início'], ['learn','📚','Aprender'], ['com','👥','Comunidade'],
  ['agenda','📅','Agenda'], ['perfil','👤','Perfil']
];
R.teacher.m = [
  ['home','🏠','Início'], ['turmas','🏫','Turmas'], ['plan','🗓️','Planejamento'],
  ['connect','💬','Comunicação'], ['agenda','📅','Agenda'], ['mais','⋯','Mais']
];
R.family.m = [
  ['home','🏠','Início'], ['est','👨‍👩‍👧','Estudantes'], ['acomp','📈','Acompanhamento'],
  ['agenda','📅','Agenda'], ['com','📢','Comunicados'], ['perfil','👤','Perfil']
];
R.inst.m = [
  ['home','🏠','Início'], ['pessoas','🎓','Pessoas'], ['estr','🏫','Estrutura escolar'],
  ['com','📢','Comunicação'], ['rel','📊','Relatórios'], ['adm','⚙️','Administração']
];
R.admin.m = [
  ['home','🌐','Dashboard'], ['insts','🏢','Instituições'], ['ops','🛟','Operações'],
  ['fin','💳','Financeiro'], ['cfg','⚙️','Configurações']
];

/* ============================================================================
   SHELL DO PROFESSOR — inlinado do drawT apagado
   ============================================================================ */
function drawTeacherShell() {
  const v = S.v;
  const T = {
    turmas:'Turmas', turma:'Turma '+S.p, criar:'Criar atividade', corr:'Correções',
    connect:'Connect', agenda:'Agenda', acomp:'Acompanhamento',
    notif:'Notificações', perfil:'Perfil'
  };
  const act = {
    home:'home', corr:'home', agenda:'home', notif:'home',
    turmas:'turmas', turma:'turmas', acomp:'turmas',
    criar:'plus', connect:'connect', perfil:'perfil'
  }[v];
  const back = {
    turma:'turmas', corr:'home', agenda:'home', notif:'home',
    acomp:'turmas', criar:'home'
  }[v];

  $('#root').innerHTML = drawShell({
    role:   'teacher',
    active: act,
    title:  v === 'home' ? 'NEWCLASS' : (T[v] || v),
    back
  });
  const view = VW.teacher[v];
  $('#vw').innerHTML = typeof view === 'function' ? view() : empty('Em breve');
  const ml = $('#ml'); if (ml) ml.scrollTop = 1e5;
}

/* ============================================================================
   SHELL DO ALUNO — inlinado do drawS apagado
   ============================================================================ */
function drawStudentShell() {
  const v = S.v;
  const T = { learn:'Aprender', connect:'Connect', perfil:'Perfil', notif:'Notificações' };
  const act = {
    home:'home', learn:'learn', connect:'connect', perfil:'perfil', notif:'home'
  }[v] || 'home';
  const back = { notif:'home' }[v];

  $('#root').innerHTML = drawShell({
    role:   'student',
    active: act,
    title:  v === 'home' ? 'NEWCLASS' : (T[v] || v),
    back
  });
  const view = VW.student[v];
  $('#vw').innerHTML = typeof view === 'function' ? view() : empty('Em breve');
  const ml = $('#ml'); if (ml) ml.scrollTop = 1e5;
}

/* ============================================================================
   SHELL GENÉRICO — family / inst / admin
   Monta .ig/.igh/.igm/.ign a partir de R[role].m.
   ============================================================================ */
function drawGenericShell() {
  const role = S.role;
  const v    = S.v;
  const m    = (R[role] && R[role].m) || [];
  const item = m.find(t => t[0] === v) || m[0] || [];
  const active = item[0];
  const title  = item[2] || 'NEWCLASS';

  const navBtns = m.map(([k, icn, lbl]) =>
    `<button class="${active === k ? 'on' : ''}" onclick="go('${k}')" aria-label="${lbl}" title="${lbl}">${icn}</button>`
  ).join('');

  $('#root').innerHTML = `<div class="ig">
    <header class="igh">
      <b class="igl">${title}</b>
      <span style="flex:1"></span>
      <button class="igi" aria-label="Notificações" onclick="go('notif')">${ic('bell')}${D.tn?.length ? '<i class="dot"></i>' : ''}</button>
    </header>
    <main class="igm" id="vw"></main>
    <nav class="ign">${navBtns}</nav>
  </div>`;

  const view = VW[role] && VW[role][v];
  $('#vw').innerHTML = typeof view === 'function' ? view() : empty('Em breve');
  const ml = $('#ml'); if (ml) ml.scrollTop = 1e5;
}

/* ============================================================================
   DISPATCHER — chamado pelo app.js / go() a cada mudança de S.v
   ============================================================================ */
function draw() {
  if (S.role === 'teacher') return drawTeacherShell();
  if (S.role === 'student') return drawStudentShell();
  return drawGenericShell();
}