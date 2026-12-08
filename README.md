# NEWCLASS — protótipo modular

Aplicação HTML/CSS/JavaScript sem framework, dividida em áreas, preservando as telas do protótipo. Inclui preparação de autenticação e persistência para Supabase; nenhum projeto ou segredo externo foi conectado nesta entrega.

## Executar

Na pasta do projeto, rode `npm start` ou `python3 -m http.server 4173` e abra `http://localhost:4173`. Não abra por `file://`: o carregador usa arquivos JavaScript externos.

## Supabase

O modo demo original continua funcionando sem configuração. Para habilitar autenticação real, siga o passo a passo de [`supabase/README.md`](supabase/README.md): criar projeto, executar [`supabase/schema.sql`](supabase/schema.sql) e preencher `src/core/supabase-config.js` com Project URL e anon/publishable key. **Nunca coloque service-role/secret key no frontend.** As tabelas do schema usam RLS. A credencial pública só é segura com as políticas habilitadas.

Foram preparados: login por email/senha, restauração de sessão, logout, solicitação de redefinição de senha, atualização do próprio perfil e métodos de repositório para feed/comentários/curtidas/atividades/entregas. A criação e promoção de contas/papéis devem ocorrer por processo administrativo confiável; não se deve aceitar `role` enviado pelo cliente.

## Estrutura

- `index.html`: shell e carregamento do SDK oficial Supabase.
- `src/app.js`: carrega os scripts do protótipo em sequência e restaura sessão.
- `src/core/`: estado, auth, cliente Supabase, configuração local e repositório.
- `src/login/`: login Supabase ou demo CIE, conforme configuração.
- `src/modules/` e `src/roles/`: telas e módulos existentes.
- `supabase/`: schema inicial, policies e instruções de configuração.

## Limites

Não recebi URL/chave de um projeto Supabase nem acesso para executar a migração. Portanto, o backend está preparado em código, mas não foi criado/conectado/testado contra um projeto Supabase real. As telas existentes ainda usam parte dos dados em memória; `NC_REPOSITORY` contém operações preparadas, mas ligar cada tela ao banco requer migração incremental. Aulas ao vivo e armazenamento de mídia também precisam dos serviços correspondentes.
