// ============================================================
// ARTICLES RETRIEVAL - Returns recent classified articles
// from Netlify Blobs knowledge base
// ============================================================

import { getStore } from "@netlify/blobs";

export default async (req) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  };

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });

  try {
    const store = getStore("fintech-articles");
    const { blobs } = await store.list();

    const sorted = blobs
      .sort((a, b) => b.key.localeCompare(a.key))
      .slice(0, 20);

    const articles = (
      await Promise.all(sorted.map((b) => store.get(b.key, { type: "json" })))
    ).filter(Boolean);

    return new Response(JSON.stringify({ articles, total: blobs.length }), {
      status: 200,
      headers,
    });
  } catch (err) {
    console.error("Articles error:", err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers });
  }
};

export const config = { path: "/api/articles" };