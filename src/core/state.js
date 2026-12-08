const $=s=>document.querySelector(s),toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('on');setTimeout(()=>t.classList.remove('on'),2400)};
const C=[['Matemática','MAT','#5b4bf0','Prof. Carlos Lima'],['Física','FIS','#243049','Profa. Marta Reis'],['Língua Portuguesa','POR','#0f9d8a','Profa. Helena Dias'],['História','HIS','#8a6a52','Prof. Rui Alves']];
const D={acts:[
{id:1,t:'Lista de funções do 2º grau',s:'Matemática',cl:['3º A','3º B'],dn:28,due:'28/11',pts:10,ty:'Exercícios',d:'Resolva as questões 1 a 8 e mostre o desenvolvimento.'},
{id:2,t:'Relatório de laboratório',s:'Física',cl:['3º B'],dn:30,due:'30/11',pts:10,ty:'Relatório',d:'Relatório do experimento de queda livre.'},
{id:3,t:'Resenha crítica',s:'Língua Portuguesa',cl:['3º B','3º C'],dn:24,due:'24/11',pts:10,ty:'Redação',d:'Resenha de 20 a 30 linhas sobre o livro lido.'},
{id:4,t:'Questionário: Era Vargas',s:'História',cl:['3º B'],dn:22,due:'22/11',pts:5,ty:'Questionário',d:'Responda as 10 questões de múltipla escolha.'}],
subs:[{id:1,a:3,n:'Ana Souza',c:'3º B',tx:'Na resenha, destaco a construção da narradora…',st:'corrigida',g:9,fb:'Ótima análise! Cuide da conclusão. ',h:['Entregue 23/11','Corrigida 24/11']},
{id:2,a:1,n:'Bruno Lima',c:'3º A',tx:'Q1: x=2 ou x=3. Q2: delta=16…',st:'entregue',h:['Entregue 25/11']},
{id:3,a:1,n:'Clara Mendes',c:'3º B',tx:'Resolvi por Bhaskara e por soma e produto.',st:'entregue',h:['Entregue 25/11']},
{id:4,a:2,n:'Davi Rocha',c:'3º B',tx:'Valor de g encontrado: 9,7 m/s².',st:'entregue',h:['Entregue 24/11']}],
msgs:[['Prof. Carlos','Pessoal, lembrem de enviar dúvidas da lista até quarta.',0],['Clara','Professor, posso usar Bhaskara na questão 4?',0]],
q:[],ins:[['CEMSO','Pro','Ativa',1240,'Prefeitura · Cons. Lafaiete','12/03/2026'],['Colégio Horizonte','Básico','Ativa',620,'Particular · BH','02/06/2026'],['Escola Vale Verde','Trial','Em implantação',210,'Estadual · Ouro Preto','10/11/2026'],['Instituto Aurora','Pro','Suspensa',480,'Particular · SP','20/01/2026']],
stu:[['Ana Souza','3º B','2024-0421'],['Bruno Lima','3º A','2024-0388'],['Clara Mendes','3º B','2024-0402'],['Davi Rocha','3º B','2024-0417'],['Eva Martins','3º C','2024-0455'],['Felipe Alves','3º C','2024-0460']],
tea:[['Carlos Lima','Matemática','3º A, 3º B, 3º C'],['Marta Reis','Física','3º B'],['Helena Dias','Língua Portuguesa','3º B, 3º C'],['Rui Alves','História','3º A, 3º B']],
hist:[['Resenha crítica · Ana Souza','9/10','24/11']]};
const S={login:1,role:'student',v:'home',p:null,tab:'Mural',cal:'Semana',room:'geral',open:false,f1:'Todas',f2:'Todas',lib:'',cat:'Todas',fav:{},sel:null,att:0,drafts:{}};
const R={student:{n:'Estudante',u:'Ana Souza',m:[['home','🏠','Início'],['salas','📚','Salas'],['atv','📝','Atividades'],['connect','💬','Connect'],['agenda','📅','Agenda'],['lib','🗂️','Biblioteca'],['com','👥','Community'],['prog','📈','Progresso'],['id','🪪','Minha ID'],['perfil','👤','Perfil']]},
teacher:{n:'Professor',u:'Carlos Lima',m:[['home','🏠','Painel'],['salas','📚','Turmas'],['criar','➕','Criar atividade'],['corr','✅','Correções'],['connect','💬','Connect'],['agenda','📅','Agenda'],['acomp','📈','Acompanhamento']]},
inst:{n:'Instituição',u:'Gestão CEMSO',m:[['home','🏠','Painel'],['pessoas','🎓','Pessoas'],['turmas','🏫','Turmas'],['entrada','🚪','Controle de entrada'],['resp','👪','Responsáveis'],['rel','📊','Relatórios'],['audit','🧾','Auditoria']]},
family:{n:'Responsável',u:'Mariana Souza',m:[['home','🏠','Visão geral'],['atv','📝','Atividades'],['prog','📈','Progresso'],['agenda','📅','Agenda'],['entrada','🚪','Entrada'],['com','📢','Comunicados']]},admin:{n:'JOVEMODERNO',u:'Equipe JOVEMODERNO',m:[['home','🌐','Visão global'],['insts','🏢','Instituições'],['novo','➕','Nova instituição'],['sup','🛟','Suporte'],['cfg','⚙️','Configurações']]}};
const chip=(c,t)=>`<span class="chip c-${c}">${t}</span>`,stat=(i,b,n,l)=>`<div class="card stat"><div class="ic" style="background:${b}">${i}</div><div><b>${n}</b><span>${l}</span></div></div>`;
const sub=(a,n='Ana Souza')=>D.subs.find(s=>s.a==a.id&&s.n==n);
const stt=a=>{const s=sub(a);return s?(s.st=='corrigida'?'Corrigida':'Entregue'):(a.dn<25?'Atrasada':'Pendente')};
const CC={Pendente:'wn',Entregue:'pr',Corrigida:'ok',Atrasada:'er'};
const mine=()=>D.acts.filter(a=>a.cl.includes('3º B')&&!a.sch);
const go=(v,p=null)=>{const a=(typeof AL!=='undefined'&&AL[S.role]||{})[v];if(a){v=a[0];S.tab=a[1]||''}else S.tab='Mural';S.v=v;S.p=p;draw()},tab=t=>{S.tab=t;draw()};
function modal(h){$('#root').insertAdjacentHTML('beforeend',`<div class="modalbg" id="mb" onclick="if(event.target.id=='mb')cm()"><div class="modal">${h}</div></div>`)}
const cm=()=>{const m=$('#mb');m&&m.remove()};
const tabs=(a,k='tab')=>`<div class="tabs">${a.map(t=>`<span class="${S[k]==t?'on':''}" onclick="S.${k}='${t}';draw()">${t}</span>`).join('')}</div>`;
const empty=(t)=>`<div class="empty">📭<br>${t}</div>`;

