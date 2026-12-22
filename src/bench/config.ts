/**
 * What to run and how. Edit freely between runs: this file is not part of `harnessHash`
 * or the `harnessFilesDirty` check (only protocol.ts, prompt.ts and scoring.ts are).
 *
 * Changing a scoring setting (model, provider, maxTokens, reasoningEffort, temperature,
 * revealTheme, providerOrder, extraBody) while a checkpoint exists makes the next run
 * refuse to resume. Throughput settings (concurrency, requestsPerMinute, retries,
 * requestTimeoutMs) can change between resumes: Ctrl+C once, edit, run again.
 */
export type BenchmarkConfig = {
  // ---- Model ---------------------------------------------------------------
  /**
   * Public model id, also the results folder name (e.g. "moonshotai/kimi-k3.1-pro").
   * When variantId is set, results are saved under `${modelId}-${variantId}`.
   */
  modelId: string;
  /** Model slug sent to the API. Leave undefined when it equals modelId. */
  apiModelId?: string;
  /**
   * Optional suffix for the public results id when running the same base model
   * under different settings (e.g. reasoning effort). Saved as `${modelId}-${variantId}`.
   */
  variantId?: string;
  modelName: string;

  // ---- Provider ------------------------------------------------------------
  /**
   * "openrouter" (OPENROUTER_API_KEY) or "nvidia" (NVIDIA_API_KEY, integrate.api.nvidia.com,
   * free tier ~40 requests/min: set requestsPerMinute).
   */
  apiProvider?: "openrouter" | "nvidia";
  /** Override the provider's base URL. */
  apiBaseUrl?: string;
  /**
   * Forces OpenRouter to route through a specific provider (uses your BYOK key for that provider).
   * OpenRouter only; ignored for other providers.
   *
   * Common provider slugs:
   *   Anthropic models  → "Anthropic"
   *   Google AI Studio  → "Google AI Studio"
   *   Google Vertex AI  → "Google Vertex AI"
   *   OpenAI            → "OpenAI"
   *   Azure OpenAI      → "Azure"
   *   Meta (via BYOK)   → "Together" | "Fireworks" | "DeepInfra"
   *
   * Leave undefined to let OpenRouter auto-route (will use shared credits if BYOK isn't forced).
   */
  providerOrder?: string[];
  /**
   * OpenRouter model id whose list price is saved with the run, for providers without
   * pricing (NVIDIA). Defaults to modelId; set null to save no price (site then shows
   * billed cost, i.e. 0 on a free tier).
   */
  pricingModelId?: string | null;

  // ---- Scoring settings (keep identical across runs you compare) -----------
  /**
   * OpenRouter: sent as `reasoning.effort` (checked against the model's supported efforts).
   * NVIDIA: sent as top-level `reasoning_effort` only when set (Kimi K3.1 Pro: low | high | max).
   */
  reasoningEffort?: string;
  /**
   * max_tokens for every request/turn (reasoning + answer). Defaults to 32768 for reasoning
   * models and 4096 otherwise. Keep it the same across runs you compare: on OpenRouter,
   * Anthropic's thinking budget is a share of this value (medium 50%, high 80%,
   * xhigh/max 95%), so changing it changes how much those models think.
   */
  maxTokens?: number;
  /**
   * Sampling temperature. Leave unset (provider default) for published runs: OpenAI and
   * Anthropic reasoning models don't accept it, and Google documents it as ignored for
   * current Gemini models, so setting it would only affect some vendors.
   */
  temperature?: number;
  /**
   * Show the puzzle theme ("Mate in 2", "Fork", ...) and a theme-specific task in the
   * prompt. Default true. false = Lichess rated-puzzle conditions ("Find the best move.").
   */
  revealTheme?: boolean;
  /** Extra fields merged into every request body (e.g. provider-specific switches). */
  extraBody?: Record<string, unknown>;
  /** Skip the OpenRouter /models lookup by listing the model's supported params yourself. */
  supportedParams?: string[];

  // ---- Throughput (safe to change between resumes) -------------------------
  /**
   * Puzzles solved in parallel. Default 10. Env override: BENCH_CONCURRENCY.
   * With requestsPerMinute set, this only needs to be high enough to keep the rate
   * limit busy while slow (reasoning) requests are in flight.
   */
  concurrency?: number;
  /**
   * Cap on request starts per minute, retries included (evenly spaced). Default: no cap.
   * Use a little under the provider limit, e.g. 38 for NVIDIA's free 40/min.
   * Env override: BENCH_RPM.
   */
  requestsPerMinute?: number;
  /** Retries per request for timeouts/5xx/bad responses (429s have their own budget). Default 4. */
  retries?: number;
  /** Per-request (per-turn) timeout. Defaults to 600000 (10 min); xhigh/max reasoning can be slow. */
  requestTimeoutMs?: number;
  /**
   * By default a run with request errors is not saved as final; the checkpoint is kept so
   * the next `bench:run` retries only the failed puzzles. Set true to save it anyway
   * (errors scored as misses). Env: BENCH_FINALIZE_WITH_ERRORS=1.
   */
  finalizeWithErrors?: boolean;
};

const config: BenchmarkConfig = {
  apiProvider: "openrouter",
  modelId: "anthropic/claude-opus-5.6",
  variantId: "medium",
  modelName: "Claude Opus 5.6 [medium]",
  reasoningEffort: "medium",
  maxTokens: 32768,
  concurrency: 10,
  requestsPerMinute: 40,
  requestTimeoutMs: 1800000,
  providerOrder: ["anthropic"],
};

export default config;
