/* v3: social, ID, entrada, família */
Object.assign(D,{me:{nick:'ana.souza',bio:'Estudante | Matemática, ciência e música 🎵',pv:{marca:1,busca:1,dm:1}},
posts:[{id:1,u:'prof.carlos',n:'Prof. Carlos Lima',r:'Professor',sc:'Escola',tg:'Material',tx:'Material de revisão para o simulado de sábado já está na Biblioteca. Bons estudos!',e:'📘',g:'#5b4bf0,#0f9d8a',l:42,cm:[['clara.m','Valeu, professor!']]},{id:2,u:'clara.m',n:'Clara Mendes',r:'Estudante',sc:'Minha turma',tg:'Projeto',tx:'Nosso projeto de robótica ficou pronto para a Feira de Ciências! 🤖',e:'🤖',g:'#f59e0b,#ef4444',l:75,cm:[]},{id:3,u:'cemso',n:'CEMSO · Coordenação',r:'Instituição',sc:'Escola',tg:'Comunicado',tx:'Feira de Ciências: 12/12 às 9h, no pátio. Inscrições de projetos até sexta.',e:'🔬',g:'#0ea5e9,#6366f1',l:130,cm:[]},{id:4,u:'davi.r',n:'Davi Rocha',r:'Estudante',sc:'Grupos',tg:'Grupo',tx:'Revisão ENEM de Natureza na sexta, 14h. Quem vem?',e:'',g:'',l:18,cm:[]}],
groups:[['Olimpíada de Matemática',18,['geral','exercícios','encontros'],1],['Clube de Robótica',24,['geral','projetos'],0],['Revisão ENEM',41,['geral','natureza','humanas'],1],['Turma 3º B',28,['avisos','conversa'],1]],
dm:{'clara.m':[['clara.m','Oi! Conseguiu fazer a lista?',0]],'davi.r':[['davi.r','Bora estudar sexta?',0]]},
entries:[['Ana Souza','3º B','07:12','Portaria 1','Válido'],['Bruno Lima','3º A','07:09','Portaria 1','Válido']],
audit:[['25/11 07:58','Gestão CEMSO','Login administrativo'],['25/11 08:03','Gestão CEMSO','Consulta de estudante']],
gd:[['Mariana Souza','Ana Souza','Mãe','Validado'],['Roberto Mendes','Clara Mendes','Pai','Pendente'],['Lúcia Rocha','Davi Rocha','Mãe','Pendente']],
com:[['Coordenação','Feira de Ciências: 12/12 às 9h no pátio.','25/11'],['Secretaria','Reunião de pais: 03/12 às 19h.','24/11'],['Prof. Carlos','Simulado ENEM sábado, 8h.','23/11']],mtg:[]});
Object.assign(S,{ctab:'Feed',ff:'Para você',dmu:'clara.m'});
const lg=a=>D.audit.unshift(['25/11 agora','Gestão CEMSO',a]),ini=n=>n[0].toUpperCase(),vOk=e=>e[4]=='Válido'||e[4]=='Manual';
const hm=()=>{const m=430+D.entries.length;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
const tbl=(h,r)=>`<div class="scroll"><table><tr>${h.map(x=>`<th>${x}</th>`).join('')}</tr>${r.map(c=>`<tr>${c.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')||`<tr><td colspan=${h.length}>${empty('Nenhum registro.')}</td></tr>`}</table></div>`;
