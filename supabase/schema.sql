-- =====================================================================
-- NEWCLASS / Supabase PostgreSQL — SCHEMA V3 (seguro por padrão)
-- =====================================================================
-- Para PROJETO NOVO. Em banco existente, revise e migre por etapas
-- (ver "NOTAS DE MIGRAÇÃO" no final).
--
-- PRINCÍPIOS DE SEGURANÇA
--  1. anon NÃO tem acesso a nenhuma tabela nem função. Primeiro acesso
--     e criação de contas passam por Edge Function (service_role).
--  2. RLS ativa em todas as tabelas + GRANTs por coluna (defesa em 2 camadas).
--  3. Nunca se escreve em auth.users por SQL (provision_user e
--     resolve_email_by_cie NÃO existem). Contas: Admin API.
--  4. Dados sensíveis só mudam por RPC SECURITY DEFINER validada
--     (matrículas, moderação, notas, identidade/CIE, papéis).
--  5. Arquivos: bucket privado, quarentena, varredura, URL assinada.
--  6. Trilha de auditoria append-only e rate limit em ações de escrita.
--  7. Nenhum sistema detecta 100% das ameaças: combine as verificações
--     automáticas com moderação humana.
--
-- [V3] ENDURECIMENTO ADICIONAL
--  * Rate-limit de login com códigos inválidos (login_attempts) e
--    hash de IP com pepper via sha256 (pgcrypto) — nunca guardamos IP puro.
--  * resolve_login_email(): o front só monta <cie>@newclass.local DEPOIS
--    que a matrícula ativa é confirmada. Fecha o buraco de "aluno de
--    outra escola tenta logar com CIE alheio".
--  * CHECK de storage_path em media_assets (defesa mesmo se a Edge
--    Function regredir).
--  * CHECK de coerência academic_year vs education_level em histórico.
--  * content_reports com reabertura (índice único parcial só em open/in_review).
--  * class_members com left_at (histórico preservado).
--  * private_contacts: RPC verify_contact_email (chamada por Edge Function).
--  * report_content(): bloqueia auto-denúncia.
--  * student_library_guard: falha clara se identidade ainda não foi ativada.
--  * library_materials: trigger valida area='material' no asset.
--  * submissions: updated_at + trigger.
--  * cleanup_security_tables(): cron para purgar login_attempts,
--    activation_attempts, audit_log antigo e media_assets órfãos.
--  * SQL injection: todas as funções plpgsql que tocam identificadores
--    dinâmicos usam format('%I', ...) e NUNCA concatenam input do
--    usuário em SQL. A validação de entrada é feita por CHECK/regex.
--  * Criptografia: senhas bcrypt via GoTrue/Admin API (nunca chegam ao
--    banco em texto). IPs → sha256(ip || pepper). pgcrypto habilitado.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- =====================================================================
-- 1. TABELAS
-- =====================================================================

-- 1.1 Instituições (CI = BB-AAA, ex.: SO-123)
create table if not exists public.institutions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{2}-[0-9]{3}$'),
  name text not null check (length(trim(name)) between 2 and 200),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  status text not null default 'active' check (status in ('active','trial','suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.2 Perfis (dados de exibição; SEM e-mail real)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  institution_id uuid references public.institutions(id) on delete set null,
  full_name text not null default '' check (length(full_name) <= 200),
  role text not null default 'student' check (role in ('student','teacher','inst','family','admin')),
  avatar_url text check (avatar_url is null or (length(avatar_url) <= 500 and avatar_url ~ '^https://')),
  bio text not null default '' check (length(bio) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.3 E-mail real OPCIONAL, separado do perfil (nunca exposto a colegas)
create table if not exists public.private_contacts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  contact_email text not null check (length(contact_email) <= 254 and contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.4 Identidade permanente (CIE = AAA-AAA-BBB). Vale para alunos e professores.
create table if not exists public.student_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  cie text not null unique check (cie ~ '^[0-9]{3}-[0-9]{3}-[A-Z]{3}$'),
  issued_name text not null check (length(trim(issued_name)) between 2 and 200),
  holder_role text not null default 'student' check (holder_role in ('student','teacher')),
  pending_institution_id uuid references public.institutions(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  subject text,
  teacher_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- [V3] left_at para preservar histórico de vínculo
create table if not exists public.class_members (
  class_id uuid not null references public.classes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  member_role text not null check (member_role in ('student','teacher')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (class_id, user_id)
);

-- 1.5 Histórico de matrículas
create table if not exists public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_identities(id) on delete restrict,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  class_id uuid references public.classes(id) on delete set null,
  enrollment_code text not null check (enrollment_code ~ '^[A-Z0-9._-]{3,32}$'),
  education_level text not null default 'other'
    check (education_level in ('fundamental_1','fundamental_2','medio','tecnico','superior','other')),
  status text not null default 'pending'
    check (status in ('pending','active','transferred','ended','revoked','rejected')),
  start_date date,
  end_date date,
  activated_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institution_id, enrollment_code),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create unique index if not exists enrollments_one_active_idx on public.student_enrollments(student_id) where status = 'active';
create unique index if not exists enrollments_one_pending_idx on public.student_enrollments(student_id, institution_id) where status = 'pending';

create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (length(trim(title)) between 1 and 200),
  description text not null default '' check (length(description) <= 20000),
  due_at timestamptz,
  points numeric(7,2) not null default 0 check (points >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  text text not null default '' check (length(text) <= 20000),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  score numeric(7,2) check (score is null or score >= 0),
  feedback text check (feedback is null or length(feedback) <= 5000),
  graded_at timestamptz,
  unique (activity_id, student_id)
);

-- 1.6 Registro central de arquivos e links
create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  uploader_id uuid not null references public.profiles(id) on delete cascade,
  institution_id uuid references public.institutions(id) on delete set null,
  area text not null check (area in ('activity','submission','message','post','material')),
  media_type text not null check (media_type in ('document','image','audio','video','link')),
  storage_path text unique,
  external_url text check (external_url is null or length(external_url) <= 2048),
  original_filename text check (original_filename is null or (length(original_filename) <= 255 and original_filename !~ '[/\\]')),
  claimed_mime_type text,
  mime_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  checksum text,
  scan_status text not null default 'pending' check (scan_status in ('pending','clean','infected','blocked','failed')),
  scanned_at timestamptz,
  moderation_status text not null default 'published' check (moderation_status in ('published','under_review','hidden','removed')),
  created_at timestamptz not null default now(),
  constraint media_kind_chk check (
    (media_type = 'link' and external_url is not null and storage_path is null)
    or (media_type <> 'link' and storage_path is not null and external_url is null)
  ),
  -- [V3] defesa em profundidade: só paths esperados, mesmo via service_role
  constraint media_storage_path_chk check (
    storage_path is null
    or storage_path ~ '^quarantine/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,200}$'
    or storage_path ~ '^clean/[A-Za-z0-9._-]{1,80}/[A-Za-z0-9._-]{1,200}$'
  )
);

-- 1.7 Limites e formatos por área
create table if not exists public.upload_policies (
  area text not null check (area in ('activity','submission','message','post','material')),
  media_type text not null check (media_type in ('document','image','audio','video','link')),
  max_bytes bigint not null check (max_bytes >= 0),
  allowed_mimes text[] not null default '{}',
  primary key (area, media_type)
);

create table if not exists public.activity_attachments (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id) on delete cascade,
  asset_id uuid not null references public.media_assets(id) on delete restrict,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  unique (activity_id, asset_id)
);

create table if not exists public.submission_attachments (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  asset_id uuid not null references public.media_assets(id) on delete restrict,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  unique (submission_id, asset_id)
);

-- 1.8 Comunidade
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_identity_id uuid references public.student_identities(id) on delete set null,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  class_id uuid references public.classes(id) on delete set null,
  visibility text not null default 'school' check (visibility in ('class','school','global')),
  body text not null default '' check (length(body) <= 5000),
  moderation_status text not null default 'published' check (moderation_status in ('published','under_review','hidden','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint posts_class_scope_chk check ((visibility = 'class') = (class_id is not null))
);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  body text not null check (length(trim(body)) > 0 and length(body) <= 2000),
  moderation_status text not null default 'published' check (moderation_status in ('published','under_review','hidden','removed')),
  created_at timestamptz not null default now()
);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_attachments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  asset_id uuid not null references public.media_assets(id) on delete restrict,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  unique (post_id, asset_id)
);

-- 1.9 Biblioteca
create table if not exists public.library_materials (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  class_id uuid references public.classes(id) on delete cascade,
  uploader_id uuid not null references public.profiles(id) on delete restrict,
  asset_id uuid not null references public.media_assets(id) on delete restrict,
  title text not null check (length(trim(title)) between 1 and 200),
  description text not null default '' check (length(description) <= 2000),
  status text not null default 'published' check (status in ('published','archived')),
  created_at timestamptz not null default now()
);

create table if not exists public.student_library_folders (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_identities(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (student_id, name)
);

create table if not exists public.student_library (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_identities(id) on delete cascade,
  asset_id uuid not null references public.media_assets(id) on delete restrict,
  source_material_id uuid references public.library_materials(id) on delete set null,
  save_mode text not null default 'copy' check (save_mode in ('copy','reference')),
  folder_id uuid references public.student_library_folders(id) on delete set null,
  saved_at timestamptz not null default now(),
  unique (student_id, asset_id),
  check (save_mode = 'copy' or source_material_id is not null)
);

-- 1.10 Histórico acadêmico permanente
create table if not exists public.student_academic_history (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_identities(id) on delete restrict,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  enrollment_id uuid not null references public.student_enrollments(id) on delete restrict,
  academic_year smallint not null check (academic_year between 1990 and 2100),
  subject text not null check (length(trim(subject)) between 1 and 120),
  record_type text not null check (record_type in ('grade','exam','report_card','certificate','attendance','observation','correction')),
  score numeric(7,2) check (score is null or score >= 0),
  description text not null default '' check (length(description) <= 5000),
  visible_to_student boolean not null default true,
  shared_with_current_institution boolean not null default false,
  recorded_by uuid,
  recorded_at timestamptz not null default now()
);

-- 1.11 Connect
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct','group')),
  title text check (title is null or length(trim(title)) between 1 and 100),
  direct_key text unique,
  institution_id uuid references public.institutions(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'group' and title is not null) or (kind = 'direct' and direct_key is not null))
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  member_role text not null default 'member' check (member_role in ('member','admin')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  last_read_at timestamptz,
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  institution_id uuid references public.institutions(id) on delete set null,
  kind text not null default 'text' check (kind in ('text','audio','file','link')),
  body text not null default '' check (length(body) <= 4000),
  moderation_status text not null default 'published' check (moderation_status in ('published','under_review','hidden','removed')),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind <> 'text' or length(trim(body)) > 0)
);

create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  asset_id uuid not null references public.media_assets(id) on delete restrict,
  duration_seconds integer check (duration_seconds is null or duration_seconds between 0 and 3600),
  unique (message_id, asset_id)
);

-- 1.12 Moderação
create table if not exists public.institution_moderators (
  institution_id uuid not null references public.institutions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  active boolean not null default true,
  granted_by uuid,
  created_at timestamptz not null default now(),
  primary key (institution_id, user_id)
);

-- [V3] reabertura permitida: unique só entre denúncias em aberto/revisão
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  institution_id uuid not null references public.institutions(id) on delete cascade,
  content_type text not null check (content_type in ('post','comment','message','asset')),
  content_id uuid not null,
  reason text not null check (reason in ('spam','harassment','inappropriate','violence','self_harm','privacy','malware','other')),
  description text not null default '' check (length(description) <= 2000),
  status text not null default 'open' check (status in ('open','in_review','resolved','dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists content_reports_open_uniq
  on public.content_reports (reporter_id, content_type, content_id)
  where status in ('open','in_review');

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.content_reports(id) on delete restrict,
  moderator_id uuid not null,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  action text not null check (action in ('dismiss','keep','review','hide','remove','restore')),
  reason text check (reason is null or length(reason) <= 2000),
  created_at timestamptz not null default now()
);

-- 1.13 Auditoria e controle de tentativas
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- [V3] ativação e login com ip_hash (nunca IP puro)
create table if not exists public.activation_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  school_code text,
  success boolean not null default false,
  created_at timestamptz not null default now()
);

