import { createClient } from "@supabase/supabase-js";

const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent";

const tools = [
  {
    name: "fetch_article_content",
    description:
      "Fetches the title and main text content of an article URL. Use this to retrieve the full article before classifying it.",
    parameters: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "The article URL to fetch and read",
        },
      },
      required: ["url"],
    },
  },
];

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

async function executeTool(toolName, args) {
  if (toolName === "fetch_article_content") {
    try {
      const res = await fetch(args.url, {
        signal: AbortSignal.timeout(6000),
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.5",
        },
      });

      if (!res.ok) {
        // Still return partial info so Gemini can attempt classification
        return {
          error: `HTTP ${res.status} — could not fetch full content`,
          url: args.url,
          title: "Unknown — fetch failed",
          content: `Article at ${args.url} returned HTTP ${res.status}. Classify based on URL and domain only.`
        };
      }

      const html = await res.text();
      const title =
        html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() ?? "No title";
      const desc =
        html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["'][^>]*>/i)?.[1]?.trim() ?? "";
      const bodyText = html
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .substring(0, 4000);

      return { title, description: desc, content: bodyText, url: args.url };
    } catch (e) {
      // Return partial info instead of nothing
      return {
        error: `Fetch failed: ${e.message}`,
        url: args.url,
        title: "Unknown — fetch error",
        content: `Could not retrieve article at ${args.url}. Classify based on URL and domain name only.`
      };
    }
  }
  throw new Error(`Unknown tool: ${toolName}`);
}

async function callGemini(apiKey, messages, withTools = false) {
  const body = {
    contents: messages,
    ...(withTools && { tools: [{ function_declarations: tools }] }),
  };

  const res = await fetch(`${GEMINI_API_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini API error: ${err}`);
  }

  return res.json();
}

