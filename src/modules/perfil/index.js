/* ============================================================================
   Perfil — 100% Supabase (S.profile + NC_REPOSITORY)
   ============================================================================ */

/* ---------- Helpers de apresentação ---------- */

function slugFromName(name) {
  const base = (name || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return base || 'estudante';
}

function roleLabelFromRole(role) {
  return ({
    student: 'Estudante',
    teacher: 'Professor',
    family:  'Responsável',
    inst:    'Instituição',
    admin:   'Administrador',
  })[role] || 'Usuário';
}

/* ---------- Página principal ---------- */

function perfil() {
  if (!S.profile) {
    return empty('Faça login para ver seu perfil.');
  }

  const p       = S.profile;
  const name    = (p.full_name || 'Estudante').trim();
  const initial = (name[0] || 'E').toUpperCase();
  const handle  = slugFromName(name);
  const bio     = p.bio || '';
  const avatar  = p.avatar_url || '';
  const roleLabel = roleLabelFromRole(p.role);
  const posts   = S._profilePosts;

  /* dispara carregamento assíncrono (uma vez) */
  if (posts === undefined && !S._profileLoading) {
    S._profileLoading = true;
    loadProfilePosts();
  }

  return `<div class="tt-profile">
    <div class="tt-cover" aria-label="Banner NEWCLASS"></div>
    <div class="tt-head">
      <div class="tt-identity">
        <div class="tt-avatar" ${avatar ? `style="background-image:url('${avatar.replace(/'/g, "\\'")}');background-size:cover;background-position:center;color:transparent"` : ''}>${avatar ? '' : initial}</div>
        <div class="tt-actions">
          <span class="btn gh tt-edit" onclick="edit()">Editar perfil</span>
          <span class="btn gh" onclick="toast('Compartilhamento interno disponível')">↗ Compartilhar</span>
        </div>
      </div>

      <div class="tt-name">${escapeHtml(name)} ${chip('ok', '✓ Verificado')}</div>
      <div class="tt-handle">@${handle} · ${roleLabel}</div>

      <div class="tt-stats">
        <span><b>${posts === undefined ? '…' : posts.length}</b> publicações</span>
        <span><b>—</b> conexões</span>
        <span><b>—</b> grupos</span>
      </div>

      <p style="margin:0">${bio ? escapeHtml(bio) : 'Sem biografia ainda.'}</p>

      <div class="tt-divider"></div>
      <div class="tt-tabs"><span>▦ Publicações</span></div>
    </div>

    <div class="tt-videos" id="profile-posts">
      ${renderProfilePosts(posts)}
    </div>

    <div class="tt-lower">
      <div class="card">
        <h3>Privacidade</h3>
        ${renderPrivacyRows()}
        <p class="sub" style="font-size:11px">Seu nome real fica vinculado ao cadastro institucional e visível à escola.</p>
      </div>
      <div class="card">
        <h3>Conquistas</h3>
        <p class="sub" style="margin:0">Em breve.</p>
      </div>
    </div>

    <p class="tt-safe">Perfil escolar privado · publicações visíveis somente para a comunidade autorizada da escola.</p>

    <button class="tt-plus" aria-label="Criar conteúdo" onclick="toggleProfileMenu()">+</button>
    ${S.profileMenu ? `<div class="tt-menu">
      <button onclick="profileCompose('post')">✍️ Criar publicação</button>
      <button onclick="profileCompose('video')">🎬 Publicar vídeo</button>
      <button onclick="profileCompose('message')">💬 Enviar mensagem</button>
    </div>` : ''}
  </div>`;
}

VW.student.perfil = perfil;

/* ---------- Posts: carregamento + render ---------- */

async function loadProfilePosts() {
  try {
    if (!window.NC_REPOSITORY?.listPosts) {
      throw new Error('REPOSITORY_UNAVAILABLE');
    }
    const all = await NC_REPOSITORY.listPosts({ limit: 50 });
    const myId = S.profile?.id;
    S._profilePosts = myId
      ? (all || []).filter(p => p.author_id === myId)
      : (all || []);
  } catch (err) {
    console.error('[perfil] loadProfilePosts:', err);
    S._profilePosts = [];
  } finally {
    S._profileLoading = false;
    if (S.v === 'perfil') draw();
  }
}

function renderProfilePosts(posts) {
  if (posts === undefined) {
    return `<div class="card" style="text-align:center;padding:32px">
      <div class="sub">Carregando publicações…</div>
    </div>`;
  }
  if (!posts.length) {
    return empty('Você ainda não publicou. Use o botão + para criar seu primeiro conteúdo!');
  }
  return posts.map(renderProfilePost).join('');
}

function renderProfilePost(p) {
  const body = p.body || '';
  const commentsCount = p.post_comments?.[0]?.count || 0;
  const likesCount    = p.post_likes?.[0]?.count || 0;
  const date = p.created_at ? new Date(p.created_at).toLocaleDateString('pt-BR') : '';

  return `<div class="tt-video">
    <div class="tt-play">${p.media_path ? '🖼️' : '📝'}</div>
    <div class="tt-video-content">
      <div class="tt-caption">${escapeHtml(body)}</div>
      <div class="tt-views">${likesCount} curtidas · ${commentsCount} comentários${date ? ' · ' + date : ''}</div>
      <div class="tt-interactions">
        <button onclick="likeProfilePost('${p.id}')">🤍 Curtir</button>
        <button onclick="toast('Comentários em breve')">💬 ${commentsCount}</button>
        <button onclick="toast('Compartilhado na comunidade escolar')">↗</button>
      </div>
    </div>
  </div>`;
}

async function likeProfilePost(postId) {
  try {
    if (!window.NC_REPOSITORY?.setLike) throw new Error('REPOSITORY_UNAVAILABLE');
    await NC_REPOSITORY.setLike(postId, true);
    toast('Curtido');
    S._profilePosts = undefined;
    draw();
  } catch (err) {
    console.error('[perfil] likeProfilePost:', err);
    toast('Não foi possível curtir.');
  }
}

/* ---------- Menu "Criar" ---------- */

function toggleProfileMenu() {
  S.profileMenu = !S.profileMenu;
  draw();
}

function profileCompose(kind) {
  S.profileMenu = false;

  if (kind === 'message') {
    return toast('Mensagens diretas em breve.');
  }
  if (kind === 'video') {
    return toast('Upload de vídeo em breve. Use texto por enquanto.');
  }

  modal(`<h3>Criar publicação</h3>
    <p class="sub">Compartilhe uma ideia, conquista ou atualização com a comunidade escolar.</p>
    <label class="l">Texto da publicação</label>
    <textarea class="fi" id="pftx" rows="5" maxlength="500" placeholder="O que você quer compartilhar?"></textarea>
    <br><br>
    <span class="btn" onclick="publishProfile('post')">Publicar</span>
    <span class="btn gh" onclick="cm()">Cancelar</span>`);
}

async function publishProfile(kind) {
  const tx = ($('#pftx')?.value || '').trim();
  if (!tx) return toast('Adicione uma legenda antes de publicar');
  if (kind === 'video') return toast('Upload de vídeo em breve.');

  if (!window.NC_REPOSITORY?.createPost) {
    return toast('Publicação indisponível. Contate o administrador.');
  }

  try {
    await NC_REPOSITORY.createPost({ body: tx });
    cm();
    toast('Publicação criada ✅');
    S._profilePosts = undefined;
    draw();
  } catch (err) {
    console.error('[perfil] publishProfile:', err);
    toast('Não foi possível publicar. Tente novamente.');
  }
}

/* ---------- Editar perfil ---------- */

function edit() {
  const p = S.profile || {};
  modal(`<h3>Editar perfil</h3>
    <label class="l">Nome completo</label>
    <input class="fi" id="en" maxlength="200" value="${escapeAttr(p.full_name || '')}">
    <label class="l">Biografia</label>
    <textarea class="fi" id="eb" rows="3" maxlength="500">${escapeHtml(p.bio || '')}</textarea>
    <p class="sub" style="font-size:11px">Foto e capa passam por moderação antes de aparecer.</p>
    <span class="btn" onclick="saveP()">Salvar</span>
    <span class="btn gh" onclick="cm()">Cancelar</span>`);
}

async function saveP() {
  const newName = ($('#en')?.value || '').trim();
  const newBio  = ($('#eb')?.value || '').trim();

  if (!newName || newName.length < 2) return toast('Informe seu nome completo.');
  if (newName.length > 200) return toast('Nome muito longo (máx. 200).');
  if (newBio.length > 500) return toast('Biografia muito longa (máx. 500).');

  if (!window.NEWCLASS_AUTH?.updateMyProfile) {
    return toast('Edição indisponível. Contate o administrador.');
  }

  try {
    const updated = await NEWCLASS_AUTH.updateMyProfile({
      full_name: newName,
      bio: newBio,
    });
    S.profile = updated;
    cm();
    toast('Perfil atualizado ✅');
    draw();
  } catch (err) {
    console.error('[perfil] saveP:', err);
    toast('Não foi possível salvar. Tente novamente.');
  }
}

/* ---------- Privacidade (local — schema não tem essa coluna) ---------- */

function renderPrivacyRows() {
  if (!S._privacy) S._privacy = { marca: true, busca: true, dm: true };
  const prefs = S._privacy;

  return [
    ['marca', 'Permitir que colegas me marquem'],
    ['busca', 'Aparecer na busca da escola'],
    ['dm',    'Receber mensagens de colegas'],
  ].map(([key, label]) => {
    const on = prefs[key] !== false;
    return `<div class="row">
      <div class="gr">${label}</div>
      <span class="btn sm ${on ? '' : 'gh'}" onclick="togglePrivacy('${key}')">${on ? 'Ativado' : 'Desativado'}</span>
    </div>`;
  }).join('');
}

function togglePrivacy(key) {
  if (!S._privacy) S._privacy = { marca: true, busca: true, dm: true };
  const current = S._privacy[key] !== false;
  S._privacy[key] = !current;
  draw();
}

/* ---------- Utilidades de escape ---------- */

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}
function escapeAttr(s) {
  return String(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}