-- [V3] tentativas de login (códigos inválidos / CIE inexistente / senha errada)
create table if not exists public.login_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  school_code text,
  outcome text not null check (outcome in ('invalid_credentials','throttled','ok')),
  created_at timestamptz not null default now()
);
create index if not exists login_attempts_ip_idx on public.login_attempts(ip_hash, created_at desc);

-- =====================================================================
-- 2. ÍNDICES
-- =====================================================================
create index if not exists profiles_institution_idx on public.profiles(institution_id);
create index if not exists identities_pending_inst_idx on public.student_identities(pending_institution_id);
create index if not exists classes_institution_idx on public.classes(institution_id);
create index if not exists class_members_user_idx on public.class_members(user_id) where left_at is null;
create index if not exists enrollments_inst_status_idx on public.student_enrollments(institution_id, status);
create index if not exists enrollments_student_idx on public.student_enrollments(student_id, status);
create index if not exists activities_class_created_idx on public.activities(class_id, created_at desc);
create index if not exists submissions_student_idx on public.submissions(student_id, submitted_at desc);
create index if not exists media_uploader_idx on public.media_assets(uploader_id, created_at desc);
create index if not exists media_orphans_idx on public.media_assets(id) where scan_status = 'clean';
create index if not exists activity_att_activity_idx on public.activity_attachments(activity_id);
create index if not exists activity_att_asset_idx on public.activity_attachments(asset_id);
create index if not exists submission_att_sub_idx on public.submission_attachments(submission_id);
create index if not exists submission_att_asset_idx on public.submission_attachments(asset_id);
create index if not exists posts_feed_idx on public.posts(visibility, institution_id, created_at desc);
create index if not exists posts_class_idx on public.posts(class_id, created_at desc);
create index if not exists posts_author_created_idx on public.posts(author_id, created_at desc);
create index if not exists comments_post_created_idx on public.post_comments(post_id, created_at);
create index if not exists post_att_post_idx on public.post_attachments(post_id);
create index if not exists post_att_asset_idx on public.post_attachments(asset_id);
create index if not exists materials_inst_idx on public.library_materials(institution_id, class_id);
create index if not exists library_student_idx on public.student_library(student_id, saved_at desc);
create index if not exists history_student_idx on public.student_academic_history(student_id, academic_year);
create index if not exists conv_members_user_idx on public.conversation_members(user_id) where left_at is null;
create index if not exists messages_conv_idx on public.messages(conversation_id, created_at desc);
create index if not exists message_att_msg_idx on public.message_attachments(message_id);
create index if not exists message_att_asset_idx on public.message_attachments(asset_id);
create index if not exists reports_inst_status_idx on public.content_reports(institution_id, status, created_at desc);
create index if not exists reports_content_idx on public.content_reports(content_type, content_id);
create index if not exists mod_actions_report_idx on public.moderation_actions(report_id);
create index if not exists audit_actor_idx on public.audit_log(actor_id, action, created_at desc);
create index if not exists audit_created_idx on public.audit_log(created_at);  -- [V3] cleanup
create index if not exists activation_attempts_idx on public.activation_attempts(ip_hash, created_at desc);

-- =====================================================================
-- 3. FUNÇÕES AUXILIARES (SECURITY DEFINER, search_path fixo)
-- =====================================================================

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end;
$$;

-- [V3] rate_guard parametrizável: (máx_eventos, janela_seg, coluna_autor, coluna_tempo?)
create or replace function public.rate_guard()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_actor uuid; v_count int; v_ts_col text := coalesce(nullif(tg_argv[3], ''), 'created_at');
begin
  v_actor := (to_jsonb(new) ->> tg_argv[2])::uuid;
  -- identificadores vêm de tg_argv (config do trigger, não input); ainda assim %I.
  execute format('select count(*) from %I.%I where %I = $1 and %I > now() - make_interval(secs => $2)',
                 tg_table_schema, tg_table_name, tg_argv[2], v_ts_col)
    into v_count using v_actor, tg_argv[1]::int;
  if v_count >= tg_argv[0]::int then raise exception 'rate_limited'; end if;
  return new;
end;
$$;

