#!/usr/bin/env node
/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

/**
 * Benchmark runner: loads config, checks the model, runs every puzzle through the v2
 * protocol (protocol.ts) with a worker pool, checkpoints after each puzzle, and saves
 * the finished run.
 *
 * Only protocol.ts, prompt.ts and scoring.ts can change a score, so only they are hashed
 * and dirty-checked. This file and providers.ts (concurrency, retries, rate limits,
 * transport) can be edited without invalidating a checkpoint. Day-to-day knobs live in
 * config.ts.
 */

import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { envString, envTrimmed, loadBenchEnv } from "./env";
import { HARNESS_FILES, HARNESS_VERSION, PROTOCOL, solvePuzzle } from "./protocol";
import { createApiClient, resolveApiProvider } from "./providers";
import { summarizeAttempts } from "./scoring";
import benchConfig from "./config";

const DATASET_PATH = path.resolve(process.cwd(), "src/bench/data/puzzles.json");
// v1 results (single-shot full-line answers) stay in src/bench/results and in the
// `bench-v1` git tag. v2 results are kept apart so the two are never mixed.
const RESULTS_DIR = path.resolve(process.cwd(), "src/bench/results-v2");
// One output cap for every reasoning effort and every turn. On OpenRouter, reasoning
// tokens count against max_tokens, and for Anthropic models the thinking budget is a
// fixed share of it (medium 50%, high 80%, xhigh/max 95%). Too small a cap cuts models
// off mid-thought (empty answer, scored as wrong) and hits higher efforts hardest.
// Keep it identical across runs you compare; override via config.maxTokens.
const DEFAULT_MAX_TOKENS_REASONING = 32768;
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_REQUEST_TIMEOUT_MS = 600000;
const DEFAULT_CONCURRENCY = 10;
const DEFAULT_RETRIES = 4;
const IN_PROGRESS_SUFFIX = ".in-progress.tmp";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function toInt(value, fallback = 0) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  return fallback;
}

/** Positive number from env (wins, for quick one-off tweaks) or config, else fallback. */
function tunable(envName, configValue, fallback) {
  const raw = envTrimmed(envName);
  if (raw) {
    const value = Number(raw);
    assert(Number.isFinite(value) && value > 0, `${envName} must be a positive number (got "${raw}").`);
    return value;
  }
  if (configValue === undefined || configValue === null) return fallback;
  assert(typeof configValue === "number" && configValue > 0, `config value for ${envName} must be a positive number.`);
  return configValue;
}

function sanitizeModelId(id) {
  return id.replace(/[^a-zA-Z0-9._-]+/g, "__");
}

function resolveResultsModelId(baseId, variant) {
  const base = String(baseId || "").trim();
  const suffix = String(variant || "").trim();
  if (!base) return "";
  return suffix ? `${base}-${suffix}` : base;
}

function inProgressPath(modelResultsDir, datasetId) {
  return path.join(modelResultsDir, `${sanitizeModelId(datasetId || "unknown")}${IN_PROGRESS_SUFFIX}`);
}

function hashShort(input) {
  return createHash("sha256").update(input).digest("hex").slice(0, 8);
}

// ---------------------------------------------------------------------------
// Provenance: what exactly produced a run.

async function harnessHash() {
  const hash = createHash("sha256");
  for (const file of HARNESS_FILES) {
    hash.update(file);
    hash.update(await readFile(path.resolve(process.cwd(), file), "utf8"));
  }
  return hash.digest("hex").slice(0, 12);
}

function gitInfo() {
  try {
    const commit = execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    const dirty =
      execSync(`git status --porcelain -- ${HARNESS_FILES.join(" ")} src/bench/data/puzzles.json`, {
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .trim().length > 0;
    return { commit, harnessFilesDirty: dirty };
  } catch {
    return { commit: null, harnessFilesDirty: null };
  }
}

// ---------------------------------------------------------------------------
// Run orchestration.

function sortAttemptsByIndex(attempts) {
  return [...attempts].sort((a, b) => toInt(a?.index, 0) - toInt(b?.index, 0));
}

function dedupeAttemptsByPuzzle(attempts) {
  const byPuzzleId = new Map();
  for (const attempt of attempts) {
    if (attempt?.puzzleId) byPuzzleId.set(attempt.puzzleId, attempt);
  }
  return sortAttemptsByIndex(Array.from(byPuzzleId.values()));
}

async function readInProgressCheckpoint(filePath, { modelId: id, datasetId }) {
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.modelId !== id || parsed.datasetId !== datasetId) return null;
    return {
      runId: typeof parsed.runId === "string" ? parsed.runId : null,
      createdAt: typeof parsed.createdAt === "string" ? parsed.createdAt : null,
      config: parsed.config && typeof parsed.config === "object" ? parsed.config : null,
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
    };
  } catch {
    return null;
  }
}

