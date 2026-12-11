import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(readFileSync(resolve(root, "agent/portfolio.json"), "utf8"));
const webmcp = require(resolve(root, "webmcp.js"));

test("registerWebMcpTools is a safe no-op when document.modelContext is absent", async () => {
  const res = await webmcp.registerWebMcpTools(data, { document: {} });
  assert.deepEqual(res, { registered: 0, supported: false });
});

test("registers all 14 tools and satisfies Chrome character budgets and annotations", async () => {
  const registered = [];
  const doc = {
    modelContext: {
      registerTool: async (tool, opts) => {
        assert.ok(opts && opts.signal, "Expected AbortController signal");
        registered.push(tool);
      }
    }
  };
  const res = await webmcp.registerWebMcpTools(data, { document: doc });
  assert.equal(res.registered, 14);
  assert.equal(registered.length, 14);

  const readOnly = new Set([
    "get_profile", "get_work_experience", "get_achievements", "get_skills",
    "get_social_handles", "get_github", "get_linkedin", "get_kaggle",
    "get_contact", "list_projects", "search_portfolio", "best_match_works"
  ]);
  for (const t of registered) {
    assert.ok(t.name.length <= 30, `Tool name too long: ${t.name}`);
    assert.ok(t.description.length <= 500, `Tool description too long: ${t.name}`);
    const props = (t.inputSchema && t.inputSchema.properties) || {};
    for (const [k, v] of Object.entries(props)) {
      assert.ok(k.length <= 30, `Param name too long: ${t.name}.${k}`);
      if (v.description) assert.ok(v.description.length <= 150, `Param desc too long: ${t.name}.${k}`);
    }
    assert.equal(t.annotations.readOnlyHint, readOnly.has(t.name), `readOnlyHint mismatch on ${t.name}`);
    assert.notEqual(t.annotations.consequentialHint, true);

    const out = await t.execute(t.name === "best_match_works" ? { company_description: "GenAI RAG agents" } :
      t.name === "search_portfolio" ? { query: "RLHF" } :
      t.name === "navigate_to_section" ? { section: "projects" } : {});
    assert.equal(typeof out, "string");
    assert.ok(out.length <= 1500, `Output > 1500 chars for ${t.name}: ${out.length}`);
    JSON.parse(out);
  }
});

test("registerWebMcpTools rolls back via AbortController if any tool throws", async () => {
  let aborted = false;
  let count = 0;
  const doc = {
    modelContext: {
      registerTool: async (_tool, opts) => {
        opts.signal.addEventListener("abort", () => { aborted = true; });
        count++;
        if (count === 3) throw new Error("boom");
      }
    }
  };
  await assert.rejects(() => webmcp.registerWebMcpTools(data, { document: doc }), /boom/);
  assert.equal(aborted, true);
});

test("get_work_experience includes merged GenAI years computed from clock", async () => {
  const tools = webmcp.createTools(data, { now: new Date("2026-12-12T00:00:00Z") });
  const tool = tools.find((t) => t.name === "get_work_experience");
  const out = JSON.parse(await tool.execute({}));
  assert.equal(out.genAiExperience.since, "2023-05");
  assert.equal(out.genAiExperience.years, 3.6);
  assert.equal(out.genAiExperience.productionSystemsCount, 2);
  assert.equal(out.total, 7);
  assert.ok(out.experience.length >= 5);
});

test("best_match_works ranks domain-relevant projects first and handles empty input", () => {
  const rl = webmcp.bestMatchWorks(data, "RLHF reward modeling and PPO alignment", 2);
  assert.equal(rl.matches[0].title, "Reinforcement Learning with Human Feedback Prototype");

  const speech = webmcp.bestMatchWorks(data, "voice assistant ASR real-time interview", 3);
  assert.ok(speech.matches.some((m) => m.title === "Multi Agentic Interviewer"));

  const empty = webmcp.bestMatchWorks(data, "   ");
  assert.deepEqual(empty.matches, []);
});

test("open_resume returns all 3 resumes with type names and opens selected type", async () => {
  const openedUrls = [];
  const tools = webmcp.createTools(data, {
    window: { open: (u) => { openedUrls.push(u); return {}; } }
  });
  const tool = tools.find((t) => t.name === "open_resume");
  const out = JSON.parse(await tool.execute({ type: "DS+RL" }));
  assert.equal(out.resumes.length, 3);
  assert.deepEqual(out.resumes.map((r) => r.type), ["GenAI", "DS+Speech", "DS+RL"]);
  assert.equal(out.selected.type, "DS+RL");
  assert.equal(out.selected.opened, true);
  assert.deepEqual(openedUrls, ["src/pdf/Resume ML_Vision_RL_PPO_9_Nov.pdf"]);
});