create or replace function public.log_audit(p_action text, p_entity text, p_entity_id text, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public, extensions, pg_temp
as $$ insert into public.audit_log(actor_id, action, entity, entity_id, details)
      values ((select auth.uid()), p_action, p_entity, p_entity_id, coalesce(p_details,'{}'::jsonb)) $$;

-- [V3] hash de IP com pepper. O pepper fica em GUC de sessão (setado pela Edge Function).
--       No banco puro (sem Edge), p_pepper é obrigatório. Nunca guardamos IP puro.
create or replace function public.hash_ip(p_ip text, p_pepper text)
returns text language sql immutable
as $$
  select encode(extensions.digest(coalesce(p_ip,'') || '|' || coalesce(p_pepper,''), 'sha256'), 'hex')
$$;

-- ---------- papéis e escopo ----------
create or replace function public.my_role()
returns text language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select p.role from public.profiles p where p.id = (select auth.uid()) $$;

create or replace function public.my_institution_id()
returns uuid language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select p.institution_id from public.profiles p where p.id = (select auth.uid()) $$;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select coalesce((select p.role = 'admin' from public.profiles p where p.id = (select auth.uid())), false) $$;

create or replace function public.institution_is_active(p_institution uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select exists (select 1 from public.institutions i where i.id = p_institution and i.status <> 'suspended') $$;

create or replace function public.is_school_staff(target_institution uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.institution_id = target_institution
      and p.role in ('teacher','inst','admin'))
$$;

create or replace function public.is_institution_manager(target_institution uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select public.is_platform_admin() or exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.institution_id = target_institution and p.role = 'inst')
$$;

create or replace function public.is_institution_moderator(target_institution uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select target_institution is not null and (
    public.is_platform_admin() or exists (
      select 1 from public.institution_moderators im
      join public.profiles p on p.id = im.user_id
      where im.institution_id = target_institution and im.user_id = (select auth.uid())
        and im.active and p.institution_id = target_institution))
$$;

create or replace function public.is_class_member(target_class uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select exists (select 1 from public.class_members cm
        where cm.class_id = target_class and cm.user_id = (select auth.uid()) and cm.left_at is null) $$;

create or replace function public.can_manage_class(target_class uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1 from public.classes c join public.profiles p on p.id = (select auth.uid())
    where c.id = target_class and c.institution_id = p.institution_id
      and (p.role in ('inst','admin') or (p.role = 'teacher' and (c.teacher_id = p.id or exists (
        select 1 from public.class_members cm where cm.class_id = c.id and cm.user_id = p.id
          and cm.member_role = 'teacher' and cm.left_at is null)))))
$$;

create or replace function public.same_school_profile(target_user uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1 from public.profiles me join public.profiles other on other.institution_id = me.institution_id
    where me.id = (select auth.uid()) and other.id = target_user and me.institution_id is not null)
$$;

create or replace function public.user_matches_class_school(target_class uuid, target_user uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1 from public.classes c join public.profiles p on p.institution_id = c.institution_id
    where c.id = target_class and p.id = target_user)
$$;

-- ---------- identidade e elegibilidade ----------
create or replace function public.my_identity_id()
returns uuid language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select si.id from public.student_identities si where si.user_id = (select auth.uid()) $$;

create or replace function public.my_cie()
returns text language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select si.cie from public.student_identities si where si.user_id = (select auth.uid()) $$;

create or replace function public.institution_has_student(p_identity uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select public.is_school_staff(e.institution_id)
  from public.student_enrollments e
  where e.student_id = p_identity and e.status in ('pending','active')
    and e.institution_id = public.my_institution_id()
  limit 1
$$;

create or replace function public.can_access_global()
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    join public.student_identities si on si.user_id = p.id
    join public.student_enrollments e on e.student_id = si.id and e.institution_id = p.institution_id
    join public.institutions i on i.id = e.institution_id
    where p.id = (select auth.uid()) and p.role = 'student'
      and e.status = 'active' and e.education_level = 'medio'
      and i.status <> 'suspended'
      and (e.end_date is null or e.end_date >= current_date))
$$;

-- ---------- comunidade ----------
create or replace function public.post_visible_to_me(p_author uuid, p_vis text, p_inst uuid, p_class uuid, p_status text)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select p_author = (select auth.uid())
      or public.is_institution_moderator(p_inst)
      or (p_status = 'published' and (
            (p_vis = 'class'  and (public.is_class_member(p_class) or public.can_manage_class(p_class)))
         or (p_vis = 'school' and p_inst = public.my_institution_id())
         or (p_vis = 'global' and public.can_access_global())))
$$;

create or replace function public.can_view_post(p_post uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select exists (select 1 from public.posts p where p.id = p_post
    and public.post_visible_to_me(p.author_id, p.visibility, p.institution_id, p.class_id, p.moderation_status))
$$;

create or replace function public.has_open_report(p_type text, p_id uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select exists (select 1 from public.content_reports r
        where r.content_type = p_type and r.content_id = p_id and r.status in ('open','in_review')) $$;

-- ---------- conversas ----------
create or replace function public.is_conversation_member(p_conv uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select exists (select 1 from public.conversation_members cm
        where cm.conversation_id = p_conv and cm.user_id = (select auth.uid()) and cm.left_at is null) $$;

-- ---------- biblioteca / arquivos ----------
create or replace function public.can_view_material(p_material uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1 from public.library_materials lm
    where lm.id = p_material and (
      lm.uploader_id = (select auth.uid())
      or public.is_institution_manager(lm.institution_id)
      or (lm.class_id is not null and public.can_manage_class(lm.class_id))
      or (lm.status = 'published' and public.institution_is_active(lm.institution_id) and (
            (lm.class_id is null and lm.institution_id = public.my_institution_id())
         or (lm.class_id is not null and public.is_class_member(lm.class_id))))))
$$;

create or replace function public.asset_owned_by_me(p_asset uuid, p_area text)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select exists (select 1 from public.media_assets m
        where m.id = p_asset and m.uploader_id = (select auth.uid()) and m.area = p_area) $$;

create or replace function public.can_access_asset(p_asset uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1 from public.media_assets m
    where m.id = p_asset and (
      m.uploader_id = (select auth.uid())
      or (m.scan_status <> 'infected' and public.is_institution_moderator(m.institution_id))
      or (m.scan_status = 'clean' and m.moderation_status = 'published' and (
           exists (select 1 from public.activity_attachments aa join public.activities a on a.id = aa.activity_id
                   where aa.asset_id = m.id and (public.is_class_member(a.class_id) or public.can_manage_class(a.class_id)))
        or exists (select 1 from public.submission_attachments sa
                   join public.submissions s on s.id = sa.submission_id
                   join public.activities a on a.id = s.activity_id
                   where sa.asset_id = m.id and (s.student_id = (select auth.uid()) or public.can_manage_class(a.class_id)))
        or exists (select 1 from public.message_attachments ma join public.messages msg on msg.id = ma.message_id
                   where ma.asset_id = m.id and msg.moderation_status = 'published' and msg.deleted_at is null
                     and public.is_conversation_member(msg.conversation_id))
        or exists (select 1 from public.post_attachments pa where pa.asset_id = m.id and public.can_view_post(pa.post_id))
        or exists (select 1 from public.library_materials lm where lm.asset_id = m.id and public.can_view_material(lm.id))
      ))))
$$;

create or replace function public.library_item_available(p_item uuid)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select exists (select 1 from public.student_library sl
    where sl.id = p_item and sl.student_id = public.my_identity_id()
      and (sl.save_mode = 'copy' or public.can_view_material(sl.source_material_id)))
$$;

-- ---------- moderação: helpers ----------
create or replace function public.content_institution(p_type text, p_id uuid)
returns uuid language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select case p_type
    when 'post'    then (select institution_id from public.posts where id = p_id)
    when 'comment' then (select institution_id from public.post_comments where id = p_id)
    when 'message' then (select institution_id from public.messages where id = p_id)
    when 'asset'   then (select institution_id from public.media_assets where id = p_id)
  end
$$;

create or replace function public.content_author(p_type text, p_id uuid)
returns uuid language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select case p_type
    when 'post'    then (select author_id from public.posts where id = p_id)
    when 'comment' then (select author_id from public.post_comments where id = p_id)
    when 'message' then (select sender_id from public.messages where id = p_id)
    when 'asset'   then (select uploader_id from public.media_assets where id = p_id)
  end
$$;

-- ---------- CIE ----------
create or replace function public.normalize_letters(p text)
returns text language sql immutable
as $$
  select regexp_replace(upper(translate(coalesce(p,''),
    'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnYyy')), '[^A-Z]', '', 'g')
$$;

create or replace function public.issue_identity(p_name text, p_holder_role text, p_pending_institution uuid)
returns uuid language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_suffix text; v_try int := 0; v_b bytea; v_n bigint; v_d text; v_cie text; v_id uuid;
begin
  v_suffix := rpad(left(public.normalize_letters(p_name), 3), 3, 'X');
  loop
    v_try := v_try + 1;
    if v_try > 50 then raise exception 'cie_generation_failed'; end if;
    v_b := gen_random_bytes(4);
    v_n := get_byte(v_b,0)::bigint * 16777216 + get_byte(v_b,1) * 65536 + get_byte(v_b,2) * 256 + get_byte(v_b,3);
    v_d := lpad((v_n % 1000000)::text, 6, '0');
    v_cie := substr(v_d,1,3) || '-' || substr(v_d,4,3) || '-' || v_suffix;
    begin
      insert into public.student_identities (cie, issued_name, holder_role, pending_institution_id)
      values (v_cie, trim(p_name), p_holder_role, p_pending_institution)
      returning id into v_id;
      return v_id;
    exception when unique_violation then
      null;
    end;
  end loop;
end;
$$;

-- [V3] validação de login: o front só monta <cie>@newclass.local DEPOIS de confirmar.
--       Retorna 0 linhas se qualquer dado não bater (escola ativa, matrícula ativa, CIE).
create or replace function public.resolve_login_email(p_school_code text, p_cie text)
returns text language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select lower(regexp_replace(si.cie, '[^A-Za-z0-9]', '', 'g')) || '@newclass.local'
  from public.student_identities si
  join public.profiles p on p.id = si.user_id
  join public.student_enrollments e on e.student_id = si.id and e.status = 'active'
  join public.institutions i on i.id = e.institution_id
  where upper(i.code) = upper(p_school_code)
    and upper(si.cie) = upper(p_cie)
    and i.status <> 'suspended'
  limit 1
$$;

-- =====================================================================
-- 4. TRIGGERS DE INTEGRIDADE
-- =====================================================================

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 200), 'student')
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_newclass on auth.users;
create trigger on_auth_user_created_newclass after insert on auth.users
  for each row execute function public.handle_new_auth_user();

create or replace function public.identities_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'identity_cannot_be_deleted'; end if;
  if new.cie is distinct from old.cie or new.issued_name is distinct from old.issued_name
     or new.holder_role is distinct from old.holder_role then
    raise exception 'identity_immutable';
  end if;
  if old.user_id is not null and new.user_id is distinct from old.user_id then
    raise exception 'identity_user_locked';
  end if;
  return new;
end;
$$;
drop trigger if exists identities_guard_trg on public.student_identities;
create trigger identities_guard_trg before update or delete on public.student_identities
  for each row execute function public.identities_guard();

create or replace function public.private_contacts_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' and (select auth.uid()) is not null then new.verified_at := null; end if;
  if tg_op = 'UPDATE' and new.contact_email is distinct from old.contact_email and (select auth.uid()) is not null then
    new.verified_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists private_contacts_guard_trg on public.private_contacts;
create trigger private_contacts_guard_trg before insert or update on public.private_contacts
  for each row execute function public.private_contacts_guard();

create or replace function public.classes_guard()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  if new.teacher_id is not null and not exists (
    select 1 from public.profiles p where p.id = new.teacher_id
      and p.institution_id = new.institution_id and p.role in ('teacher','inst')) then
    raise exception 'invalid_teacher';
  end if;
  return new;
end;
$$;
drop trigger if exists classes_guard_trg on public.classes;
create trigger classes_guard_trg before insert or update of teacher_id on public.classes
  for each row execute function public.classes_guard();

create or replace function public.class_members_guard()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_role text;
begin
  select p.role into v_role from public.profiles p where p.id = new.user_id;
  if (new.member_role = 'student' and v_role is distinct from 'student')
     or (new.member_role = 'teacher' and v_role not in ('teacher','inst')) then
    raise exception 'member_role_mismatch';
  end if;
  return new;
end;
$$;
drop trigger if exists class_members_guard_trg on public.class_members;
create trigger class_members_guard_trg before insert or update on public.class_members
  for each row execute function public.class_members_guard();

create or replace function public.submissions_guard()
returns trigger language plpgsql as $$
begin
  if old.graded_at is not null and new.text is distinct from old.text then
    raise exception 'submission_locked';
  end if;
  if new.activity_id is distinct from old.activity_id or new.student_id is distinct from old.student_id then
    raise exception 'submission_immutable_keys';
  end if;
  return new;
end;
$$;
drop trigger if exists submissions_guard_trg on public.submissions;
create trigger submissions_guard_trg before update on public.submissions
  for each row execute function public.submissions_guard();

create or replace function public.media_assets_guard()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_pol public.upload_policies%rowtype;
begin
  select * into v_pol from public.upload_policies u where u.area = new.area and u.media_type = new.media_type;
  if not found then raise exception 'media_type_not_allowed_for_area'; end if;

  if new.media_type = 'link' then
    if new.external_url !~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?(/[^[:space:]]*)?$' then
      raise exception 'invalid_link';
    end if;
  else
    if new.file_size is null or new.file_size <= 0 or new.file_size > v_pol.max_bytes then raise exception 'file_size_not_allowed'; end if;
    if new.claimed_mime_type is null or not (new.claimed_mime_type = any (v_pol.allowed_mimes)) then raise exception 'mime_not_allowed'; end if;
    if new.storage_path not like ('quarantine/' || new.uploader_id::text || '/%') and (select auth.uid()) is not null then
      raise exception 'invalid_storage_path';
    end if;
  end if;

  if (select auth.uid()) is not null then
    new.scan_status := 'pending';
    new.scanned_at := null;
    new.mime_type := null;
    new.moderation_status := 'published';
    new.institution_id := (select p.institution_id from public.profiles p where p.id = new.uploader_id);
  end if;
  return new;
end;
$$;
drop trigger if exists media_assets_guard_trg on public.media_assets;
create trigger media_assets_guard_trg before insert on public.media_assets
  for each row execute function public.media_assets_guard();

create or replace function public.posts_before_insert()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_inst uuid;
begin
  select p.institution_id into v_inst from public.profiles p where p.id = new.author_id;
  if v_inst is null then raise exception 'no_institution'; end if;
  new.institution_id := v_inst;
  new.author_identity_id := (select si.id from public.student_identities si where si.user_id = new.author_id);
  new.moderation_status := 'published';
  if new.visibility = 'class' and not exists (
      select 1 from public.classes c where c.id = new.class_id and c.institution_id = v_inst) then
    raise exception 'invalid_class';
  end if;
  return new;
end;
$$;
drop trigger if exists posts_before_insert_trg on public.posts;
create trigger posts_before_insert_trg before insert on public.posts
  for each row execute function public.posts_before_insert();

create or replace function public.comments_before_insert()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_inst uuid;
begin
  select p.institution_id into v_inst from public.profiles p where p.id = new.author_id;
  if v_inst is null then raise exception 'no_institution'; end if;
  new.institution_id := v_inst;
  new.moderation_status := 'published';
  return new;
end;
$$;
drop trigger if exists comments_before_insert_trg on public.post_comments;
create trigger comments_before_insert_trg before insert on public.post_comments
  for each row execute function public.comments_before_insert();

create or replace function public.messages_before_insert()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  new.institution_id := (select p.institution_id from public.profiles p where p.id = new.sender_id);
  new.moderation_status := 'published';
  new.deleted_at := null;
  return new;
end;
$$;
drop trigger if exists messages_before_insert_trg on public.messages;
create trigger messages_before_insert_trg before insert on public.messages
  for each row execute function public.messages_before_insert();

create or replace function public.messages_guard()
returns trigger language plpgsql as $$
begin
  if new.body is distinct from old.body or new.sender_id is distinct from old.sender_id
     or new.conversation_id is distinct from old.conversation_id or new.kind is distinct from old.kind
     or new.moderation_status is distinct from old.moderation_status
     or (old.deleted_at is not null and new.deleted_at is null) then
    raise exception 'message_immutable';
  end if;
  return new;
end;
$$;
drop trigger if exists messages_guard_trg on public.messages;
create trigger messages_guard_trg before update on public.messages
  for each row when ((select auth.uid()) is not null) execute function public.messages_guard();

create or replace function public.moderators_guard()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = new.user_id
       and p.institution_id = new.institution_id and p.role in ('teacher','inst')) then
    raise exception 'invalid_moderator';
  end if;
  if tg_op = 'INSERT' then new.granted_by := (select auth.uid()); end if;
  return new;
end;
$$;
drop trigger if exists moderators_guard_trg on public.institution_moderators;
create trigger moderators_guard_trg before insert or update on public.institution_moderators
  for each row execute function public.moderators_guard();

-- [V3] student_library_guard: falha clara se identidade ainda não ativada
create or replace function public.student_library_guard()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_user uuid;
begin
  select si.user_id into v_user from public.student_identities si where si.id = new.student_id;
  if v_user is null then raise exception 'identity_not_activated'; end if;
  if new.save_mode = 'copy' then
    if not exists (select 1 from public.media_assets m where m.id = new.asset_id and m.uploader_id = v_user) then
      raise exception 'copy_requires_own_asset';
    end if;
  else
    if not exists (select 1 from public.library_materials lm where lm.id = new.source_material_id and lm.asset_id = new.asset_id) then
      raise exception 'reference_asset_mismatch';
    end if;
  end if;
  if new.folder_id is not null and not exists (
      select 1 from public.student_library_folders f where f.id = new.folder_id and f.student_id = new.student_id) then
    raise exception 'invalid_folder';
  end if;
  return new;
end;
$$;
drop trigger if exists student_library_guard_trg on public.student_library;
create trigger student_library_guard_trg before insert or update on public.student_library
  for each row execute function public.student_library_guard();

-- [V3] valida area='material' no asset de library_materials
create or replace function public.library_materials_guard()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  if not exists (select 1 from public.media_assets m
                 where m.id = new.asset_id and m.area = 'material'
                   and m.institution_id = new.institution_id) then
    raise exception 'asset_not_material_for_institution';
  end if;
  return new;
end;
$$;
drop trigger if exists library_materials_guard_trg on public.library_materials;
create trigger library_materials_guard_trg before insert or update of asset_id, institution_id
  on public.library_materials for each row execute function public.library_materials_guard();

create or replace function public.history_before_insert()
returns trigger language plpgsql as $$
begin new.recorded_by := (select auth.uid()); new.shared_with_current_institution := false; return new; end;
$$;
drop trigger if exists history_before_insert_trg on public.student_academic_history;
create trigger history_before_insert_trg before insert on public.student_academic_history
  for each row execute function public.history_before_insert();

-- [V3] coerência academic_year vs education_level
create or replace function public.history_year_level_guard()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_level text;
begin
  select e.education_level into v_level from public.student_enrollments e where e.id = new.enrollment_id;
  if v_level is null then raise exception 'enrollment_missing'; end if;
  -- O ano do registro não pode ser muito anterior ao ano de início da matrícula.
  if not exists (
    select 1 from public.student_enrollments e
    where e.id = new.enrollment_id
      and (e.start_date is null or new.academic_year >= extract(year from e.start_date) - 1)
  ) then
    raise exception 'academic_year_before_enrollment';
  end if;
  return new;
end;
$$;
drop trigger if exists history_year_level_guard_trg on public.student_academic_history;
create trigger history_year_level_guard_trg before insert on public.student_academic_history
  for each row execute function public.history_year_level_guard();

-- updated_at
do $$
declare t text;
begin
  foreach t in array array['institutions','profiles','private_contacts','activities','submissions','posts','student_enrollments'] loop
    execute format('drop trigger if exists set_updated_at_trg on public.%I', t);
    execute format('create trigger set_updated_at_trg before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- Rate limits
drop trigger if exists rate_posts on public.posts;
create trigger rate_posts before insert on public.posts for each row execute function public.rate_guard('10','60','author_id');
drop trigger if exists rate_comments on public.post_comments;
create trigger rate_comments before insert on public.post_comments for each row execute function public.rate_guard('20','60','author_id');
drop trigger if exists rate_messages on public.messages;
create trigger rate_messages before insert on public.messages for each row execute function public.rate_guard('60','60','sender_id');
drop trigger if exists rate_media on public.media_assets;
create trigger rate_media before insert on public.media_assets for each row execute function public.rate_guard('30','60','uploader_id');

-- =====================================================================
-- 5. RPCs (regras de negócio sensíveis)
-- =====================================================================

create or replace function public.grade_submission(submission_uuid uuid, awarded_score numeric, teacher_feedback text default null)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare max_points numeric;
begin
  select a.points into max_points
  from public.submissions s join public.activities a on a.id = s.activity_id
  where s.id = submission_uuid and public.can_manage_class(a.class_id);
  if not found then raise exception 'submission_not_accessible'; end if;
  if awarded_score is null or awarded_score < 0 or awarded_score > max_points then raise exception 'score_out_of_range'; end if;
  update public.submissions set score = awarded_score, feedback = left(teacher_feedback, 5000), graded_at = now()
  where id = submission_uuid;
  perform public.log_audit('grade_submission','submission', submission_uuid::text, jsonb_build_object('score', awarded_score));
end;
$$;

create or replace function public.admin_set_profile(p_user uuid, p_institution uuid, p_role text)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed'; end if;
  if p_role not in ('student','teacher','inst','family','admin') then raise exception 'invalid_role'; end if;
  if p_role <> 'admin' and p_institution is null then raise exception 'institution_required'; end if;
  update public.profiles set role = p_role, institution_id = p_institution where id = p_user;
  if not found then raise exception 'profile_not_found'; end if;
  perform public.log_audit('admin_set_profile','profile', p_user::text,
    jsonb_build_object('role', p_role, 'institution_id', p_institution));
end;
$$;

create or replace function public.register_student(
  p_institution uuid, p_enrollment_code text, p_full_name text,
  p_education_level text default 'other', p_class_id uuid default null)
returns text language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_code text := upper(trim(p_enrollment_code)); v_id uuid; v_cie text;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  if not public.is_institution_manager(p_institution) then raise exception 'not_allowed'; end if;
  if not public.institution_is_active(p_institution) then raise exception 'institution_inactive'; end if;
  if v_code !~ '^[A-Z0-9._-]{3,32}$' then raise exception 'invalid_enrollment_code'; end if;
  if length(trim(coalesce(p_full_name,''))) < 2 then raise exception 'invalid_name'; end if;
  if p_education_level not in ('fundamental_1','fundamental_2','medio','tecnico','superior','other') then
    raise exception 'invalid_education_level'; end if;
  if p_class_id is not null and not exists (select 1 from public.classes c where c.id = p_class_id and c.institution_id = p_institution) then
    raise exception 'class_not_in_institution'; end if;
  begin
    v_id := public.issue_identity(p_full_name, 'student', p_institution);
    insert into public.student_enrollments (student_id, institution_id, class_id, enrollment_code, education_level, status, created_by)
    values (v_id, p_institution, p_class_id, v_code, p_education_level, 'pending', (select auth.uid()));
  exception when unique_violation then
    raise exception 'enrollment_code_taken';
  end;
  select cie into v_cie from public.student_identities where id = v_id;
  perform public.log_audit('register_student','student_identity', v_id::text, jsonb_build_object('institution_id', p_institution));
  return v_cie;
end;
$$;

create or replace function public.register_students_bulk(p_institution uuid, p_rows jsonb)
returns table (out_enrollment_code text, out_cie text)
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare r jsonb;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'invalid_rows'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    out_enrollment_code := upper(trim(r ->> 'enrollment_code'));
    out_cie := public.register_student(p_institution, r ->> 'enrollment_code', r ->> 'full_name',
                 coalesce(r ->> 'education_level', 'other'), nullif(r ->> 'class_id','')::uuid);
    return next;
  end loop;
end;
$$;

create or replace function public.register_teacher(p_institution uuid, p_full_name text)
returns text language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_id uuid; v_cie text;
begin
  if not public.is_institution_manager(p_institution) then raise exception 'not_allowed'; end if;
  if not public.institution_is_active(p_institution) then raise exception 'institution_inactive'; end if;
  if length(trim(coalesce(p_full_name,''))) < 2 then raise exception 'invalid_name'; end if;
  v_id := public.issue_identity(p_full_name, 'teacher', p_institution);
  select cie into v_cie from public.student_identities where id = v_id;
  perform public.log_audit('register_teacher','student_identity', v_id::text, jsonb_build_object('institution_id', p_institution));
  return v_cie;
end;
$$;

create or replace function public.enroll_existing_student(
  p_cie text, p_institution uuid, p_enrollment_code text,
  p_education_level text default 'other', p_class_id uuid default null)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_identity public.student_identities%rowtype; v_code text := upper(trim(p_enrollment_code));
begin
  if not public.is_institution_manager(p_institution) then raise exception 'not_allowed'; end if;
  if not public.institution_is_active(p_institution) then raise exception 'institution_inactive'; end if;
  if (select count(*) from public.audit_log a where a.actor_id = (select auth.uid())
        and a.action = 'enroll_existing_student' and a.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'rate_limited';
  end if;
  perform public.log_audit('enroll_existing_student','institution', p_institution::text, '{}'::jsonb);
  if v_code !~ '^[A-Z0-9._-]{3,32}$' then return; end if;
  if p_education_level not in ('fundamental_1','fundamental_2','medio','tecnico','superior','other') then return; end if;
  if p_class_id is not null and not exists (select 1 from public.classes c where c.id = p_class_id and c.institution_id = p_institution) then return; end if;
  select * into v_identity from public.student_identities
    where cie = upper(trim(p_cie)) and holder_role = 'student' and user_id is not null;
  if found then
    begin
      insert into public.student_enrollments (student_id, institution_id, class_id, enrollment_code, education_level, status, created_by)
      values (v_identity.id, p_institution, p_class_id, v_code, p_education_level, 'pending', (select auth.uid()));
    exception when unique_violation then null;
    end;
  end if;
end;
$$;

create or replace function public.accept_enrollment(p_enrollment uuid)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_uid uuid := (select auth.uid()); v_e public.student_enrollments%rowtype;
begin
  select e.* into v_e from public.student_enrollments e
    join public.student_identities si on si.id = e.student_id
   where e.id = p_enrollment and si.user_id = v_uid and e.status = 'pending' for update of e;
  if not found then raise exception 'enrollment_not_found'; end if;
  if not public.institution_is_active(v_e.institution_id) then raise exception 'institution_inactive'; end if;

  update public.student_enrollments set status = 'transferred', end_date = current_date
   where student_id = v_e.student_id and status = 'active';
  update public.class_members set left_at = now()
   where user_id = v_uid and left_at is null
     and class_id in (select id from public.classes where institution_id is distinct from v_e.institution_id);
  update public.student_enrollments set status = 'active', start_date = current_date, activated_at = now() where id = v_e.id;
  update public.profiles set institution_id = v_e.institution_id where id = v_uid;
  if v_e.class_id is not null then
    insert into public.class_members (class_id, user_id, member_role) values (v_e.class_id, v_uid, 'student')
    on conflict (class_id, user_id) do update set left_at = null, joined_at = now();
  end if;
  perform public.log_audit('accept_enrollment','student_enrollment', p_enrollment::text, '{}'::jsonb);
end;
$$;

create or replace function public.reject_enrollment(p_enrollment uuid)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  update public.student_enrollments e set status = 'rejected', end_date = current_date
   from public.student_identities si
   where e.id = p_enrollment and si.id = e.student_id and si.user_id = (select auth.uid()) and e.status = 'pending';
  if not found then raise exception 'enrollment_not_found'; end if;
  perform public.log_audit('reject_enrollment','student_enrollment', p_enrollment::text, '{}'::jsonb);
end;
$$;

create or replace function public.end_enrollment(p_enrollment uuid, p_status text default 'ended')
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_e public.student_enrollments%rowtype; v_user uuid;
begin
  if p_status not in ('ended','revoked') then raise exception 'invalid_status'; end if;
  select * into v_e from public.student_enrollments where id = p_enrollment and status in ('pending','active') for update;
  if not found then raise exception 'enrollment_not_found'; end if;
  if not public.is_institution_manager(v_e.institution_id) then raise exception 'not_allowed'; end if;
  update public.student_enrollments set status = p_status, end_date = current_date where id = p_enrollment;
  if v_e.status = 'active' then
    select user_id into v_user from public.student_identities where id = v_e.student_id;
    if v_user is not null then
      update public.profiles set institution_id = null where id = v_user and institution_id = v_e.institution_id;
      update public.class_members set left_at = now()
       where user_id = v_user and left_at is null
         and class_id in (select id from public.classes where institution_id = v_e.institution_id);
    end if;
  end if;
  perform public.log_audit('end_enrollment','student_enrollment', p_enrollment::text, jsonb_build_object('status', p_status));
end;
$$;

-- ---- Primeiro acesso (service_role / Edge Function) ----
create or replace function public.activation_throttled(p_ip_hash text)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$ select (select count(*) from public.activation_attempts a
              where a.ip_hash = p_ip_hash and a.created_at > now() - interval '15 minutes') >= 10 $$;

create or replace function public.activation_log(p_ip_hash text, p_school_code text, p_success boolean)
returns void language sql security definer set search_path = public, extensions, pg_temp
as $$ insert into public.activation_attempts(ip_hash, school_code, success)
      values (p_ip_hash, left(p_school_code,10), p_success) $$;

-- [V3] login_throttled / login_log: contam tentativas com "códigos impossíveis" (CIE inexistente etc.)
create or replace function public.login_throttled(p_ip_hash text, p_school_code text)
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select (
    select count(*) from public.login_attempts la
    where la.ip_hash = p_ip_hash
      and la.school_code = upper(left(p_school_code, 10))
      and la.created_at > now() - interval '15 minutes'
  ) >= 10
$$;

create or replace function public.login_log(p_ip_hash text, p_school_code text, p_outcome text)
returns void language sql security definer set search_path = public, extensions, pg_temp
as $$
  insert into public.login_attempts(ip_hash, school_code, outcome)
  values (p_ip_hash, upper(left(p_school_code, 10)), p_outcome)
$$;

create or replace function public.activation_prepare(p_school_code text, p_enrollment_code text, p_cie text)
returns table (identity_id uuid, institution_id uuid, holder_role text, issued_name text)
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
begin
  if coalesce(trim(p_enrollment_code),'') <> '' then
    return query
      select si.id, i.id, si.holder_role, si.issued_name
      from public.student_enrollments e
      join public.student_identities si on si.id = e.student_id
      join public.institutions i on i.id = e.institution_id
      where i.code = upper(trim(p_school_code)) and e.enrollment_code = upper(trim(p_enrollment_code))
        and si.cie = upper(trim(p_cie)) and e.status = 'pending' and si.user_id is null
        and si.holder_role = 'student' and i.status <> 'suspended'
      limit 1;
  else
    return query
      select si.id, i.id, si.holder_role, si.issued_name
      from public.student_identities si
      join public.institutions i on i.id = si.pending_institution_id
      where i.code = upper(trim(p_school_code)) and si.cie = upper(trim(p_cie))
        and si.user_id is null and si.holder_role = 'teacher' and i.status <> 'suspended'
      limit 1;
  end if;
end;
$$;

create or replace function public.activation_complete(p_identity_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_i public.student_identities%rowtype; v_e public.student_enrollments%rowtype;
begin
  select * into v_i from public.student_identities where id = p_identity_id for update;
  if not found or v_i.user_id is not null then raise exception 'identity_unavailable'; end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then raise exception 'profile_missing'; end if;
  update public.student_identities set user_id = p_user_id where id = p_identity_id;

  if v_i.holder_role = 'student' then
    select * into v_e from public.student_enrollments
      where student_id = p_identity_id and status = 'pending' order by created_at limit 1 for update;
    if not found then raise exception 'enrollment_missing'; end if;
    update public.student_enrollments set status = 'active', start_date = current_date, activated_at = now() where id = v_e.id;
    update public.profiles set institution_id = v_e.institution_id, role = 'student', full_name = v_i.issued_name where id = p_user_id;
    if v_e.class_id is not null then
      insert into public.class_members (class_id, user_id, member_role) values (v_e.class_id, p_user_id, 'student')
      on conflict (class_id, user_id) do update set left_at = null, joined_at = now();
    end if;
  else
    update public.profiles set institution_id = v_i.pending_institution_id, role = 'teacher', full_name = v_i.issued_name where id = p_user_id;
  end if;
  insert into public.audit_log(actor_id, action, entity, entity_id, details)
  values (p_user_id, 'activation_complete', 'student_identity', p_identity_id::text, '{}'::jsonb);
end;
$$;

-- [V3] verificação de e-mail de contato (chamada por Edge Function)
create or replace function public.verify_contact_email(p_user_id uuid, p_code_hash text)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  -- A Edge Function valida o token enviado por e-mail e só então chama esta RPC.
  -- O "código" real nunca fica no banco; se quiser persistir hash do token, crie uma
  -- tabela email_verification_tokens com TTL curto.
  update public.private_contacts
     set verified_at = now()
   where user_id = p_user_id
     and verified_at is null;
  if not found then raise exception 'contact_not_found_or_already_verified'; end if;
  perform public.log_audit('verify_contact_email','private_contact', p_user_id::text, '{}'::jsonb);
end;
$$;

-- ---- Histórico ----
create or replace function public.set_history_sharing(p_record uuid, p_share boolean)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  update public.student_academic_history set shared_with_current_institution = p_share
   where id = p_record and student_id = public.my_identity_id() and visible_to_student;
  if not found then raise exception 'record_not_found'; end if;
  perform public.log_audit('set_history_sharing','academic_record', p_record::text, jsonb_build_object('share', p_share));
end;
$$;

create or replace function public.save_material_to_library(p_material uuid, p_folder uuid default null)
returns uuid language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_student uuid := public.my_identity_id(); v_asset uuid; v_id uuid;
begin
  if v_student is null then raise exception 'no_identity'; end if;
  if not public.can_view_material(p_material) then raise exception 'material_not_accessible'; end if;
  select asset_id into v_asset from public.library_materials where id = p_material;
  insert into public.student_library (student_id, asset_id, source_material_id, save_mode, folder_id)
  values (v_student, v_asset, p_material, 'reference', p_folder)
  on conflict (student_id, asset_id) do update set folder_id = excluded.folder_id
  returning id into v_id;
  return v_id;
end;
$$;

-- ---- Connect ----
create or replace function public.create_conversation(p_kind text, p_title text, p_member_ids uuid[])
returns uuid language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid()); v_inst uuid := public.my_institution_id();
  v_ids uuid[]; v_conv uuid; v_key text; v_other uuid;
begin
  if v_uid is null or v_inst is null then raise exception 'not_allowed'; end if;
  if public.my_role() = 'family' then raise exception 'not_allowed'; end if;
  select coalesce(array_agg(distinct u), '{}') into v_ids from unnest(p_member_ids) u where u <> v_uid;
  if exists (select 1 from unnest(v_ids) u where not exists (
      select 1 from public.profiles p where p.id = u and p.institution_id = v_inst)) then
    raise exception 'member_outside_institution';
  end if;
  if p_kind = 'direct' then
    if array_length(v_ids,1) is distinct from 1 then raise exception 'direct_requires_one_member'; end if;
    v_other := v_ids[1];
    v_key := least(v_uid::text, v_other::text) || ':' || greatest(v_uid::text, v_other::text);
    select id into v_conv from public.conversations where direct_key = v_key;
    if found then return v_conv; end if;
    insert into public.conversations (kind, direct_key, institution_id, created_by) values ('direct', v_key, v_inst, v_uid) returning id into v_conv;
  elsif p_kind = 'group' then
    if coalesce(array_length(v_ids,1),0) < 1 or array_length(v_ids,1) > 49 then raise exception 'invalid_group_size'; end if;
    insert into public.conversations (kind, title, institution_id, created_by) values ('group', trim(p_title), v_inst, v_uid) returning id into v_conv;
  else
    raise exception 'invalid_kind';
  end if;
  insert into public.conversation_members (conversation_id, user_id, member_role) values (v_conv, v_uid, 'admin');
  insert into public.conversation_members (conversation_id, user_id) select v_conv, u from unnest(v_ids) u;
  return v_conv;
end;
$$;

create or replace function public.add_conversation_member(p_conv uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_inst uuid := public.my_institution_id();
begin
  if not exists (select 1 from public.conversations c join public.conversation_members cm on cm.conversation_id = c.id
      where c.id = p_conv and c.kind = 'group' and cm.user_id = (select auth.uid()) and cm.member_role = 'admin' and cm.left_at is null) then
    raise exception 'not_allowed';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user and p.institution_id = v_inst) then raise exception 'member_outside_institution'; end if;
  if (select count(*) from public.conversation_members where conversation_id = p_conv and left_at is null) >= 50 then raise exception 'group_full'; end if;
  insert into public.conversation_members (conversation_id, user_id) values (p_conv, p_user)
  on conflict (conversation_id, user_id) do update set left_at = null, joined_at = now();
end;
$$;

create or replace function public.leave_conversation(p_conv uuid)
returns void language sql security definer set search_path = public, extensions, pg_temp
as $$ update public.conversation_members set left_at = now()
      where conversation_id = p_conv and user_id = (select auth.uid()) and left_at is null $$;

-- [V3] report_content bloqueia auto-denúncia
create or replace function public.report_content(p_type text, p_id uuid, p_reason text, p_description text default '')
returns uuid language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_uid uuid := (select auth.uid()); v_inst uuid; v_visible boolean; v_rid uuid; v_author uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if p_type not in ('post','comment','message','asset') then raise exception 'invalid_type'; end if;
  v_author := public.content_author(p_type, p_id);
  if v_author is not null and v_author = v_uid then raise exception 'cannot_report_own_content'; end if;
  v_visible := case p_type
    when 'post'    then public.can_view_post(p_id)
    when 'comment' then exists (select 1 from public.post_comments c where c.id = p_id and c.moderation_status = 'published' and public.can_view_post(c.post_id))
    when 'message' then exists (select 1 from public.messages m where m.id = p_id and public.is_conversation_member(m.conversation_id))
    when 'asset'   then public.can_access_asset(p_id)
  end;
  v_inst := public.content_institution(p_type, p_id);
  if not coalesce(v_visible, false) or v_inst is null then raise exception 'content_not_found'; end if;
  if (select count(*) from public.content_reports r where r.reporter_id = v_uid and r.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'rate_limited';
  end if;
  insert into public.content_reports (reporter_id, institution_id, content_type, content_id, reason, description)
  values (v_uid, v_inst, p_type, p_id, p_reason, left(coalesce(p_description,''), 2000))
  on conflict (reporter_id, content_type, content_id) where status in ('open','in_review') do nothing
  returning id into v_rid;
  return v_rid;
end;
$$;

create or replace function public.moderate_content(p_report uuid, p_action text, p_reason text default null)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_r public.content_reports%rowtype; v_new text;
begin
  select * into v_r from public.content_reports where id = p_report for update;
  if not found then raise exception 'report_not_found'; end if;
  if not public.is_institution_moderator(v_r.institution_id) then raise exception 'not_allowed'; end if;
  if p_action not in ('dismiss','keep','review','hide','remove','restore') then raise exception 'invalid_action'; end if;
  if p_action in ('hide','remove') and length(trim(coalesce(p_reason,''))) < 5 then raise exception 'reason_required'; end if;
  if public.content_author(v_r.content_type, v_r.content_id) = (select auth.uid()) then raise exception 'conflict_of_interest'; end if;

  v_new := case p_action when 'review' then 'under_review' when 'hide' then 'hidden' when 'remove' then 'removed'
                         when 'restore' then 'published' when 'keep' then 'published' else null end;
  if v_new is not null then
    if v_r.content_type = 'post' then update public.posts set moderation_status = v_new where id = v_r.content_id;
    elsif v_r.content_type = 'comment' then update public.post_comments set moderation_status = v_new where id = v_r.content_id;
    elsif v_r.content_type = 'message' then update public.messages set moderation_status = v_new where id = v_r.content_id;
    else update public.media_assets set moderation_status = v_new where id = v_r.content_id;
    end if;
  end if;
  update public.content_reports
     set status = case p_action when 'review' then 'in_review' when 'dismiss' then 'dismissed' else 'resolved' end,
         resolved_at = case when p_action = 'review' then null else now() end
   where id = p_report;
  insert into public.moderation_actions (report_id, moderator_id, institution_id, action, reason)
  values (p_report, (select auth.uid()), v_r.institution_id, p_action, left(p_reason, 2000));
  perform public.log_audit('moderate_content', v_r.content_type, v_r.content_id::text, jsonb_build_object('action', p_action));
end;
$$;

create or replace function public.get_global_feed(p_limit int default 20, p_before timestamptz default null)
returns table (post_id uuid, author_first_name text, institution_name text, body text,
               posted_at timestamptz, like_count bigint, comment_count bigint, liked_by_me boolean)
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
begin
  if not public.can_access_global() then raise exception 'global_not_allowed'; end if;
  return query
    select p.id, split_part(pr.full_name, ' ', 1), i.name, p.body, p.created_at,
           (select count(*) from public.post_likes l where l.post_id = p.id),
           (select count(*) from public.post_comments c where c.post_id = p.id and c.moderation_status = 'published'),
           exists (select 1 from public.post_likes l2 where l2.post_id = p.id and l2.user_id = (select auth.uid()))
    from public.posts p
    join public.profiles pr on pr.id = p.author_id
    join public.institutions i on i.id = p.institution_id
    where p.visibility = 'global' and p.moderation_status = 'published'
      and (p_before is null or p.created_at < p_before)
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

-- [V3] cleanup periódico (chamar via pg_cron)
create or replace function public.cleanup_security_tables(p_retention_days int default 90)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  delete from public.login_attempts      where created_at < now() - make_interval(days => p_retention_days);
  delete from public.activation_attempts where created_at < now() - make_interval(days => p_retention_days);
  delete from public.audit_log           where created_at < now() - make_interval(days => p_retention_days * 4)  -- 1 ano padrão
                                          and action not like 'auth_%';
  -- media_assets sem anexo há > 7 dias
  delete from public.media_assets m
   where m.created_at < now() - interval '7 days'
     and not exists (select 1 from public.activity_attachments   aa where aa.asset_id = m.id)
     and not exists (select 1 from public.submission_attachments sa where sa.asset_id = m.id)
     and not exists (select 1 from public.post_attachments       pa where pa.asset_id = m.id)
     and not exists (select 1 from public.message_attachments    ma where ma.asset_id = m.id)
     and not exists (select 1 from public.library_materials      lm where lm.asset_id = m.id)
     and not exists (select 1 from public.student_library        sl where sl.asset_id = m.id);
end;
$$;
-- select cron.schedule('newclass-cleanup', '0 3 * * *', $$select public.cleanup_security_tables()$$);

-- =====================================================================
-- 6. ROW LEVEL SECURITY
-- =====================================================================
alter table public.institutions enable row level security;
alter table public.profiles enable row level security;
alter table public.private_contacts enable row level security;
alter table public.student_identities enable row level security;
alter table public.classes enable row level security;
alter table public.class_members enable row level security;
alter table public.student_enrollments enable row level security;
alter table public.activities enable row level security;
alter table public.submissions enable row level security;
alter table public.media_assets enable row level security;
alter table public.upload_policies enable row level security;
alter table public.activity_attachments enable row level security;
alter table public.submission_attachments enable row level security;
alter table public.posts enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_attachments enable row level security;
alter table public.library_materials enable row level security;
alter table public.student_library_folders enable row level security;
alter table public.student_library enable row level security;
alter table public.student_academic_history enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_attachments enable row level security;
alter table public.institution_moderators enable row level security;
alter table public.content_reports enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.audit_log enable row level security;
alter table public.activation_attempts enable row level security;  -- sem políticas = ninguém (só service_role)
alter table public.login_attempts enable row level security;       -- idem

-- Instituições
drop policy if exists institutions_select_school on public.institutions;
create policy institutions_select_school on public.institutions for select to authenticated
  using (id = (select public.my_institution_id()) or (select public.is_platform_admin()));
drop policy if exists institutions_admin_manage on public.institutions;
create policy institutions_admin_manage on public.institutions for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

-- Perfis
drop policy if exists profiles_select_scope on public.profiles;
create policy profiles_select_scope on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.same_school_profile(id)));
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Contato privado
drop policy if exists contacts_owner on public.private_contacts;
create policy contacts_owner on public.private_contacts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Identidades
drop policy if exists identities_select on public.student_identities;
create policy identities_select on public.student_identities for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_platform_admin()) or (select public.institution_has_student(id)));

-- Turmas
drop policy if exists classes_select_scope on public.classes;
create policy classes_select_scope on public.classes for select to authenticated
  using (institution_id = (select public.my_institution_id())
         and ((select public.is_class_member(id)) or (select public.is_school_staff(institution_id))));
drop policy if exists classes_insert_staff on public.classes;
create policy classes_insert_staff on public.classes for insert to authenticated
  with check (institution_id = (select public.my_institution_id()) and (
    (select public.my_role()) in ('inst','admin') or (teacher_id = (select auth.uid()) and (select public.my_role()) = 'teacher')));
drop policy if exists classes_update_manager on public.classes;
create policy classes_update_manager on public.classes for update to authenticated
  using ((select public.can_manage_class(id))) with check ((select public.can_manage_class(id)));
drop policy if exists classes_delete_manager on public.classes;
create policy classes_delete_manager on public.classes for delete to authenticated
  using ((select public.can_manage_class(id)));

drop policy if exists class_members_select_scope on public.class_members;
create policy class_members_select_scope on public.class_members for select to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_class(class_id)));
drop policy if exists class_members_manage_staff on public.class_members;
create policy class_members_manage_staff on public.class_members for all to authenticated
  using ((select public.can_manage_class(class_id)))
  with check ((select public.can_manage_class(class_id)) and (select public.user_matches_class_school(class_id, user_id)));

-- Matrículas (leitura apenas; escrita via RPC)
drop policy if exists enrollments_select on public.student_enrollments;
create policy enrollments_select on public.student_enrollments for select to authenticated
  using (student_id = (select public.my_identity_id()) or (select public.is_platform_admin())
         or (select public.is_school_staff(institution_id)));

-- Atividades
drop policy if exists activities_select_members on public.activities;
create policy activities_select_members on public.activities for select to authenticated
  using ((select public.is_class_member(class_id)) or (select public.can_manage_class(class_id)));
drop policy if exists activities_insert_staff on public.activities;
create policy activities_insert_staff on public.activities for insert to authenticated
  with check ((select public.can_manage_class(class_id)) and author_id = (select auth.uid()));
drop policy if exists activities_update_staff on public.activities;
create policy activities_update_staff on public.activities for update to authenticated
  using ((select public.can_manage_class(class_id)) and author_id = (select auth.uid()))
  with check ((select public.can_manage_class(class_id)) and author_id = (select auth.uid()));
drop policy if exists activities_delete_staff on public.activities;
create policy activities_delete_staff on public.activities for delete to authenticated
  using ((select public.can_manage_class(class_id)));

-- Entregas
drop policy if exists submissions_select_scope on public.submissions;
create policy submissions_select_scope on public.submissions for select to authenticated
  using (student_id = (select auth.uid()) or exists (
    select 1 from public.activities a where a.id = activity_id and (select public.can_manage_class(a.class_id))));
drop policy if exists submissions_insert_self on public.submissions;
create policy submissions_insert_self on public.submissions for insert to authenticated
  with check (student_id = (select auth.uid()) and exists (
    select 1 from public.activities a where a.id = activity_id and (select public.is_class_member(a.class_id))));
drop policy if exists submissions_update_self on public.submissions;
create policy submissions_update_self on public.submissions for update to authenticated
  using (student_id = (select auth.uid()) and graded_at is null)
  with check (student_id = (select auth.uid()));

-- Arquivos
drop policy if exists media_select on public.media_assets;
create policy media_select on public.media_assets for select to authenticated
  using (uploader_id = (select auth.uid()) or (select public.can_access_asset(id)));
drop policy if exists media_insert_self on public.media_assets;
create policy media_insert_self on public.media_assets for insert to authenticated
  with check (uploader_id = (select auth.uid()));
drop policy if exists media_delete_self on public.media_assets;
create policy media_delete_self on public.media_assets for delete to authenticated
  using (uploader_id = (select auth.uid()) and not (select public.has_open_report('asset', id)));

drop policy if exists upload_policies_select on public.upload_policies;
create policy upload_policies_select on public.upload_policies for select to authenticated using (true);
drop policy if exists upload_policies_admin on public.upload_policies;
create policy upload_policies_admin on public.upload_policies for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

-- Anexos
drop policy if exists act_att_select on public.activity_attachments;
create policy act_att_select on public.activity_attachments for select to authenticated
  using (exists (select 1 from public.activities a where a.id = activity_id
         and ((select public.is_class_member(a.class_id)) or (select public.can_manage_class(a.class_id)))));
drop policy if exists act_att_insert on public.activity_attachments;
create policy act_att_insert on public.activity_attachments for insert to authenticated
  with check (exists (select 1 from public.activities a where a.id = activity_id and (select public.can_manage_class(a.class_id)))
              and (select public.asset_owned_by_me(asset_id, 'activity')));
drop policy if exists act_att_delete on public.activity_attachments;
create policy act_att_delete on public.activity_attachments for delete to authenticated
  using (exists (select 1 from public.activities a where a.id = activity_id and (select public.can_manage_class(a.class_id))));

drop policy if exists sub_att_select on public.submission_attachments;
create policy sub_att_select on public.submission_attachments for select to authenticated
  using (exists (select 1 from public.submissions s join public.activities a on a.id = s.activity_id
         where s.id = submission_id and (s.student_id = (select auth.uid()) or (select public.can_manage_class(a.class_id)))));
drop policy if exists sub_att_insert on public.submission_attachments;
create policy sub_att_insert on public.submission_attachments for insert to authenticated
  with check (exists (select 1 from public.submissions s where s.id = submission_id and s.student_id = (select auth.uid()) and s.graded_at is null)
              and (select public.asset_owned_by_me(asset_id, 'submission')));
drop policy if exists sub_att_delete on public.submission_attachments;
create policy sub_att_delete on public.submission_attachments for delete to authenticated
  using (exists (select 1 from public.submissions s where s.id = submission_id and s.student_id = (select auth.uid()) and s.graded_at is null));

-- Posts
drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts for select to authenticated
  using ((select public.post_visible_to_me(author_id, visibility, institution_id, class_id, moderation_status)));
drop policy if exists posts_insert on public.posts;
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = (select auth.uid())
    and (select public.my_role()) in ('student','teacher','inst')
    and (select public.my_institution_id()) is not null
    and (visibility <> 'global' or (select public.can_access_global()))
    and (visibility <> 'class' or (select public.is_class_member(class_id)) or (select public.can_manage_class(class_id))));
