/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

/**
 * API transport: provider definitions, request building, retries, rate limiting,
 * usage/cost extraction and model metadata. Not part of `harnessHash`; settings that
 * matter for scores (max_tokens, effort, temperature, model, provider) are recorded in
 * the run config and checked on resume instead.
 */

import OpenAI from "openai";
import { extractMessageText } from "./protocol";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1";

const RETRY_BASE_MS = 2000;
const MAX_RETRY_WAIT_MS = 120000;
// 429s are expected on rate-limited tiers, so they get their own (larger) budget and
// don't use up the retries meant for real failures.
const MAX_RATE_LIMIT_RETRIES = 30;
const RATE_LIMIT_BASE_MS = 5000;
const RATE_LIMIT_MAX_WAIT_MS = 60000;
const FATAL_STATUSES = [400, 401, 402, 403, 404, 422];
const RETRYABLE_STATUSES = [408, 409, 429, 500, 502, 503, 504];

export const API_PROVIDERS = {
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseURL: OPENROUTER_BASE_URL,
    apiKeyEnv: "OPENROUTER_API_KEY",
    defaultReasoningEffort: "medium",
    // Reads supported params, efforts, output limit and list price from /models.
    modelMetadata: "openrouter",
    supportsGenerationCost: true,
    supportsProviderRouting: true,
    stream: false,
  },
  nvidia: {
    // NVIDIA API catalog (build.nvidia.com). Free tier is ~40 requests/minute, so set
    // requestsPerMinute in config.ts. Streams so long reasoning turns don't hit gateway
    // timeouts. Effort is sent as top-level `reasoning_effort` (e.g. Kimi: low/high/max).
    id: "nvidia",
    label: "NVIDIA API",
    baseURL: NVIDIA_BASE_URL,
    apiKeyEnv: "NVIDIA_API_KEY",
    defaultReasoningEffort: null,
    modelMetadata: "list",
    supportsGenerationCost: false,
    supportsProviderRouting: false,
    stream: true,
  },
};

export function resolveApiProvider(providerId) {
  const normalized = String(providerId || "openrouter").trim().toLowerCase();
  const provider = API_PROVIDERS[normalized];
  if (!provider) {
    throw new Error(`Unsupported benchmark API provider "${providerId}". Use one of: ${Object.keys(API_PROVIDERS).join(", ")}.`);
  }
  return provider;
}

function toInt(value, fallback = 0) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  return fallback;
}

function toNumber(value, fallback = 0) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return fallback;
}

function finiteNumberOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

// ---------------------------------------------------------------------------
// Rate limiting: request starts are spaced evenly, so no 60 s window ever holds more
// than `requestsPerMinute` requests (retries included).

function createRateLimiter(requestsPerMinute) {
  if (!requestsPerMinute) return async () => {};
  const intervalMs = 60000 / requestsPerMinute;
  let nextSlot = 0;
  return async () => {
    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + intervalMs;
    if (slot > now) await delay(slot - now);
  };
}

// ---------------------------------------------------------------------------
// Model metadata.

/**
 * The model's standard per-token price from OpenRouter /models. The site prices every run
 * as tokens x this rate, so runs routed to a discounted endpoint, billed via BYOK, or run
 * on a free tier compare fairly with the rest. The amount actually billed stays in usage.cost.
 */
function listPricing(pricing) {
  const prompt = Number(pricing?.prompt);
  const completion = Number(pricing?.completion);
  if (!Number.isFinite(prompt) || !Number.isFinite(completion) || prompt < 0 || completion < 0) return null;
  return { prompt, completion, source: "openrouter-models", fetchedAt: new Date().toISOString() };
}

