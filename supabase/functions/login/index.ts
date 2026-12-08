// @ts-nocheck
// login — autenticação NEWCLASS por CIE + senha
// ... (resto do arquivo igual)

// login — autenticação NEWCLASS por CIE + senha
//
// Rotas (mesmo endpoint, discriminadas por `mode`):
//   POST { school_code, cie, password }              → login normal
//   POST { mode: "reset", school_code, cie }         → solicita redefinição de senha
//
// Resposta do login:
//   { ok: true, access_token, refresh_token, expires_in, user_id }
// Resposta do reset:
//   { ok: true }  (SEMPRE 200, mesmo se email não existir — anti-enumeração)
//
// Segurança:
//  - Throttle 10 tentativas / 15 min por (ip_hash, school_code).
//  - resolve_login_email valida matrícula ativa + escola ativa + CIE.
//    Zero linhas = erro genérico (não revela se escola ou CIE errou).
//  - login_log registra { ok | invalid_credentials | throttled }.
//  - service_role só aqui. O JWT devolvido é do signInWithPassword (usuário real).
//  - Não logamos senha nem IP puro.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// O Supabase injeta SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY automaticamente.
// SUPABASE_ANON_KEY também é injetado em Edge Functions por padrão.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const IP_PEPPER = Deno.env.get("IP_PEPPER")!;

if (!SUPABASE_URL || !SERVICE_ROLE || !ANON_KEY || !IP_PEPPER) {
  throw new Error("missing_env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, IP_PEPPER");
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const authClient = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const GENERIC_ERROR = "Escola, CIE ou senha inválidos.";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json" },
  });
}

function clientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("cf-connecting-ip") ||
    "0.0.0.0"
  );
}

async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(`${ip}|${IP_PEPPER}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

type LoginBody = {
  mode?: "reset";
  school_code?: string;
  cie?: string;
  password?: string;
  redirect_to?: string;
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body: LoginBody;
  try {
    body = await req.json();
  } catch {
    return json({ error: GENERIC_ERROR }, 400);
  }

  const ipHash = await hashIp(clientIp(req));

  // -------------------------------------------------------------------
  // MODO RESET — solicita email de redefinição de senha por CIE.
  // Sempre retorna 200 (anti-enumeração). Não conta no throttle de login
  // porque é chamado uma vez por clique em "Esqueceu?" (o throttle de
  // login é para tentativas de adivinhar senha, não para pedir link).
  // -------------------------------------------------------------------
  if (body?.mode === "reset") {
    const school_code = String(body?.school_code || "").trim().toUpperCase();
    const cie = String(body?.cie || "").trim().toUpperCase();

    // Validação silenciosa: se inválido, retorna 200 mesmo assim.
    if (/^[A-Z]{2}-[0-9]{3}$/.test(school_code) && /^[0-9]{3}-[0-9]{3}-[A-Z]{3}$/.test(cie)) {
      const { data: emailRows, error: rErr } = await admin.rpc("resolve_login_email", {
        p_school_code: school_code,
        p_cie: cie,
      });
      if (!rErr && emailRows && emailRows.length > 0) {
        const email = emailRows[0] as unknown as string;
        const redirectTo = String(
          body?.redirect_to || `${SUPABASE_URL}/`
        ).slice(0, 500);
        try {
          await admin.auth.resetPasswordForEmail(email, { redirectTo });
        } catch (err) {
          console.error("resetPasswordForEmail:", err);
          // não vaza para o cliente
        }
      }
    }

    return json({ ok: true });
  }

  // -------------------------------------------------------------------
  // LOGIN NORMAL
  // -------------------------------------------------------------------
  const school_code = String(body?.school_code || "").trim().toUpperCase();
  const cie = String(body?.cie || "").trim().toUpperCase();
  const password = String(body?.password || "");

  if (!/^[A-Z]{2}-[0-9]{3}$/.test(school_code)) return json({ error: GENERIC_ERROR }, 400);
  if (!/^[0-9]{3}-[0-9]{3}-[A-Z]{3}$/.test(cie)) return json({ error: GENERIC_ERROR }, 400);
  if (password.length < 1) return json({ error: GENERIC_ERROR }, 400);

  // 1) Throttle ANTES de qualquer lookup
  const { data: throttled, error: tErr } = await admin.rpc("login_throttled", {
    p_ip_hash: ipHash,
    p_school_code: school_code,
  });
  if (tErr) {
    console.error("login_throttled:", tErr);
    return json({ error: "Serviço indisponível. Tente novamente." }, 503);
  }
  if (throttled) {
    await admin.rpc("login_log", { p_ip_hash: ipHash, p_school_code: school_code, p_outcome: "throttled" });
    return json({ error: "Muitas tentativas. Aguarde 15 minutos." }, 429);
  }

  // 2) Resolve email = <cie-limpo>@newclass.local SE escola+matrícula+CIE baterem
  const { data: emailRows, error: rErr } = await admin.rpc("resolve_login_email", {
    p_school_code: school_code,
    p_cie: cie,
  });
  if (rErr) {
    console.error("resolve_login_email:", rErr);
    return json({ error: "Serviço indisponível. Tente novamente." }, 503);
  }
  if (!emailRows || emailRows.length === 0) {
    await admin.rpc("login_log", { p_ip_hash: ipHash, p_school_code: school_code, p_outcome: "invalid_credentials" });
    return json({ error: GENERIC_ERROR }, 401);
  }
  const email = emailRows[0] as unknown as string;

  // 3) signInWithPassword
  const { data: signIn, error: signErr } = await authClient.auth.signInWithPassword({
    email,
    password,
  });
  if (signErr || !signIn.session) {
    await admin.rpc("login_log", { p_ip_hash: ipHash, p_school_code: school_code, p_outcome: "invalid_credentials" });
    return json({ error: GENERIC_ERROR }, 401);
  }

  // 4) Sucesso
  await admin.rpc("login_log", { p_ip_hash: ipHash, p_school_code: school_code, p_outcome: "ok" });

  return json({
    ok: true,
    access_token: signIn.session.access_token,
    refresh_token: signIn.session.refresh_token,
    expires_in: signIn.session.expires_in,
    user_id: signIn.user.id,
  });
});