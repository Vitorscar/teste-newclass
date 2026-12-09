/* ============================================================================
   Entry point — carrega scripts clássicos sequencialmente
   (o protótipo compartilha globais: `S`, `VW`, `D`, `R`, `window.NC_*`)
   ============================================================================ */
(() => {
  /* --------------------------------------------------------------------------
     ORDEM IMPORTA.
     - state.js           → define `S`
     - supabase-config.js → define `window.NC_SUPABASE = { url, key }`
     - supabase.js        → cria `window.NC_SUPABASE.client` a partir do config
     - auth.js            → define `window.NEWCLASS_AUTH` (usa o client)
     - repository.js      → define `window.NC_REPOSITORY` (usa o client)
     - login.*            → dependem de `NEWCLASS_AUTH`
     - router/components  → dependem de `ui.js` e `icons.js`
     - roles/modules      → dependem de tudo acima
     -------------------------------------------------------------------------- */
  const files = [
    /* --- core / infra --- */
    "src/core/state.js",
    "src/core/supabase-config.js",
    "src/core/supabase.js",
    "src/core/auth.js",
    "src/core/repository.js",

    /* --- login --- */
    "src/login/login.data.js",
    "src/login/login.logic.js",
    "src/login/login.view.js",

    /* --- núcleo de UI e dados --- */
    "src/core/ui.js",
    "src/core/data.js",

    /* --- módulos base (carregam antes do router) --- */
    "src/modules/connect/index.js",
    "src/modules/perfil/index.js",
    "src/modules/newclass-id/index.js",
    "src/modules/entrada/index.js",
    "src/roles/family/initial.js",

    /* --- roteamento e shell --- */
    "src/core/router.js",
    "src/core/navigation-aliases.js",
    "src/shared/components/index.js",
    "src/core/icons.js",

    /* --- homes/widgets --- */
    "src/modules/newclass-id/home-widget.js",

    /* --- aluno --- */
    "src/roles/student/index.js",
    "src/roles/student/learning.js",
    "src/modules/comunidade/student.js",

    /* --- professor --- */
    "src/roles/teacher/index.js",
    "src/roles/teacher/data.js",
    "src/roles/teacher/layout.js",
    "src/roles/teacher/dashboard.js",
    "src/roles/teacher/turmas.js",
    "src/roles/teacher/home.js",
    "src/roles/teacher/class-tools.js",
    "src/modules/connect/teacher.js",
    "src/modules/agenda/teacher.js",
    "src/modules/chamada/index.js",
    "src/modules/atividades/index.js",
    "src/modules/atividades/actions.js",
    "src/modules/correcoes/index.js",
    "src/modules/desempenho/index.js",
    "src/modules/notifications/index.js",
    "src/modules/agenda/index.js",

    /* --- outros papéis --- */
    "src/roles/family/index.js",
    "src/roles/inst/index.js",
    "src/roles/admin/index.js",

    /* --- módulos auxiliares --- */
    "src/modules/comunidade/index.js",
    "src/modules/comunidade/composer.js",
    "src/modules/moderacao/index.js",
    "src/modules/forms/index.js",
    "src/modules/workspace/index.js",
    "src/modules/salas-virtuais/live-classes.js"
  ];

  /* --------------------------------------------------------------------------
     Carrega um script clássico e resolve quando ele termina de executar.
     `async = false` garante que o browser respeite a ordem de inserção.
     -------------------------------------------------------------------------- */
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.async = false;
      el.onload = () => resolve();
      el.onerror = () => reject(new Error(src));
      document.body.appendChild(el);
    });
  }

  function fatalError(missingSrc) {
    const root = document.getElementById('root');
    if (!root) return;
    root.innerHTML = `<main style="font:14px system-ui;padding:24px">
      <h2>Falha ao carregar o NEWCLASS</h2>
      <p>Não foi possível carregar <code>${missingSrc}</code>.</p>
      <p>Abra pelo servidor local descrito no <code>README.md</code>.</p>
    </main>`;
  }

  /* --------------------------------------------------------------------------
     Bootstrap: carrega tudo na ordem, então restaura sessão Supabase (se houver).
     -------------------------------------------------------------------------- */
  async function bootstrap() {
    /* 1) Scripts sequenciais (globais compartilhados) */
    for (const src of files) {
      try {
        await loadScript(src);
      } catch (err) {
        console.error('Falha ao carregar', src, err);
        fatalError(src);
        return;
      }
    }

    /* 2) Restaura sessão Supabase, se configurado */
    try {
      if (window.NEWCLASS_AUTH?.isConfigured()) {
        /* pequeno delay: deixa o client recuperar sessão do localStorage */
        await new Promise(r => setTimeout(r, 250));

        if (window.NC_SUPABASE?.passwordRecovery) {
          S.login = 1;
          S.passwordRecovery = true;
        } else {
          await window.NEWCLASS_AUTH.restore();
        }
      }
    } catch (err) {
      console.error('Não foi possível restaurar a sessão Supabase:', err);
    }

    /* 3) Primeiro render (login OU dashboard, depende de S) */
    if (typeof window.draw === 'function') window.draw();
  }

  bootstrap();
})();