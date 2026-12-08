/* Serviço de autenticação para o protótipo NEWCLASS. Requer schema.sql e RLS. */
(() => {
  const db = () => window.NC_SUPABASE?.client;
  const allowedRoles = new Set(['student', 'teacher', 'inst', 'family', 'admin']);

  async function loadProfile(userId) {
    const client = db();
    const { data, error } = await client.from('profiles')
      .select('id, full_name, role, institution_id, avatar_url, bio')
      .eq('id', userId).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('PROFILE_NOT_PROVISIONED');
    if (!allowedRoles.has(data.role)) throw new Error('INVALID_PROFILE_ROLE');
    return data;
  }

  function applyProfile(profile) {
    if (typeof S === 'undefined') return;
    S.login = 0;
    S.role = profile.role;
    S.profile = profile;
    if (profile.full_name && R[profile.role]) R[profile.role].u = profile.full_name;
    S.v = 'home';
    S.p = null;
  }

  const fnUrl = (name) => `${window.NC_SUPABASE?.url}/functions/v1/${name}`;

  window.NEWCLASS_AUTH = {
    isConfigured: () => Boolean(db()),

    async signIn(email, password) {
      const client = db();
      if (!client) throw new Error('SUPABASE_NOT_CONFIGURED');
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      try {
        const profile = await loadProfile(data.user.id);
        applyProfile(profile);
        return profile;
      } catch (profileError) {
        await client.auth.signOut();
        throw profileError;
      }
    },

    async restore() {
      const client = db();
      if (!client) return false;
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      const user = data.session?.user;
      if (!user) return false;
      try {
        applyProfile(await loadProfile(user.id));
        return true;
      } catch (profileError) {
        await client.auth.signOut();
        console.error('Sessão sem perfil NEWCLASS válido:', profileError);
        return false;
      }
    },

    async signOut() {
      const client = db();
      if (client) {
        const { error } = await client.auth.signOut();
        if (error) throw error;
      }
      if (typeof S !== 'undefined') {
        S.login = 1;
        S.profile = null;
        S.role = 'student';
      }
      if (typeof draw === 'function') draw();
    },

    async resetPassword(email) {
      const client = db();
      if (!client) throw new Error('SUPABASE_NOT_CONFIGURED');
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
    },

    async updatePassword(password) {
      const client = db();
      if (!client) throw new Error('SUPABASE_NOT_CONFIGURED');
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      window.NC_SUPABASE.passwordRecovery = false;
    },

    async updateMyProfile(fields) {
      const client = db();
      if (!client || typeof S === 'undefined' || !S.profile?.id) throw new Error('AUTH_REQUIRED');
      const allowed = {};
      for (const key of ['full_name', 'avatar_url', 'bio']) {
        if (Object.prototype.hasOwnProperty.call(fields, key)) allowed[key] = fields[key];
      }
      const { data, error } = await client.from('profiles').update(allowed)
        .eq('id', S.profile.id)
        .select('id, full_name, role, institution_id, avatar_url, bio').single();
      if (error) throw error;
      S.profile = data;
      if (data.full_name && R[data.role]) R[data.role].u = data.full_name;
      return data;
    },

    /* ---------- Login / ativação via Edge Functions ---------- */

    async signInWithEdge({ school_code, cie, password }) {
      const client = db();
      if (!client) throw new Error('SUPABASE_NOT_CONFIGURED');
      const res = await fetch(fnUrl('login'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ school_code, cie, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'login_failed');
      const { error } = await client.auth.setSession({
        access_token: body.access_token,
        refresh_token: body.refresh_token,
      });
      if (error) throw error;
      const profile = await loadProfile(body.user_id);
      applyProfile(profile);
      return profile;
    },

    async activationLookup({ school_code, enrollment_code }) {
      const res = await fetch(fnUrl('activate-account'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ step: 'lookup', school_code, enrollment_code }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429) throw new Error('rate_limited');
        throw new Error(body?.error || 'lookup_failed');
      }
      return body;
    },

    async activationComplete({ school_code, enrollment_code, cie, password, full_name }) {
      const res = await fetch(fnUrl('activate-account'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          step: 'activate',
          school_code, enrollment_code, cie, password, full_name,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429) throw new Error('rate_limited');
        throw new Error(body?.error || 'activation_failed');
      }
      return body;
    },

    async requestPasswordResetByCie({ school_code, cie }) {
      const res = await fetch(fnUrl('login'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'reset', school_code, cie }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'reset_failed');
      }
    },
  };
})();