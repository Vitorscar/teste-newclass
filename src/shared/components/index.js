/* compartilhados */

const notifs = () => `
  <div class="card">
    <h3>Notificações
      <span class="btn sm gh" onclick="D.notif=[];draw()">Marcar como lidas</span>
    </h3>
    ${D.notif.map(n => `
      <div class="row">
        <div>🔔</div>
        <div class="gr">${n[0]}<small>${n[1]}</small></div>
      </div>`).join('') || empty('Você está em dia. Nenhuma notificação.')}
  </div>`;

const pref = () => `
  <div class="card">
    <h3>Preferências</h3>
    ${[['a','Lembretes de prazo'],
       ['b','Alertas de mensagens'],
       ['c','Resumo semanal por e-mail']]
      .map(x => `
        <div class="row">
          <div class="gr">${x[1]}</div>
          <span class="btn sm ${D.pf[x[0]] ? '' : 'gh'}"
                onclick="D.pf.${x[0]}=!D.pf.${x[0]};draw()">
            ${D.pf[x[0]] ? 'Ativado' : 'Desativado'}
          </span>
        </div>`).join('')}
  </div>`;

function comunicados() {
  return `<div class="grid g11">
    ${S.role == 'teacher' || S.role == 'inst' ? `
      <div class="card">
        <h3>Novo comunicado</h3>
        <textarea class="fi" id="cn" rows="3" placeholder="Escreva o comunicado…"></textarea>
        <br><br>
        <span class="btn" onclick="pubC()">Publicar</span>
      </div>` : ''}
    <div class="card">
      <h3>Publicados</h3>
      ${D.com.map(c => `
        <div class="row">
          <div class="gr"><b>${c[0]}</b><small>${c[1]} · ${c[2]}</small></div>
        </div>`).join('')}
    </div>
  </div>`;
}

function pubC() {
  const v = $('#cn').value.trim();
  if (!v) return toast('Escreva o comunicado');
  D.com.unshift([S.role == 'inst' ? 'Coordenação' : 'Prof. Carlos', v, '25/11']);
  lg('Comunicado publicado');
  toast('Comunicado publicado; responsáveis serão notificados ✅');
  draw();
}

/* ============================================================================
   SHELL GLOBAL — desktop = estrutura do Estudante · mobile = estrutura do Teacher
   Único ponto de montagem do layout. Menus vêm de R[role].m (por perfil).
   ============================================================================ */
const BP = 860;
const MQ = window.matchMedia(`(max-width:${BP}px)`);
const isMobile = () => MQ.matches;
const goTab = (v, t) => { S.v = v; S.p = null; S.tab = t; draw(); };

/* Configuração mobile por perfil: 4 itens na barra (2 | centro | 2) */
const NAVCFG = {
  student: {
    bar: [['home','home'],['learn','book-open'],['com','users'],['perfil','user']],
    center: 'plusMenuS()', agenda: true,
    bell: "goTab('perfil','Notificações')", dot: () => D.notif?.length,
    back: { sala:'salas', atvd:'atv', agenda:'home' },
    act:  { sala:'learn', atvd:'learn', agenda:'home' }
  },
  teacher: {
    bar: [['home','home'],['turmas','users'],['connect','message-circle'],['perfil','user']],
    center: 'plusMenu()', agenda: true,
    bell: "go('notif')", dot: () => D.tn?.length,
    back: { turma:'turmas', corr:'home', agenda:'home', notif:'home', acomp:'turmas', criar:'home' },
    act:  { turma:'turmas', corr:'home', agenda:'home', notif:'home', acomp:'turmas', criar:'plus' }
  },
  family: {
    bar: [['home','home'],['est','users'],['acomp','trending-up'],['perfil','user']],
    center: null, agenda: true,
    bell: "goTab('perfil','Notificações')", dot: () => D.notif?.length,
    back: { agenda:'home' }, act: { agenda:'home' }
  },
  inst: {
    bar: [['home','home'],['pessoas','graduation-cap'],['estr','building'],['com','megaphone']],
    center: null, agenda: false, bell: null, back: {}, act: {}
  },
  admin: {
    bar: [['home','globe'],['insts','building'],['ops','life-buoy'],['fin','credit-card']],
    center: null, agenda: false, bell: null, back: {}, act: {}
  }
};

/* Menu completo (itens que não cabem na barra + sair) */
function moreMenu() {
  const r = R[S.role];
  const demo = !window.NEWCLASS_AUTH?.isConfigured();
  sheet(`<h3 style="margin-top:0">Menu</h3>
    ${r.m.map(m => `<div class="row click" onclick="cm();go('${m[0]}')">
        <div class="igc">${m[1]}</div><div class="gr"><b>${m[2]}</b></div></div>`).join('')}
    ${demo ? `<label class="l">Trocar de ambiente (demonstração)</label>
      <select class="fi" onchange="cm();enter(this.value)">${Object.entries(R).map(([k,v]) =>
        `<option value="${k}" ${k==S.role?'selected':''}>${v.n}</option>`).join('')}</select>` : ''}
    <div class="row click" onclick="cm();doSignOut()">
      <div class="igc">${ic('lock')}</div><div class="gr"><b>Sair</b></div></div>`);
}

