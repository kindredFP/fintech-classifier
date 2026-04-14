import { createClient } from "@supabase/supabase-js";

function getSupabase() {
  const url =
    process.env.SUPABASE_URL ||
    Netlify?.env?.get?.("SUPABASE_URL");

  const key =
    process.env.SUPABASE_ANON_KEY ||
    Netlify?.env?.get?.("SUPABASE_ANON_KEY");

  if (!url || !key) {
    throw new Error("SUPABASE_URL or SUPABASE_ANON_KEY not set");
  }

  return createClient(url, key);
}

export default async (req) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  };

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  try {
    const supabase = getSupabase();
    const requestUrl = new URL(req.url);

    const domain = requestUrl.searchParams.get("domain");
    const signal = requestUrl.searchParams.get("signal");
    const geo = requestUrl.searchParams.get("geo");
    const minScore = requestUrl.searchParams.get("min_score");

    let query = supabase.from("articles").select("*");

    if (domain) query = query.contains("domain_tags", [domain]);
    if (signal) query = query.eq("signal_type_primary", signal);
    if (geo) query = query.contains("geography", [geo]);
    if (minScore) query = query.gte("relevance_score", Number(minScore));

    const { data: articles, error, count } = await query
      .order("ingest_date", { ascending: false })
      .limit(20);

    if (error) {
      throw new Error(`Supabase query error: ${error.message}`);
    }

    return new Response(
      JSON.stringify({
        articles: articles || [],
        total: count ?? (articles?.length || 0),
      }),
      { status: 200, headers }
    );
  } catch (err) {
    console.error("Articles error:", err);

    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers,
    });
  }
};

export const config = { path: "/api/articles" };