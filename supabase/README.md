# Configuração Supabase do NEWCLASS

## O que está preparado

- `schema.sql`: tabelas de instituições, perfis, turmas, membros, atividades, entregas e feed social; trigger de perfil; índices; funções auxiliares e políticas RLS.
- `src/core/auth.js`: entrar, restaurar sessão, sair, redefinir senha e atualizar campos públicos do próprio perfil.
- `src/core/repository.js`: operações de feed, post, comentário, curtida, atividades e entregas.
- `src/core/supabase-config.js`: arquivo de configuração pública que deve receber a Project URL e a anon/publishable key.
- O modo demo CIE continua ativo quando não há configuração. Com Supabase configurado, a tela muda para email/senha e o seletor de papéis deixa de ser exibido.

## Inicialização

1. Crie um projeto Supabase e copie **Project URL** e **anon/publishable key** do painel API.
2. No Supabase SQL Editor, execute `supabase/schema.sql`.
3. Edite `src/core/supabase-config.js` localmente e preencha `url` e `anonKey`. Essas credenciais públicas podem estar no cliente apenas porque as tabelas têm RLS. **Nunca use `service_role` ou secret key no navegador.**
4. Em Authentication → URL Configuration, adicione a URL da aplicação em **Site URL** e nas **Redirect URLs**. Para desenvolvimento local, inclua `http://localhost:4173/**`.
5. Crie usuários em Authentication → Users (ou use convite pelo fluxo administrativo que você implementar). O trigger criará um perfil com papel inicial `student` e sem instituição. O email/password é a credencial de autenticação.
6. Faça o bootstrap do primeiro administrador por SQL Editor, usando UUIDs reais. Primeiro crie uma instituição e obtenha seu `id`; depois vincule o usuário administrador:

```sql
insert into public.institutions (name, slug)
values ('Minha Escola', 'minha-escola')
returning id;

-- Substitua os dois valores por UUIDs reais obtidos no painel/consulta anterior.
update public.profiles
set role = 'admin', institution_id = 'UUID-DA-INSTITUICAO'
where id = 'UUID-DO-USUARIO-AUTH';
```

Faça essa promoção somente em ambiente administrativo confiável. Usuários comuns não podem escolher seu próprio papel nem instituição. Não promova usuários a `admin` pelo navegador.

7. Sirva a pasta raiz por HTTP com `npm start` ou `python3 -m http.server 4173` e acesse `http://localhost:4173`.

## Modelo de autorização e próximos passos

As policies limitam o feed à mesma instituição, entregas ao estudante e equipe da turma, e operações de equipe a perfis autorizados. O perfil criado automaticamente começa como estudante sem instituição; para permitir login e acesso a dados da escola, é necessário vinculá-lo a uma instituição e provisionar sua matrícula/participação por operação administrativa confiável. A chave de serviço deve ficar apenas em função server-side/Edge Function, variável de ambiente do backend ou secret manager.

O protótipo ainda não substitui automaticamente todos os arrays `D` por consultas Supabase. O repositório expõe operações prontas, mas cada tela deve ser migrada de forma incremental para `NC_REPOSITORY`, com loading/erro/paginação e testes RLS. O feed no cliente segue usando demonstração até essa migração. Uploads de foto/vídeo não estão ligados: crie um bucket **privado** `newclass-media`, adicione policies de Storage por usuário/instituição e use URLs assinadas; não torne mídia escolar pública.

O link de recuperação e o formulário de nova senha estão conectados ao Supabase Auth; valide o fluxo de ponta a ponta depois de cadastrar a URL de redirect. Habilite confirmação de email e ajuste SMTP, rate limits, proteção contra senhas vazadas e CAPTCHA conforme a política da instituição.
