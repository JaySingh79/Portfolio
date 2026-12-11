#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(readFileSync(resolve(root, "agent/portfolio.json"), "utf8"));
const base = data.profile.canonicalUrl.replace(/\/$/, "");
const checkOnly = process.argv.includes("--check");

const allSkills = Object.values(data.skills).flat();

function buildLlmsTxt() {
  const resumeLines = data.resumes
    .map((r) => `- [${r.type} Resume](${base}/${encodeURI(r.url)}): ${r.focus}.`)
    .join("\n");
  const projectLines = data.projects
    .map((p) => `- [${p.name}](${p.repo}): ${p.summary}`)
    .join("\n");
  const expLines = data.workExperience
    .map((w) => `- ${w.role} at ${w.company} (${w.duration}): ${w.work[0]}`)
    .join("\n");

  return `# ${data.profile.name}
> ${data.profile.summary}

## Profile
- [Portfolio Home](${base}/): Main portfolio page for ${data.profile.name}, ${data.profile.headline}.
- [Full Markdown Profile](${base}/llms-full.txt): Complete single-file markdown of work experience, projects, achievements, skills, and resumes.
- [Markdown Twin](${base}/index.md): Clean markdown version of the homepage.
- [Structured Portfolio JSON](${base}/agent/portfolio.json): Machine-readable JSON dataset powering the site's WebMCP tools.

## Resumes
${resumeLines}

## Projects
${projectLines}

## Experience
${expLines}

## Links
- [GitHub](${data.links.github}): Open-source AI, LLM, RL, and agentic repositories.
- [LinkedIn](${data.links.linkedin}): Professional profile and work history.
- [Kaggle](${data.links.kaggle}): Kaggle Expert profile and notebooks.
- [Email](mailto:${data.links.email}): Direct contact email (${data.links.email}).
`;
}

function buildLlmsFullTxt() {
  const exp = data.workExperience
    .map((w) => `### ${w.role} — ${w.company} (${w.duration}, ${w.location})\n${w.work.map((b) => `- ${b}`).join("\n")}\n- Tech: ${w.tech.join(", ")}`)
    .join("\n\n");
  const proj = data.projects
    .map((p) => `### ${p.name}\n- Repo: ${p.repo}\n- Summary: ${p.summary}\n- Tech: ${p.tech.join(", ")}`)
    .join("\n\n");
  const ach = data.achievements.map((a) => `- **${a.title}**: ${a.detail}`).join("\n");
  const res = data.resumes.map((r) => `- **${r.type}**: ${base}/${encodeURI(r.url)} — ${r.focus}`).join("\n");

  return `# ${data.profile.name} — ${data.profile.headline}
> ${data.profile.summary}

- Canonical URL: ${base}/
- Education: ${data.profile.education.map((e) => `${e.degree}, ${e.institution} (${e.end})`).join("; ")}
- GenAI Experience Since: ${data.genAi.since} (${data.genAi.productionSystemsCount} production agentic systems deployed)
- Contact: ${data.links.email} | [LinkedIn](${data.links.linkedin}) | [GitHub](${data.links.github}) | [Kaggle](${data.links.kaggle})

## Resumes
${res}

## Work Experience & Research
${exp}

## Achievements
${ach}

## Projects
${proj}

## Skills
${allSkills.join(", ")}
`;
}

function buildRobotsTxt() {
  const bots = [
    "*",
    "GPTBot",
    "OAI-SearchBot",
    "ChatGPT-User",
    "ClaudeBot",
    "Claude-SearchBot",
    "Claude-User",
    "PerplexityBot",
    "Google-Extended",
    "Googlebot",
    "Bingbot"
  ];
  const blocks = bots.map((b) => `User-agent: ${b}\nAllow: /`).join("\n\n");
  return `${blocks}\n\nSitemap: ${base}/sitemap.xml\n`;
}

function buildSitemapXml() {
  const urls = [
    { loc: `${base}/`, changefreq: "weekly", priority: "1.0" },
    { loc: `${base}/llms.txt`, changefreq: "monthly", priority: "0.8" },
    { loc: `${base}/llms-full.txt`, changefreq: "monthly", priority: "0.8" },
    { loc: `${base}/index.md`, changefreq: "monthly", priority: "0.8" },
    ...data.resumes.map((r) => ({
      loc: `${base}/${encodeURI(r.url)}`,
      changefreq: "monthly",
      priority: "0.7"
    }))
  ];
  const items = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${data.profile.updated}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</urlset>\n`;
}

const outputs = {
  "llms.txt": buildLlmsTxt(),
  "llms-full.txt": buildLlmsFullTxt(),
  "index.md": buildLlmsFullTxt(),
  "robots.txt": buildRobotsTxt(),
  "sitemap.xml": buildSitemapXml()
};

let stale = false;
for (const [rel, content] of Object.entries(outputs)) {
  const full = resolve(root, rel);
  if (checkOnly) {
    let existing = "";
    try {
      existing = readFileSync(full, "utf8");
    } catch {
      existing = "";
    }
    if (existing !== content) {
      console.error(`STALE: ${rel}`);
      stale = true;
    }
  } else {
    writeFileSync(full, content, "utf8");
    console.log(`Generated ${rel}`);
  }
}
if (checkOnly && stale) process.exit(1);
