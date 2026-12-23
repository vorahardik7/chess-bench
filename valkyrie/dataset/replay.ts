import { solvePuzzle } from "../../src/bench/protocol";

export type RecordedTurn = { rawOutput: string; finishReason: string | null };

/**
 * Plays a puzzle again from recorded raw replies, using the harness's own parsing and move
 * rules. Nothing the transcript says about its own correctness is used.
 */
export async function replayAttempt(puzzle: unknown, turns: RecordedTurn[]) {
  let used = 0;
  const attempt = await solvePuzzle(puzzle, 0, 1, {
    revealTheme: true,
    complete: async () => {
      const turn = turns[used];
      if (!turn) throw new Error(`transcript ends after ${used} turn(s) but the puzzle is not over`);
      used += 1;
      return {
        response: { choices: [{ message: { content: turn.rawOutput }, finish_reason: turn.finishReason }] },
        usage: { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, totalTokens: 0, cost: 0 },
      };
    },
  })();
  if (attempt.responseError) throw new Error(attempt.responseError.message);
  if (used !== turns.length) throw new Error(`transcript has ${turns.length} turns but the puzzle ended after ${used}`);
  return attempt;
}
