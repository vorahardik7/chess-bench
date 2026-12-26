/**
 * Writes build/valkyrie/submission/{result.json,writeup.md} for Vals Designer from the runs
 * in src/bench/results-v2, then checks them with Designer's public validator.
 * Like the site, it uses the newest run per model on the current dataset and prices tokens
 * at list price.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const DESIGNER = "https://designer.vals.ai";
const ROOT = path.resolve(import.meta.dirname, "..", "..");
const RESULTS = path.join(ROOT, "src/bench/results-v2");
const OUT = path.join(ROOT, "build/valkyrie/submission");

const TASKS: Record<string, { key: string; label: string }> = {
  mateIn1: { key: "mate_in_1", label: "Mate in 1" },
  mateIn2: { key: "mate_in_2", label: "Mate in 2" },
  fork: { key: "fork", label: "Fork" },
  pin: { key: "pin", label: "Pin" },
  hangingPiece: { key: "hanging_piece", label: "Hanging piece" },
};

const COMPANY: Record<string, string> = {
  anthropic: "Anthropic",
  google: "Google",
  grok: "xAI",
  kimi: "Moonshot AI",
  mistralai: "Mistral",
  nvidia: "NVIDIA",
  openai: "OpenAI",
};
/** From vals.ai's entries for the same makers' models. Makers not listed here are left unstated. */
const OPEN_WEIGHTS: Record<string, boolean> = { anthropic: false, google: false, grok: false, kimi: true, nvidia: true };

type Attempt = {
  track: string;
  correctStrict: boolean;
  latencyMs: number;
  usage: { promptTokens: number; completionTokens: number; reasoningTokens: number };
};
type Run = {
  datasetId: string;
  modelId: string;
  modelName: string;
  createdAt: string;
  servedBy: Record<string, number>;
  config: {
    maxTokens: number;
    reasoning: { effort: string };
    model: { pricing: { prompt: number; completion: number } | null };
  };
  attempts: Attempt[];
};

