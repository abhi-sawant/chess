# Analytics report: what more we can show

A list of the stats and insights the app could show, based on the data it already stores. Each idea has its impact
(how much it tells a player that they can act on) and its effort. Nothing here is built yet; pick what to implement.

## What data we have

| Source | What it holds | Available for |
| --- | --- | --- |
| `gameFacts` (slim, one row per game) | date and time, platform, time class, termination, my colour, result, my rating, opponent rating, opponent name, opening (ECO, name, family), plies, reviewed flag | every game, cheap to scan |
| `games` (full) | the above plus the move list (SAN), raw PGN with `%clk` clock times, time control (base + increment) | every game, but too heavy to load in bulk |
| `reviews` | engine eval of every position (MultiPV 3, best lines), saved accuracy per method | reviewed games only |
| Built from a review on the fly | move classes (blunder, mistake, ...), win% before and after each move, phases (where the middlegame and endgame start), phase accuracy, ACPL, explanations (material swings, forks, mates) | reviewed games only |
| Puzzles | puzzle attempts with themes, puzzle rating history | puzzle users |
| Chess.com `/stats` | official ratings and records | Chess.com users |

**Ratings for impact:** ★★★ = changes how someone trains or plays, ★★ = interesting and sometimes useful,
★ = nice to have. **Effort:** S = a function and a card, M = new derived data or a new chart, L = new storage plus
background work.

## The one architectural point

The current stats run over `gameFacts`, which is fast but only has result-level fields. Most of the valuable ideas
below need data from the PGN (clocks, positions) or from the review (evals, classes). Loading every full game or
review on a page is not allowed (it would not scale to 50-100k games), so the real enabler is two derived tables,
filled once in the background like the existing scores filler:

1. **More fields on `gameFacts`** (computed at import, and by a one-off rebuild for games already stored): my clock
   at the end, lowest clock, whether I was in time trouble, average seconds per move, castling (side and move),
   early queen trade, material at the end, endgame type.
2. **A new `reviewFacts` table** (one slim row per reviewed game, computed by a worker from the stored analysis): my
   accuracy per method, accuracy per phase, counts of each move class, ACPL, ply of my first mistake, eval after the
   opening (move 10 and 15), best and worst eval I had, whether I was winning / losing at some point, mistakes made
   with little time left, which piece the blunders were made with.

With those two in place, almost every idea below is a pure function plus a chart, like the existing stats.

## 1. From the game facts we already have (no new data)