drop policy if exists posts_update_self on public.posts;
create policy posts_update_self on public.posts for update to authenticated
  using (author_id = (select auth.uid()) and moderation_status = 'published')
  with check (author_id = (select auth.uid()));
drop policy if exists posts_delete_self on public.posts;
create policy posts_delete_self on public.posts for delete to authenticated
  using (author_id = (select auth.uid()) and not (select public.has_open_report('post', id)));

drop policy if exists comments_select on public.post_comments;
create policy comments_select on public.post_comments for select to authenticated
  using (author_id = (select auth.uid()) or (select public.is_institution_moderator(institution_id))
         or (moderation_status = 'published' and (select public.can_view_post(post_id))));
drop policy if exists comments_insert on public.post_comments;
create policy comments_insert on public.post_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and (select public.can_view_post(post_id))
              and exists (select 1 from public.posts p where p.id = post_id and p.moderation_status = 'published'));
drop policy if exists comments_delete_self on public.post_comments;
create policy comments_delete_self on public.post_comments for delete to authenticated
  using (author_id = (select auth.uid()) and not (select public.has_open_report('comment', id)));

drop policy if exists likes_select on public.post_likes;
create policy likes_select on public.post_likes for select to authenticated
  using ((select public.can_view_post(post_id)));
drop policy if exists likes_insert on public.post_likes;
create policy likes_insert on public.post_likes for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.can_view_post(post_id)));
drop policy if exists likes_delete_self on public.post_likes;
create policy likes_delete_self on public.post_likes for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists post_att_select on public.post_attachments;
create policy post_att_select on public.post_attachments for select to authenticated
  using ((select public.can_view_post(post_id)));