/* ---------- DESKTOP: shell do Estudante ---------- */
function desktopShell(r, title) {
  const on = k => S.v == k
    || (k == 'learn'  && ['sala','atvd'].includes(S.v))
    || (k == 'turmas' && S.v == 'turma');
  const online = window.NEWCLASS_AUTH?.isConfigured();
  return `<div class="app">
    <aside>
      <div class="logo"><div class="lg">N</div><div><b>NEWCLASS</b><small>${S.role=='admin'?'Administração central':'CEMSO · piloto'}</small></div></div>
      <nav class="nav">${r.m.map(m => `<button class="${on(m[0])?'on':''}" onclick="go('${m[0]}')"><span>${m[1]}</span>${m[2]}</button>`).join('')}</nav>
      <div class="foot"><a href="#" onclick="doSignOut();return false">Sair</a></div>
    </aside>
    <main>
      <div class="top">
        <div><h1 id="h">${title}</h1><p class="sub">${r.u} · ${r.n}</p></div>
        <div class="who">${online ? `<span class="sel">${r.n}</span>`
          : `<select class="sel" onchange="enter(this.value)">${Object.entries(R).map(([k,v]) =>
              `<option value="${k}" ${k==S.role?'selected':''}>${v.n}</option>`).join('')}</select>`}
          <div class="av">${r.u[0]}</div></div>
      </div>
      <section id="vw"></section>
    </main></div>`;
}

/* ---------- MOBILE: shell do Teacher ---------- */
function mobileShell(r, title) {
  const c = NAVCFG[S.role], v = S.v, back = c.back[v];
  const act = c.bar.some(b => b[0] == v) ? v : (c.act[v] || '');
  const lab = k => (r.m.find(x => x[0] == k) || [])[2] || k;
  const nb = b => `<button class="${act==b[0]?'on':''}" aria-label="${lab(b[0])}" onclick="go('${b[0]}')">${ic(b[1],26)}</button>`;
  const center = c.center
    ? `<button class="igp ${act=='plus'?'on':''}" aria-label="Criar" onclick="${c.center}">${ic('plus',26)}</button>`
    : `<button class="igp" aria-label="Mais" onclick="moreMenu()">${ic('more-horizontal',26)}</button>`;
  return `<div class="ig">
    <header class="igh">
      ${back ? `<button class="igi" aria-label="Voltar" onclick="go('${back}')">${ic('chevron-left')}</button><b>${title}</b>`
             : `<b class="igl">${v=='home' ? 'NEWCLASS' : title}</b>`}
      <span style="flex:1"></span>
      ${c.agenda ? `<button class="igi" aria-label="Agenda" onclick="go('agenda')">${ic('calendar')}</button>` : ''}
      ${c.bell ? `<button class="igi" aria-label="Notificações" onclick="${c.bell}">${ic('bell')}${c.dot&&c.dot()?'<i class="dot"></i>':''}</button>` : ''}
      ${c.center ? `<button class="igi" aria-label="Mais seções" onclick="moreMenu()">${ic('more-horizontal')}</button>` : ''}
    </header>
    <main class="igm" id="vw"></main>
    <nav class="ign">${nb(c.bar[0])}${nb(c.bar[1])}${center}${nb(c.bar[2])}${nb(c.bar[3])}</nav>
  </div>`;
}

/* ---------- Ponto único de renderização ---------- */
function drawApp() {
  const r = R[S.role];
  const m = r.m.find(x => x[0] == S.v);
  const title = m ? m[2]
    : S.v == 'sala'  ? C[S.p][0]
    : S.v == 'atvd'  ? 'Atividade'
    : S.v == 'turma' ? 'Turma ' + S.p : 'NEWCLASS';

  $('#root').innerHTML = isMobile() ? mobileShell(r, title) : desktopShell(r, title);

  const V = (VW[S.role] || {})[S.v] || (() => empty('Em breve'));
  $('#vw').innerHTML = V();

  clearInterval(window.qi);
  if (S.v != 'com') tmr(0, 1); else fm();
  if (S.v == 'id' && S.role == 'student') qrStart();
  const ml = $('#ml'); if (ml) ml.scrollTop = 1e5;
}

/* Redesenha só ao cruzar o breakpoint (rotação, redimensionamento) */
const _onBP = () => { if (!S.login && typeof draw === 'function') draw(); };
MQ.addEventListener ? MQ.addEventListener('change', _onBP) : MQ.addListener(_onBP);