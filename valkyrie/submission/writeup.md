## What it measures

ChessBench gives a language model a chess position with a winning tactic and asks for the move. It plays like a puzzle on Lichess: the model answers with one move, the opponent replies, and the model moves again until the puzzle is over. There are no tools and no chess engine, so the model has to read the board and calculate for itself.

## Results by tactic

::chart{type="heatmap" variant="table"}

We tested 24 models, most of them at several reasoning levels, for 65 runs in total. On average, a run solved 88% of the mate-in-1 puzzles and 78% of the mate-in-2 puzzles, but only 62% of forks, 57% of hanging pieces and 54% of pins. A mate has a clear end point. In the other tactics the model has to judge which line wins material.

Puzzle difficulty matters for models as it does for people. The average solve rate was 82% on puzzles rated 1200 to 1600, 67% on 1600 to 2000, and 55% on 2000 to 2400. Every puzzle was solved by at least one run, and only two were solved by all of them.

## The puzzles

The dataset has 150 puzzles from the public [Lichess puzzle database](https://database.lichess.org/#puzzles), sampled with a fixed seed.

- Five tactics with 30 puzzles each: mate in 1, mate in 2, fork, pin and hanging piece.
- Three rating bands with 50 puzzles each: 1200 to 1600, 1600 to 2000 and 2000 to 2400.
- Every puzzle needs one or two moves from the model.
- Only puzzles with a settled rating (deviation of 80 or less), at least 1,000 plays and a popularity of 80 or more. This filters out most puzzles with disputed solutions.

## How a puzzle is played

1. The model sees the position as FEN and as a text board, along with its side, the opponent's last move and the type of tactic. It never sees the puzzle's ID or rating.
2. It replies with one move in UCI notation, such as `e2e4`.
3. If the move is correct and the puzzle continues, the opponent's reply from the Lichess solution is played and the model is asked again.

## Scoring

A puzzle counts as solved only if every move the model plays is correct. A move is correct if it matches the Lichess solution or gives checkmate, which is the rule Lichess uses. The score is puzzles solved out of 150.

A reply doesn't have to be perfectly formatted. If the model adds text, the grader takes the move on the last line, and it converts standard notation such as `Qxf7#`. Illegal moves, unreadable replies and replies cut off by the token limit count as misses.

## Settings

Each reasoning effort is a separate entry. Temperature is left at the provider's default. The limit is 32,768 output tokens per move, reasoning included, except for Kimi K3.1 Pro at low and medium effort, which had 65,536. Costs use each model's list price at the time of the run.

## Limitations

- With 150 puzzles, the standard error is up to about 4 points, so small gaps between models are not meaningful. Each entry is a single run.
- The strongest models are close to the ceiling. The best run solved 98% of the puzzles, and 7 of the 65 runs solved at least 90%, so this set separates mid-range models better than the very best ones.
- The puzzles and their solutions are public, so a model may have seen some of them in training.
- The token limit affected some models much more than others. Replies were cut off on 53 and 46 puzzles for Nemotron 3 Ultra (high and medium effort), and on 50 and 18 for Mistral 5 Nano (high and low effort). Their scores partly reflect that limit.
- Eight puzzles got no answer because of API failures and count as misses: six for Mistral Large 4 (tested only at low effort) and one each for Kimi K3.1 Pro at medium and high effort.

## Code and data

The harness, puzzles and every model reply are on [GitHub](https://github.com/vorahardik7/chess-bench).