drop policy if exists post_att_insert on public.post_attachments;
create policy post_att_insert on public.post_attachments for insert to authenticated
  with check (exists (select 1 from public.posts p where p.id = post_id and p.author_id = (select auth.uid()))
              and (select public.asset_owned_by_me(asset_id, 'post')));
drop policy if exists post_att_delete on public.post_attachments;
create policy post_att_delete on public.post_attachments for delete to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and p.author_id = (select auth.uid())));

-- Materiais
drop policy if exists materials_select on public.library_materials;
create policy materials_select on public.library_materials for select to authenticated
  using ((select public.can_view_material(id)));
drop policy if exists materials_insert on public.library_materials;
create policy materials_insert on public.library_materials for insert to authenticated
  with check (uploader_id = (select auth.uid()) and institution_id = (select public.my_institution_id())
    and (select public.asset_owned_by_me(asset_id, 'material'))
    and ((class_id is null and (select public.is_institution_manager(institution_id)))
      or (class_id is not null and (select public.can_manage_class(class_id))
          and exists (select 1 from public.classes c where c.id = class_id and c.institution_id = institution_id))));
drop policy if exists materials_update on public.library_materials;
create policy materials_update on public.library_materials for update to authenticated
  using (uploader_id = (select auth.uid()) or (select public.is_institution_manager(institution_id)))
  with check (uploader_id = (select auth.uid()) or (select public.is_institution_manager(institution_id)));
