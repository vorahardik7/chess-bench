/**
 * Builds the two things Valkyrie needs into build/valkyrie/:
 *   agent/chessbench/  the agent package   (valk agent push)
 *   tasks/             one Harbor task per puzzle   (valk dataset push)
 * Both bundle src/bench/{protocol,prompt,scoring}.ts, so they score exactly like bench:run.
 */
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { solvePuzzle } from "../src/bench/protocol";

// tsx already ships esbuild, so the build needs no extra dependency.
const require = createRequire(import.meta.url);
const { buildSync } = createRequire(require.resolve("tsx"))("esbuild");

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "build/valkyrie");
const AGENT_OUT = path.join(OUT, "agent/chessbench");
const TASKS_OUT = path.join(OUT, "tasks");
const DATASET = path.join(ROOT, "src/bench/data/puzzles.json");

// node:24-bookworm-slim (multi-arch index), pinned as Valkyrie requires.
const NODE_IMAGE = "node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202";
const ATTEMPT_PATH = "/logs/artifacts/attempt.json";
// Two moves at most, each with a 30 minute request timeout, plus room for retries.
const AGENT_TIMEOUT_SEC = 7200;

const CATEGORY: Record<string, string> = {
  mateIn1: "mate_in_1",
  mateIn2: "mate_in_2",
  fork: "fork",
  pin: "pin",
  hangingPiece: "hanging_piece",
};

function bundle(entry: string, outfile: string) {
  buildSync({
    entryPoints: [path.join(import.meta.dirname, entry)],
    outfile,
    bundle: true,
    minify: true,
    platform: "node",
    format: "esm",
    target: "node24",
    // Lets bundled CommonJS packages require Node built-ins.
    banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
    logLevel: "warning",
  });
}

function write(file: string, content: string, mode?: number) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  if (mode) chmodSync(file, mode);
}

/** The exact messages a model gets on its first turn. */
async function firstMessages(puzzle: unknown): Promise<{ role: string; content: string }[]> {
  let captured: { role: string; content: string }[] = [];
  const stop = Object.assign(new Error("captured"), { fatal: true });
  await solvePuzzle(puzzle, 0, 1, {
    revealTheme: true,
    complete: async (messages: { role: string; content: string }[]) => {
      captured = messages.map((m) => ({ ...m }));
      throw stop;
    },
  })().catch((error: unknown) => {
    if (error !== stop) throw error;
  });
  return captured;
}

function taskToml(puzzle: { puzzleId: string; track: string; ratingBucket: string; rating: number }) {
  return `schema_version = "1.3"
artifacts = ["${ATTEMPT_PATH}"]

[task]
name = "chessbench/${puzzle.puzzleId.toLowerCase()}"

[metadata]
category = "${CATEGORY[puzzle.track]}"
tags = ["chess", "rating-${puzzle.ratingBucket}"]
rating = ${puzzle.rating}

[metadata.valkyrie]
verifier_result_file = "details.json"

[agent]
timeout_sec = ${AGENT_TIMEOUT_SEC}
network_mode = "allowlist"
allowed_hosts = ["openrouter.ai"]

[environment]
docker_image = "${NODE_IMAGE}"
cpus = 1
memory_mb = 1024
storage_mb = 2048

[verifier]
environment_mode = "separate"
timeout_sec = 120

[verifier.environment]
cpus = 1
memory_mb = 1024
storage_mb = 2048
`;
}

/** Oracle: plays the stored solution, so the whole pipeline can be tested without a model. */
function solveScript(puzzle: { puzzleId: string; expectedLine: string }) {
  const turns = puzzle.expectedLine
    .trim()
    .split(/\s+/)
    .filter((_, ply) => ply % 2 === 0)
    .map((move) => ({ rawOutput: move, finishReason: "stop" }));
  return `#!/bin/sh
set -eu
mkdir -p "$(dirname ${ATTEMPT_PATH})"
cat > ${ATTEMPT_PATH} <<'JSON'
${JSON.stringify({ puzzleId: puzzle.puzzleId, turns })}
JSON
`;
}

const dataset = JSON.parse(readFileSync(DATASET, "utf8"));
const names = new Set(dataset.puzzles.map((p: { puzzleId: string }) => p.puzzleId.toLowerCase()));
if (names.size !== dataset.puzzles.length) throw new Error("Puzzle ids collide when lowercased; Harbor task names must be unique.");

rmSync(OUT, { recursive: true, force: true });

bundle("agent/run.ts", path.join(AGENT_OUT, "run.mjs"));
copyFileSync(path.join(import.meta.dirname, "agent/contract.yaml"), path.join(AGENT_OUT, "contract.yaml"));
copyFileSync(DATASET, path.join(AGENT_OUT, "puzzles.json"));

const graderFile = path.join(OUT, "grade.mjs");
bundle("dataset/grade.ts", graderFile);

for (const puzzle of dataset.puzzles) {
  if (!CATEGORY[puzzle.track]) throw new Error(`No category for track ${puzzle.track}.`);
  const dir = path.join(TASKS_OUT, puzzle.puzzleId);
  const messages = await firstMessages(puzzle);
  write(path.join(dir, "instruction.md"), `${messages.map((m) => m.content).join("\n\n")}\n`);
  write(path.join(dir, "task.toml"), taskToml(puzzle));
  write(path.join(dir, "solution/solve.sh"), solveScript(puzzle), 0o755);
  write(path.join(dir, "tests/Dockerfile"), `FROM ${NODE_IMAGE}\nCOPY . /tests/\n`);
  write(path.join(dir, "tests/test.sh"), "#!/bin/sh\nset -eu\nexec node /tests/grade.mjs\n", 0o755);
  write(path.join(dir, "tests/puzzle.json"), `${JSON.stringify(puzzle, null, 2)}\n`);
  copyFileSync(graderFile, path.join(dir, "tests/grade.mjs"));
}
rmSync(graderFile);

copyFileSync(path.join(import.meta.dirname, "dataset/metric.py"), path.join(TASKS_OUT, "metric.py"));
write(
  path.join(TASKS_OUT, "score_types.json"),
  `${JSON.stringify({ reward: { unit: "proportion", description: "1 if every move the model played was correct, else 0." } }, null, 2)}\n`
);
write(
  path.join(TASKS_OUT, "harbor.yaml"),
  "datasets:\n  - path: .\nmetrics:\n  - type: uv-script\n    kwargs:\n      script_path: metric.py\n"
);

console.log(`Built the agent and ${dataset.puzzles.length} tasks (dataset ${dataset.datasetId}) in ${path.relative(ROOT, OUT)}/`);
