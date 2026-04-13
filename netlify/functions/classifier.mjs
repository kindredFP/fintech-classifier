// ============================================================
// FINTECH CLASSIFIER AGENT - Netlify Serverless Function
// ------------------------------------------------------------
// An AI agent that classifies financial news articles using
// the KaaS taxonomy. It:
//   1. Receives a URL from the UI
//   2. Uses fetch_article_content tool to retrieve the article
//   3. Gemini classifies using the full domain/signal taxonomy
//   4. Saves the structured JSON record to Netlify Blobs
// ============================================================

import { getStore } from "@netlify/blobs";

const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

// ------ TOOLS ------------------------------------------------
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

// ------ TOOL EXECUTION ---------------------------------------
async function executeTool(toolName, args) {
  if (toolName === "fetch_article_content") {
    try {
      const res = await fetch(args.url, {
        signal: AbortSignal.timeout(6000),
        headers: { "User-Agent": "Mozilla/5.0 (compatible; FintechClassifier/1.0)" },
      });
      const html = await res.text();
      const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() ?? "No title";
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
      return { error: `Could not fetch article: ${e.message}`, url: args.url };
    }
  }
  throw new Error(`Unknown tool: ${toolName}`);
}

// ------ CALL GEMINI ------------------------------------------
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

// ------ THE CLASSIFIER AGENT LOOP ----------------------------
async function runClassifier(apiKey, url) {
  const systemPrompt = `You are a financial services intelligence analyst specializing in the Canadian financial ecosystem.

Your job:
1. Use the fetch_article_content tool to retrieve the article at the URL provided
2. Classify it using the taxonomy below
3. Return ONLY valid JSON — no preamble, no explanation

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

  for (let i = 0; i < 5; i++) {
    const response = await callGemini(apiKey, messages, true);
    const content = response.candidates?.[0]?.content;
    if (!content) break;

    messages.push({ role: "model", parts: content.parts });

    const toolCalls = content.parts.filter((p) => p.functionCall);

    if (toolCalls.length === 0) {
      const textPart = content.parts.find((p) => p.text);
      if (textPart) {
        try {
          const cleaned = textPart.text.replace(/^```json\n?|```$/g, "").trim();
          result = JSON.parse(cleaned);
        } catch {
          result = { raw: textPart.text };
        }
      }
      break;
    }

    const toolResults = [];
    for (const part of toolCalls) {
      const { name, args } = part.functionCall;
      console.log(`Agent calling tool: ${name} with args:`, args);
      try {
        const toolResult = await executeTool(name, args);
        toolResults.push({ functionResponse: { name, response: { result: toolResult } } });
      } catch (e) {
        toolResults.push({ functionResponse: { name, response: { error: e.message } } });
      }
    }
    messages.push({ role: "user", parts: toolResults });
  }

  return result;
}

// ------ NETLIFY FUNCTION HANDLER -----------------------------
export default async (req) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  };

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });

const apiKey = Netlify.env.get("MY_GEMINI_KEY") || process.env.MY_GEMINI_KEY;
  if (!apiKey) {
    return new Response(JSON.stringify({ error: "GEMINI_API_KEY not set" }), { status: 500, headers });
  }

  try {
    const { url } = await req.json();
    if (!url) {
      return new Response(JSON.stringify({ error: "url is required" }), { status: 400, headers });
    }

    const record = await runClassifier(apiKey, url);
    if (!record) {
      return new Response(JSON.stringify({ error: "Classification failed — no result returned" }), { status: 500, headers });
    }

    record.source_url = record.source_url || url;
    record.ingest_date = new Date().toISOString();

    const store = getStore("fintech-articles");
    const key = `article-${Date.now()}`;
    await store.setJSON(key, record);

    return new Response(JSON.stringify({ success: true, key, record }), { status: 200, headers });
  } catch (err) {
    console.error("Classifier error:", err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers });
  }
};

export const config = { path: "/api/classifier" };