/** First Ctrl+C: stop starting puzzles, let in-flight ones finish and checkpoint. Second: quit now. */
function installGracefulStop() {
  const state = { stopping: false };
  process.on("SIGINT", () => {
    if (state.stopping) {
      console.warn("\nStopping now. Puzzles that were in flight will be re-run on resume.");
      process.exit(130);
    }
    state.stopping = true;
    console.warn("\nCtrl+C: finishing in-flight puzzles, then saving the checkpoint. Press Ctrl+C again to quit immediately.");
  });
  return state;
}

async function runPool(tasks, concurrency, stopState, onTaskCompleted) {
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < tasks.length && !stopState.stopping) {
      const i = nextIndex;
      nextIndex += 1;
      const result = await tasks[i]();
      await onTaskCompleted(result);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
}

async function main() {
  loadBenchEnv();

  const apiProvider = resolveApiProvider(benchConfig.apiProvider || envTrimmed("BENCH_API_PROVIDER"));
  const apiBaseURL = benchConfig.apiBaseUrl || envTrimmed("BENCH_API_BASE_URL") || apiProvider.baseURL;
  const apiKey = envString(apiProvider.apiKeyEnv);
  // config.ts takes priority; env vars are a fallback for CI / scripting
  const baseModelId = benchConfig.modelId || envString("BENCH_MODEL_ID");
  const variantId = benchConfig.variantId || envTrimmed("BENCH_VARIANT_ID") || "";
  const modelId = resolveResultsModelId(baseModelId, variantId);
  const apiModelId = benchConfig.apiModelId || envTrimmed("BENCH_API_MODEL_ID") || baseModelId;
  const modelName = benchConfig.modelName || envTrimmed("BENCH_MODEL_NAME");
  const configuredEffort = benchConfig.reasoningEffort || envTrimmed("BENCH_REASONING_EFFORT") || null;
  const requestTimeoutMs = benchConfig.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const concurrency = Math.trunc(tunable("BENCH_CONCURRENCY", benchConfig.concurrency, DEFAULT_CONCURRENCY));
  const requestsPerMinute = tunable("BENCH_RPM", benchConfig.requestsPerMinute, null);
  const retries = Math.trunc(tunable("BENCH_RETRIES", benchConfig.retries, DEFAULT_RETRIES));
  const providerOrder = apiProvider.supportsProviderRouting ? (benchConfig.providerOrder ?? null) : null;

  console.log(`Harness v${HARNESS_VERSION} (Lichess move-by-move)`);
  console.log(`Provider: ${apiProvider.label} (${apiBaseURL})`);
  console.log(`Model: ${modelId} (${modelName})`);
  if (variantId) console.log(`Variant: ${variantId} (base model ${baseModelId})`);
  if (apiModelId !== baseModelId) console.log(`API model: ${apiModelId}`);

  assert(apiKey, `Missing ${apiProvider.apiKeyEnv}.`);
  assert(modelId, "Missing BENCH_MODEL_ID.");
  assert(apiModelId, "Missing API model id.");
  if (benchConfig.providerOrder && !apiProvider.supportsProviderRouting) {
    console.warn(`Warning: providerOrder is ignored for ${apiProvider.label}.`);
  }

  const api = createApiClient({
    provider: apiProvider,
    baseURL: apiBaseURL,
    apiKey,
    apiModelId,
    requestTimeoutMs,
    retries,
    requestsPerMinute,
    providerOrder,
    extraBody: benchConfig.extraBody ?? null,
  });

  const modelInfo = await api.loadModelInfo({
    supportedParams: benchConfig.supportedParams,
    pricingModelId: benchConfig.pricingModelId === undefined ? baseModelId : benchConfig.pricingModelId,
  });
  // With metadata we only send reasoning if the model supports it; without it (e.g. the
  // NVIDIA catalog) we send exactly what config.ts asks for.
  const useReasoning = modelInfo.supportedParams
    ? modelInfo.supportedParams.has("reasoning") || modelInfo.supportedParams.has("reasoning_effort")
    : Boolean(configuredEffort);
  const reasoningEffort = useReasoning ? (configuredEffort ?? apiProvider.defaultReasoningEffort) : null;
  const defaultMaxTokens = useReasoning || !modelInfo.supportedParams ? DEFAULT_MAX_TOKENS_REASONING : DEFAULT_MAX_TOKENS;
  const maxTokens = benchConfig.maxTokens ?? defaultMaxTokens;
  assert(Number.isInteger(maxTokens) && maxTokens > 0, "maxTokens must be a positive integer.");
  if (modelInfo.maxCompletionTokens) {
    assert(
      maxTokens <= modelInfo.maxCompletionTokens,
      `maxTokens=${maxTokens} exceeds ${apiModelId}'s max completion tokens (${modelInfo.maxCompletionTokens}). Lower maxTokens in config.ts (keep it the same for runs you compare).`
    );
  }
  if (reasoningEffort && modelInfo.supportedEfforts) {
    // OpenRouter maps unsupported efforts down (e.g. xhigh -> high for Gemini), which
    // would publish a "xhigh" result that really ran at "high".
    assert(
      modelInfo.supportedEfforts.includes(reasoningEffort),
      `Reasoning effort "${reasoningEffort}" is not supported by ${apiModelId} (supported: ${modelInfo.supportedEfforts.join(", ")}).`
    );
  }
  let temperature = null;
  if (benchConfig.temperature !== undefined) {
    if (modelInfo.supportedParams) {
      assert(modelInfo.supportedParams.has("temperature"), `${apiModelId} does not support temperature; remove it from config.ts.`);
    }
    temperature = benchConfig.temperature;
  }
  api.configure({ maxTokens, reasoningEffort, temperature });
  const revealTheme = benchConfig.revealTheme ?? true;

  console.log(
    `Reasoning: ${reasoningEffort ? `effort="${reasoningEffort}"` : useReasoning ? "provider default" : "not sent"}, max_tokens=${maxTokens}`
  );
  console.log(`Temperature: ${temperature === null ? "provider default" : temperature}; puzzle theme ${revealTheme ? "shown" : "hidden"}`);
  console.log(
    `Concurrency: ${concurrency}; rate limit: ${requestsPerMinute ? `${requestsPerMinute} req/min` : "none"}; retries: ${retries}; timeout: ${Math.round(requestTimeoutMs / 1000)}s`
  );

  const dataset = JSON.parse(await readFile(DATASET_PATH, "utf8"));
  const datasetId = dataset.datasetId ?? "unknown";
  const puzzles = Array.isArray(dataset?.puzzles) ? dataset.puzzles : [];
  assert(puzzles.length > 0, `Dataset has no puzzles: ${DATASET_PATH}`);

  const git = gitInfo();
  if (git.harnessFilesDirty) {
    console.warn(
      `Warning: ${HARNESS_FILES.join(", ")} or the dataset have uncommitted changes; this run records harnessFilesDirty=true.`
    );
  }

  const runConfig = {
    harnessVersion: HARNESS_VERSION,
    harnessHash: await harnessHash(),
    gitCommit: git.commit,
    harnessFilesDirty: git.harnessFilesDirty,
    protocol: PROTOCOL,
    revealTheme,
    temperature,
    maxTokens,
    reasoning: reasoningEffort ? { effort: reasoningEffort } : null,
    retries,
    concurrency,
    requestsPerMinute: requestsPerMinute ?? null,
    requestTimeoutMs,
    datasetPath: path.relative(process.cwd(), DATASET_PATH),
    apiProvider: apiProvider.id,
    apiModelId,
    providerOrder,
    extraBody: benchConfig.extraBody ?? null,
    variantId: variantId || null,
    model: {
      canonicalSlug: modelInfo.canonicalSlug ?? null,
      supportedEfforts: modelInfo.supportedEfforts ?? null,
      defaultEffort: modelInfo.defaultEffort ?? null,
      maxCompletionTokens: modelInfo.maxCompletionTokens ?? null,
      pricing: modelInfo.pricing ?? null,
      ...(modelInfo.pricingModelId ? { pricingModelId: modelInfo.pricingModelId } : {}),
    },
  };

  const modelResultsDir = path.join(RESULTS_DIR, sanitizeModelId(modelId));
  await mkdir(modelResultsDir, { recursive: true });
  const checkpointFile = inProgressPath(modelResultsDir, datasetId);
  const checkpoint = await readInProgressCheckpoint(checkpointFile, { modelId, datasetId });

  // Never merge attempts produced under different settings or harness code into one run.
  // concurrency / requestsPerMinute / retries / timeout may change between resumes.
  if (checkpoint?.config) {
    const keys = ["harnessHash", "maxTokens", "apiModelId", "apiProvider", "revealTheme", "temperature"];
    const mismatched = keys.filter((key) => checkpoint.config[key] !== runConfig[key]);
    if ((checkpoint.config.reasoning?.effort ?? null) !== (runConfig.reasoning?.effort ?? null)) {
      mismatched.push("reasoning.effort");
    }
    if (JSON.stringify(checkpoint.config.providerOrder ?? null) !== JSON.stringify(runConfig.providerOrder)) {
      mismatched.push("providerOrder");
    }
    if (JSON.stringify(checkpoint.config.extraBody ?? null) !== JSON.stringify(runConfig.extraBody)) {
      mismatched.push("extraBody");
    }
    assert(
      mismatched.length === 0,
      `Checkpoint ${path.relative(process.cwd(), checkpointFile)} was created with different settings or harness code (${mismatched.join(", ")}). Delete it to start fresh, or restore the old settings to resume.`
    );
  }

  const knownPuzzleIds = new Set(puzzles.map((p) => p.puzzleId));
  // Attempts that failed with a request error are dropped so resuming retries them.
  const resumedAttempts = dedupeAttemptsByPuzzle(
    (checkpoint?.attempts ?? []).filter(
      (attempt) => knownPuzzleIds.has(attempt?.puzzleId) && attempt?.parseStatus !== "request_error"
    )
  );
  const completedPuzzleIds = new Set(resumedAttempts.map((attempt) => attempt.puzzleId));
  const remaining = puzzles
    .map((puzzle, index) => ({ puzzle, index }))
    .filter(({ puzzle }) => !completedPuzzleIds.has(puzzle.puzzleId));

  const runStart = Date.now();
  const runId =
    checkpoint?.runId ??
    `${new Date().toISOString().replace(/[:.]/g, "-")}-${hashShort(`${modelId}|${datasetId}|${runStart}`)}`;
  const runCreatedAt = checkpoint?.createdAt ?? new Date().toISOString();
  const header = {
    schema: "benchmark-run",
    runId,
    datasetId,
    modelId,
    modelName: modelName || modelId,
    benchmarkLabel: null,
    provider: apiProvider.id,
    promptFile: "src/bench/prompt.ts",
    config: runConfig,
  };

  if (resumedAttempts.length > 0) {
    console.log(`Resuming checkpoint: ${resumedAttempts.length}/${puzzles.length} already complete; ${remaining.length} remaining.`);
  }
  console.log(`Running ${puzzles.length} puzzle(s) with model=${header.modelName}`);

  const attemptsByPuzzleId = new Map(resumedAttempts.map((attempt) => [attempt.puzzleId, attempt]));
  let checkpointWriteChain = Promise.resolve();
  const writeCheckpoint = () => {
    const attempts = sortAttemptsByIndex(Array.from(attemptsByPuzzleId.values()));
    const payload = {
      ...header,
      status: "in_progress",
      createdAt: runCreatedAt,
      progress: { completed: attempts.length, total: puzzles.length },
      summary: summarizeAttempts(attempts),
      attempts,
    };
    checkpointWriteChain = checkpointWriteChain
      .then(() => writeFile(checkpointFile, `${JSON.stringify(payload, null, 2)}\n`, "utf8"))
      .catch((error) => {
        console.warn(`Warning: unable to write checkpoint (${error instanceof Error ? error.message : String(error)}).`);
      });
  };

  if (resumedAttempts.length > 0) writeCheckpoint();
  const stopState = installGracefulStop();
  const tasks = remaining.map(({ puzzle, index }) =>
    solvePuzzle(puzzle, index, puzzles.length, { revealTheme, complete: api.complete })
  );
  await runPool(tasks, concurrency, stopState, async (attempt) => {
    attemptsByPuzzleId.set(attempt.puzzleId, attempt);
    writeCheckpoint();
    await checkpointWriteChain;
  });
  await checkpointWriteChain;

  const mergedAttempts = sortAttemptsByIndex(Array.from(attemptsByPuzzleId.values()));
  if (mergedAttempts.length < puzzles.length) {
    console.log("");
    console.log(
      `Stopped with ${mergedAttempts.length}/${puzzles.length} done. Checkpoint: ${path.relative(process.cwd(), checkpointFile)}. Run bench:run again to resume (concurrency and requestsPerMinute can change).`
    );
    process.exitCode = 130;
    return;
  }
  const summary = summarizeAttempts(mergedAttempts);

  // A request error is an infrastructure failure, not a wrong answer. Keep the
  // checkpoint so the next `bench:run` retries just those puzzles, unless told to
  // publish the run with the errors scored as misses.
  const finalizeWithErrors =
    benchConfig.finalizeWithErrors === true || envTrimmed("BENCH_FINALIZE_WITH_ERRORS") === "1";
  if (summary.requestErrors > 0 && !finalizeWithErrors) {
    console.log("");
    console.warn(
      `${summary.requestErrors}/${summary.total} puzzle(s) failed with request errors. Results kept in ${path.relative(process.cwd(), checkpointFile)}.`
    );
    console.warn(
      "Run bench:run again to retry only those puzzles, or set BENCH_FINALIZE_WITH_ERRORS=1 (or finalizeWithErrors in config.ts) to save the run as-is."
    );
    process.exitCode = 1;
    return;
  }

  const servedBy = {};
  for (const attempt of mergedAttempts) {
    for (const turn of attempt.turns ?? []) {
      const key = `${turn.servedProvider ?? apiProvider.id} / ${turn.servedModel ?? "unknown"}`;
      servedBy[key] = (servedBy[key] ?? 0) + 1;
    }
  }

  const result = {
    ...header,
    createdAt: new Date().toISOString(),
    startedAt: runCreatedAt,
    servedBy,
    summary,
    attempts: mergedAttempts,
  };
  const outputFile = path.join(modelResultsDir, `${runId}.benchmark.json`);
  await writeFile(outputFile, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  await unlink(checkpointFile).catch(() => {});

  const pct = (x) => `${(x * 100).toFixed(2)}%`;
  console.log("");
  console.log(`Saved run: ${path.relative(process.cwd(), outputFile)}`);
  console.log(`Solved: ${pct(summary.accuracyStrict)} (${summary.correctStrict}/${summary.total}); first move correct: ${pct(summary.firstMoveAccuracy)}`);
  console.log(
    `Unparsed: ${summary.total - summary.parsed} (truncated at max_tokens: ${summary.truncated}); illegal moves: ${summary.illegalMoves}; checkmate alternatives: ${summary.checkmateAlternatives}`
  );
  console.log(`Served by: ${Object.entries(servedBy).map(([k, v]) => `${k} (${v} turns)`).join(", ")}`);
  console.log(
    `Turns: ${summary.totalTurns}; tokens prompt/completion/reasoning: ${summary.totalPromptTokens}/${summary.totalCompletionTokens}/${summary.totalReasoningTokens}; cost billed: ${summary.totalCost.toFixed(6)}`
  );
  const pricing = modelInfo.pricing ?? null;
  if (pricing) {
    const listCost = summary.totalPromptTokens * pricing.prompt + summary.totalCompletionTokens * pricing.completion;
    console.log(`Cost at list price (shown on the site): ${listCost.toFixed(6)}`);
  }
  if (summary.truncated > 0) {
    console.warn(`Warning: ${summary.truncated} answer(s) hit max_tokens=${maxTokens} before replying. Consider raising maxTokens.`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
