import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
const data = JSON.parse(read("agent/portfolio.json"));
const html = read("index.html");

test("portfolio.json has required fields and valid dates", () => {
  assert.equal(data.profile.name, "Jay Singh");
  assert.equal(data.profile.canonicalUrl, "https://jaysingh.vercel.app");
  assert.match(data.genAi.since, /^\d{4}-\d{2}$/);
  assert.equal(data.projects.length, 6);
  assert.equal(data.resumes.length, 3);
  assert.equal(data.achievements.length, 5);
  assert.ok(data.workExperience.length >= 7);
});

test("generated agent files are up to date", () => {
  execFileSync(process.execPath, [resolve(root, "scripts/generate-agent-files.mjs"), "--check"], { stdio: "pipe" });
});

test("robots.txt and sitemap.xml use canonical domain and have no fragments", () => {
  const robots = read("robots.txt");
  const sitemap = read("sitemap.xml");
  assert.match(robots, /Sitemap: https:\/\/jaysingh\.vercel\.app\/sitemap\.xml/);
  assert.match(robots, /User-agent: GPTBot/);
  assert.match(robots, /User-agent: ClaudeBot/);
  assert.match(robots, /User-agent: PerplexityBot/);
  assert.ok(!sitemap.includes("#"), "sitemap must not contain fragment URLs");
  assert.ok(!sitemap.includes("JaySingh.site"), "sitemap must use canonical domain");
  assert.match(sitemap, /https:\/\/jaysingh\.vercel\.app\/llms\.txt/);
});

test("llms.txt follows spec structure and all resume files exist on disk", () => {
  const llms = read("llms.txt");
  assert.ok(llms.startsWith("# Jay Singh\n"));
  assert.match(llms, /^> /m);
  assert.match(llms, /^## Resumes/m);
  for (const r of data.resumes) {
    assert.ok(existsSync(resolve(root, r.url)), `Missing resume file: ${r.url}`);
  }
});

test("index.html has semantic structure, canonical, JSON-LD, and matches portfolio.json", () => {
  assert.equal((html.match(/<h1\b/g) || []).length, 1, "expected 1 visible <h1>");
  assert.equal((html.match(/<main\b/g) || []).length, 1, "expected 1 <main>");
  assert.match(html, /<link rel="canonical" href="https:\/\/jaysingh\.vercel\.app\/"\s*\/>/);
  assert.ok(!html.includes("JaySingh.site"), "index.html must not reference JaySingh.site");

  const desc = html.match(/<meta\s+name="description"\s+content="([^"]+)"/s)?.[1] || "";
  assert.ok(desc.length >= 70 && desc.length <= 200, `meta description length ${desc.length} out of range`);

  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, "missing JSON-LD");
  const ld = JSON.parse(ldMatch[1]);
  assert.equal(ld["@context"], "https://schema.org");
  assert.ok(ld["@graph"].some((n) => n["@type"] === "Person" && n.name === "Jay Singh"));

  for (const p of data.projects) {
    assert.ok(html.includes(p.repo), `Project repo missing from index.html: ${p.repo}`);
  }
  for (const r of data.resumes) {
    assert.ok(html.includes(encodeURI(r.url)) || html.includes(r.url), `Resume link missing from index.html: ${r.url}`);
  }
});
