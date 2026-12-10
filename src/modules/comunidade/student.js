
/* ============================================================
   COMUNIDADE = CONNECT + COMMUNITY
   Integração das telas de Comunidade e Perfil
   ============================================================ */

/* Preserva a tela antiga de comunidade */
const comOld = VW.student.com;

/* ============================================================
   MINHA TURMA
   ============================================================ */

function turma() {
  const posts = D.posts.filter(post => post.sc === 'Minha turma');

  const feedTurma = posts.length
    ? posts.map(postH).join('')
    : empty('Sem publicações da turma.');

  const discussions = [
    'Dúvida sobre a prova de Física',
    'Material extra de Matemática',
    'Organização da Feira de Ciências'
  ];

  const discussionList = discussions.map((title, index) => `
    <div class="row">
      <div class="gr">
        <b>${title}</b>
        <small>${index + 2} respostas</small>
      </div>
    </div>
  `).join('');

  return `
    <div class="grid g2">
      <div>
        ${feedTurma}
      </div>

      <div class="card">
        <h3>Discussões do 3º B</h3>
        ${discussionList}
      </div>
    </div>
  `;
}

/* ============================================================
   NAVEGAÇÃO DA COMUNIDADE
   ============================================================ */

VW.student.com = TB([
  ['Feed', feed],
  ['Minha turma', turma],
  [
    'Grupos',
    () => `
      ${grupos()}
      <div style="margin-top:14px">
        ${comOld()}
      </div>
    `
  ],
  ['Dúvidas', connect],
  ['Mensagens', msgs]
]);

/* ============================================================
   NAVEGAÇÃO DO PERFIL
   ============================================================ */

VW.student.perfil = TB([
  ['Perfil', perfil],
  ['Notificações', notifs],
  ['Preferências', pref]
]);

/* ============================================================
   CABEÇALHO DA COMUNIDADE
   ============================================================ */

const comHead = () => {
  const hasNotifications = Array.isArray(D.notif) && D.notif.length > 0;

  const roleLabel = currentRole() === 'student'
    ? 'Estudante'
    : currentRole();

  return `
    <div class="com-header"
         style="
           display:flex;
           align-items:center;
           gap:2px;
           margin-bottom:10px;
         ">

      <div style="flex:1;min-width:0">
        <h2 style="margin:0">Comunidade</h2>

        <div class="sub" style="margin:0">
          ${currentName()} · ${roleLabel}
        </div>
      </div>

      <span
        class="igi"
        role="button"
        tabindex="0"
        aria-label="Pesquisar"
        onclick="searchM()">
        ${ic('search')}
      </span>

      <span
        class="igi"
        role="button"
        tabindex="0"
        aria-label="Notificações"
        onclick="notM()">
        ${ic('bell')}
        ${hasNotifications ? '<i class="dot"></i>' : ''}
      </span>

      <span
        class="igi"
        role="button"
        tabindex="0"
        aria-label="Mensagens"
        onclick="S.tab='Mensagens';draw()">
        ${ic('message-circle')}
      </span>

      <span
        class="btn sm"
        role="button"
        tabindex="0"
        onclick="createSheet()">
        ${ic('plus', 16)}
        Criar
      </span>

    </div>
  `;
};
