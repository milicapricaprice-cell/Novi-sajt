// MILICA GELUK - FOOTBALL TIPS
// Supabase Edge Function "api" - zamena za bivsu Netlify funkciju.
// Tajne vrednosti (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) Supabase dodaje automatski.
// Opciono: ADMIN_EMAIL (email koji pri registraciji odmah dobija admin ulogu).

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json; charset=utf-8" },
  });

const encoder = new TextEncoder();
const toB64 = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer)));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

const ITERATIONS = 100000;

async function hashPassword(password: string, saltB64?: string): Promise<string> {
  const salt = saltB64 ? fromB64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as unknown as BufferSource, iterations: ITERATIONS, hash: "SHA-256" },
    key,
    256,
  );
  return `pbkdf2$${ITERATIONS}$${toB64(salt)}$${toB64(bits)}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const candidate = await hashPassword(password, parts[2]);
  if (candidate.length !== stored.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) diff |= candidate.charCodeAt(i) ^ stored.charCodeAt(i);
  return diff === 0;
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return toB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type DbUser = { id: string; email: string; role: string; vip_until: string | null };

const publicUser = (u: DbUser) => ({ email: u.email, role: u.role, vipUntil: u.vip_until });
const isAdmin = (u: DbUser | null) => !!u && u.role === "admin";
const isVip = (u: DbUser | null) =>
  !!u && (u.role === "admin" || (!!u.vip_until && Date.parse(u.vip_until) > Date.now()));
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const url = new URL(req.url);
    let action = url.searchParams.get("action") || "";
    let data: Record<string, unknown> = {};
    if (req.method === "POST") {
      try {
        data = await req.json();
      } catch {
        data = {};
      }
      action = str(data.action) || action;
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    let current: DbUser | null = null;
    // Anon kljuc je JWT (sadrzi tacke), nas sesijski token ne sadrzi tacke.
    if (bearer && !bearer.includes(".")) {
      const { data: session } = await supabase
        .from("mg_sessions")
        .select("user_id, expires_at")
        .eq("token", bearer)
        .maybeSingle();
      if (session && new Date(session.expires_at).getTime() > Date.now()) {
        const { data: user } = await supabase
          .from("mg_users")
          .select("id, email, role, vip_until")
          .eq("id", session.user_id)
          .maybeSingle();
        current = (user as DbUser | null) ?? null;
      }
    }

    const requireAdmin = () => {
      if (!isAdmin(current)) throw new HttpError(403, "Samo administratorka moze da uradi ovu akciju.");
    };

    switch (action) {
      case "register": {
        const email = str(data.email).toLowerCase();
        const password = typeof data.password === "string" ? data.password : "";
        if (!validEmail(email)) throw new HttpError(400, "Unesi ispravnu imejl adresu.");
        if (password.length < 10) throw new HttpError(400, "Lozinka mora da ima najmanje 10 karaktera.");
        if (password.length > 200) throw new HttpError(400, "Lozinka je predugacka.");

        const { data: existing } = await supabase.from("mg_users").select("id").eq("email", email).maybeSingle();
        if (existing) throw new HttpError(409, "Nalog sa ovom imejl adresom vec postoji.");

        const adminEmail = str(Deno.env.get("ADMIN_EMAIL")).toLowerCase();
        const role = adminEmail && email === adminEmail ? "admin" : "user";
        const { error } = await supabase
          .from("mg_users")
          .insert({ email, password_hash: await hashPassword(password), role });
        if (error) throw new HttpError(500, "Registracija nije uspela. Pokusaj ponovo.");

        return json({
          message: "Nalog je napravljen. Sada se mozes prijaviti. VIP pristup aktivira administratorka nakon uplate.",
        });
      }

      case "login": {
        const email = str(data.email).toLowerCase();
        const password = typeof data.password === "string" ? data.password : "";
        if (!email || !password) throw new HttpError(400, "Unesi imejl adresu i lozinku.");

        const { data: user } = await supabase
          .from("mg_users")
          .select("id, email, role, vip_until, password_hash")
          .eq("email", email)
          .maybeSingle();
        if (!user || !(await verifyPassword(password, user.password_hash))) {
          throw new HttpError(401, "Pogresna imejl adresa ili lozinka.");
        }

        const token = newToken();
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        const { error } = await supabase.from("mg_sessions").insert({ token, user_id: user.id, expires_at: expiresAt });
        if (error) throw new HttpError(500, "Prijava nije uspela. Pokusaj ponovo.");
        await supabase.from("mg_sessions").delete().lt("expires_at", new Date().toISOString());

        return json({ token, user: publicUser(user as DbUser) });
      }

      case "public": {
        const [{ data: freeRows }, { data: archiveRows }, { count: vipCount }] = await Promise.all([
          supabase.from("mg_tips").select("id, home, away, pick, odds, kickoff, tip_date").eq("kind", "free")
            .order("created_at", { ascending: false }).limit(1),
          supabase.from("mg_tips").select("home, away, pick, result, tip_date").neq("result", "pending")
            .order("created_at", { ascending: false }).limit(50),
          supabase.from("mg_tips").select("id", { count: "exact", head: true }).eq("kind", "vip"),
        ]);
        const free = freeRows && freeRows[0];
        return json({
          freeTip: free
            ? { home: free.home, away: free.away, pick: free.pick, odds: free.odds || "", time: free.kickoff || "" }
            : null,
          archive: (archiveRows || []).map((t: Record<string, string>) => ({
            date: t.tip_date, home: t.home, away: t.away, pick: t.pick, result: t.result,
          })),
          vipAvailable: (vipCount || 0) > 0,
          user: current ? publicUser(current) : null,
          isVIP: isVip(current),
        });
      }

      case "vip": {
        if (!isVip(current)) throw new HttpError(403, "VIP pristup je potreban.");
        const { data: tips } = await supabase.from("mg_tips")
          .select("id, home, away, pick, odds, kickoff, note, result, tip_date")
          .eq("kind", "vip").order("created_at", { ascending: false }).limit(100);
        return json({
          tips: (tips || []).map((t: Record<string, string>) => ({
            id: t.id, home: t.home, away: t.away, pick: t.pick, odds: t.odds || "",
            time: t.kickoff || "", note: t.note || "", result: t.result, date: t.tip_date,
          })),
        });
      }

      case "admin": {
        requireAdmin();
        const { data: users } = await supabase.from("mg_users")
          .select("id, email, vip_until, created_at").order("created_at", { ascending: false }).limit(500);
        return json({
          users: (users || []).map((u: Record<string, string>) => ({
            id: u.id, email: u.email, vipUntil: u.vip_until || null,
          })),
        });
      }

      case "publishFree":
      case "publishVip": {
        requireAdmin();
        const tip = (data.tip || {}) as Record<string, unknown>;
        const home = str(tip.home);
        const away = str(tip.away);
        const pick = str(tip.pick);
        if (!home || !away || !pick) throw new HttpError(400, "Popuni domacina, gosta i tip.");
        const kind = action === "publishFree" ? "free" : "vip";
        const row = {
          kind,
          home: home.slice(0, 120),
          away: away.slice(0, 120),
          pick: pick.slice(0, 120),
          odds: str(tip.odds).slice(0, 30) || null,
          kickoff: str(tip.time).slice(0, 20) || null,
          note: str(tip.note).slice(0, 1000) || null,
        };
        const { error } = await supabase.from("mg_tips").insert(row);
        if (error) throw new HttpError(500, "Tip nije sacuvan. Pokusaj ponovo.");
        return json({ message: kind === "free" ? "Besplatni tip je objavljen." : "VIP tip je objavljen." });
      }

      case "approve": {
        requireAdmin();
        const userId = str(data.userId);
        if (!userId) throw new HttpError(400, "Nedostaje korisnik.");
        const { data: user } = await supabase.from("mg_users").select("id, vip_until").eq("id", userId).maybeSingle();
        if (!user) throw new HttpError(404, "Korisnik nije pronadjen.");
        const now = Date.now();
        const base = user.vip_until ? Math.max(now, Date.parse(user.vip_until)) : now;
        const vipUntil = new Date(base + 7 * 24 * 60 * 60 * 1000).toISOString();
        const { error } = await supabase.from("mg_users").update({ vip_until: vipUntil }).eq("id", userId);
        if (error) throw new HttpError(500, "VIP pristup nije sacuvan.");
        return json({ message: `VIP pristup je odobren na 7 dana (do ${new Date(vipUntil).toLocaleDateString("sr-RS")}).` });
      }

      case "deleteVip": {
        requireAdmin();
        const id = str(data.id);
        if (!id) throw new HttpError(400, "Nedostaje tip.");
        const { error } = await supabase.from("mg_tips").delete().eq("id", id).eq("kind", "vip");
        if (error) throw new HttpError(500, "Tip nije obrisan.");
        return json({ message: "VIP tip je obrisan." });
      }

      case "setResult": {
        requireAdmin();
        const tip = (data.tip || {}) as Record<string, unknown>;
        const id = str(tip.id);
        const kind = str(tip.kind);
        const result = str(tip.result);
        if (!id || !["free", "vip"].includes(kind)) throw new HttpError(400, "Nedostaje tip.");
        if (!["pending", "win", "loss", "void"].includes(result)) throw new HttpError(400, "Nepoznat rezultat.");
        const { error } = await supabase.from("mg_tips").update({ result }).eq("id", id).eq("kind", kind);
        if (error) throw new HttpError(500, "Rezultat nije sacuvan.");
        return json({ message: "Rezultat je sacuvan." });
      }

      default:
        throw new HttpError(404, "Nepoznata akcija.");
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Greska na serveru. Pokusaj ponovo." }, 500);
  }
});

