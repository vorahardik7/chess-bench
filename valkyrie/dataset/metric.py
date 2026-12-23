# /// script
# dependencies = []
# ///
"""ChessBench score: puzzles solved / all puzzles. A task with no reward counts as unsolved."""

import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("-i", "--input-path", type=Path, required=True)
parser.add_argument("-o", "--output-path", type=Path, required=True)
args = parser.parse_args()

rewards = [json.loads(line) for line in args.input_path.read_text().splitlines() if line.strip()]
solved = sum(reward["reward"] for reward in rewards if reward)
args.output_path.write_text(json.dumps({"mean": solved / len(rewards) if rewards else 0.0}))
