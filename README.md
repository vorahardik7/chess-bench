# chess-bench

`chess-bench` benchmarks LLMs on short Lichess tactics using a fixed dataset.

Tracks:
- mate in 1
- mate in 2
- fork
- pin
- hanging piece

## Quick Start

```bash
pnpm install
pnpm run bench:fetch-puzzles
```

Set your model in `src/bench/config.ts`:

```ts
const config = {
  apiProvider: "openrouter",
  modelId: "openai/gpt-6.2-sol",
  variantId: "medium",
  modelName: "GPT-6.2 Sol [medium]",
  reasoningEffort: "medium",
  concurrency: 10,
};
```

Then run:

```bash
OPENROUTER_API_KEY=your_key_here pnpm run bench:run
```

For the free NVIDIA API catalog (build.nvidia.com), set `apiProvider: "nvidia"`,
`requestsPerMinute: 38` and use `NVIDIA_API_KEY`. See [`src/bench/README.md`](src/bench/README.md).

Start the UI:

```bash
pnpm dev
```

Open `http://localhost:3000` and use the in-app tabs (instant switch). Deep links: `/?tab=benchmark`. Legacy paths `/puzzle` and `/benchmark` redirect to the same UI.

## How Scoring Works

Harness v2 plays each puzzle like Lichess: the model gives one UCI move per turn, and
after each correct move the opponent's reply from the stored solution is played and the
model is asked again. A move counts if it is the solution move or gives checkmate.

- `accuracyStrict` = puzzles solved / all puzzles (the leaderboard score).
- `firstMoveAccuracy` = first move correct / all puzzles.
- Answers are read as: the whole reply is one move, else the last line that is one move,
  else a SAN move converted with the board, else the only UCI move in the text. Blank,
  ambiguous, unreadable, illegal and truncated answers score as misses. No repair calls.
- Interrupted runs auto-resume; requests that failed are retried before a run is saved.

Full details: [`src/bench/README.md`](src/bench/README.md). v1 results (whole line in one
reply) are kept at git tag `bench-v1` and are not comparable with v2.

## Outputs

- Dataset: `src/bench/data/puzzles.json`
- Runs: `src/bench/results-v2/<model>/...benchmark.json`
- Prompt: `src/bench/prompt.ts`; parsing and grading: `src/bench/scoring.ts`

`BENCH_API_PROVIDER`, `BENCH_MODEL_ID`, `BENCH_VARIANT_ID`, `BENCH_API_MODEL_ID`, `BENCH_MODEL_NAME`, and `BENCH_REASONING_EFFORT` env vars can still be used as fallbacks for scripting. `BENCH_CONCURRENCY`, `BENCH_RPM` and `BENCH_RETRIES` override the config for one run.

## Valkyrie

[`valkyrie/`](valkyrie/README.md) runs the benchmark on Vals AI's Valkyrie platform.

## License

The code in this repo is [MIT](LICENSE). Some things it uses have their own terms:

- **Puzzles** come from the [Lichess puzzle database](https://database.lichess.org/#puzzles),
  released under CC0.
- **The website's chessboard** is [chessground](https://github.com/lichess-org/chessground),
  licensed GPL-3.0-or-later. A built copy of the website includes it, so the GPL's terms apply
  if you distribute one. The benchmark harness and the Valkyrie port don't use it.
- **Company names and logos** belong to their owners and aren't covered by the MIT license.
