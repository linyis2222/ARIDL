
const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
};

Deno.serve(async (req: Request) => {
    // Handle CORS preflight requests
    if (req.method === "OPTIONS") {
        return new Response("ok", {
            headers: corsHeaders,
        });
    }

    if (req.method !== "GET") {
        return Response.json(
            { error: "Method not allowed" },
            {
                status: 405,
                headers: corsHeaders,
            },
        );
    }

    try {
        const url = new URL(req.url);
        const id = url.pathname.split("/").filter(Boolean).pop();

        // Validate Geometry Dash level ID
        if (!id || !/^\d+$/.test(id)) {
            return Response.json(
                { error: "Invalid level ID" },
                {
                    status: 400,
                    headers: corsHeaders,
                },
            );
        }

        // Request data from GDDL API
        const response = await fetch(
            `https://gdladder.com/api/levels/${id}`,
            {
                method: "GET",
                headers: {
                    Accept: "application/json",
                    "User-Agent": "ARIDL-GDDL-Proxy/1.0",
                },
            },
        );

        if (!response.ok) {
            const errorBody = await response.text();

            console.error("GDDL API error:", {
                status: response.status,
                body: errorBody,
            });

            return Response.json(
                {
                    error: "GDDL API request failed",
                    status: response.status,
                    details: errorBody,
                },
                {
                    status: 502,
                    headers: corsHeaders,
                },
            );
        }

        const data = await response.json();

        // Validate GDDL response
        if (
            !data ||
            !data.Meta ||
            Number(data.Meta.ID) !== Number(id) ||
            typeof data.Rating !== "number"
        ) {
            return Response.json(
                { error: "Invalid GDDL API response" },
                {
                    status: 502,
                    headers: corsHeaders,
                },
            );
        }

        return Response.json(data, {
            status: 200,
            headers: {
                ...corsHeaders,
                "Cache-Control": "public, max-age=300",
            },
        });
    } catch (error) {
        console.error("GDDL proxy error:", error);

        const message = error instanceof Error
            ? error.message
            : String(error);

        return Response.json(
            {
                error: "Failed to fetch GDDL data",
                details: message,
            },
            {
                status: 500,
                headers: corsHeaders,
            },
        );
    }
});
