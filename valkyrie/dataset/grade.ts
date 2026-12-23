/**
 * Grader, run in its own sandbox. Reads the agent's transcript, replays the raw model
 * replies against this task's puzzle and writes reward.json and details.json.
 * A missing or malformed transcript exits nonzero, so the task errors instead of scoring 0.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { replayAttempt } from "./replay";

const ATTEMPT_PATH = process.env.CHESSBENCH_ATTEMPT_PATH || "/logs/artifacts/attempt.json";
const OUTPUT_DIR = process.env.CHESSBENCH_VERIFIER_DIR || "/logs/verifier";

const puzzle = JSON.parse(readFileSync(path.join(import.meta.dirname, "puzzle.json"), "utf8"));
const recorded = JSON.parse(readFileSync(ATTEMPT_PATH, "utf8"));
if (recorded.puzzleId !== puzzle.puzzleId) throw new Error(`Transcript is for ${recorded.puzzleId}, expected ${puzzle.puzzleId}.`);
if (!Array.isArray(recorded.turns) || recorded.turns.length === 0) throw new Error("Transcript has no turns.");

const graded = await replayAttempt(puzzle, recorded.turns);
const reward = graded.correctStrict ? 1 : 0;

mkdirSync(OUTPUT_DIR, { recursive: true });
writeFileSync(
  path.join(OUTPUT_DIR, "details.json"),
  `${JSON.stringify({
    status: "success",
    scores: { reward: { value: reward } },
    metadata: {
      track: puzzle.track,
      rating_bucket: puzzle.ratingBucket,
      expected_line: graded.expectedLine,
      played_line: graded.parsedLine,
      first_move_correct: graded.firstMoveCorrect,
      failed_at_turn: graded.failedAtTurn,
      parse_status: graded.parseStatus,
      match_type: graded.matchType,
    },
  })}\n`
);
writeFileSync(path.join(OUTPUT_DIR, "reward.json"), `${JSON.stringify({ reward })}\n`);
