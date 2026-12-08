// @ts-nocheck
// activate-account — primeiro acesso NEWCLASS
// Fluxo em 2 etapas:
//   Etapa 1 (POST { step: "lookup", school_code, enrollment_code })
//     → retorna { masked_cie, full_name, institution_name, institution_code }
//   Etapa 2 (POST { step: "activate", school_code, enrollment_code, cie, password, full_name })
//     → cria auth.user, conclui ativação, retorna { ok: true }
//
// Segurança:
//  - IP hasheado com pepper (env IP_PEPPER). Nunca logamos IP puro.
//  - Throttle 10 tentativas / 15 min por IP (activation_throttled).
//  - Erros genéricos: qualquer falha de validação retorna a MESMA mensagem.
//  - service_role só existe aqui, nunca no front.
//  - Rollback: se activation_complete falhar, auth.admin.deleteUser(user_id).
//  - Senha nunca é logada; só o hash bcrypt fica no auth.users.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const IP_PEPPER = Deno.env.get("IP_PEPPER")!;
if (!SUPABASE_URL || !SERVICE_ROLE || !IP_PEPPER) {
  throw new Error("missing_env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, IP_PEPPER");
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const GENERIC_ERROR = "Dados inválidos. Confira escola, matrícula e CIE.";

function json(body: unknown, status = 200) {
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

function validatePassword(pw: string): string | null {
  if (typeof pw !== "string" || pw.length < 10) {
    return "A senha deve ter pelo menos 10 caracteres.";
  }
  if (pw.length > 200) return "A senha é muito longa.";
  return null;
}

function validateCie(cie: string): boolean {
  return /^[0-9]{3}-[0-9]{3}-[A-Z]{3}$/.test(cie);
}

function validateSchoolCode(code: string): boolean {
  return /^[A-Z]{2}-[0-9]{3}$/.test(code);
}

function validateEnrollment(code: string): boolean {
  return /^[A-Z0-9._-]{3,32}$/.test(code);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: GENERIC_ERROR }, 400);
  }

  const step = String(body?.step || "");
  const school_code = String(body?.school_code || "").trim().toUpperCase();
  const enrollment_code = String(body?.enrollment_code || "").trim().toUpperCase();

  if (!validateSchoolCode(school_code) || !validateEnrollment(enrollment_code)) {
    return json({ error: GENERIC_ERROR }, 400);
  }

  const ipHash = await hashIp(clientIp(req));

  // ---------- Etapa 1: lookup ----------
  if (step === "lookup") {
    const { data: throttled, error: tErr } = await admin.rpc("activation_throttled", {
      p_ip_hash: ipHash,
    });
    if (tErr) {
      console.error("activation_throttled:", tErr);
      return json({ error: "Serviço indisponível. Tente novamente." }, 503);
    }
    if (throttled) {
      return json({ error: "Muitas tentativas. Aguarde 15 minutos." }, 429);
    }

    const { data, error } = await admin.rpc("activation_lookup_masked", {
      p_school_code: school_code,
      p_enrollment_code: enrollment_code,
    });
    if (error) {
      console.error("activation_lookup_masked:", error);
      await admin.rpc("activation_log", { p_ip_hash: ipHash, p_school_code: school_code, p_success: false });
      return json({ error: "Serviço indisponível. Tente novamente." }, 503);
    }
    if (!data || data.length === 0) {
      await admin.rpc("activation_log", { p_ip_hash: ipHash, p_school_code: school_code, p_success: false });
      return json({ error: GENERIC_ERROR }, 200); // 200 para não vazar existência
    }

    const row = data[0];
    await admin.rpc("activation_log", { p_ip_hash: ipHash, p_school_code: school_code, p_success: true });
    return json({
      ok: true,
      masked_cie: row.masked_cie,
      full_name: row.full_name,
      institution_name: row.institution_name,
      institution_code: row.institution_code,
    });
  }

  // ---------- Etapa 2: activate ----------
  if (step === "activate") {
    const cie = String(body?.cie || "").trim().toUpperCase();
    const password = String(body?.password || "");
    const full_name = String(body?.full_name || "").trim().slice(0, 200);

    if (!validateCie(cie)) return json({ error: GENERIC_ERROR }, 400);
    const pwErr = validatePassword(password);
    if (pwErr) return json({ error: pwErr }, 400);
    if (full_name.length < 2) return json({ error: "Informe seu nome completo." }, 400);

    const { data: throttled } = await admin.rpc("activation_throttled", { p_ip_hash: ipHash });
    if (throttled) {
      return json({ error: "Muitas tentativas. Aguarde 15 minutos." }, 429);
    }

    // 1) Confirma CIE + matrícula e pega identity_id (0 linhas = erro genérico)
    const { data: conf, error: cErr } = await admin.rpc("activation_confirm_cie", {
      p_school_code: school_code,
      p_enrollment_code: enrollment_code,
      p_cie: cie,
    });
    if (cErr) {
      console.error("activation_confirm_cie:", cErr);
      return json({ error: "Serviço indisponível. Tente novamente." }, 503);
    }
    if (!conf || conf.length === 0) {
      await admin.rpc("activation_log", { p_ip_hash: ipHash, p_school_code: school_code, p_success: false });
      return json({ error: GENERIC_ERROR }, 400);
    }
    const identity = conf[0];
    const identity_id = identity.identity_id as string;

    // 2) Email sintético = <cie-limpo>@newclass.local
    //    CIE é permanente, sobrevive a transferência. Escola NÃO entra no email.
    const email = cie.toLowerCase().replace(/[^a-z0-9]/g, "") + "@newclass.local";

    // 3) Verifica duplicidade antes (fail-closed, mensagem genérica)
    const { data: existing, error: exErr } = await admin
      .from("student_identities")
      .select("user_id")
      .eq("id", identity_id)
      .maybeSingle();
    if (exErr) {
      console.error("identity fetch:", exErr);
      return json({ error: "Serviço indisponível. Tente novamente." }, 503);
    }
    if (!existing || existing.user_id) {
      await admin.rpc("activation_log", { p_ip_hash: ipHash, p_school_code: school_code, p_success: false });
      return json({ error: GENERIC_ERROR }, 400);
    }

    // 4) Cria usuário no Auth (senha em bcrypt, nunca chega ao banco em texto)
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name },
    });
    if (createErr) {
      // E-mail já existe? Não vazamos: mesma mensagem.
      console.error("createUser:", createErr);
      await admin.rpc("activation_log", { p_ip_hash: ipHash, p_school_code: school_code, p_success: false });
      return json({ error: GENERIC_ERROR }, 400);
    }
    const userId = created.user!.id;

    // 5) Conclui ativação (liga identity → user, ativa matrícula, cria class_member)
    try {
      const { data: profileId, error: pErr } = await admin.rpc("ensure_profile_exists", {
        p_user_id: userId,
      });
      if (pErr || !profileId) throw new Error("profile_missing");

      const { error: aErr } = await admin.rpc("activation_complete", {
        p_identity_id: identity_id,
        p_user_id: userId,
      });
      if (aErr) throw aErr;

      await admin.rpc("activation_log", { p_ip_hash: ipHash, p_school_code: school_code, p_success: true });
      return json({ ok: true });
    } catch (err) {
      console.error("activation_complete failed, rolling back:", err);
      // Rollback: apaga o auth.user criado. O trigger on delete cascade apaga o profile.
      try {
        await admin.auth.admin.deleteUser(userId);
      } catch (delErr) {
        console.error("rollback deleteUser:", delErr);
      }
      await admin.rpc("activation_log", { p_ip_hash: ipHash, p_school_code: school_code, p_success: false });
      return json({ error: "Não foi possível concluir a ativação. Tente novamente." }, 500);
    }
  }

  return json({ error: "invalid_step" }, 400);
});