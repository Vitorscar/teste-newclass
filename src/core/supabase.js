/* Cliente Supabase para o front-end. A anon/publishable key é pública por definição;
   segurança deve vir de RLS. Nunca coloque service_role/secret key neste arquivo. */
(() => {
  const cfg = window.NEWCLASS_SUPABASE_CONFIG || {};
  const sdk = window.supabase;
  const configured = Boolean(cfg.url && cfg.anonKey && sdk && typeof sdk.createClient === 'function');
  const client = configured
    ? sdk.createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
    : null;

  window.NC_SUPABASE = {
    client,
    passwordRecovery: false,
    isConfigured: () => Boolean(client),
    missingConfiguration: () => !cfg.url || !cfg.anonKey,
    getUser: async () => {
      if (!client) return null;
      const { data, error } = await client.auth.getUser();
      if (error) throw error;
      return data.user || null;
    }
  };
  if (client) {
    client.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') window.NC_SUPABASE.passwordRecovery = true;
    });
  }
})();
