/**
 * Valkyrie agent: plays one ChessBench puzzle with the same protocol, prompts and API
 * transport as `pnpm bench:run`, and writes the transcript for the grader.
 *
 * It holds the puzzle solutions because the harness has to play the opponent's replies.
 * The model is only ever sent the messages built by protocol.ts and has no tools, so it
 * can't read them.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { HARNESS_VERSION, solvePuzzle } from "../../src/bench/protocol";
import { createApiClient, resolveApiProvider } from "../../src/bench/providers";

const ATTEMPT_PATH = process.env.CHESSBENCH_ATTEMPT_PATH || "/logs/artifacts/attempt.json";

// Same as src/bench: 4 retries, 30 minutes per request.
const RETRIES = 4;
const REQUEST_TIMEOUT_MS = 1_800_000;

/** The model maker's own OpenRouter endpoint. Other makers are left to OpenRouter's routing. */
const FIRST_PARTY_PROVIDER: Record<string, string> = {
  anthropic: "anthropic",
  openai: "openai",
  google: "google-ai-studio",
  mistralai: "mistral",
  "x-ai": "xai",
};

function fail(message: string): never {
  const line = `ChessBenchError: ${message.replace(/\s+/g, " ").slice(0, 500)}`;
  console.error(line);
  if (process.env.VALKYRIE_ERROR_PATH) writeFileSync(process.env.VALKYRIE_ERROR_PATH, `${line}\n`);
  process.exit(1);
}

/** Describes a wrong key without revealing any of it. */
function describeKey(key: string) {
  const traits = [
    [/^["']/, "starts with a quote"],
    [/^\{/, "looks like JSON"],
    [/^Bearer\s/i, "starts with Bearer"],
    [/^\w+=/, "looks like NAME=value"],
    [/^sk-/, "is another provider's sk- key"],
    [/^eyJ/, "is a JWT"],
    [/^[0-9a-f]+$/i, "is all hex"],
    [/sk-or-/, "contains an OpenRouter key further in"],
    [/\s/, "contains whitespace"],
  ] as const;
  const found = traits.filter(([pattern]) => pattern.test(key)).map(([, label]) => label);
  return `${key.length} characters, ${found.join(", ") || "no recognizable format"}`;
}

async function main() {
  const { values } = parseArgs({
    allowPositionals: true, // the problem statement path; the prompt is built from the puzzle instead
    options: {
      "task-id": { type: "string" },
      model: { type: "string" },
      "reasoning-effort": { type: "string" },
      "max-tokens": { type: "string" },
      "provider-order": { type: "string" },
    },
  });
  const taskId = values["task-id"];
  const model = values.model;
  const reasoningEffort = values["reasoning-effort"];
  const maxTokens = Number(values["max-tokens"]);
  const providerOrderArg = values["provider-order"] || "auto";
  if (!taskId || !model || !reasoningEffort) fail("--task-id, --model and --reasoning-effort are required.");
  if (!Number.isInteger(maxTokens) || maxTokens <= 0) fail(`--max-tokens must be a positive integer, got "${values["max-tokens"]}".`);
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) fail("OPENROUTER_API_KEY is not set.");
  // OpenRouter answers a malformed key with "Missing Authentication header", which hides the cause.
  if (!apiKey.startsWith("sk-or-") && !process.env.OPENROUTER_BASE_URL) fail(`OPENROUTER_API_KEY is not an OpenRouter key: ${describeKey(apiKey)}.`);

  const dataset = JSON.parse(readFileSync(path.join(import.meta.dirname, "puzzles.json"), "utf8"));
  const puzzle = dataset.puzzles.find((p: { puzzleId: string }) => p.puzzleId === taskId);
  if (!puzzle) fail(`Unknown puzzle "${taskId}" in dataset ${dataset.datasetId}.`);

  const firstParty = FIRST_PARTY_PROVIDER[model.split("/")[0]];
  const providerOrder =
    providerOrderArg === "auto" ? (firstParty ? [firstParty] : null) : providerOrderArg.split(",").map((p) => p.trim());

  const provider = resolveApiProvider("openrouter");
  const api = createApiClient({
    provider,
    baseURL: process.env.OPENROUTER_BASE_URL || provider.baseURL,
    apiKey,
    apiModelId: model,
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    retries: RETRIES,
    requestsPerMinute: null,
    providerOrder,
    extraBody: null,
  });

  // OpenRouter silently maps an unsupported effort to another one, which would mislabel the run.
  const info = await api.loadModelInfo({ supportedParams: undefined, pricingModelId: null });
  if (info.supportedEfforts && !info.supportedEfforts.includes(reasoningEffort)) {
    fail(`${model} does not support reasoning effort "${reasoningEffort}" (supported: ${info.supportedEfforts.join(", ")}).`);
  }
  if (info.maxCompletionTokens && maxTokens > info.maxCompletionTokens) {
    fail(`max_tokens ${maxTokens} is over ${model}'s limit of ${info.maxCompletionTokens}.`);
  }
  api.configure({ maxTokens, reasoningEffort, temperature: null });

  const attempt = await solvePuzzle(puzzle, 0, 1, { revealTheme: true, complete: api.complete })();
  // An API failure is not a wrong answer: fail the task so it can be retried.
  if (attempt.responseError) fail(attempt.responseError.message);

  mkdirSync(path.dirname(ATTEMPT_PATH), { recursive: true });
  writeFileSync(
    ATTEMPT_PATH,
    `${JSON.stringify(
      {
        schema: "chessbench-attempt",
        datasetId: dataset.datasetId,
        config: { harnessVersion: HARNESS_VERSION, model, reasoningEffort, maxTokens, providerOrder, pricing: info.pricing ?? null },
        ...attempt,
      },
      null,
      2
    )}\n`
  );
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