drop policy if exists materials_delete on public.library_materials;
create policy materials_delete on public.library_materials for delete to authenticated
  using (uploader_id = (select auth.uid()) or (select public.is_institution_manager(institution_id)));

-- Biblioteca pessoal
drop policy if exists lib_folders_owner on public.student_library_folders;
create policy lib_folders_owner on public.student_library_folders for all to authenticated
  using (student_id = (select public.my_identity_id())) with check (student_id = (select public.my_identity_id()));
drop policy if exists library_owner on public.student_library;
create policy library_owner on public.student_library for all to authenticated
  using (student_id = (select public.my_identity_id())) with check (student_id = (select public.my_identity_id()));

-- Histórico
drop policy if exists history_select on public.student_academic_history;
create policy history_select on public.student_academic_history for select to authenticated
  using (
    (student_id = (select public.my_identity_id()) and visible_to_student)
    or (select public.is_platform_admin())
    or (select public.is_school_staff(institution_id))
    or (shared_with_current_institution and exists (
          select 1 from public.student_enrollments e
          where e.student_id = student_academic_history.student_id and e.status = 'active'
            and e.institution_id = (select public.my_institution_id())
            and (select public.is_school_staff(e.institution_id)))));
drop policy if exists history_insert on public.student_academic_history;
create policy history_insert on public.student_academic_history for insert to authenticated
  with check ((select public.is_school_staff(institution_id)) and exists (
    select 1 from public.student_enrollments e
    where e.id = enrollment_id and e.student_id = student_id and e.institution_id = institution_id and e.status = 'active'));
