/* Aluno — ações rápidas (o shell é responsabilidade do router via drawShell) */

function plusMenuS() {
  sheet(`<h3 style="margin-top:0">Ações</h3>
    <div class="row click" onclick="cm();go('learn')">
      <div class="igc">${ic('file-text')}</div><div class="gr"><b>Ver atividades</b></div>
    </div>
    <div class="row click" onclick="cm();go('connect')">
      <div class="igc">${ic('message-circle')}</div><div class="gr"><b>Falar com o professor</b></div>
    </div>`);
}