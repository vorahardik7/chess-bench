# ChessBench on Valkyrie

Runs ChessBench on [Valkyrie](https://docs.valkyrie.vals.ai), Vals AI's evaluation platform, and
exports the leaderboard for [Vals Designer](https://designer.vals.ai/docs).

| Path | What it is |
| - | - |
| `agent/` | The agent package. Plays one puzzle through OpenRouter and saves the transcript. |
| `dataset/` | The grader and the score script. |
| `build.mts` | Builds the agent and 150 Harbor tasks into `build/valkyrie/`. |
| `submission/` | The Designer writeup and the script that exports `result.json`. |

The agent and grader are bundled from `src/bench/protocol.ts`, `prompt.ts` and `scoring.ts`, so
prompts and scoring are the same as `pnpm bench:run`. Rebuild and push again after changing them.

## Where the solutions are

The harness needs the solution during play, to check each move and play the opponent's reply. So
the agent package contains the puzzles with their solutions. The model can't see them: it has no
tools and only receives the messages built in `protocol.ts`.

The tasks themselves don't show the solution to an agent. It is only in `tests/` (the grader's own
sandbox) and `solution/` (used by the oracle). The grader ignores what the transcript says about
correctness and replays the raw replies.

## Run it

```bash
pnpm valkyrie:build
valk dataset check build/valkyrie/tasks

valk login
valk secret set OPENROUTER_API_KEY
valk dataset push chessbench/chessbench build/valkyrie/tasks --tag v1
valk agent push build/valkyrie/agent/chessbench
```

Connect a [sandbox provider](https://docs.valkyrie.vals.ai/get-started/sandbox-providers) first.
Then test the setup with the oracle, which plays the stored solutions and calls no model:

```bash
valk run start --agent oracle --dataset chessbench/chessbench@v1 --task-range 0:3 --follow
```

Then the alignment check:

```bash
valk run start --agent chessbench --dataset chessbench/chessbench@v1 \
  --model anthropic/claude-sonnet-5.6 --model openai/gpt-6.2-sol \
  -k reasoning_effort medium --group-name alignment-check --open
```

Published scores to compare with: Claude Sonnet 5.6 [medium] 110/150 (73.3%) and GPT-6.2 Sol
[medium] 125/150 (83.3%).

A request that still fails after retries fails the task instead of scoring 0. Retry those with
`valk run retry RUN_ID` before reading the score.

## Export the leaderboard

```bash
pnpm valkyrie:export
```

Writes `result.json` and `writeup.md` to `build/valkyrie/submission/` and checks them with
Designer's validator. Numbers quoted in `submission/writeup.md` are typed by hand, so update them
when runs are added.