drop policy if exists history_update on public.student_academic_history;
create policy history_update on public.student_academic_history for update to authenticated
  using ((select public.is_institution_manager(institution_id)))
  with check ((select public.is_institution_manager(institution_id)));

-- Connect
drop policy if exists conversations_select on public.conversations;
create policy conversations_select on public.conversations for select to authenticated
  using ((select public.is_conversation_member(id)));
drop policy if exists conv_members_select on public.conversation_members;
create policy conv_members_select on public.conversation_members for select to authenticated
  using ((select public.is_conversation_member(conversation_id)));
drop policy if exists conv_members_read_marker on public.conversation_members;
create policy conv_members_read_marker on public.conversation_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select to authenticated
  using (
    (moderation_status = 'published' and deleted_at is null and (select public.is_conversation_member(conversation_id)))
    or sender_id = (select auth.uid())
    or ((select public.is_institution_moderator(institution_id)) and (select public.has_open_report('message', id))));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and (select public.is_conversation_member(conversation_id)));
drop policy if exists messages_soft_delete on public.messages;
create policy messages_soft_delete on public.messages for update to authenticated
  using (sender_id = (select auth.uid())) with check (sender_id = (select auth.uid()));

drop policy if exists msg_att_select on public.message_attachments;
create policy msg_att_select on public.message_attachments for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and (select public.is_conversation_member(m.conversation_id))));
drop policy if exists msg_att_insert on public.message_attachments;
create policy msg_att_insert on public.message_attachments for insert to authenticated
  with check (exists (select 1 from public.messages m where m.id = message_id and m.sender_id = (select auth.uid()))
              and (select public.asset_owned_by_me(asset_id, 'message')));

-- Moderação
drop policy if exists moderators_select on public.institution_moderators;
create policy moderators_select on public.institution_moderators for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_institution_manager(institution_id)));
drop policy if exists moderators_manage on public.institution_moderators;
create policy moderators_manage on public.institution_moderators for all to authenticated
  using ((select public.is_institution_manager(institution_id))) with check ((select public.is_institution_manager(institution_id)));

drop policy if exists reports_select on public.content_reports;
create policy reports_select on public.content_reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_institution_moderator(institution_id)));
drop policy if exists mod_actions_select on public.moderation_actions;
create policy mod_actions_select on public.moderation_actions for select to authenticated
  using ((select public.is_institution_moderator(institution_id)));

drop policy if exists audit_admin_select on public.audit_log;
create policy audit_admin_select on public.audit_log for select to authenticated
  using ((select public.is_platform_admin()));

-- =====================================================================
-- 7. PRIVILÉGIOS (negar tudo, depois liberar só o necessário)
-- =====================================================================
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

grant usage on schema public to authenticated;

-- Tabelas (por coluna onde há risco de escalonamento)
grant select, insert, update, delete on public.institutions to authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, avatar_url, bio) on public.profiles to authenticated;
grant select, delete on public.private_contacts to authenticated;
grant insert (user_id, contact_email) on public.private_contacts to authenticated;
grant update (contact_email) on public.private_contacts to authenticated;
grant select on public.student_identities to authenticated;
grant select, delete on public.classes to authenticated;
grant insert (institution_id, name, subject, teacher_id) on public.classes to authenticated;
grant update (name, subject, teacher_id) on public.classes to authenticated;
grant select, delete on public.class_members to authenticated;
grant insert (class_id, user_id, member_role) on public.class_members to authenticated;
grant update (member_role, left_at) on public.class_members to authenticated;
grant select on public.student_enrollments to authenticated;
grant select, delete on public.activities to authenticated;
grant insert (class_id, author_id, title, description, due_at, points) on public.activities to authenticated;
grant update (title, description, due_at, points) on public.activities to authenticated;
grant select on public.submissions to authenticated;
grant insert (activity_id, student_id, text) on public.submissions to authenticated;
grant update (text) on public.submissions to authenticated;
grant select, delete on public.media_assets to authenticated;
grant insert (uploader_id, area, media_type, storage_path, external_url, original_filename, claimed_mime_type, file_size, checksum)
  on public.media_assets to authenticated;
grant select, insert, update, delete on public.upload_policies to authenticated;
grant select, delete on public.activity_attachments to authenticated;
grant insert (activity_id, asset_id, position) on public.activity_attachments to authenticated;
grant select, delete on public.submission_attachments to authenticated;
grant insert (submission_id, asset_id, position) on public.submission_attachments to authenticated;
grant select, delete on public.posts to authenticated;
grant insert (author_id, body, visibility, class_id) on public.posts to authenticated;
grant update (body) on public.posts to authenticated;
grant select, delete on public.post_comments to authenticated;
grant insert (post_id, author_id, body) on public.post_comments to authenticated;
grant select, delete on public.post_likes to authenticated;
grant insert (post_id, user_id) on public.post_likes to authenticated;
grant select, delete on public.post_attachments to authenticated;
grant insert (post_id, asset_id, position) on public.post_attachments to authenticated;
grant select, delete on public.library_materials to authenticated;
grant insert (institution_id, class_id, uploader_id, asset_id, title, description) on public.library_materials to authenticated;
grant update (title, description, status) on public.library_materials to authenticated;
grant select, delete on public.student_library_folders to authenticated;
grant insert (student_id, name) on public.student_library_folders to authenticated;
grant update (name) on public.student_library_folders to authenticated;
grant select, delete on public.student_library to authenticated;
grant insert (student_id, asset_id, folder_id) on public.student_library to authenticated;
grant update (folder_id) on public.student_library to authenticated;
grant select on public.student_academic_history to authenticated;
grant insert (student_id, institution_id, enrollment_id, academic_year, subject, record_type, score, description)
  on public.student_academic_history to authenticated;
grant update (score, description) on public.student_academic_history to authenticated;
grant select on public.conversations to authenticated;
grant select on public.conversation_members to authenticated;
grant update (last_read_at) on public.conversation_members to authenticated;
grant select on public.messages to authenticated;
grant insert (conversation_id, sender_id, body, kind) on public.messages to authenticated;
grant update (deleted_at) on public.messages to authenticated;
grant select on public.message_attachments to authenticated;
grant insert (message_id, asset_id, duration_seconds) on public.message_attachments to authenticated;
grant select, delete on public.institution_moderators to authenticated;
grant insert (institution_id, user_id) on public.institution_moderators to authenticated;
grant update (active) on public.institution_moderators to authenticated;
grant select on public.content_reports to authenticated;
grant select on public.moderation_actions to authenticated;
grant select on public.audit_log to authenticated;

-- Funções auxiliares (RLS usa)
grant execute on function
  public.my_role(), public.my_institution_id(), public.is_platform_admin(), public.institution_is_active(uuid),
  public.is_school_staff(uuid), public.is_institution_manager(uuid), public.is_institution_moderator(uuid),
  public.is_class_member(uuid), public.can_manage_class(uuid), public.same_school_profile(uuid),
  public.user_matches_class_school(uuid, uuid), public.my_identity_id(), public.my_cie(),
  public.institution_has_student(uuid), public.can_access_global(),
  public.post_visible_to_me(uuid, text, uuid, uuid, text), public.can_view_post(uuid), public.has_open_report(text, uuid),
  public.is_conversation_member(uuid), public.can_view_material(uuid), public.asset_owned_by_me(uuid, text),
  public.can_access_asset(uuid), public.library_item_available(uuid)
  to authenticated;

-- RPCs do app
grant execute on function
  public.grade_submission(uuid, numeric, text), public.admin_set_profile(uuid, uuid, text),
  public.register_student(uuid, text, text, text, uuid), public.register_students_bulk(uuid, jsonb),
  public.register_teacher(uuid, text), public.enroll_existing_student(text, uuid, text, text, uuid),
  public.accept_enrollment(uuid), public.reject_enrollment(uuid), public.end_enrollment(uuid, text),
  public.set_history_sharing(uuid, boolean), public.save_material_to_library(uuid, uuid),
  public.create_conversation(text, text, uuid[]), public.add_conversation_member(uuid, uuid),
  public.leave_conversation(uuid), public.report_content(text, uuid, text, text),
  public.moderate_content(uuid, text, text), public.get_global_feed(int, timestamptz)
  to authenticated;

-- [V3] resolve_login_email: anon pode chamar (é o ponto de entrada do login).
--       Retorna 0 linhas se matrícula/CIE não baterem. Combine com CAPTCHA + rate-limit do Edge.
grant execute on function public.resolve_login_email(text, text) to anon;

-- Somente service_role (Edge Functions): ativação, varredura, cleanup
grant execute on function
  public.activation_throttled(text), public.activation_log(text, text, boolean),
  public.activation_prepare(text, text, text), public.activation_complete(uuid, uuid),
  public.login_throttled(text, text), public.login_log(text, text, text),
  public.issue_identity(text, text, uuid), public.log_audit(text, text, text, jsonb),
  public.verify_contact_email(uuid, text), public.cleanup_security_tables(int)
  to service_role;

-- =====================================================================
-- 8. PADRÕES DE UPLOAD
-- =====================================================================
insert into public.upload_policies (area, media_type, max_bytes, allowed_mimes)
select a.area, t.media_type, t.max_bytes, t.mimes
from (values ('activity'),('submission'),('message'),('post'),('material')) as a(area)
cross join (values
  ('document', 20971520::bigint, array['application/pdf','text/plain',
     'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
     'application/vnd.openxmlformats-officedocument.presentationml.presentation']::text[]),
  ('image', 10485760::bigint, array['image/jpeg','image/png','image/webp','image/gif']::text[]),
  ('audio', 20971520::bigint, array['audio/mpeg','audio/mp4','audio/ogg','audio/webm','audio/wav']::text[]),
  ('video', 52428800::bigint, array['video/mp4','video/webm','video/quicktime']::text[]),
  ('link', 0::bigint, array[]::text[])
) as t(media_type, max_bytes, mimes)
on conflict (area, media_type) do nothing;

