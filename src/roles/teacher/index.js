/* ============================================================================
   PROFESSOR — agregador de views
   (o shell agora é responsabilidade do router via drawShell)
   ============================================================================ */

/* Alias: turmas == salas */
VW.teacher.turmas = VW.teacher.salas;

/* Tabs (usadas dentro das views que delegam para outras) */
VW.teacher.plan = TB([
  ['Criar atividade', VW.teacher.criar],
  ['Correções',       VW.teacher.corr],
  ['Materiais',       lib]
]);

VW.teacher.connect = TB([
  ['Dúvidas',     connect],
  ['Comunicados', comunicados]
]);

VW.teacher.mais = TB([
  ['Acompanhamento', VW.teacher.acomp],
  ['Notificações',   notifs],
  ['Perfil',         () => `
    <div class="card">
      <h3>Prof. Carlos Lima</h3>
      <p class="sub">Matemática · 3 turmas · CEMSO</p>
    </div>`]
]);