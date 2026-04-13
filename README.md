# FinTech Intelligence Classifier

An AI-powered agentic classifier for Canadian financial services news, built as a proof-of-concept for a Knowledge-as-a-Service (KaaS) engine.

Paste any fintech or financial news URL. The agent fetches the article, classifies it using a full domain × signal × geography taxonomy, and saves the result as a structured JSON intelligence record.

## Agent Architecture

This is a real tool-use agent — not just a prompt wrapper. Gemini drives the decision loop:

```
URL input
  → Gemini decides to call fetch_article_content tool
  → Tool fetches and strips HTML to plain text
  → Gemini classifies using domain/signal/geography taxonomy
  → Returns structured JSON intelligence record
  → Record saved to Netlify Blobs knowledge base
```

The LLM decides **when** to call the tool, processes the result, and produces structured output with no hard-coded parsing rules. This is the same agentic loop pattern used in the companion [tech-news-agent](https://github.com/kindredFP/tech-news-agent) project.

## What Gets Classified

Every article produces a structured intelligence record tagged across three axes:

| Axis | Examples |
|---|---|
| **Domain** | Wealthtech, AI Applications, Payments Infrastructure, RegTech, Open Banking, Retail Banking |
| **Signal Type** | Funding, Product Launch, Regulatory, M&A, Partnership, Macro Signal |
| **Geography** | Canada, Canada-Ontario, United States, Global |

Plus: relevance score (1–10 for Canadian FS ecosystem), classification confidence, deal value, named entities, companies involved, and source tier (Tier 1 / Tier 2 / Tier 3).

## Stack

| Layer | Technology |
|---|---|
| Hosting | Netlify (free tier) |
| Serverless functions | Netlify Functions (ESM, Node.js) |
| AI model | Google Gemini 2.5 Flash (free tier via Google AI Studio) |
| Storage | Netlify Blobs (built-in key-value store, no external DB) |
| Frontend | Vanilla JS, zero npm dependencies |

## Project Structure

```
fintech-classifier/
├── index.html                    ← UI: classify articles + browse knowledge base
├── netlify.toml                  ← Netlify build and function config
├── package.json
└── netlify/functions/
    ├── classifier.mjs            ← Agent: fetch → classify → save to Blobs
    └── articles.mjs              ← Retrieve recent classified records from Blobs
```

## Requirements

- Node.js 20.x (recommended — see note below)
- A free [Netlify account](https://netlify.com)
- A free [Google AI Studio](https://aistudio.google.com) API key

> **Node.js 25+ compatibility:** `netlify-cli` has a known issue with Node 25+ due to a deprecated `SlowBuffer` dependency. Install the CLI globally instead: `npm install -g netlify-cli@latest`, then remove it from `devDependencies`.

## Local Setup

### 1. Clone and install

```bash
git clone https://github.com/kindredFP/fintech-classifier.git
cd fintech-classifier
npm install
```

### 2. Get a Gemini API key

Go to [aistudio.google.com](https://aistudio.google.com) → **Get API key** → **Create API key**.

### 3. Create a `.env` file

```bash
MY_GEMINI_KEY=your_key_here
```

> Never commit this file. It is already listed in `.gitignore`.

### 4. Run locally

```bash
netlify dev
```

Open [http://localhost:8888](http://localhost:8888), paste a fintech article URL, and click Classify.

## Deployment

1. Push this repo to GitHub
2. Go to [app.netlify.com](https://app.netlify.com) → **Add new site → Import an existing project**
3. Select this repo — build settings are auto-detected from `netlify.toml`
4. Add your environment variable: **Site configuration → Environment variables**
   ```
   MY_GEMINI_KEY = your_key_here
   ```
5. Trigger a redeploy

---

## Roadmap

The current version stores classified records in **Netlify Blobs** (a key-value store). This is sufficient for a proof of concept but not for querying, filtering, or building intelligence products on top of the data.

The roadmap below outlines the path from this PoC to a full KaaS intelligence platform:

### v1 — Persistent Structured Storage (Next)

Migrate from Netlify Blobs to a relational database so records can be queried, filtered, and aggregated.

- Replace `@netlify/blobs` with [Neon](https://neon.tech) (serverless Postgres, free tier)
- Schema: `articles` table with columns for all taxonomy fields, relevance score, ingest date, source tier
- Add a `GET /api/articles` endpoint that supports query params: `?domain=Wealthtech&signal=Funding&geo=Canada&min_score=7`
- This unlocks: "show me all Funding signals in Canadian Wealthtech from the last 30 days"

### v2 — Scheduled Ingestion

Stop requiring manual URL input — pull articles automatically on a schedule.

- Add `netlify/functions/ingest.mjs` as a [Netlify Scheduled Function](https://docs.netlify.com/functions/scheduled-functions/) (runs daily via cron)
- Sources: BetaKit RSS, Financial Post RSS, Finextra RSS, OSFI press releases
- Deduplication: hash the URL before inserting, skip if already classified
- This creates a **growing, automated knowledge base** with no manual effort

### v3 — Query Agent

Add a second AI agent that answers natural language questions against the knowledge base.

- New endpoint: `POST /api/query` accepts `{ "question": "What are the biggest regulatory signals in Canada this month?" }`
- Agent flow: parse intent → build SQL query → run against Neon DB → summarize results with Gemini
- UI: add a "Ask the knowledge base" tab alongside the classifier
- This turns the classifier from a tagging tool into an **intelligence assistant**

### v4 — Briefing Generator

Generate structured weekly and monthly intelligence briefings from the knowledge base.

- Weekly: top 5 signals by domain, notable funding rounds, regulatory updates
- Monthly: trend summary across all domains, emerging themes, relevance score distribution
- Output: Markdown → rendered in-app and optionally delivered by email

### v5 — Subscriber Delivery

Deliver briefings to subscribers via [Beehiiv](https://beehiiv.com) newsletter API.

- Segment by interest (e.g. Payments-only, Wealthtech-only, All domains)
- Auto-publish weekly digest on a schedule

---

## This Project Demonstrates

- **Gemini tool-calling agent loop** — the LLM decides when and how to use tools, not hard-coded logic
- **Structured JSON output from unstructured text** — reliable schema enforcement via prompt design
- **Domain-specific taxonomy prompt engineering** — fine-grained classification without fine-tuning
- **Netlify Blobs for serverless persistence** — stateful storage with zero infrastructure overhead
- **Clean agent/tool/storage separation** — each layer is independently replaceable (swap Blobs for Postgres, swap Gemini for Claude)
- **Production-aware design** — environment variable handling, error recovery, input validation