-- =====================================================================
-- 9. STORAGE
-- =====================================================================
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('newclass-media', 'newclass-media', false, 52428800, array[
    'application/pdf','text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg','image/png','image/webp','image/gif',
    'audio/mpeg','audio/mp4','audio/ogg','audio/webm','audio/wav',
    'video/mp4','video/webm','video/quicktime'])
  on conflict (id) do update set public = false,
    file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  drop policy if exists newclass_media_insert on storage.objects;
  create policy newclass_media_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'newclass-media'
      and (storage.foldername(name))[1] = 'quarantine'
      and (storage.foldername(name))[2] = (select auth.uid())::text);

  drop policy if exists newclass_media_select on storage.objects;
  create policy newclass_media_select on storage.objects for select to authenticated
    using (bucket_id = 'newclass-media' and exists (
      select 1 from public.media_assets m where m.storage_path = storage.objects.name and public.can_access_asset(m.id)));

  drop policy if exists newclass_media_delete_quarantine on storage.objects;
  create policy newclass_media_delete_quarantine on storage.objects for delete to authenticated
    using (bucket_id = 'newclass-media'
      and (storage.foldername(name))[1] = 'quarantine'
      and (storage.foldername(name))[2] = (select auth.uid())::text);
exception when others then
  raise notice 'Storage: configure bucket/políticas manualmente no Dashboard (%).', sqlerrm;
end $$;

-- =====================================================================
-- 10. CONTRATO DAS EDGE FUNCTIONS
-- =====================================================================
-- activate-account (POST: school_code, enrollment_code|null, cie, password)
--   1. ip_hash = hash_ip(ip, PEPPER). Se activation_throttled(ip_hash) => 429.
--   2. activation_prepare(...). Zero linhas => erro GENÉRICO "dados inválidos" (+ activation_log false).
--   3. Senha: mínimo 10 caracteres; validar HIBP.
--   4. auth.admin.createUser({ email: '<cie sem hífens, minúsculo>@newclass.local',
--        password, email_confirm: true }). O "código da escola" NÃO entra no e-mail.
--   5. activation_complete(identity_id, user_id). Se falhar: auth.admin.deleteUser (rollback).
--   6. activation_log(ip_hash, school_code, true).
-- login (usar resolve_login_email antes de chamar auth.signInWithPassword):
--   1. ip_hash = hash_ip(ip, PEPPER). Se login_throttled(ip_hash, school_code) => 429.
--   2. email = resolve_login_email(school_code, cie). Zero linhas => login_log(false) + erro genérico.
--   3. signInWithPassword(email, password). Falha => login_log(false).
--   4. Sucesso => login_log(true) + restaura profile via auth.js.
-- scan-media (webhook/fila): detecta MIME real, antimalware, moderação de conteúdo.
-- recover-account: usa private_contacts.contact_email VERIFICADO; resposta idêntica exista ou não a conta.
-- verify-contact-email: valida token enviado por e-mail e chama verify_contact_email().
-- Ative no Dashboard: Auth rate limits, CAPTCHA no login/primeiro acesso, HIBP, MFA para inst/admin, PITR/backups.
-- pg_cron: select cron.schedule('newclass-cleanup', '0 3 * * *', $$select public.cleanup_security_tables()$$);
--
-- NOTAS DE MIGRAÇÃO (banco existente)
--   * submissions.file_path e posts.media_path foram substituídos pelas tabelas *_attachments.
--   * Remova provision_user() e resolve_email_by_cie() se existirem; revogue execução de anon.
--   * institutions.code é NOT NULL: preencha antes de aplicar a restrição.
--   * class_members ganhou left_at: migre DELETE histórico para UPDATE left_at = now().
--   * content_reports: remova a unique antiga (reporter_id, content_type, content_id) e
--     substitua pelo índice parcial content_reports_open_uniq.
--   * Teste com 2 escolas, aluno do fundamental, aluno do médio, professor, inst, moderador e anon.
--
-- DECISÕES ASSUMIDAS (confirmar): sufixo CIE = 3 primeiras letras do nome (X completa);
--   Connect só entre pessoas da mesma instituição; biblioteca: 'reference' (material da escola) vs
--   'copy' (arquivo do aluno); histórico NÃO é compartilhado com a escola atual até o aluno autorizar;
--   transferência exige aceite do estudante; limites de upload são padrões editáveis;
--   e-mail sintético = <cie>@newclass.local (CIE é permanente, sobrevive a transferência).
-- =====================================================================


-- =====================================================================
-- MIGRAÇÃO: RPCs para as Edge Functions de activate-account e login
-- =====================================================================

-- 1) Apelido "público" para hash_ip, para as Edge Functions chamarem
--    sem depender do pepper no banco. O pepper fica em env var do Edge.
create or replace function public.hash_ip_with_pepper(p_ip text, p_pepper text)
returns text language sql immutable
as $$ select public.hash_ip(p_ip, p_pepper) $$;
revoke all on function public.hash_ip_with_pepper(text, text) from public, anon, authenticated;
grant execute on function public.hash_ip_with_pepper(text, text) to service_role;

-- 2) Devolve CIE mascarado + nome + instituição para a tela de confirmação
--    (o CIE completo NUNCA sai do servidor antes da confirmação de senha).
create or replace function public.activation_lookup_masked(
  p_school_code text,
  p_enrollment_code text
) returns table (
  masked_cie text,
  full_name text,
  institution_name text,
  institution_code text
)
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare v_code text := upper(trim(p_school_code));
        v_enr  text := upper(trim(p_enrollment_code));
begin
  if v_code = '' or v_enr = '' then return; end if;

  return query
    select
      -- formato AAA-***-BBB: mostra primeiro e último grupo, esconde o do meio
      substr(si.cie, 1, 3) || '-***-' || right(si.cie, 3) as masked_cie,
      si.issued_name,
      i.name,
      i.code
    from public.student_enrollments e
    join public.student_identities si on si.id = e.student_id
    join public.institutions i on i.id = e.institution_id
    where i.code = v_code
      and e.enrollment_code = v_enr
      and e.status = 'pending'
      and si.user_id is null
      and si.holder_role = 'student'
      and i.status <> 'suspended'
    limit 1;
end;
$$;
revoke all on function public.activation_lookup_masked(text, text) from public, anon, authenticated;
grant execute on function public.activation_lookup_masked(text, text) to service_role;

-- 3) Confirma o CIE completo (o aluno digitou) + retorna identity_id
--    Zero linhas = erro genérico (não vaza qual campo falhou).
create or replace function public.activation_confirm_cie(
  p_school_code text,
  p_enrollment_code text,
  p_cie text
) returns table (
  identity_id uuid,
  institution_id uuid,
  holder_role text,
  issued_name text
)
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
begin
  return query
    select si.id, i.id, si.holder_role, si.issued_name
    from public.student_enrollments e
    join public.student_identities si on si.id = e.student_id
    join public.institutions i on i.id = e.institution_id
    where i.code = upper(trim(p_school_code))
      and e.enrollment_code = upper(trim(p_enrollment_code))
      and si.cie = upper(trim(p_cie))
      and e.status = 'pending'
      and si.user_id is null
      and si.holder_role = 'student'
      and i.status <> 'suspended'
    limit 1;
end;
$$;
revoke all on function public.activation_confirm_cie(text, text, text) from public, anon, authenticated;
grant execute on function public.activation_confirm_cie(text, text, text) to service_role;

-- 4) Retorna id do profile para um auth.user (usado após createUser)
--    O trigger on_auth_user_created_newclass já cria o profile;
--    esta função só confirma que ele existe (fail-closed).
create or replace function public.ensure_profile_exists(p_user_id uuid)
returns uuid language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_id uuid;
begin
  select id into v_id from public.profiles where id = p_user_id;
  if v_id is null then
    raise exception 'profile_missing';
  end if;
  return v_id;
end;
$$;
revoke all on function public.ensure_profile_exists(uuid) from public, anon, authenticated;
grant execute on function public.ensure_profile_exists(uuid) to service_role;



insert into public.institutions (code, name, slug) values ('SO-123', 'Escola Modelo', 'so123');
select public.issue_identity('Maria Silva', 'student', (select id from public.institutions where code='SO-123'));
-- pegue o identity_id retornado e:
insert into public.student_enrollments (student_id, institution_id, enrollment_code, education_level, status)
values ('<identity_id>', (select id from public.institutions where code='SO-123'), '2025-0001', 'medio', 'pending');

-- =====================================================================
-- MIGRAÇÃO: RPCs para as Edge Functions de activate-account e login
-- =====================================================================

-- 1) Apelido "público" para hash_ip, para as Edge Functions chamarem
--    sem depender do pepper no banco. O pepper fica em env var do Edge.
create or replace function public.hash_ip_with_pepper(p_ip text, p_pepper text)
returns text language sql immutable
as $$ select public.hash_ip(p_ip, p_pepper) $$;
revoke all on function public.hash_ip_with_pepper(text, text) from public, anon, authenticated;
grant execute on function public.hash_ip_with_pepper(text, text) to service_role;

-- 2) Devolve CIE mascarado + nome + instituição para a tela de confirmação
--    (o CIE completo NUNCA sai do servidor antes da confirmação de senha).
create or replace function public.activation_lookup_masked(
  p_school_code text,
  p_enrollment_code text
) returns table (
  masked_cie text,
  full_name text,
  institution_name text,
  institution_code text
)
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare v_code text := upper(trim(p_school_code));
        v_enr  text := upper(trim(p_enrollment_code));
begin
  if v_code = '' or v_enr = '' then return; end if;

  return query
    select
      -- formato AAA-***-BBB: mostra primeiro e último grupo, esconde o do meio
      substr(si.cie, 1, 3) || '-***-' || right(si.cie, 3) as masked_cie,
      si.issued_name,
      i.name,
      i.code
    from public.student_enrollments e
    join public.student_identities si on si.id = e.student_id
    join public.institutions i on i.id = e.institution_id
    where i.code = v_code
      and e.enrollment_code = v_enr
      and e.status = 'pending'
      and si.user_id is null
      and si.holder_role = 'student'
      and i.status <> 'suspended'
    limit 1;
end;
$$;
revoke all on function public.activation_lookup_masked(text, text) from public, anon, authenticated;
grant execute on function public.activation_lookup_masked(text, text) to service_role;

-- 3) Confirma o CIE completo (o aluno digitou) + retorna identity_id
--    Zero linhas = erro genérico (não vaza qual campo falhou).
create or replace function public.activation_confirm_cie(
  p_school_code text,
  p_enrollment_code text,
  p_cie text
) returns table (
  identity_id uuid,
  institution_id uuid,
  holder_role text,
  issued_name text
)
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
begin
  return query
    select si.id, i.id, si.holder_role, si.issued_name
    from public.student_enrollments e
    join public.student_identities si on si.id = e.student_id
    join public.institutions i on i.id = e.institution_id
    where i.code = upper(trim(p_school_code))
      and e.enrollment_code = upper(trim(p_enrollment_code))
      and si.cie = upper(trim(p_cie))
      and e.status = 'pending'
      and si.user_id is null
      and si.holder_role = 'student'
      and i.status <> 'suspended'
    limit 1;
end;
$$;
revoke all on function public.activation_confirm_cie(text, text, text) from public, anon, authenticated;
grant execute on function public.activation_confirm_cie(text, text, text) to service_role;

-- 4) Retorna id do profile para um auth.user (usado após createUser)
--    O trigger on_auth_user_created_newclass já cria o profile;
--    esta função só confirma que ele existe (fail-closed).
create or replace function public.ensure_profile_exists(p_user_id uuid)
returns uuid language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_id uuid;
begin
  select id into v_id from public.profiles where id = p_user_id;
  if v_id is null then
    raise exception 'profile_missing';
  end if;
  return v_id;
end;
$$;
revoke all on function public.ensure_profile_exists(uuid) from public, anon, authenticated;
grant execute on function public.ensure_profile_exists(uuid) to service_role;