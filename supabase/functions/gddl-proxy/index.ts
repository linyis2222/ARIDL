const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "GET") {
    return Response.json(
      { error: "Method not allowed" },
      { status: 405, headers: corsHeaders },
    );
  }

  try {
    const url = new URL(req.url);
    const id = url.pathname.split("/").filter(Boolean).pop();

    if (!id || !/^\d+$/.test(id)) {
      return Response.json(
        { error: "Invalid level ID" },
        { status: 400, headers: corsHeaders },
      );
    }

    const response = await fetch(
        `${SUPABASE_URL}/functions/v1/gddl-proxy/${id}`,
        {
            headers: {
            apikey: SUPABASE_KEY,
            },
        }
    );

    if (!response.ok) {
      return Response.json(
        { error: `GDDL API returned ${response.status}` },
        { status: response.status, headers: corsHeaders },
      );
    }

    const data = await response.json();

    if (
      !data?.Meta ||
      Number(data.Meta.ID) !== Number(id) ||
      typeof data.Rating !== "number"
    ) {
      return Response.json(
        { error: "Invalid GDDL response" },
        { status: 502, headers: corsHeaders },
      );
    }

    return Response.json(data, {
      headers: {
        ...corsHeaders,
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch (error) {
    console.error("GDDL proxy error:", error);

    return Response.json(
      { error: "Failed to fetch GDDL data" },
      { status: 500, headers: corsHeaders },
    );
  }
});