async function fetchModelRows(baseURL, apiKey) {
  const headers = { Accept: "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(`${baseURL}/models`, { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const body = await res.json();
  return Array.isArray(body?.data) ? body.data : [];
}

// ---------------------------------------------------------------------------
// Client.

export function createApiClient({
  provider,
  baseURL,
  apiKey,
  apiModelId,
  requestTimeoutMs,
  retries,
  requestsPerMinute,
  providerOrder,
  extraBody,
}) {
  const client = new OpenAI({ apiKey, baseURL, maxRetries: 0, timeout: requestTimeoutMs });
  const waitForSlot = createRateLimiter(requestsPerMinute);
  // Filled in by loadModelInfo / configure.
  let maxTokens = null;
  let reasoningEffort = null;
  let temperature = null;

  function configure(settings) {
    maxTokens = settings.maxTokens;
    reasoningEffort = settings.reasoningEffort;
    temperature = settings.temperature;
  }

  async function loadModelInfo({ supportedParams, pricingModelId }) {
    if (provider.modelMetadata === "openrouter") {
      if (Array.isArray(supportedParams)) return { supportedParams: new Set(supportedParams), source: "config" };
      let rows;
      try {
        rows = await fetchModelRows(baseURL, apiKey);
      } catch (error) {
        throw new Error(`Model metadata lookup failed (${errorMessage(error)}). Set supportedParams in config.ts to skip it.`);
      }
      // Without metadata we can't tell whether to send `reasoning`, and silently running
      // without it produces a misleading score.
      const row = rows.find((m) => m?.id === apiModelId);
      if (!row) {
        throw new Error(`Model "${apiModelId}" not found in ${provider.label} /models. Check the slug, or set supportedParams in config.ts.`);
      }
      return {
        supportedParams: new Set(Array.isArray(row.supported_parameters) ? row.supported_parameters : []),
        canonicalSlug: row.canonical_slug ?? null,
        supportedEfforts: Array.isArray(row.reasoning?.supported_efforts) ? row.reasoning.supported_efforts : null,
        defaultEffort: row.reasoning?.default_effort ?? null,
        maxCompletionTokens: finiteNumberOrNull(row.top_provider?.max_completion_tokens),
        pricing: listPricing(row.pricing),
        source: "models-endpoint",
      };
    }

    // Providers whose /models only lists ids: check the slug, and borrow the list price
    // from OpenRouter's public catalog so the site's cost column stays comparable.
    try {
      const rows = await fetchModelRows(baseURL, apiKey);
      if (rows.length > 0 && !rows.some((m) => m?.id === apiModelId)) {
        console.warn(`Warning: "${apiModelId}" is not in ${provider.label} /models; the first request will fail if the slug is wrong.`);
      }
    } catch (error) {
      console.warn(`Warning: ${provider.label} /models lookup failed (${errorMessage(error)}); skipping slug check.`);
    }
    let pricing = null;
    if (pricingModelId) {
      try {
        const row = (await fetchModelRows(OPENROUTER_BASE_URL, "")).find((m) => m?.id === pricingModelId);
        pricing = row ? listPricing(row.pricing) : null;
        if (!pricing) console.warn(`Warning: no OpenRouter list price for "${pricingModelId}"; the site will show billed cost (0 on a free tier).`);
      } catch (error) {
        console.warn(`Warning: OpenRouter price lookup failed (${errorMessage(error)}); the site will show billed cost.`);
      }
    }
    return {
      supportedParams: Array.isArray(supportedParams) ? new Set(supportedParams) : null,
      canonicalSlug: null,
      supportedEfforts: null,
      defaultEffort: null,
      maxCompletionTokens: null,
      pricing,
      pricingModelId: pricingModelId || null,
      source: Array.isArray(supportedParams) ? "config" : "provider-list",
    };
  }

  function buildRequest(messages) {
    const body = { ...(extraBody ?? {}), model: apiModelId, messages, max_tokens: maxTokens };
    if (provider.supportsProviderRouting) {
      body.provider = { allow_fallbacks: false, ...(providerOrder ? { order: providerOrder } : {}) };
    }
    // Sampling parameters stay at provider defaults unless explicitly configured.
    if (temperature !== null) body.temperature = temperature;
    if (reasoningEffort) {
      if (provider.id === "openrouter") body.reasoning = { effort: reasoningEffort };
      else body.reasoning_effort = reasoningEffort;
    }
    return body;
  }

  /** Streams a completion and reassembles it into the non-streaming response shape. */
  async function createStreamed(body, signal) {
    const stream = await client.chat.completions.create(
      { ...body, stream: true, stream_options: { include_usage: true } },
      { signal }
    );
    let id = null;
    let model = null;
    let content = "";
    let reasoning = "";
    let finishReason = null;
    let usage = null;
    for await (const chunk of stream) {
      id ??= chunk.id ?? null;
      model ??= chunk.model ?? null;
      if (chunk.usage) usage = chunk.usage;
      if (chunk.error) return { id, model, error: chunk.error, choices: [], usage };
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta ?? {};
      if (typeof delta.content === "string") content += delta.content;
      const r = delta.reasoning_content ?? delta.reasoning;
      if (typeof r === "string") reasoning += r;
      if (choice.finish_reason) finishReason = choice.finish_reason;
    }
    if (!finishReason) {
      const error = new Error("stream ended without a finish_reason (connection dropped?)");
      error.status = 0;
      throw error;
    }
    return {
      id,
      model,
      choices: [
        {
          index: 0,
          finish_reason: finishReason,
          message: { role: "assistant", content, ...(reasoning ? { reasoning_content: reasoning } : {}) },
        },
      ],
      usage,
    };
  }

  async function createOnce(body) {
    // Own deadline over the whole request, stream included.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`request timed out after ${requestTimeoutMs} ms`)), requestTimeoutMs);
    try {
      if (provider.stream) return await createStreamed(body, controller.signal);
      return await client.chat.completions.create(body, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async function postCompletion(body) {
    let failures = 0;
    let rateLimited = 0;
    for (;;) {
      await waitForSlot();
      try {
        const response = await createOnce(body);
        assertUsableCompletion(response);
        return response;
      } catch (error) {
        const status = apiErrorStatus(error);
        if (status === 429 && rateLimited < MAX_RATE_LIMIT_RETRIES) {
          rateLimited += 1;
          const backoff = Math.min(RATE_LIMIT_MAX_WAIT_MS, RATE_LIMIT_BASE_MS * 2 ** Math.min(rateLimited - 1, 4));
          const wait = retryAfterMs(error) ?? backoff * (0.75 + Math.random() * 0.5);
          if (rateLimited === 1 || rateLimited % 5 === 0) {
            console.warn(`  429 rate limited (x${rateLimited}); waiting ${Math.round(wait / 1000)}s. Lower requestsPerMinute if this keeps happening.`);
          }
          await delay(wait);
          continue;
        }
        const retryable = status === 0 || RETRYABLE_STATUSES.includes(status);
        if (!retryable || failures >= retries) {
          const bodyText = apiErrorBody(error);
          const detail = bodyText ? `. Body: ${bodyText.slice(0, 400)}` : "";
          const wrapped = new Error(`${provider.label} error ${status || "unknown"}: ${errorMessage(error)}${detail}`);
          // Bad request / auth / credits / unknown model fail the same way for every
          // puzzle, so stop the run instead of recording 150 request errors.
          wrapped.fatal = FATAL_STATUSES.includes(status);
          throw wrapped;
        }
        const backoff = RETRY_BASE_MS * 2 ** failures * (0.75 + Math.random() * 0.5);
        failures += 1;
        await delay(Math.min(MAX_RETRY_WAIT_MS, retryAfterMs(error) ?? backoff));
      }
    }
  }

  async function fetchGenerationCost(generationId) {
    if (!provider.supportsGenerationCost) return 0;
    try {
      const res = await fetch(`${baseURL}/generation?id=${generationId}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) return 0;
      const json = await res.json();
      return finiteNumberOrNull(json?.data?.upstream_inference_cost) ?? toNumber(json?.data?.total_cost, 0);
    } catch {
      return 0;
    }
  }

  /** One turn: `{ response, usage }`, the shape protocol.solvePuzzle expects. */
  async function complete(messages) {
    const response = await postCompletion(buildRequest(messages));
    const usage = extractUsage(response);
    if (usage.cost === 0 && response?.id) usage.cost = await fetchGenerationCost(response.id);
    return { response, usage };
  }

  return { configure, loadModelInfo, complete };
}

// ---------------------------------------------------------------------------
// Response helpers.

function extractUsage(resp) {
  const usage = resp?.usage ?? {};
  const promptTokens = toInt(usage.prompt_tokens, 0);
  const completionTokens = toInt(usage.completion_tokens, 0);
  const reasoningTokens = toInt(usage?.completion_tokens_details?.reasoning_tokens ?? usage.reasoning_tokens, 0);
  const totalTokens = toInt(usage.total_tokens, promptTokens + completionTokens);
  // For BYOK, OpenRouter reports the provider-billed amount in cost_details.upstream_inference_cost;
  // usage.cost is what was charged to OpenRouter credits (0 or just the BYOK fee).
  const upstreamInferenceCost = finiteNumberOrNull(usage?.cost_details?.upstream_inference_cost);
  const cost = upstreamInferenceCost ?? toNumber(usage.cost, 0);
  return { promptTokens, completionTokens, reasoningTokens, totalTokens, cost };
}

function apiErrorStatus(error) {
  return typeof error?.status === "number" ? error.status : 0;
}

function apiErrorBody(error) {
  const body = error?.error ?? error?.body ?? error?.response?.data;
  if (!body) return "";
  if (typeof body === "string") return body;
  try {
    return JSON.stringify(body);
  } catch {
    return String(body);
  }
}

function retryAfterMs(error) {
  const headers = error?.headers;
  const raw = typeof headers?.get === "function" ? headers.get("retry-after") : headers?.["retry-after"];
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.min(MAX_RETRY_WAIT_MS, seconds * 1000);
  const date = Date.parse(raw);
  return Number.isFinite(date) ? Math.min(MAX_RETRY_WAIT_MS, Math.max(0, date - Date.now())) : null;
}

/**
 * Providers can answer HTTP 200 with an error instead of a completion: a top-level
 * `error`, a choice with `error` / finish_reason "error", or an empty choice with zero
 * usage. These are provider failures, not model answers, so they are retried.
 */
function assertUsableCompletion(response) {
  const choice = response?.choices?.[0];
  const providerError = response?.error ?? choice?.error;
  let reason = null;
  if (providerError) reason = providerError.message ?? JSON.stringify(providerError);
  else if (!choice) reason = "response has no choices";
  else if (choice.finish_reason === "error") reason = `finish_reason "error" (native: ${choice.native_finish_reason ?? "n/a"})`;
  else if (!extractMessageText(choice.message?.content) && toInt(response?.usage?.completion_tokens, 0) === 0) {
    reason = "empty completion with zero completion tokens";
  }
  if (reason) {
    const error = new Error(`Provider returned an unusable completion: ${reason}`);
    error.status = 0; // retryable
    throw error;
  }
}
