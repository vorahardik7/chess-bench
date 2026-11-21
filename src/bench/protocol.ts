/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

/**
 * Harness v2 protocol: how a puzzle is presented, played turn by turn, and recorded.
 *
 * This file, prompt.ts and scoring.ts are the only code that can change a score, so
 * they are the only files in `harnessHash` and the `harnessFilesDirty` check. Transport
 * (providers.ts) and orchestration (run-benchmark.ts: concurrency, retries, rate
 * limits) can be edited freely without invalidating a checkpoint or dirtying a run.
 *
 * For each puzzle the model sees the position after the opponent's setup move and
 * answers with ONE move. A correct move (or any checkmate) is followed by the
 * opponent's reply from the stored Lichess solution and the model is asked for its
 * next move, until the solution is complete. A puzzle is solved only if every move
 * the model plays is correct. See scoring.ts for the exact move rules.
 */

import { Chess } from "chess.js";
import { buildFirstTurnPrompt, buildFollowUpPrompt, SYSTEM_PROMPT } from "./prompt";
import { judgeMove, normalizeLine, parseMoveOutput, playMove, UNPARSED_STATUSES } from "./scoring";

// Bump when anything that affects scores changes (prompt, parsing, grading, protocol).
export const HARNESS_VERSION = 2;
export const PROTOCOL = "lichess-move-by-move";
export const HARNESS_FILES = ["src/bench/protocol.ts", "src/bench/prompt.ts", "src/bench/scoring.ts"];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------------------
// Response extraction (what the grader reads).

export function extractMessageText(messageContent) {
  if (typeof messageContent === "string") return messageContent;
  if (!Array.isArray(messageContent)) return "";
  const pieces = [];
  for (const part of messageContent) {
    if (!part || typeof part !== "object") continue;
    if (typeof part.text === "string") pieces.push(part.text);
    if (part.type === "output_text" && typeof part.output_text === "string") {
      pieces.push(part.output_text);
    }
  }
  return pieces.join("\n").trim();
}

function extractReasoningFromDetails(details) {
  if (!Array.isArray(details) || details.length === 0) return null;
  const parts = [];
  for (const item of details) {
    if (!item || typeof item !== "object") continue;
    if (item.type === "reasoning.text" && typeof item.text === "string") {
      parts.push(item.text);
    } else if (item.type === "reasoning.summary" && typeof item.summary === "string") {
      parts.push(item.summary);
    }
  }
  return parts.length > 0 ? parts.join("\n").trim() : null;
}

