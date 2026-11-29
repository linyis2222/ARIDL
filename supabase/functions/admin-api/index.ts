import { createClient } from "npm:@supabase/supabase-js@2";
import { SignJWT, jwtVerify } from "npm:jose@5";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_PASSWORD = Deno.env.get("ADMIN_PASSWORD")!;
const ADMIN_TOKEN_SECRET = Deno.env.get("ADMIN_TOKEN_SECRET")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const secret = new TextEncoder().encode(ADMIN_TOKEN_SECRET);

const allowedOrigins = new Set([
  "https://aridl.pages.dev",
  "http://127.0.0.1:5500",
  "http://localhost:5500",
]);

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  if (!allowedOrigins.has(origin)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(data: unknown, status = 200, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getPath(req: Request): string {
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  const index = segments.indexOf("admin-api");
  return "/" + (index === -1 ? segments : segments.slice(index + 1)).join("/");
}

async function verifyAdmin(req: Request): Promise<boolean> {
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return false;
  try {
    const { payload } = await jwtVerify(authorization.slice(7), secret, { algorithms: ["HS256"] });
    return payload.role === "admin";
  } catch {
    return false;
  }
}

async function issueToken(): Promise<string> {
  return await new SignJWT({ role: "admin" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secret);
}

async function getLevels() {
  const { data, error } = await supabase.from("levels").select("*").order("rank", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

function validateLevel(body: Record<string, unknown>) {
  const id = String(body.id ?? "").trim();
  const name = String(body.name ?? "").trim();
  const publisher = String(body.publisher ?? "").trim();
  const video = String(body.video ?? "").trim();
  const idstier = String(body.idstier ?? "").trim();
  const rank = Number(body.rank);

  if (!id || !name || !publisher) {
    throw new Error("ID, name and publisher are required.");
  }

  if (!Number.isSafeInteger(rank) || rank < 1) {
    throw new Error("Invalid rank.");
  }

  if (video) {
    let parsed: URL;

    try {
      parsed = new URL(video);
    } catch {
      throw new Error("Invalid video URL.");
    }

    if (parsed.protocol !== "https:") {
      throw new Error("Video URL must use HTTPS.");
    }
  }

  return {
    id,
    name,
    publisher,
    video,
    idstier,
    rank,
  };
}

async function addLevel(body: Record<string, unknown>) {
  const level = validateLevel(body);
  const levels = await getLevels();
  if (levels.some((item) => String(item.id) === level.id)) throw new Error("A level with this ID already exists.");
  if (level.rank > levels.length + 1) throw new Error("Rank is outside the available range.");
  for (const item of [...levels].reverse()) {
    if (Number(item.rank) >= level.rank) {
      const { error } = await supabase.from("levels").update({ rank: Number(item.rank) + 1 }).eq("id", item.id);
      if (error) throw error;
    }
  }
  const { error } = await supabase.from("levels").insert(level);
  if (error) throw error;
  return level;
}

async function editLevel(id: string, body: Record<string, unknown>) {
  const levels = await getLevels();
  const current = levels.find((item) => String(item.id) === id);
  if (!current) throw new Error("Level not found.");
  const level = validateLevel({ ...body, id });
  if (level.rank > levels.length) throw new Error("Rank is outside the available range.");

  // Legacy single-level dashboard editor. The inline editor uses the atomic batch RPC below.
  const { error: temporaryError } = await supabase.from("levels").update({ rank: -1 }).eq("id", id);
  if (temporaryError) throw temporaryError;
  if (level.rank < Number(current.rank)) {
    const affected = levels.filter((item) => String(item.id) !== id && Number(item.rank) >= level.rank && Number(item.rank) < Number(current.rank)).sort((a, b) => Number(b.rank) - Number(a.rank));
    for (const item of affected) {
      const { error } = await supabase.from("levels").update({ rank: Number(item.rank) + 1 }).eq("id", item.id);
      if (error) throw error;
    }
  } else if (level.rank > Number(current.rank)) {
    const affected = levels.filter((item) => String(item.id) !== id && Number(item.rank) > Number(current.rank) && Number(item.rank) <= level.rank).sort((a, b) => Number(a.rank) - Number(b.rank));
    for (const item of affected) {
      const { error } = await supabase.from("levels").update({ rank: Number(item.rank) - 1 }).eq("id", item.id);
      if (error) throw error;
    }
  }
  const { error } = await supabase.from("levels").update(level).eq("id", id);
  if (error) throw error;
  return level;
}

async function deleteLevel(id: string) {
  const levels = await getLevels();
  const current = levels.find((item) => String(item.id) === id);
  if (!current) throw new Error("Level not found.");
  const { error } = await supabase.from("levels").delete().eq("id", id);
  if (error) throw error;
  const affected = levels.filter((item) => Number(item.rank) > Number(current.rank)).sort((a, b) => Number(a.rank) - Number(b.rank));
  for (const item of affected) {
    const { error: rankError } = await supabase.from("levels").update({ rank: Number(item.rank) - 1 }).eq("id", item.id);
    if (rankError) throw rankError;
  }
  return current;
}

async function addChangelog(date: string, detail: string) {
  const { data, error } = await supabase.from("changelog").insert({ date, detail }).select().single();
  if (error) throw error;
  return data;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  const origin = req.headers.get("Origin") ?? "";
  if (origin && !allowedOrigins.has(origin)) {
    return new Response(JSON.stringify({ error: "Origin not allowed." }), {
      status: 403,
      headers: { "Content-Type": "application/json", Vary: "Origin" },
    });
  }
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });

  try {
    const path = getPath(req);
    const method = req.method;

    if (path === "/login" && method === "POST") {
      const body = await req.json();
      if (typeof body.password !== "string" || body.password !== ADMIN_PASSWORD) {
        return json({ error: "Invalid password." }, 401, corsHeaders);
      }
      return json({ token: await issueToken() }, 200, corsHeaders);
    }

    if (!(await verifyAdmin(req))) return json({ error: "Unauthorized." }, 401, corsHeaders);

    if (path === "/levels/batch" && method === "POST") {
      const body = await req.json();
      if (!Array.isArray(body.changes) || body.changes.length === 0) {
        return json({ error: "At least one level change is required." }, 400, corsHeaders);
      }
      if (body.changes.length > 500) return json({ error: "Too many level changes." }, 400, corsHeaders);
      const changes = body.changes.map((item: unknown) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid level change payload.");
        return validateLevel(item as Record<string, unknown>);
      });
      const ids = changes.map((item) => item.id);
      if (new Set(ids).size !== ids.length) return json({ error: "Duplicate level IDs in batch." }, 400, corsHeaders);

      let changelogDate: string | null = null;
      let changelogDetail: string | null = null;
      if (body.changelog !== null && body.changelog !== undefined) {
        changelogDate = String(body.changelog.date ?? "").trim();
        changelogDetail = String(body.changelog.detail ?? "").trim();
        if (!changelogDate || !/^\d{4}-\d{2}-\d{2}$/.test(changelogDate) || !changelogDetail) {
          return json({ error: "A valid changelog date and detail are required." }, 400, corsHeaders);
        }
      }

      const { data, error } = await supabase.rpc("aridl_admin_batch_update_levels", {
        p_changes: changes,
        p_changelog_date: changelogDate,
        p_changelog_detail: changelogDetail,
      });
      if (error) throw error;
      return json({ success: true, result: data }, 200, corsHeaders);
    }

    if (path === "/levels" && method === "POST") {
      const level = await addLevel(await req.json());
      return json({ success: true, level }, 201, corsHeaders);
    }

    if (path === "/changelog" && method === "POST") {
      const body = await req.json();
      const date = String(body.date ?? "").trim();
      const detail = String(body.detail ?? "").trim();
      if (!date || !detail) return json({ error: "Date and detail are required." }, 400, corsHeaders);
      const entry = await addChangelog(date, detail);
      return json({ success: true, entry }, 201, corsHeaders);
    }

    // Match the batch route above before this generic /levels/:id route.
    if (path.startsWith("/levels/")) {
      const id = decodeURIComponent(path.slice("/levels/".length));
      if (!id || id.includes("/")) return json({ error: "Invalid level ID." }, 400, corsHeaders);
      if (method === "PUT") {
        const level = await editLevel(id, await req.json());
        return json({ success: true, level }, 200, corsHeaders);
      }
      if (method === "DELETE") {
        const level = await deleteLevel(id);
        return json({ success: true, level }, 200, corsHeaders);
      }
    }

    return json({ error: "Not found." }, 404, corsHeaders);
  } catch (error) {
    console.error("Admin API error:", error);
    return json({ error: error instanceof Error ? error.message : "Internal server error." }, 500, corsHeaders);
  }
});
