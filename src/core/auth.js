/*
 * Serviço de autenticação NEWCLASS.
 * Requer o cliente Supabase inicializado em window.NC_SUPABASE.client.
 * As Edge Functions `login` e `activate-account` devem estar publicadas no Supabase.
 */
(() => {
  'use strict';

  const ALLOWED_ROLES = new Set(['student', 'teacher', 'inst', 'family', 'admin']);
  const PROFILE_COLUMNS = 'id, full_name, role, institution_id, avatar_url, bio';

  function getClient() {
    const client = window.NC_SUPABASE?.client;
    if (!client) throw new Error('SUPABASE_NOT_CONFIGURED');
    return client;
  }

  function getAppState() {
    return typeof S !== 'undefined' ? S : null;
  }

  function setDisplayName(profile) {
    if (typeof R === 'undefined' || !profile?.role || !profile?.full_name) return;
    if (R[profile.role]) R[profile.role].u = profile.full_name;
  }

  function applyProfile(profile) {
    const state = getAppState();
    if (!state) return;
    state.login = 0;
    state.role = profile.role;
    state.profile = profile;
    state.v = 'home';
    state.p = null;
    setDisplayName(profile);
  }

  function clearAppState() {
    const state = getAppState();
    if (!state) return;
    state.login = 1;
    state.profile = null;
    state.role = 'student';
  }

  function cleanString(value, fieldName, maxLength = 200) {
    if (typeof value !== 'string') throw new Error(`INVALID_${fieldName.toUpperCase()}`);
    const cleaned = value.trim();
    if (!cleaned || cleaned.length > maxLength) throw new Error(`INVALID_${fieldName.toUpperCase()}`);
    return cleaned;
  }

  function validatePassword(password) {
    if (typeof password !== 'string' || password.length < 10) {
      throw new Error('PASSWORD_TOO_SHORT');
    }
    if (password.length > 128) throw new Error('INVALID_PASSWORD');
    return password;
  }

  /* ---------- Edge Functions: invocação + tratamento de erro ---------- */

  async function readFunctionError(error) {
    const response = error?.context;

    if (response && typeof response.json === 'function') {
      try {
        const body = await response.json();

        if (typeof body?.error === 'string') {
          return body.error;
        }

        if (typeof body?.message === 'string') {
          return body.message;
        }
      } catch (_) {
        // Mantém a mensagem genérica.
      }
    }

    return error?.message || 'EDGE_FUNCTION_FAILED';
  }

  async function invokeFunction(name, body) {
    const client = getClient();
    if (!client.functions?.invoke) throw new Error('SUPABASE_FUNCTIONS_UNAVAILABLE');
    const { data, error } = await client.functions.invoke(name, { body });
    if (error) throw new Error(await readFunctionError(error));
    if (!data || typeof data !== 'object') throw new Error('INVALID_FUNCTION_RESPONSE');
    return data;
  }

  /* ---------- Perfil + sessão ---------- */

  async function loadProfile(userId) {
    if (typeof userId !== 'string' || !userId) throw new Error('AUTH_USER_MISSING');
    const client = getClient();
    const { data, error } = await client
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', userId)
      .maybeSingle();

    if (error) throw error;
    if (!data) throw new Error('PROFILE_NOT_PROVISIONED');
    if (!ALLOWED_ROLES.has(data.role)) throw new Error('INVALID_PROFILE_ROLE');
    return data;
  }

  async function discardSession(client) {
    try {
      await client.auth.signOut({ scope: 'local' });
    } catch (_) {
      // Não mascara o erro original.
    }
    clearAppState();
  }

  /* ---------- API pública ---------- */

  window.NEWCLASS_AUTH = {
    isConfigured() {
      return Boolean(window.NC_SUPABASE?.client);
    },

    async signIn(email, password) {
      const client = getClient();
      const cleanEmail = cleanString(email, 'email', 254).toLowerCase();
      if (typeof password !== 'string' || !password) throw new Error('INVALID_PASSWORD');

      const { data, error } = await client.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) throw error;

      try {
        const profile = await loadProfile(data.user?.id);
        applyProfile(profile);
        return profile;
      } catch (err) {
        await discardSession(client);
        throw err;
      }
    },

    /*
     * Restaura uma sessão já salva pelo Supabase. O perfil é sempre carregado
     * do banco; não se confia em papel/nome guardado apenas no navegador.
     */
    async restore() {
      const client = window.NC_SUPABASE?.client;
      if (!client) return false;

      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      const userId = data.session?.user?.id;
      if (!userId) return false;

      try {
        applyProfile(await loadProfile(userId));
        return true;
      } catch (err) {
        await discardSession(client);
        console.error('Sessão NEWCLASS sem perfil válido:', err);
        return false;
      }
    },

    async signOut() {
      const client = window.NC_SUPABASE?.client;
      if (client) {
        const { error } = await client.auth.signOut();
        if (error) throw error;
      }
      clearAppState();
      if (typeof draw === 'function') draw();
    },

    async resetPassword(email) {
      const client = getClient();
      const cleanEmail = cleanString(email, 'email', 254).toLowerCase();
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { error } = await client.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
      if (error) throw error;
    },

    async updatePassword(password) {
      const client = getClient();
      const safePassword = validatePassword(password);
      const { data, error } = await client.auth.updateUser({ password: safePassword });
      if (error) throw error;
      if (window.NC_SUPABASE) window.NC_SUPABASE.passwordRecovery = false;
      return data?.user ?? null;
    },

    async updateMyProfile(fields) {
      const client = getClient();
      const state = getAppState();
      if (!state?.profile?.id) throw new Error('AUTH_REQUIRED');
      if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
        throw new Error('INVALID_PROFILE_FIELDS');
      }

      const allowed = {};
      for (const key of ['full_name', 'avatar_url', 'bio']) {
        if (Object.prototype.hasOwnProperty.call(fields, key)) allowed[key] = fields[key];
      }
      if (Object.keys(allowed).length === 0) throw new Error('NO_ALLOWED_PROFILE_FIELDS');

      if ('full_name' in allowed && (typeof allowed.full_name !== 'string' || allowed.full_name.length > 200)) {
        throw new Error('INVALID_FULL_NAME');
      }
      if ('avatar_url' in allowed && allowed.avatar_url !== null &&
          (typeof allowed.avatar_url !== 'string' || allowed.avatar_url.length > 500 || !allowed.avatar_url.startsWith('https://'))) {
        throw new Error('INVALID_AVATAR_URL');
      }
      if ('bio' in allowed && (typeof allowed.bio !== 'string' || allowed.bio.length > 500)) {
        throw new Error('INVALID_BIO');
      }

      const { data, error } = await client
        .from('profiles')
        .update(allowed)
        .eq('id', state.profile.id)
        .select(PROFILE_COLUMNS)
        .single();
      if (error) throw error;

      state.profile = data;
      setDisplayName(data);
      return data;
    },

    /* ---------- Login / ativação via Supabase Edge Functions ---------- */

    async signInWithEdge({ school_code, cie, password } = {}) {
      const client = getClient();

      const schoolCode = cleanString(school_code, 'school_code', 10).toUpperCase();
      const studentCie = cleanString(cie, 'cie', 20).toUpperCase();

      if (typeof password !== 'string' || !password) {
        throw new Error('INVALID_PASSWORD');
      }

      const result = await invokeFunction('login', {
        school_code: schoolCode,
        cie: studentCie,
        password,
      });

      const accessToken = result.access_token;
      const refreshToken = result.refresh_token;

      if (typeof accessToken !== 'string' || typeof refreshToken !== 'string') {
        throw new Error('INVALID_LOGIN_RESPONSE');
      }

      const { data, error } = await client.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

      if (error) throw error;

      try {
        const profile = await loadProfile(data.session?.user?.id || data.user?.id);
        applyProfile(profile);
        return profile;
      } catch (err) {
        await discardSession(client);
        throw err;
      }
    },

    async activationLookup({ school_code, enrollment_code } = {}) {
      return invokeFunction('activate-account', {
        step: 'lookup',
        school_code: cleanString(school_code, 'school_code', 10).toUpperCase(),
        enrollment_code: cleanString(enrollment_code, 'enrollment_code', 32).toUpperCase(),
      });
    },

    /*
     * FIX: adiciona `full_name` ao destructuring e ao body.
     * Antes o `login.logic.js` passava `full_name`, mas o `auth.js` descartava
     * silenciosamente — a Edge Function recebia `undefined` e retornava
     * 400 "Informe seu nome completo."
     */
    async activationComplete({ school_code, enrollment_code, cie, password, full_name } = {}) {
      return invokeFunction('activate-account', {
        step: 'activate',
        school_code: cleanString(school_code, 'school_code', 10).toUpperCase(),
        enrollment_code: cleanString(enrollment_code, 'enrollment_code', 32).toUpperCase(),
        cie: cleanString(cie, 'cie', 20).toUpperCase(),
        password: validatePassword(password),
        full_name: cleanString(full_name, 'full_name', 200),
      });
    },
        /*
     * Cria conta (teacher/family/inst/admin) via Edge Function admin-provision.
     * Só funciona se o caller logado for admin.
     */
    async provisionAccount({ email, password, role, full_name, institution_code } = {}) {
      return invokeFunction('admin-provision', {
        email:            cleanString(email, 'email', 254).toLowerCase(),
        password:         validatePassword(password),
        role:             cleanString(role, 'role', 20).toLowerCase(),
        full_name:        cleanString(full_name, 'full_name', 200),
        institution_code: institution_code
          ? cleanString(institution_code, 'institution_code', 10).toUpperCase()
          : null,
      });
    },
        /*
     * Pré-cadastra alunos (sem auth.user). Gera CIE + matrícula pending.
     * Admin: usa institution_code. Inst: ignora (usa a própria).
     * Aceita 1 aluno { full_name, enrollment_code, education_level } ou
     * array { students: [...] } (até 200 por chamada).
     */
    async createStudents({ students, institution_code } = {}) {
      const payload = Array.isArray(students)
        ? { students, institution_code: institution_code || null }
        : { students: [students], institution_code: institution_code || null };
      return invokeFunction('admin-create-student', payload);
    },
    /*
     * O backend deve responder genericamente, sem revelar se o CIE existe
     * nem se há e-mail de recuperação cadastrado.
     */
    async requestPasswordResetByCie({ school_code, cie } = {}) {
      await invokeFunction('login', {
        mode: 'reset',
        school_code: cleanString(school_code, 'school_code', 10).toUpperCase(),
        cie: cleanString(cie, 'cie', 20).toUpperCase(),
      });
      return true;
    },
  };
})();