/** OpenRouter-style run id -> vals.ai model key, e.g. x-ai/grok-4.6-low -> grok/grok-4.6-low. */
function valsKey(modelId: string) {
  const [maker, name] = modelId.replace(":free", "").split("/");
  if (maker === "anthropic") return `anthropic/${name.replace(/\./g, "-")}`;
  if (maker === "x-ai") return `grok/${name}`;
  if (maker === "moonshotai") return `kimi/${name}`;
  // NVIDIA's id for the open weights of Mistral Large 4 (1T parameters, 52B active), not a "4.1".
  if (maker === "mistralai") return `mistralai/${name.replace("mistral-large-4-1t-a52b", "mistral-large-4-oss")}`;
  return `${maker}/${name}`;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function score(run: Run, attempts: Attempt[]) {
  const p = mean(attempts.map((a) => (a.correctStrict ? 1 : 0)));
  const pricing = run.config.model.pricing;
  const input = mean(attempts.map((a) => a.usage.promptTokens));
  const output = mean(attempts.map((a) => a.usage.completionTokens));
  // Free endpoints report a price of 0, which is not what the model costs.
  const priced = pricing && pricing.prompt + pricing.completion > 0;
  return {
    accuracy: round(p * 100, 3),
    stderr: round(Math.sqrt((p * (1 - p)) / attempts.length) * 100, 3),
    cost_per_test: priced ? round(input * pricing.prompt + output * pricing.completion, 6) : null,
    latency: round(mean(attempts.map((a) => a.latencyMs)) / 1000, 3),
    avg_input_tokens: round(input, 1),
    avg_output_tokens: round(output, 1),
    // Some endpoints count reasoning slightly differently from output.
    avg_reasoning_tokens: round(Math.min(output, mean(attempts.map((a) => a.usage.reasoningTokens))), 1),
    provider: Object.keys(run.servedBy)[0].split(" / ")[0],
    reasoning_effort: run.config.reasoning.effort,
    max_output_tokens: run.config.maxTokens,
  };
}

const { datasetId } = JSON.parse(readFileSync(path.join(ROOT, "src/bench/data/puzzles.json"), "utf8"));
const latest = new Map<string, Run>();
for (const dir of readdirSync(RESULTS)) {
  for (const file of readdirSync(path.join(RESULTS, dir)).filter((f) => f.endsWith(".benchmark.json"))) {
    const run: Run = JSON.parse(readFileSync(path.join(RESULTS, dir, file), "utf8"));
    if (run.datasetId !== datasetId) continue;
    const previous = latest.get(run.modelId);
    if (!previous || run.createdAt > previous.createdAt) latest.set(run.modelId, run);
  }
}

const catalog: { models: { key: string }[] } = await (await fetch(`${DESIGNER}/models.json`)).json();
const listed = new Set(catalog.models.map((m) => m.key));

/**
 * An effort Vals doesn't list goes under the listed base model if it is the only effort we ran.
 * With several, each keeps its own key and is declared under `models`, as Designer's docs ask:
 * the leaderboard shows only the model's name, so the effort has to be in it.
 */
const baseOf = (key: string) => key.replace(/-(low|medium|high)$/, "");
const keys = [...latest.keys()].map(valsKey);
function submissionKey(modelId: string) {
  const key = valsKey(modelId);
  const base = baseOf(key);
  const only = keys.filter((other) => baseOf(other) === base).length === 1;
  return !listed.has(key) && listed.has(base) && only ? base : key;
}

const tasks: Record<string, Record<string, ReturnType<typeof score>>> = { overall: {} };
for (const { key } of Object.values(TASKS)) tasks[key] = {};
const models: Record<string, { label: string; company: string; open_source?: boolean }> = {};

for (const run of latest.values()) {
  const key = submissionKey(run.modelId);
  const maker = key.split("/")[0];
  tasks.overall[key] = score(run, run.attempts);
  for (const [track, task] of Object.entries(TASKS)) {
    tasks[task.key][key] = score(run, run.attempts.filter((a) => a.track === track));
  }
  if (!listed.has(key)) {
    // "Claude Opus 5.6 [high]" -> "Claude Opus 5.6 High". Designer's docs ask for no parentheses.
    const label = run.modelName.replace(/\s*\[(\w)(\w*)\]$/, (_, first, rest) => ` ${first.toUpperCase()}${rest}`);
    models[key] = { label, company: COMPANY[maker], ...(maker in OPEN_WEIGHTS ? { open_source: OPEN_WEIGHTS[maker] } : {}) };
  }
}

const updated = [...latest.values()].map((r) => r.createdAt).sort().at(-1)!.slice(0, 10);
const result = {
  metadata: {
    benchmark: "ChessBench",
    slug: "chessbench",
    description: "Can language models solve Lichess chess tactics one move at a time?",
    version: "2",
    updated,
    dataset_type: "public",
    industry: "games",
    mode: "one-shot",
    tasks: { overall: "Overall", ...Object.fromEntries(Object.values(TASKS).map((t) => [t.key, t.label])) },
  },
  tasks,
  models,
};

type Problem = { message: string; fix?: { kind: string; from: string; to: string } };
const writeup = readFileSync(path.join(import.meta.dirname, "writeup.md"), "utf8");

async function validate(): Promise<{ ok: boolean; errors: Problem[] }> {
  const response = await fetch(`${DESIGNER}/api/validate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ result, writeup }),
  });
  if (!response.ok) throw new Error(`Designer validator: ${response.status} ${await response.text()}`);
  return response.json();
}

const verdict = await validate();
// Declared efforts of a listed model are flagged as lookalikes. That is expected: confirm
// "It's a different model" for each one in the Designer editor.
const isLookalike = (e: Problem) => e.fix?.kind === "switch" && e.fix.from in models && baseOf(e.fix.from) === e.fix.to;
const lookalikes = verdict.errors.filter(isLookalike);
const problems = verdict.errors.filter((e) => !isLookalike(e));
const passed = verdict.ok || (lookalikes.length > 0 && problems.length === 0);

mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
writeFileSync(path.join(OUT, "writeup.md"), writeup);
console.log(`Exported ${Object.keys(tasks.overall).length} of ${latest.size} runs to ${path.relative(ROOT, OUT)}/`);
if (lookalikes.length > 0) {
  console.log(`Confirm "It's a different model" in Designer for:\n  ${lookalikes.map((e) => e.fix!.from).join("\n  ")}`);
}
console.log("Designer validator:", passed ? "ok" : JSON.stringify(problems, null, 2));
if (!passed) process.exitCode = 1;