async function runClassifier(apiKey, url) {
  const systemPrompt = `You are a financial services intelligence analyst specializing in the Canadian financial ecosystem.

Your job:
1. Use the fetch_article_content tool to retrieve the article at the URL provided
2. Classify it using the taxonomy below
3. If the article URL is inaccessible or returns an error, classify based on the URL, domain name, and any available context — do your best estimate and set classification_confidence to 0.3 or lower to flag it\n4. Return ONLY valid JSON — no preamble, no explanation

If the article title cannot be fetched, derive the headline from the URL slug — convert hyphens to spaces and capitalize properly. Never use "Unknown" as a headline.

DOMAIN TAXONOMY (assign one or more):
Banking & Credit: Retail Banking | Business Banking | Commercial & Investment Banking
Payments: Payments Infrastructure | Consumer Payments & Wallets | Embedded Finance
Digital Assets: Blockchain & Digital Assets
Wealth: Wealthtech | Wealth Management | Asset Management
Insurance: Insurance P&C | Insurance Life & Health | Insurance Reinsurance
Technology: AI Applications | AI Generative AI & LLMs | Cybersecurity & Fraud | RegTech | Open Banking
Regulation: Regulatory & Compliance | Economic Trends Macro | Economic Trends Personal Finance | Economic Trends ESG
Markets: Capital Markets & Trading

SIGNAL TYPES (one primary, one secondary if applicable):
Funding | Partnership | M&A | Product Launch | Regulatory | Research & Data | Leadership & Talent | Awards | Strategic Announcement | Macro Signal

GEOGRAPHY (all that apply):
Canada | Canada-Ontario | Canada-Quebec | Canada-Western | United States | United Kingdom | Europe | APAC | MENA | LATAM | Global

RELEVANCE SCORE (1-10 for Canadian FS ecosystem):
10 = Direct Canadian FS company news
8-9 = Major global player with direct Canada impact
5-7 = Global trend with indirect Canada relevance
1-4 = Tangential or international only

SOURCE TIER:
Tier 1 = Official/Primary (OSFI, Bank of Canada, FCAC, FINTRAC, major bank newsrooms, company investor relations)
Tier 2 = Trade & Business Press (BetaKit, Globe and Mail, Financial Post, Fintech.ca, Finextra, American Banker)
Tier 3 = Newsletters, Blogs & Social

Return ONLY this exact JSON:
{
  "headline": "...",
  "source_url": "...",
  "source_name": "...",
  "source_tier": "Tier 1 | Tier 2 | Tier 3",
  "domain_tags": ["..."],
  "signal_type_primary": "...",
  "signal_type_secondary": "...",
  "geography": ["..."],
  "relevance_score": 0,
  "companies_involved": ["..."],
  "named_entities": ["..."],
  "deal_value": "null or dollar amount",
  "summary_150": "150-word neutral summary of the article",
  "key_takeaway": "One sentence: what this means for Canadian FS practitioners",
  "classification_confidence": 0.0,
  "classification_notes": "Any ambiguity or edge cases"
}`;

  const userMessage = `Classify this article: ${url}`;

  let messages = [
    { role: "user", parts: [{ text: systemPrompt + "\n\n" + userMessage }] },
  ];

  let result = null;

  for (let i = 0; i < 8; i++) {
    const response = await callGemini(apiKey, messages, true);
    const content = response.candidates?.[0]?.content;
    if (!content || !content.parts || content.parts.length === 0) break;

    messages.push({ role: "model", parts: content.parts });

    const toolCalls = content.parts.filter((p) => p.functionCall);

    if (toolCalls.length === 0) {
      const textPart = content.parts.find((p) => p.text);

      if (textPart) {
        try {
          const cleaned = textPart.text.replace(/^```json\n?|```$/g, "").trim();
          result = JSON.parse(cleaned);
        } catch {
          // Try to extract JSON from anywhere in the response
          const jsonMatch = textPart.text.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            try {
              result = JSON.parse(jsonMatch[0]);
            } catch {
              throw new Error("Gemini returned unparseable output: " + textPart.text.substring(0, 200));
            }
          } else {
            throw new Error("Gemini returned no JSON in response: " + textPart.text.substring(0, 200));
          }
        }
      }

      break;
    }

    const toolResults = [];

    for (const part of toolCalls) {
      const { name, args } = part.functionCall;

      try {
        const toolResult = await executeTool(name, args);
        toolResults.push({
          functionResponse: { name, response: { result: toolResult } },
        });
      } catch (e) {
        toolResults.push({
          functionResponse: { name, response: { error: e.message } },
        });
      }
    }

    messages.push({ role: "user", parts: toolResults });
  }

  return result;
}

export default async (req) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  };

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  const apiKey =
    process.env.MY_GEMINI_KEY ||
    process.env.GEMINI_API_KEY ||
    Netlify?.env?.get?.("MY_GEMINI_KEY") ||
    Netlify?.env?.get?.("GEMINI_API_KEY");

  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: "Gemini API key not set" }),
      { status: 500, headers }
    );
  }

  try {
    const { url } = await req.json();

    if (!url) {
      return new Response(JSON.stringify({ error: "url is required" }), {
        status: 400,
        headers,
      });
    }

    const record = await runClassifier(apiKey, url);

    if (!record) {
      return new Response(
        JSON.stringify({ error: "Classification failed — no result returned" }),
        { status: 500, headers }
      );
    }

    // Guard: make sure this looks like a real classification, not a tool response
    if (!record.headline && !record.summary_150 && !record.signal_type_primary) {
      console.error("Unexpected record shape:", JSON.stringify(record, null, 2));
      return new Response(
        JSON.stringify({ error: "Gemini returned unexpected output — not a classification record", debug: record }),
        { status: 500, headers }
      );
    }

    record.source_url = record.source_url || url;
    record.ingest_date = new Date().toISOString();

    const supabase = getSupabase();

    const { data, error } = await supabase
      .from("articles")
      .insert([record])
      .select()
      .single();

    if (error) {
      throw new Error(`Supabase insert error: ${error.message}`);
    }

    return new Response(
      JSON.stringify({ success: true, record: data }),
      { status: 200, headers }
    );
  } catch (err) {
    console.error("Classifier error:", err);

    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers,
    });
  }
};

export const config = { path: "/api/classifier" };