function extractApiReasoning(choice) {
  const detailsText = extractReasoningFromDetails(choice?.message?.reasoning_details);
  if (detailsText) return detailsText;
  const candidates = [
    choice?.message?.reasoning,
    choice?.message?.reasoning_content,
    choice?.message?.analysis,
    choice?.reasoning,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
    if (Array.isArray(candidate)) {
      const text = candidate
        .map((item) => (typeof item === "string" ? item : typeof item?.text === "string" ? item.text : ""))
        .join("\n")
        .trim();
      if (text) return text;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Puzzle presentation.

function renderAsciiBoard(chess) {
  const lines = chess.board().map((row, i) => {
    const cells = row.map((sq) => (sq ? (sq.color === "w" ? sq.type.toUpperCase() : sq.type) : "."));
    return `${8 - i} ${cells.join(" ")}`;
  });
  lines.push("  a b c d e f g h");
  return lines.join("\n");
}

function positionView(fen) {
  const chess = new Chess(fen);
  return {
    fen,
    sideToMove: chess.turn() === "w" ? "White" : "Black",
    boardAscii: renderAsciiBoard(chess),
  };
}

function formatTrackLabel(track) {
  if (track === "mateIn1" || track === "mate1") return "Mate in 1";
  if (track === "mateIn2" || track === "mate2") return "Mate in 2";
  if (track === "hangingPiece") return "Hanging Piece";
  return String(track)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function taskDescription(track, revealTheme) {
  if (revealTheme && (track === "mateIn1" || track === "mate1")) return "Find the move that checkmates immediately.";
  if (revealTheme && (track === "mateIn2" || track === "mate2")) return "Find the forced checkmate in two moves.";
  return "Find the best move.";
}

/** Position the model starts from: the stored FEN after the opponent's setup move. */
function puzzleStart(puzzle) {
  const played = playMove(puzzle.fen, puzzle.initialMove);
  assert(played, `Puzzle ${puzzle.puzzleId}: setup move ${puzzle.initialMove} is illegal in ${puzzle.fen}.`);
  const solution = normalizeLine(puzzle.expectedLine).split(" ");
  // Validate the whole stored solution up front so a data error can't masquerade as a model miss.
  let fen = played.chess.fen();
  const sanLine = [];
  for (const move of solution) {
    const step = playMove(fen, move);
    assert(step, `Puzzle ${puzzle.puzzleId}: stored solution move ${move} is illegal.`);
    sanLine.push(step.san);
    fen = step.chess.fen();
  }
  return { fen: played.chess.fen(), lastMoveUci: puzzle.initialMove, lastMoveSan: played.san, solution, expectedSanLine: sanLine.join(" ") };
}

// ---------------------------------------------------------------------------
// Solving one puzzle.

function attemptParseStatus(turns) {
  const last = turns[turns.length - 1];
  if (last && !last.correct) {
    if (UNPARSED_STATUSES.has(last.parseStatus)) return last.parseStatus;
    if (!last.legal) return "illegal_move";
  }
  return turns.find((t) => t.parseStatus !== "ok")?.parseStatus ?? "ok";
}

function joinTurns(turns, key) {
  const parts = turns.map((t) => t[key]).filter((v) => typeof v === "string" && v.length > 0);
  if (parts.length === 0) return null;
  if (turns.length === 1) return parts[0];
  return turns
    .filter((t) => typeof t[key] === "string" && t[key].length > 0)
    .map((t) => `[Turn ${t.turn}]\n${t[key]}`)
    .join("\n\n");
}

function sanOfLine(fen, moves) {
  const san = [];
  let current = fen;
  for (const move of moves) {
    const step = playMove(current, move);
    if (!step) break;
    san.push(step.san);
    current = step.chess.fen();
  }
  return san.join(" ");
}

function emptyUsage() {
  return { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, totalTokens: 0, cost: 0 };
}

function addUsage(total, extra) {
  total.promptTokens += extra.promptTokens;
  total.completionTokens += extra.completionTokens;
  total.reasoningTokens += extra.reasoningTokens;
  total.totalTokens += extra.totalTokens;
  total.cost += extra.cost;
}

/**
 * Returns a task that plays one puzzle. `complete(messages)` sends one turn and resolves
 * to `{ response, usage }` where `response` is an OpenAI-style chat completion and
 * `usage` is `{ promptTokens, completionTokens, reasoningTokens, totalTokens, cost }`.
 * An error with `fatal: true` aborts the whole run; any other error is recorded as a
 * `request_error` attempt (retried on resume).
 */
export function solvePuzzle(puzzle, index, total, { revealTheme, complete }) {
  const start = puzzleStart(puzzle);
  const view = positionView(start.fen);
  const firstPrompt = buildFirstTurnPrompt({
    trackLabel: revealTheme ? formatTrackLabel(puzzle.track) : null,
    taskDescription: taskDescription(puzzle.track, revealTheme),
    playerSide: view.sideToMove,
    lastMoveUci: start.lastMoveUci,
    lastMoveSan: start.lastMoveSan,
    position: view,
  });

  const base = {
    index,
    puzzleId: puzzle.puzzleId,
    track: puzzle.track,
    ratingBucket: puzzle.ratingBucket,
    sourceFen: puzzle.fen,
    initialMove: puzzle.initialMove,
    currentFen: start.fen,
    sideToMove: view.sideToMove,
    expectedLine: start.solution.join(" "),
    expectedSanLine: start.expectedSanLine,
  };

  return async () => {
    const started = Date.now();
    const usage = emptyUsage();
    const turns = [];
    const playedLine = [];
    const thinking = [];
    const messages = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: firstPrompt },
    ];

    try {
      let fen = start.fen;
      let solved = false;
      let matchType = null;

      for (let ply = 0; ply < start.solution.length; ply += 2) {
        const turnStarted = Date.now();
        const { response, usage: turnUsage } = await complete(messages);
        const choice = response.choices[0];
        const rawOutput = extractMessageText(choice?.message?.content);
        addUsage(usage, turnUsage);

        const parsed = parseMoveOutput(rawOutput, fen);
        const finishReason = choice?.finish_reason ?? null;
        // Hitting max_tokens is a harness limit, not a format failure.
        const parseStatus = !parsed.move && finishReason === "length" ? "truncated" : parsed.parseStatus;
        const expected = start.solution[ply];
        const judged = judgeMove(fen, parsed.move, expected);

        turns.push({
          turn: turns.length + 1,
          fen,
          prompt: messages[messages.length - 1].content,
          rawOutput,
          parsedMove: parsed.move,
          move: judged.move,
          san: judged.san,
          expectedMove: expected,
          parseStatus,
          formatValid: parsed.formatValid,
          legal: judged.legal,
          correct: judged.correct,
          matchType: judged.matchType,
          finishReason,
          nativeFinishReason: choice?.native_finish_reason ?? null,
          servedModel: response.model ?? null,
          servedProvider: response.provider ?? null,
          generationId: response.id ?? null,
          latencyMs: Date.now() - turnStarted,
          usage: turnUsage,
        });
        // Reasoning is stored once, on the attempt (joined per turn), to keep result files small.
        thinking.push({ turn: turns.length, thinkingText: extractApiReasoning(choice) });
        if (judged.legal) playedLine.push(judged.move);

        if (!judged.correct) break;
        if (judged.matchType === "checkmate" || ply + 1 >= start.solution.length) {
          solved = true;
          matchType = turns.some((t) => t.matchType === "checkmate") ? "checkmate" : "exact";
          break;
        }

        // Correct, puzzle continues: play the stored opponent reply and ask for the next move.
        const reply = start.solution[ply + 1];
        const afterReply = playMove(judged.fenAfter, reply);
        playedLine.push(afterReply.uci);
        fen = afterReply.chess.fen();
        messages.push({ role: "assistant", content: rawOutput });
        messages.push({
          role: "user",
          content: buildFollowUpPrompt({ replyUci: reply, replySan: afterReply.san, position: positionView(fen) }),
        });
      }

      const last = turns[turns.length - 1];
      const parsedLine = playedLine.length > 0 ? playedLine.join(" ") : null;
      const result = {
        ...base,
        rawOutput: joinTurns(turns, "rawOutput") ?? "",
        parsedLine,
        sanLine: parsedLine ? sanOfLine(start.fen, playedLine) : null,
        parseStatus: attemptParseStatus(turns),
        formatValid: turns.every((t) => t.formatValid),
        correctStrict: solved,
        matchType,
        firstMoveCorrect: turns[0].correct,
        illegalMove: turns.some((t) => t.parsedMove && !t.legal),
        failedAtTurn: solved ? null : last.turn,
        finishReason: last.finishReason,
        thinkingText: joinTurns(thinking, "thinkingText"),
        latencyMs: Date.now() - started,
        usage,
        responseError: null,
        turns,
      };
      const note = result.parseStatus === "ok" ? "" : ` (${result.parseStatus})`;
      console.log(
        `[${index + 1}/${total}] ${puzzle.puzzleId} ${puzzle.track} ${puzzle.ratingBucket} -> ${solved ? "OK" : `MISS at turn ${last.turn}`}${note}`
      );
      return result;
    } catch (error) {
      if (error?.fatal) throw error;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[${index + 1}/${total}] ${puzzle.puzzleId} failed: ${message}`);
      return {
        ...base,
        rawOutput: "",
        parsedLine: null,
        sanLine: null,
        parseStatus: "request_error",
        formatValid: false,
        correctStrict: false,
        matchType: null,
        firstMoveCorrect: false,
        illegalMove: false,
        failedAtTurn: turns.length + 1,
        finishReason: null,
        thinkingText: null,
        latencyMs: Date.now() - started,
        usage,
        responseError: { message },
        turns,
      };
    }
  };
}
