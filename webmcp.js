(function (root) {
  "use strict";

  const MAX_OUTPUT = 1500;
  const STOPWORDS = new Set([
    "a", "an", "the", "and", "or", "for", "of", "to", "in", "on", "with",
    "is", "are", "was", "were", "be", "that", "this", "it", "at", "by",
    "from", "as", "we", "our", "you", "your", "company", "building", "build"
  ]);
  const SYNONYMS = {
    llm: ["genai", "generative", "transformer", "gpt", "gemini", "llama", "t5"],
    genai: ["llm", "generative", "rag", "agent", "agents", "agentic"],
    rag: ["retrieval", "rerank", "reranker", "search", "pgvector", "milvus", "bm25", "semantic"],
    speech: ["asr", "tts", "audio", "voice", "sequence", "rnn", "lstm"],
    voice: ["speech", "asr", "tts", "audio", "interview", "real-time"],
    rl: ["rlhf", "ppo", "dqn", "reinforcement", "reward", "alignment"],
    reinforcement: ["rl", "rlhf", "ppo", "dqn", "reward"],
    agent: ["agentic", "agents", "multi-agent", "langgraph", "workflow"],
    agents: ["agent", "agentic", "multi-agent", "langgraph"],
    ocr: ["document", "pdf", "textract", "extraction", "document-intelligence"],
    document: ["ocr", "pdf", "extraction", "document-intelligence", "10-k"],
    recruiting: ["recruiter", "interview", "interviewer", "resume", "hr-tech"],
    finance: ["fintech", "10-k", "sec", "reconciliation", "financial"],
    vision: ["ocr", "ml", "deep-learning"]
  };

  function tokenize(text) {
    if (!text || typeof text !== "string") return [];
    const base = text
      .toLowerCase()
      .replace(/[^a-z0-9+_-]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 1 && !STOPWORDS.has(t));
    const expanded = new Set(base);
    for (const t of base) {
      if (SYNONYMS[t]) {
        for (const s of SYNONYMS[t]) expanded.add(s);
      }
    }
    return [...expanded];
  }

  function limitOutput(obj) {
    let json = JSON.stringify(obj);
    if (json.length <= MAX_OUTPUT) return json;
    if (Array.isArray(obj)) {
      const arr = [...obj];
      while (arr.length > 0 && JSON.stringify({ items: arr, truncated: true }).length > MAX_OUTPUT) {
        arr.pop();
      }
      return JSON.stringify({ items: arr, total: obj.length, returned: arr.length, truncated: true });
    }
    if (obj && typeof obj === "object") {
      const clone = { ...obj };
      for (const k of Object.keys(clone)) {
        if (Array.isArray(clone[k])) {
          const total = clone[k].length;
          const arr = [...clone[k]];
          while (arr.length > 0 && JSON.stringify({ ...clone, [k]: arr, truncated: true }).length > MAX_OUTPUT) {
            arr.pop();
          }
          clone[k] = arr;
          clone.total = total;
          clone.returned = arr.length;
          clone.truncated = arr.length < total;
          json = JSON.stringify(clone);
          if (json.length <= MAX_OUTPUT) return json;
        }
      }
    }
    return JSON.stringify({ summary: json.slice(0, MAX_OUTPUT - 40), truncated: true });
  }

  function computeYearsSince(ym, nowDate) {
    const [y, m] = String(ym || "").split("-").map(Number);
    if (!y || !m) return 0;
    const now = nowDate instanceof Date ? nowDate : new Date();
    const months = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
    return Math.max(0, Math.round((months / 12) * 10) / 10);
  }

  function scoreItem(tokens, item) {
    if (tokens.length === 0) return { score: 0, matched: [] };
    const domains = (item.domains || []).join(" ").toLowerCase();
    const tech = (item.tech || []).join(" ").toLowerCase();
    const body = `${item.name || item.company || ""} ${item.summary || (item.work || []).join(" ")}`.toLowerCase();
    let score = 0;
    const matched = [];
    for (const t of tokens) {
      if (domains.includes(t)) {
        score += 3;
        matched.push(t);
      } else if (tech.includes(t)) {
        score += 2;
        matched.push(t);
      } else if (body.includes(t)) {
        score += 1;
        matched.push(t);
      }
    }
    return { score, matched: [...new Set(matched)] };
  }

  function bestMatchWorks(data, companyDescription, limitCount) {
    const tokens = tokenize(companyDescription);
    const maxN = Math.min(Math.max(Number(limitCount) || 3, 1), 5);
    if (tokens.length === 0) {
      return { matches: [], note: "Provide keywords describing the company domain or tech stack." };
    }
    const candidates = [
      ...data.projects.map((p) => ({ kind: "project", title: p.name, url: p.repo, summary: p.summary, ...scoreItem(tokens, p) })),
      ...data.workExperience.map((w) => ({ kind: "experience", title: `${w.role} at ${w.company}`, duration: w.duration, summary: w.work[0], ...scoreItem(tokens, w) }))
    ]
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxN);
    return { matches: candidates };
  }

  function searchPortfolio(data, query) {
    const tokens = tokenize(query);
    if (tokens.length === 0) return { results: [] };
    const hits = [];
    for (const p of data.projects) {
      const s = scoreItem(tokens, p);
      if (s.score > 0) hits.push({ type: "project", name: p.name, summary: p.summary, url: p.repo, score: s.score });
    }
    for (const w of data.workExperience) {
      const s = scoreItem(tokens, w);
      if (s.score > 0) hits.push({ type: "experience", name: `${w.role} at ${w.company}`, duration: w.duration, summary: w.work[0], score: s.score });
    }
    const matchingSkills = Object.values(data.skills).flat().filter((sk) =>
      tokens.some((t) => sk.toLowerCase().includes(t))
    );
    if (matchingSkills.length) hits.push({ type: "skills", matched: matchingSkills, score: matchingSkills.length });
    hits.sort((a, b) => b.score - a.score);
    return { results: hits.slice(0, 6) };
  }

  function createTools(data, env) {
    const win = env && env.window ? env.window : (typeof window !== "undefined" ? window : null);
    const doc = env && env.document ? env.document : (typeof document !== "undefined" ? document : null);
    const now = env && env.now ? env.now : new Date();

    return [
      {
        name: "get_profile",
        description: "Return Jay Singh's headline, summary, education, and location.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () => limitOutput(data.profile)
      },
      {
        name: "get_work_experience",
        description: "Return work history, internships, durations, and GenAI production experience years.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () =>
          limitOutput({
            genAiExperience: {
              years: computeYearsSince(data.genAi.since, now),
              since: data.genAi.since,
              productionSystemsCount: data.genAi.productionSystemsCount,
              productionProjects: data.genAi.productionProjects
            },
            experience: data.workExperience.map((w) => ({
              company: w.company,
              role: w.role,
              duration: w.duration,
              highlight: w.work[0]
            }))
          })
      },
      {
        name: "get_achievements",
        description: "Return Jay Singh's awards, hackathon wins, research, and Kaggle status.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () => limitOutput({ achievements: data.achievements })
      },
      {
        name: "get_skills",
        description: "Return Jay Singh's technical skills grouped by ML/AI, backend, MLOps, and tools.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () => limitOutput(data.skills)
      },
      {
        name: "get_social_handles",
        description: "Return all social and developer profile URLs in one call.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () => limitOutput(data.links)
      },
      {
        name: "get_github",
        description: "Return Jay Singh's GitHub profile URL and repository list.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () =>
          limitOutput({
            url: data.links.github,
            repos: data.projects.map((p) => ({ name: p.name, url: p.repo }))
          })
      },
      {
        name: "get_linkedin",
        description: "Return Jay Singh's LinkedIn profile URL and summary.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () =>
          limitOutput({ url: data.links.linkedin, headline: data.profile.headline })
      },
      {
        name: "get_kaggle",
        description: "Return Jay Singh's Kaggle Expert profile URL.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () =>
          limitOutput({ url: data.links.kaggle, tier: "Kaggle Expert" })
      },
      {
        name: "get_contact",
        description: "Return Jay Singh's contact email address and LinkedIn URL.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () =>
          limitOutput({ email: data.links.email, linkedin: data.links.linkedin })
      },
      {
        name: "list_projects",
        description: "List portfolio projects, optionally filtered by domain such as genai, rl, or speech.",
        inputSchema: {
          type: "object",
          properties: {
            domain: { type: "string", description: "Optional domain filter (e.g. genai, rl, rag, speech, agents)." }
          }
        },
        outputSchema: {
          type: "object",
          properties: {
            projects: { type: "array" }
          },
          required: ["projects"]
        },
        annotations: { readOnlyHint: true },
        execute: async (input) => {
          const d = input && input.domain ? String(input.domain).toLowerCase() : "";
          const list = d
            ? data.projects.filter((p) => p.domains.some((x) => x.includes(d)) || p.tech.some((x) => x.toLowerCase().includes(d)))
            : data.projects;
          return limitOutput({
            projects: list.map((p) => ({ id: p.id, name: p.name, summary: p.summary, repo: p.repo }))
          });
        }
      },
      {
        name: "search_portfolio",
        description: "Search projects, work experience, and skills by keyword.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Keywords to search across projects, experience, and skills." }
          },
          required: ["query"]
        },
        outputSchema: {
          type: "object",
          properties: { results: { type: "array" } },
          required: ["results"]
        },
        annotations: { readOnlyHint: true },
        execute: async (input) => limitOutput(searchPortfolio(data, input && input.query))
      },
      {
        name: "best_match_works",
        description: "Rank Jay Singh's projects and experience by relevance to a company's work.",
        inputSchema: {
          type: "object",
          properties: {
            company_description: { type: "string", description: "Description of the company's domain, product, or tech stack." },
            limit: { type: "integer", description: "Maximum matches to return (1 to 5, default 3)." }
          },
          required: ["company_description"]
        },
        outputSchema: {
          type: "object",
          properties: { matches: { type: "array" } },
          required: ["matches"]
        },
        annotations: { readOnlyHint: true },
        execute: async (input) =>
          limitOutput(bestMatchWorks(data, input && input.company_description, input && input.limit))
      },
      {
        name: "open_resume",
        description: "List all 3 resume types (GenAI, DS+Speech, DS+RL) or open a specific resume PDF.",
        inputSchema: {
          type: "object",
          properties: {
            type: {
              type: "string",
              enum: ["GenAI", "DS+Speech", "DS+RL"],
              description: "Resume track to open: GenAI, DS+Speech, or DS+RL."
            }
          }
        },
        annotations: { readOnlyHint: false },
        execute: async (input) => {
          const reqType = input && input.type;
          const match = reqType ? data.resumes.find((r) => r.type === reqType) : null;
          let opened = false;
          if (match && win && typeof win.open === "function") {
            const tab = win.open(match.url, "_blank");
            opened = tab !== null;
          }
          return limitOutput({
            selected: match ? { type: match.type, url: match.url, opened } : null,
            resumes: data.resumes.map((r) => ({ type: r.type, url: r.url, focus: r.focus }))
          });
        }
      },
      {
        name: "navigate_to_section",
        description: "Smoothly scroll the page to a section: home, about, skills, or projects.",
        inputSchema: {
          type: "object",
          properties: {
            section: {
              type: "string",
              enum: ["home", "about", "skills", "projects"],
              description: "Section ID to scroll into view."
            }
          },
          required: ["section"]
        },
        annotations: { readOnlyHint: false },
        execute: async (input) => {
          const sec = input && input.section;
          const el = doc && doc.getElementById ? doc.getElementById(sec) : null;
          if (el && typeof el.scrollIntoView === "function") {
            el.scrollIntoView({ behavior: "smooth" });
          }
          return limitOutput({ navigatedTo: sec, found: Boolean(el) });
        }
      }
    ];
  }

  async function registerWebMcpTools(data, env) {
    const doc = env && env.document ? env.document : (typeof document !== "undefined" ? document : null);
    if (!doc || !("modelContext" in doc) || !doc.modelContext || typeof doc.modelContext.registerTool !== "function") {
      return { registered: 0, supported: false };
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const tools = createTools(data, env);
    try {
      for (const tool of tools) {
        const opts = controller ? { signal: controller.signal } : undefined;
        await doc.modelContext.registerTool(tool, opts);
      }
      return { registered: tools.length, supported: true, controller };
    } catch (err) {
      if (controller) controller.abort();
      throw err;
    }
  }

  const api = { createTools, registerWebMcpTools, bestMatchWorks, searchPortfolio, computeYearsSince, limitOutput };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else if (typeof window !== "undefined" && typeof document !== "undefined") {
    root.__webmcp = api;
    if ("modelContext" in document) {
      fetch("/agent/portfolio.json")
        .then((r) => r.json())
        .then((data) => registerWebMcpTools(data, { document, window }))
        .catch((err) => console.warn("WebMCP registration skipped:", err));
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
