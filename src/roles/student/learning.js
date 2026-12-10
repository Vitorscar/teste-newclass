/* Aprender = salas + atividades + materiais + desempenho */
const learnOv=()=>{const p=mine().filter(a=>['Pendente','Atrasada'].includes(stt(a)));return `<div class="grid g4">${stat('📚','#eeecff',C.length,'Disciplinas')}${stat('📝','#fdecc8',p.length,'Pendentes')}
${stat('✅','#d9f5e6',D.subs.filter(s=>s.n===(S.profile?.full_name||'')).length,'Entregues')}
${stat('📈','#dff3ff','9,0','Média')}</div><div class="grid g11" style="margin-top:14px"><div class="card"><h3>Em aberto</h3>${p.map(actRow).join('')||empty('Tudo em dia!')}</div><div class="card"><h3>Disciplinas</h3>${C.map((c,i)=>`<div class="row click" onclick="go('sala',${i})"><div class="av" style="background:${c[2]};color:#fff">${c[1][0]}</div><div class="gr">${c[0]}<small>${c[3]}</small></div></div>`).join('')}</div></div>`};
VW.student.learn=TB([['Visão geral',learnOv],['Minhas salas',()=>VW.student.salas()],['Atividades',()=>VW.student.atv()],['Materiais',lib],['Desempenho',()=>VW.student.prog()]]);