function enter(r){S.login=0;S.role=r;S.v='home';S.p=null;draw()}
function draw(){if(S.login)return login();const r=R[S.role];
$('#root').innerHTML=`<div class="app"><aside><div class="logo"><div class="lg">N</div><div><b>NEWCLASS</b><small>${S.role=='admin'?'Administração central':'CEMSO · piloto'}</small></div></div><nav class="nav">${r.m.map(m=>`<button class="${S.v==m[0]||(m[0]=='learn'&&['sala','atvd'].includes(S.v))||(m[0]=='turmas'&&S.v=='turma')?'on':''}" onclick="go('${m[0]}')"><span>${m[1]}</span>${m[2]}</button>`).join('')}</nav><div class="foot"><a href="#" onclick="doSignOut();return false">Sair</a></div></aside>
<main><div class="top"><div><h1 id="h"></h1><p class="sub">${r.u} · ${r.n}</p></div><div class="who">${window.NEWCLASS_AUTH?.isConfigured()?`<span class="sel">${r.n}</span>`:`<select class="sel" onchange="enter(this.value)">${Object.entries(R).map(([k,v])=>`<option value="${k}" ${k==S.role?'selected':''}>${v.n}</option>`).join('')}</select>`}<div class="av">${r.u[0]}</div></div></div><section id="vw"></section></main></div>`;
const V=VW[S.role][S.v]||(()=>empty('Em breve'));$('#vw').innerHTML=V();const m=r.m.find(x=>x[0]==S.v);$('#h').textContent=m?m[2]:(S.v=='sala'?C[S.p][0]:S.v=='atvd'?'Atividade':S.v=='turma'?'Turma '+S.p:'NEWCLASS');
clearInterval(window.qi);if(S.v!='com')tmr(0,1);else fm();if(S.v=='id'&&S.role=='student')qrStart();const ml=$('#ml');if(ml)ml.scrollTop=1e5}
/* Funções referenciadas pelo registry de telas antes de seus módulos carregarem. */
function __delegateLater(name,args){const target=window[name];if(typeof target!=='function')throw new Error('Módulo ainda não carregado: '+name);return target.apply(window,args)}
function connectS(){return __delegateLater('connectS',arguments)}
function idv(){return __delegateLater('idv',arguments)}
function perfil(){return __delegateLater('perfil',arguments)}
function entrada(){return __delegateLater('entrada',arguments)}
function resp(){return __delegateLater('resp',arguments)}
function audit(){return __delegateLater('audit',arguments)}
