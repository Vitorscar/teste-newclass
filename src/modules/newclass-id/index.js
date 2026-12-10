
/* NEWCLASS ID */

function qr(w) {
  let x = w * 7919 + 13;

  const r = () => (x = (x * 9301 + 49297) % 233280) / 233280;

  let s = '';

  for (let i = 0; i < 25; i++) {
    for (let j = 0; j < 25; j++) {
      const c =
        (i < 7 && j < 7) ||
        (i < 7 && j > 17) ||
        (i > 17 && j < 7);

      const a = i % 18;
      const b = j % 18;

      const on = c
        ? (
            a == 0 ||
            a == 6 ||
            b == 0 ||
            b == 6 ||
            (a > 1 && a < 5 && b > 1 && b < 5)
          )
        : r() > 0.52;

      if (on) {
        s += `<rect x="${j}" y="${i}" width="1" height="1"/>`;
      }
    }
  }

  return `
    <svg
      class="qr"
      viewBox="0 0 25 25"
      shape-rendering="crispEdges"
      fill="#161b2e"
    >${s}</svg>
  `;
}

function idv() {
  const w = Math.floor(Date.now() / 45000);

  // Dados reais do perfil
  const name = S.profile?.full_name || 'Estudante';
  const initial = name.trim()[0]?.toUpperCase() || 'E';

  return `
    <div class="card idc">

      <div class="hd">
        <b>NEWCLASS ID</b>
        <div style="font-size:12px;opacity:.9">
          Apresente este código na entrada da escola
        </div>
      </div>

      <div style="padding:16px">

        <div
          class="av"
          style="
            width:64px;
            height:64px;
            margin:0 auto 6px;
            font-size:24px
          "
        >${initial}</div>

        <h3 style="justify-content:center;margin:0">
          ${name}
        </h3>

        <div class="sub">CEMSO · 3º B</div>

        <div class="sub">
          Matrícula:
          <span id="mt">2024-••21</span>
          <a
            href="#"
            onclick="
              $('#mt').textContent =
                $('#mt').textContent.includes('•')
                  ? '2024-0421'
                  : '2024-••21';
              return false
            "
          >mostrar/ocultar</a>
        </div>

        <div id="qrb">
          ${qr(w)}
        </div>

        <div class="bar">
          <i id="qbar" style="width:100%"></i>
        </div>

        <p class="sub">
          Renova em <b id="qc">45</b>s
          ${chip('ok', 'Identificação ativa')}
        </p>

        <p class="sub" style="font-size:11px">
          Código ilustrativo, não válido para leitura.
          O QR real usa token curto, assinado e de uso único.
        </p>

      </div>
    </div>
  `;
}

function qrStart() {
  let lw = Math.floor(Date.now() / 45000);

  window.qi = setInterval(() => {
    const n = Date.now();
    const w = Math.floor(n / 45000);
    const s = 45 - Math.floor(n / 1000) % 45;

    const q = $('#qc');

    if (!q) {
      return clearInterval(window.qi);
    }

    q.textContent = s;
    $('#qbar').style.width = (s / 45 * 100) + '%';

    if (w != lw) {
      lw = w;
      $('#qrb').innerHTML = qr(w);
    }
  }, 1000);
}