| # | Idea | What the user sees | Impact | Effort |
| --- | --- | --- | --- | --- |
| 1.1 | **Performance rating** | The rating your results were worth over a period, an opening or a time control (from opponents' ratings and score). Better than raw rating for "how did I play this month". | ★★★ | S |
| 1.2 | **Expected vs actual score** | From the rating gap of every game, the score you should have got against the score you did. Shows over- and under-performance, by opening, colour and opponent strength. Lists the biggest upsets you won and lost. | ★★★ | S |
| 1.3 | **Tilt and sessions** | Games grouped into sessions (gap under ~30 min). Win rate by game number in a session, after a loss vs after a win, after 2+ losses in a row. "Stop after two losses" advice backed by your own numbers. | ★★★ | S |
| 1.4 | **Time of day and day of week** | Win rate and rating change by hour and weekday (heatmap). "You score 9% less after 11 pm." | ★★★ | S |
| 1.5 | **Streaks** | Current and longest win, loss and unbeaten streaks per time control. | ★★ | S |
| 1.6 | **Game length** | Win rate by game length; share of losses under 25 moves (opening disasters) vs long games. | ★★ | S |
| 1.7 | **How I win, how I lose** | The current "How games end" split by result: losses on time vs resignation vs mate, per time control. Flags "you lose 30% of bullet games on time". | ★★ | S |
| 1.8 | **Opponents** | Head-to-head records for repeat opponents, your nemesis and favourite opponents, results against higher/lower rated players over time. | ★★ | S |
| 1.9 | **Opening repertoire by colour** | Separate White and Black repertoires, score and performance rating per opening, trend over time, openings with enough games that cost you the most points. | ★★★ | S-M |
| 1.10 | **Activity calendar** | A GitHub-style calendar of games per day, with results colour. | ★ | S |
| 1.11 | **Rating volatility and plateaus** | Rating change per game, best and worst rating swings, detection of a plateau ("flat for 3 months"). | ★ | S |
| 1.12 | **Time control and platform comparison** | One table comparing all your time controls and sites side by side: games, score, performance, trend. | ★★ | S |

## 2. From the PGN (clocks and positions; needs the extended facts)

| # | Idea | What the user sees | Impact | Effort |
| --- | --- | --- | --- | --- |
| 2.1 | **Time management profile** | Average time used in the opening, middlegame and endgame; time left at the end of wins vs losses; how often you drop below 10% of your clock. | ★★★ | M |
| 2.2 | **Time trouble results** | Score in games where you got into time trouble vs games where you didn't. Games lost on time while ahead on the board (with reviews). | ★★★ | M |
| 2.3 | **Opponent's clock vs mine** | How often you are behind on the clock at move 20, and what that does to your score. | ★★ | M |
| 2.4 | **Castling habits** | When and which side you castle, score when you castle late or not at all, opposite-side castling games. | ★★ | M |
| 2.5 | **Endgame types** | Score by endgame type reached (rook, minor piece, queen, pawn), and how often you convert an extra pawn there. | ★★ | M |
| 2.6 | **Out of book** | At which move you leave known theory per opening, and how you score when the opponent deviates first vs you. | ★★ | M |
| 2.7 | **Early queen trades** | Score in games with an early queen trade vs without (do you prefer quiet or sharp games). | ★ | M |

## 3. From the engine reviews (needs `reviewFacts`)

These are the most valuable, because they explain *why* results happen. They only cover reviewed games, so each card
must say "based on N reviewed games" and point to bulk review when the sample is small.

| # | Idea | What the user sees | Impact | Effort |
| --- | --- | --- | --- | --- |
| 3.1 | **Accuracy trend** | Accuracy (default method) over time per time control, with a moving average; you vs your opponents. | ★★★ | M |
| 3.2 | **Weakest phase** | Accuracy and blunders per phase (opening, middlegame, endgame). "Your endgame accuracy is 12 points below your middlegame." The single most actionable training pointer. | ★★★ | M |
| 3.3 | **Conversion and resilience** | How often you win from a winning position (+2 or more), and how often you save a lost one. Chess.com and Lichess users know this from their insights; it tells "I can't finish games" from "I get bad positions". | ★★★ | M |
| 3.4 | **Blunders and mistakes per game** | Trend of blunders, mistakes and inaccuracies per game; the move number where your first mistake usually happens. | ★★★ | M |
| 3.5 | **Mistakes under time pressure** | Share of your blunders made with little time left vs with plenty. Separates "think more" from "manage the clock". | ★★★ | M |
| 3.6 | **Opening outcome by eval** | The eval after move 10 and 15 per opening: which openings actually give you good positions, regardless of the result. | ★★★ | M |
| 3.7 | **Thrown games** | Games you lost or drew from a winning position, listed with the move that threw it, one click to review it. | ★★★ | S (with 3.3) |
| 3.8 | **Missed chances** | Missed mates and missed wins of material (from Miss / explanations), per month. | ★★ | M |
| 3.9 | **Mistake patterns** | What your blunders have in common: hanging pieces, missed forks, back-rank mates, which piece you blunder with. Links to matching puzzle themes. | ★★★ | L |
| 3.10 | **Accuracy vs result and vs opponent** | Do you lose because you play worse or because opponents play better; accuracy against stronger vs weaker opponents. | ★★ | M |
| 3.11 | **Estimated playing strength** | The rating estimate from accuracy (already computed per game) as a trend, next to the real rating. | ★★ | S |
| 3.12 | **Move class distribution** | Your share of best/excellent/good moves over time (Chess.com method), brilliant and great move counts. Mostly motivational. | ★ | S |

## 4. Puzzles crossed with games

| # | Idea | What the user sees | Impact | Effort |
| --- | --- | --- | --- | --- |
| 4.1 | **Training plan** | Weak puzzle themes next to the mistake patterns in your own games (3.9), with a "train this" link. | ★★★ | M (after 3.9) |
| 4.2 | **Puzzle rating vs game rating** | Both on one timeline: does puzzle work show up in games? | ★ | S |

## 5. How to present it

| # | Idea | What the user sees | Impact | Effort |
| --- | --- | --- | --- | --- |
| 5.1 | **Insights page** | A new "Insights" page with sections (Results, Time, Openings, Play quality) instead of crowding the Overview. Each card follows the Dashboard filters (time control, platform, date range). | ★★★ | M |
| 5.2 | **Written insights** | The top 3-5 findings as plain sentences ("You win 58% as White but 44% as Black in the Sicilian"), ranked by size and only shown when the sample is big enough. This is what turns numbers into advice. | ★★★ | M |
| 5.3 | **Sample-size guards** | Minimum game counts and a confidence range on percentages, so 3 games never produce a headline. Needed by everything above. | ★★★ | S |
| 5.4 | **Monthly report card** | A summary of the last month vs the one before: rating, performance, accuracy, best game, worst blunder, most played opening. Shareable as an image. | ★★ | M |
| 5.5 | **Click through to games** | Every number links to the games behind it (Games list with a filter), so the user can check and review them. | ★★★ | M |

## Recommendation

If you want the most insight for the least work, in this order:

1. **Quick wins on existing data:** 1.1 performance rating, 1.2 expected vs actual, 1.3 tilt and sessions, 1.4 time
   of day, 1.9 repertoire by colour, with 5.3 sample-size guards. All S, all from `gameFacts`.
2. **An Insights page (5.1)** to hold them, with click-through (5.5).
3. **`reviewFacts`** and on top of it 3.2 weakest phase, 3.3 conversion and resilience, 3.7 thrown games, 3.1
   accuracy trend, 3.6 opening outcome by eval. This is the biggest jump in value: it explains results, not just
   counts them.
4. **Clock fields on `gameFacts`** and 2.1, 2.2, 3.5 time management (very telling for blitz and bullet players).
5. **Written insights (5.2)** once there are enough stats to rank.
6. Later: mistake patterns (3.9) and the training plan (4.1), the hardest but the most "coach-like" feature.

## Build plan

1. **Insights page from the game facts** (done): 1.1–1.9, 1.12 in part, 5.1, 5.3. Chess.com ratings turned out to be
   post-game, so expectations use estimated pre-game ratings (`preGameRatings`).
2. **Review facts** (done): a derived `reviewFacts` table filled in the background from stored reviews, and the review-based
   stats on Insights: 3.1, 3.2, 3.3, 3.4, 3.6, 3.7, 3.10, 3.11.
3. **Clock facts** (done): clock fields on `gameFacts`, and 2.1, 2.2, 2.3, 3.5.
4. **Written insights** (done): 5.2, the biggest findings as sentences at the top of Insights.
