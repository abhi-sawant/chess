# Chess Stats

**Use it at [chess.slowatcoding.com](https://chess.slowatcoding.com).**

A private home for all your chess games. Import games from Chess.com, Lichess or any PGN, then:
- see where you win and lose,
- review games with Stockfish 19,
- learn and practise any opening,
- train on 6.2 million lichess puzzles.

Everything runs and is stored in your browser. No account is needed and there are no analytics. If you want a backup
that survives clearing site data, an optional account syncs your library between browsers. It works in Chrome and
Edge 111, Firefox 128 and Safari 16.4, or newer.

- **Private by default.** Games, reviews and puzzle progress live in your browser. Stockfish runs on your device.
- **Across sites.** Chess.com, Lichess and any PGN go into one library, with duplicates removed.
- **Free deep review.** Lichess's accuracy formulas or Chess.com-style classifications (your choice), eval graph, best
  lines, a coach and "learn from your mistakes". No paywall and no daily limit.
- **Honest openings.** Openings are named from the actual positions, so transpositions are caught.
- **Works offline.** Install it as an app; games, stats, reviews and the opening trainer work with no connection.

Part 1 of this file is for players. [Part 2](#part-2-hosting-your-own-copy) is for
developers who want to host their own copy.

---

## Contents

**Part 1: Using Chess Stats**
- [Getting started](#getting-started)
- [Importing games](#importing-games)
- [Overview, Games and Openings](#overview-games-and-openings)
- [Insights](#insights)
- [Game review](#game-review)
- [Bulk review](#bulk-review)
- [Opening trainer](#opening-trainer)
- [Playing against the engine and endgames](#playing-against-the-engine-and-endgames)
- [Analysis board](#analysis-board)
- [Puzzles](#puzzles)
- [Settings and backups](#settings-and-backups)
- [Account and sync (optional)](#account-and-sync-optional)
- [Install and offline](#install-and-offline)
- [Privacy and network use](#privacy-and-network-use)

**Part 2: Hosting your own copy**
- [What you are hosting](#what-you-are-hosting)
- [Build the web app](#build-the-web-app)
- [Configure the web server](#configure-the-web-server)
- [The sync backend (optional)](#the-sync-backend-optional)
- [Continuous deployment and releases](#continuous-deployment-and-releases)
- [Contributing](#contributing)

[Licensing and credits](#licensing-and-credits)

---

# Part 1: Using Chess Stats

## Getting started

1. Open **[chess.slowatcoding.com](https://chess.slowatcoding.com)**. There is nothing to install and no sign-up.
2. Open **Import**. Sync your Chess.com or Lichess account, or paste/drop PGN or Chess.com JSON.
3. Say which player is you when the app asks (or add your usernames in **Settings**): stats only count games where one of
   your usernames played.
4. Browse **Overview**, **Games**, **Openings** and **Insights**, and open any game's **Review**.
5. Try **Puzzles** or the **Opening trainer**, or **To review** in the sidebar for your recent unreviewed losses.

## Importing games

The Import page has three ways in. An import keeps running while you use the rest of the app: the sidebar (the top bar on
small screens) shows its progress and a **Cancel** button. Games are saved as they arrive, so cancelling keeps what was
imported and the next sync carries on from there. The first time you sync a name, the app asks whether it is you; other
players' games are kept but don't count in your statistics.

**Sync from Chess.com.** Enter a username. The app downloads every public game and your current ratings from the
Chess.com Published-Data API. Only the username is sent. Later syncs fetch only the months that can have new games;
**re-download all** fetches everything again. Synced ratings appear on the Overview.

**Sync from Lichess.** Enter a username. The app downloads your public games from the Lichess API. Lichess only allows
the game export with a personal API token (no scopes needed; create one at lichess.org/account/oauth/token and paste it
on the Import page), so the username and the token are sent to lichess.org. Later syncs fetch only games newer than the last
one, plus correspondence games from recent weeks, which can finish late. **re-download all** works as for Chess.com.

**Get new games.** After the first sync, this button on the Overview and Games pages syncs all your accounts in one go, then
offers to review the new losses. **Settings → New games** can also check when the app opens (at most every 30 minutes) and
review new games after every sync, 50 at most. Both are off until you turn them on.

**Paste text or drop files.** You can drop several files of different kinds at once. The app detects:
1. Single or multi-game **PGN** from any site (for Lichess, export your games as PGN).
2. One **Chess.com month**: `{"games":[...]}`, the shape the API returns for a monthly archive, or just its list of
   games.
3. A **Chess.com bulk export**: an object of months keyed by archive URL.

Files can be gzipped (`.pgn.gz`), and can be dropped anywhere on the page. With the app installed from Chrome or Edge on a
computer, a `.pgn` file can also be opened with it from the file manager.

Import details:
- Large files import in the background, so the page doesn't freeze.
- **Duplicates** are skipped using a fingerprint of players, start time and moves. So the Chess.com API form and the
  bare PGN of the same game count as one game. So do two copies with the same link and moves.
  Importing a copy with more in it (clocks, ratings) fills in what your copy lacks.
- A game that only has a month or year keeps just that, and one without a date shows **No date**.
- **Openings** are detected from the moves by position (the lichess CC0 opening set), not read from site metadata.
  The site's own label is kept only for comparison.
- Variants, games from a custom position, and games with no moves or no result are not imported and are counted as skipped.
- When added games match none of your usernames, the summary says how many and asks whether the most common player is you.
- **Recent imports** lists your last 10 imports with counts of added, known and left-out games. **Details** shows which were left
  out and why, and an import that was interrupted says so. **Undo this import** there deletes the games it added.

## Overview, Games and Openings

**Overview** (the Dashboard):
- A rating card with your rating history, one time control at a time and one line per site (and per account, if you have
  more than one on a site), with a smoothed line over the ups and downs. Tiles show your current rating in each time control. Without ratings it shows your score.
- Your last review with its accuracies and biggest mistake, or your latest loss to review.
- Win/draw/loss summary and KPIs. With a date range picked, each shows the change from the period before it (when both
  have at least 30 games), in colour when it is more than luck usually makes.
- **This week**: the puzzles and opening lines due for review, and the losses to review.
- Score by colour and by opponent's rating, next to the expected score.
- How games end (checkmate, resignation, timeout, ...).
- Games per month.
- Your most played openings as White and as Black, with your score (a draw counts half).
- Chess.com ratings from the last sync.
- A **To review** card.

The **Filters** button lets you filter by platform, time control, colour and date range (or your own dates), and leave out casual games. The
filters are part of the page's address, so a reload or a bookmark keeps them.

Underlined numbers here, on Openings and on Insights open the games they count. So does a month in the chart (on a touch
screen, tap it twice).

**Games**:
- A table you can search by opponent or opening.
  **Filters** holds review status, result, time control, platform, dates, colour, ending, opening and variation, how the game went (castling, queens, endgame), time trouble, rated or casual, and games not matched to you. Each filter in use shows as a chip that a click removes.
  The search takes words in any order, without accents or punctuation (`queens gambit`), and ECO codes (`B12`). Going back
  from a game returns to the same list, page and position.
- Select games to review, export or delete them in bulk. Deleting also removes their reviews, notes and puzzles (on your
  other devices too when you are signed in), and **Undo** brings them back for a few seconds. A game's own page has a delete
  button as well. A normal sync leaves deleted games out; **re-download all** or importing the file brings them back.
- **Export** the selected games, or all that the filters match, as one PGN file: plain, or annotated with the reviews and your notes.
- **Star** a game and write a short **lesson** from it on its review page. The list shows both, and **Filters** has
  **Starred** and **With notes** (a lesson, comments, variations or drawings of yours).
- The games against one opponent (from the search or Insights) start with your **head-to-head** results, also by colour.
- **To review** in the sidebar is a shortcut to your unreviewed losses from the 30 days before your newest game, leaving out games that ended after a few moves. Its
  badge shows how many there are.

**Openings**: an opening tree of families and variations with your results in each, with the same filters as Overview and Insights. Pick one
to see its moves, how it scores against your usual with each colour, where it leaves you after move 10 and 15 (from your
reviews), its points over time, where you and your opponents leave the opening book, and your games in it. Sort by **Points ±** to see which openings cost you the most.

**Scout an opponent** (linked from Import and from the games against someone): fetch up to 200 of a player's latest public
games on Chess.com or Lichess, and see their results, recent form and openings as White and as Black. Those games are kept
apart: they are never in your games, statistics, backup or account, and you can delete them on the same page.

**Search** (`Ctrl K` / `⌘ K`) in the sidebar (a search button at the top on small screens) jumps to an opponent's games, an opening, a course in the opening trainer, a puzzle theme or a page.

## Insights

**Insights** goes past win rates to show why your results are what they are. It uses the same filters as the Overview
(they carry over between the two pages). Results are read as a **score** (a draw counts half) and compared with the
score your rating gaps predicted, so a +5 means you did 5 percentage points better than expected against those
opponents. The tabs are Results, When you play, Openings, Play quality and Clock. Chess.com reports ratings after each game, so the app works out the ratings before it from your previous
game. Groups with fewer than 10 games are dimmed and never treated as a pattern.

**What stands out** opens the page: up to five plain sentences about the biggest differences in your games (a colour,
a time of day, tilt after losses, long sittings, openings, time trouble, your weakest phase, converting winning
positions, moves played too quickly). Each has a link to what to do about it. The comparisons allow for how many groups were looked at, so random results rarely produce one. Treat them
as hints all the same.

- **Score, against expectation, performance rating** (per site and time control) and your streaks.
- **Against stronger and weaker opponents**: your score by rating gap, next to the expected score.
- **Sessions and tilt**: your score in the game after a win, a loss or two losses in a row, and by game number in a
  sitting.
- **Upsets**: your best wins and toughest losses by rating gap, one click from their review.
- **When you play**: a weekday and hour heatmap, and your score by time of day and weekday.
- **Game length** and **how games end** per time control (on time, resignation).
- **Castling, queens and endgames**: your score by who castled where, when the queens came off, and the kind of endgame.
- **Openings** as White and as Black: score per opening family, and how it compares with your usual score
  with that colour.
- **Opponents you meet most**, with head-to-head records.

**Play quality** reads your engine reviews, judged by your default review method; the buttons at the top switch to
another one for this view. It covers the
reviewed games in view, so review more games (in bulk from **Games**) for sharper numbers. If you
reviewed mostly losses, every accuracy figure and the winning and lost position figures are left out, and a button offers the games
that would even out the mix.
- **Accuracy**, blunders per game, and how often you won a winning position (about +4 or better) or saved a lost one.
- **Kinds of mistakes**: what your mistakes missed and what they allowed (forks, hanging pieces, checkmates and so on), with links to
  those games and to puzzles on the theme. It also says how many mistakes have no reason the app can name.
- **Blunders you punish**: how often you took advantage of an opponent's blunder, next to how often they did with yours.
- **By phase**: accuracy and errors per 10 moves in the opening, middlegame and endgame, next to your opponents',
  and the phase where you lose most ground to them.
- **Accuracy over time**, yours and your opponents', and accuracy in wins, draws and losses.
- **Thrown games**: games you stood winning in but didn't win, each opening at the move that gave it away.
- **Where your openings leave you**: your winning chances by the engine after move 10 and 15, per opening.

**Clock** reads the clock times stored in Chess.com and Lichess games. Time trouble means a tenth of
your starting time or less (at least 10 seconds), or running out of time.
- How often you and your opponents get into time trouble, and your score when only you, only they, both or neither did.
- Your score when you are ahead, level or behind on the clock at move 20, next to your average in games that got there.
- How much of your clock is left after move 10, 20, 30 and 40, next to your opponents'.
- From reviewed games: how often you go wrong by how long you thought about the move, without book moves and recaptures.
- From reviewed games: your error rate in time trouble against the rest, and games you lost on time in a better
  position.

## Game review

Open **Games → Review** on any game and press **Analyse game**. Stockfish 19 analyses every position on your device.
**Go to the moves** opens the board without a review.

**Engines** (pick one in the review or bulk-review dialog, depth 12–20):

| Engine | Size | Notes |
|---|---|---|
| Stockfish 19 Lite | 1.7 MB | Default. Single thread, loads instantly. |
| Stockfish 19 Lite (multi-thread) | 1.6 MB | For the live engine; slower than Lite for reviews. Falls back to Lite if your browser can't run threads. |
| Stockfish 19 Full NNUE | ~94 MB | Strongest. Downloaded only when you choose it, then cached in the browser. Each copy needs about 350 MB of memory, so reviews run as many side by side as your memory and cores allow (up to 8; 2 in Firefox and Safari, which don't report memory, and on phones). |

**Three review methods.** A game is analysed by the engine once, and that analysis is scored all three ways. Every
review saves all three scores (and syncs them), and the review summary shows each in its own tab. The default method,
set in Settings, is the tab a review opens with, the accuracy the Games list and Overview show, and how puzzles from
your games, the analysis board and the opening trainer judge moves.

| Method | What it copies |
|---|---|
| **Lichess** (default) | Lichess's published formulas, exactly: win-chance accuracy with its windowed game average, inaccuracy / mistake / blunder by lost winning chances, average centipawn loss and per-phase accuracy. Shown as a whole number, as on lichess. |
| **Chess.com style** | Chess.com's classifications (brilliant, great, best, excellent, good, book, inaccuracy, mistake, miss, blunder) by its published expected-points bands, scaled by the player's rating (in Chess.com games), and an accuracy fitted to Chess.com's own numbers on real games. Brilliant (a piece left for the taking), Great, Miss and the book are fitted to Chess.com's own labels on 320 games: about 60% of moves get exactly Chess.com's label and 85% are within one step, as close as public copies get. Chess.com keeps its formula secret, so this is a close estimate. |
| **Original** | This app's first method, kept so older reviews still read the same. |

The numbers can still differ from the sites' own by a few points: Lichess and Chess.com analyse with their own
servers' engines and settings, and accuracy is very sensitive to the engine's evaluations. Reviews made before the
methods existed get their other two scores worked out in the background, from the saved analysis.

A review opens on the game's numbers: accuracy, move classifications and ratings. **Start review** then opens the moves:
the board on the left, the move list on the right. The back button (or your browser's) returns to the numbers.

**The review shows:**
- Per-move classification: brilliant, great, best, excellent, good, book, forced, inaccuracy, mistake, miss and blunder
  (Chess.com style and Original), or inaccuracy, mistake and blunder only (Lichess).
- Badges and best-move arrows on the board. Green is the best move, blue is the only good move (everything else is
  clearly worse), grey is a close alternative (thinner means worse) and red is a threat.
- Accuracy per side, ACPL, per-phase accuracy (opening, middlegame, endgame) and an estimated game rating (not for
  Lichess, which shows none).
- An eval graph and a move-time chart from the game's clock data, with the average and longest think of each side.
- Under every inaccuracy, mistake, miss and blunder in the move list: the best line, up to five moves for each side.
  Click a move to step through the line, or hover for a preview.
- **Key moments** (button under the board): what went wrong or right at each turning point (yours and your
  opponent's; **Mine** leaves theirs out), the full best line with
  "Play line", the engine's continuation after the move played, and the top 3 alternatives.
- **Learn from your mistakes** (button under the board): replay your errors and try to find the better move.
  At the end you see how many you solved, and can retry the ones you missed.
- Where the game left the opening book: who left it, what the book plays there, whether the move is a common mistake, and a
  link to the line in the opening trainer.
- **Next game to review** goes to your newest unreviewed loss, and the arrows on the summary follow the Games list you came from.
- Tabs under the moves: **Evaluation**, **Move times**, **Explorer** and **Share**.

**Interactive analysis board:**
- Drag or click moves to build variations. They show inline, like lichess.
- The evaluation bar follows you into variations, and works on unreviewed games too.
- The best-move arrow follows you into variations as well, even with the live engine off.
- Comment on the current move, promote it or delete it with the buttons under the move list, or right-click any move.
- Draw arrows and circles with right-click. Shift, Alt and Shift+Alt change the colour. Draw one again to remove it, or
  use **Clear all drawings** in the board options.
- Live Stockfish arrows (1–5 moves) and a threat mode, in the board options or with `L` and `X`.
- Your variations, comments and drawings are saved per game.
- Optional opening explorer with three sources: your own games, Masters and the Lichess database. For Lichess you
  choose the players' rating and the speed; it starts around your own rating. Your own games are found by position, so also when
  the moves came in another order (in the first 15 moves), and a link lists them.
- Optional endgame tablebase for 7 pieces or fewer, in the Explorer tab.
- **Share**: annotated PGN with classifications, evals, clocks and your variations, comments and drawings, the position's
  FEN, a link back to the position, and links to it on lichess and to the original game. The address of the page also
  follows the move on the board. **Open in analysis board** opens the position on the app's own [analysis board](#analysis-board).
- Comments, variations and arrows in a PGN you import are shown on the board.

**Keyboard shortcuts** (press `?` on the review page):

| Key | Action |
|---|---|
| `←` / `→` | Previous / next move |
| `Home` / `End` | Start / end of the line |
| `↑` / `↓` | Switch between variations (without any, start / end of the line) |
| Mouse wheel on board | Step through moves (when the moves are beside the board) |
| `Space` | Play the best engine move (or press the button you reached with Tab) |
| `L` / `X` | Toggle live engine / show opponent threat |
| `F` / `A` | Flip board / autoplay |
| `M` | Type a move, such as `Nf3` (on every board; also reachable with Tab) |
| `R` | Learn from your mistakes |
| `N` / `P` | Next / previous key moment |
| `Esc` | Close help, leave retry mode, close key moments |

Reviews are saved, so reopening a game is instant. When a deeper change needs a new analysis, older reviews are marked
outdated rather than deleted.

## Bulk review

Select games on the Games page and choose **Review selected**. The header checkbox selects the games on the current
page; **Review all** (**Review these** when a filter is on) takes every game the filters match. You can pick the engine, the depth and the
speed. The dialog estimates how long the run will take. On a phone, tap a game's card to open it.

- **Maximum** (the default) uses all processor cores but one, on phones too. Other apps may feel slower meanwhile.
- **Balanced** takes longer but leaves room for other apps: up to 8 engines, up to 4 on phones.

These numbers are for the Lite engine, and Maximum stops at 16 engines. The Full engine is limited by memory too (see the
engine table). The speed you pick also applies when you review a single game, and is only offered when it would make a
difference.

Games are analysed in the background with a pool of engines. The run keeps going while you move around the app, and
its progress shows in the sidebar (at the top on small screens). Games that already have an up-to-date review are skipped unless you ask to re-run
them. You can pause a run and resume it later, discard the rest, or retry games that failed. Analysing a single game works
the same way, so you can leave its page; during a bulk run, **Analyse next** puts a game at the front. Only one tab
reviews at a time. If browser storage fills up, the run pauses and keeps the games that are left.
The browser warns you before you close the tab mid-run, and an interrupted run can be resumed. The screen stays
on during a bulk review while the tab is showing. On a phone, switching to another app can pause the run until you
come back.

## Opening trainer

**Opening trainer** in the sidebar has every opening, not only the ones you play: 141 families and their 3,865 named
lines from the lichess opening database. Find one by name (a variation name like "Najdorf" works too), ECO code or moves, by first move,
or among the ones you have played (the most played first). Each opening opens on the board with its main line already in the move list:
press next (or the right arrow) to step through it, with the name of each variation shown where it starts. The board
faces the side you mostly have in that opening, or else the side that chooses it. The brown arrow is the next book move.

- **Book** lists the named moves from the position on the board, how often club players choose each one and where they
  lead. The most played move comes first. Pick one to follow that line.
- **Variations** lists all of the opening's named lines with the moves that set them apart. Lines fold into the one they
  branch from, and the list follows the board.
- **Pitfalls** lists the mistakes club players really make in this opening, the most played first. Pick one to see it on
  the board with the moves that punish it. At a position where many go wrong, it also says how often, what is best and
  how those players scored. Lines named after a known trap (Noah's Ark, the Lasker Trap and others) are listed below.
- **Explorer** is the opening explorer of the game review.

**Practice** tests you on the line you are looking at. The first time, you play it through once with the moves shown;
then you play it from memory, and only that run counts. White and Black are scheduled separately. You play your side from the first move (switch between White
and Black at the top) and the app plays the other. A move that isn't the line's is taken back and counted (another book move is taken back but not counted); after two
tries the piece to move is highlighted, and **Show move** gives the answer. When you finish, the line is scheduled for
review: a clean run pushes the next review further out (1 day, 3 days, then longer; it is due from the start of that day), and a run with mistakes brings it
back sooner. Practising a line again before it is due never pushes its review away. Lines due for review are listed
on Overview, and counted in the sidebar and on the opening's page.

**My lines** at the top of the trainer page lists every line you have practised, with its next review and how many runs in a row went
without a mistake. **Reset** starts a line over, and **Remove** takes it off the list (on your other devices too); both can be undone for a few seconds.

**My repertoire**, also at the top of the trainer page, holds the move you want to play in each position, for White and for Black.
**Fill from my games** starts it with the moves you play most (leaving out common mistakes), and **Add to my repertoire** under the moves in the trainer and
on the analysis board adds the line on the board; turn the board to choose the side. The page then shows the popular replies you have no move for yet, with
a suggestion, and where your own games leave your repertoire. **Practise** takes you through its lines one after the other, the ones due for review first.

A warning sign in the move list marks a position where a mistake is common on the next move. The numbers come from
Lichess blitz, rapid and classical games of players rated about 1200 to 1800; a move counts as a pitfall when at least
5% of them play it and Stockfish shows it to be a mistake or a blunder.

Move a piece at any point to try your own move. As on the analysis board, every move is evaluated and judged. When a
move leaves the book, the trainer says so and offers a way back. **Tactics** opens puzzles from games in that
opening, and **Learn** on the Openings page opens the trainer for the opening you picked. Nothing is downloaded: the
lines ship with the app and work offline.

## Playing against the engine and endgames

Play any position out against Stockfish, on your device. Start from the crossed-swords button in a game review, **Play** on the
analysis board, or the same button next to a thrown game in Insights. Choose your side and the engine's strength, from 1320 to full
strength. These are ratings on Stockfish's own scale, not your site's. You can take moves back, start again or resign.
Checkmate, stalemate, a third repetition and the fifty-move rule end the game. **Analyse** then opens it on the analysis board.

**Endgames** in the sidebar has 18 basic endgames to win or to hold against the engine at full strength, from two rooks to
the Lucena and Philidor positions. **Show how it's done** gives the plan and plays the whole solution
on the board, to step through. One counts as done once you reach the goal without taking a
move back; a draw is held after 30 moves if the engine is getting nowhere. Above them are endgames from your own reviewed games where
you let a win or a draw slip. The results are in the backup file, but they are not synced to your account.

## Analysis board

**Analysis board** in the sidebar is an empty board to try moves on, with no game needed. Play for both sides: the
evaluation bar and the best-move arrow follow the position, and every move appears in the list with its evaluation and
classification, with the better line under each error. Go back and play something else to start a variation; right-click a
move to comment on it, promote it or delete it. The board controls and shortcuts are the ones of the game review, without
Key moments and Learn from your mistakes. **Explorer** under the moves has the opening explorer and, with seven pieces
or fewer, the endgame tablebase. The moves are kept in this browser until you press **New** or start from a
position you set up; **Undo** brings them back for a few seconds after that, and after deleting moves.

**PGN / FEN** under the moves opens a FEN or a PGN you paste, with its variations, comments and arrows (the first game when there are
several), and gives your analysis back: **Copy FEN**, **Copy PGN** and **Download PGN**.

**Saved** under the moves keeps an analysis under a name. Changes are saved as you make them, and it is in the backup and on your other signed-in
devices. The list also has the last five analyses you didn't save, kept when something else took their place on the board; give one a name to keep it.

**Save as game** adds what is on the board to your games, for example one you played over the board. Say who played, the result, and if you like the
date and time control. The first line becomes the game; variations and comments come along.

**Open in analysis board** on a game review (Share), a finished puzzle or an opening opens that position here.

**Set up** creates any position without playing to it: drag pieces from the trays onto the board, around on it, or off it
to remove them. You can also click a piece and then the squares to put it on, right-click a square to empty it, or paste a
FEN. Choose the side to move and the castling rights. The evaluation and the best move update with every change, and **Undo** takes a change back; **Play
from here** goes on to the moves.

## Puzzles

A lichess-style trainer over the [lichess open puzzle database](https://database.lichess.org/#puzzles) (CC0, ~6.2M
puzzles).

- **Rated training**, with a Glicko-2 puzzle rating. You can set the difficulty (up to 600 points below or above your
  rating) and the side you play, or train unrated. Before your first puzzle you can start near the rating of your games.
  Training one motif or mate theme counts for half, because the theme is a hint. A wrong move is taken back at once so you can try again, and
  **Previous puzzle** goes back. A puzzle you leave half-way is still there when you come back.
- A solved puzzle stays on the board: play your own moves from any point of the line, or turn on the engine. **Reset**
  returns to the solution and **Next puzzle** goes on.
- **Hint** marks the piece, then the move. A puzzle solved with a hint or the solution doesn't count as solved; **History** shows it as "With hint".
- Keys: `N` or `Enter` for the next puzzle, `H` for a hint, `M` to type a move, and the arrow keys to step. `?` lists them all. Right-click
  and drag to draw arrows on the board.
- After a wrong move, **Explore my move** shows it on the board with the engine's answer once the puzzle is over.
- **Review**: a puzzle you miss or solve with a hint comes back the next day, then after longer and longer breaks, until you
  know it. The number due shows in the sidebar and on Overview. **Don't repeat** takes one off, and puzzles you missed
  before this existed can be added, a few a day.
- The time shown after a puzzle leaves out the time the tab was hidden. **Save puzzle** keeps one to find again in History.
- **View solution** shows the line and an arrow for the next move; step through it with the buttons under the board.
- **Themes** in categories, with your success rate on each.
- **Puzzles by opening**, the ones you play most first.
- **Puzzle Storm**: 3 minutes. Combos add time and a mistake costs 10 seconds.
- **Puzzle Streak**: no clock, one mistake ends it, and you can skip one puzzle.
- **Puzzle Rush**: 3 min, 5 min or Survival, with three strikes.
- Runs are saved after every puzzle. You can leave a Streak or Survival run and resume it later. Every run
  keeps its own page, which shows the right move for your mistakes and lets you go through the puzzles you missed. The clock stops while a puzzle loads.
- **Daily puzzle**: your first try is the one that counts; **Replay** it as often as you like.
- **My games**: puzzles made from the mistakes, misses and blunders in your 300 newest reviewed games, mixed
  across games, with the opponent, the date and the move you played. Filter them by kind of mistake or game phase.
  They go on for more than one move while your next move is clearly the only good one. A good move that isn't the best
  one counts as solved too, and the puzzle names the stronger move; the engine checks moves the review didn't look at.
- **Show an earlier position**, in the training settings, keeps the board up to two moves behind: you play the moves since in your
  head and pick the squares of your move. Unrated.
- **Exercises** are three without a rating:
  - **Guess the move**: go through a game you reviewed and find each move of one side. The review judges your guesses, without the
    engine, and your score is compared with the moves of the game. Also linked from every review.
  - **Find the blunder**: a few moves of one of your reviewed games, with one blunder among them.
  - **Puzzle sets**: 20 to 200 puzzles you solve again in cycles, with the time and accuracy of each cycle.
- **Dashboard**: quick starts for training, the daily puzzle, your own games and the runs, then rating history, performance, and the themes where you solve clearly more or fewer puzzles than their ratings
  predict. It counts rated training; switch to **All puzzles** to include runs and replays. **History** lists every puzzle you tried,
  by result, mode, theme or saved.

Puzzles load in batches as you play. Fetched batches are cached and used first, so a new one (about 1.2 MB) is only needed
now and then. Without a connection you train on the batches you
already have; puzzles from your own games always work offline. **Keep puzzles for offline use**, at the foot of the puzzle dashboard, downloads
enough for training at your level and for the runs (about 18 MB; the size is shown first), and removes them again.

## Settings and backups

- **Your usernames** per platform (Chess.com, Lichess, other). Each shows how many games it matches. Changing them re-matches every game to your side;
  removing one can be undone.
- **Appearance**: system, light or dark theme; the board in green, brown, blue or grey; coordinates on or off; and
  arrows and badges in colours that are safe for colour-blind players.
- **App**: see the version and get a waiting update, install Chess Stats as an app, see offline status, and ask the browser to keep your data from being cleared
  when the device is low on space. **Library check** compares the lists and stats with your games and reviews and repairs what
  doesn't match. **Diagnostics** shows a text to add to a problem report (version, space used, number of rows, whether the
  engine starts, last errors) and copies it; it holds no games, names, email or tokens, and nothing is sent.
- **Game review**:
  - the default review method (Lichess, Chess.com style or Original): the tab a review opens with, the accuracy the
    Games list and Overview show, and how puzzles from your games, the analysis board and the opening trainer judge
    moves,
  - move sounds,
  - best-move arrows,
  - classification badges,
  - the opt-in lichess opening explorer and tablebase. If the explorer asks for a Lichess API token, add it on the
    Import page.
- **Engine and licenses**: Stockfish GPLv3 notice, source links, and piece set and puzzle credits.
- **Your data**:
  - **Export backup** downloads a `.jsonl` file with your usernames, games, engine reviews, annotations, stars and lessons, puzzle rating,
    puzzle history, runs, sets and puzzles on repeat, your practised opening lines and repertoire, saved analyses, endgame results, preferences and the analysis board (never your sign-in or Lichess token). It is written in pages, so even a very large library exports.
  - **Restore from backup** reads such a file (older `.json` backups still work) and first shows its date and what is in
    it. It then adds what is missing here. Nothing is deleted, and when something is on both sides the newer copy stays.
    A damaged file is restored as far as it can be read, and the result says what is missing.
  - **Delete all games** (with their reviews, annotations, the puzzles made from them and the import history), **Delete all reviews** (keeps games and annotations) and **Reset puzzle progress**.
  - **Clear downloaded puzzles** frees the space of the puzzle batches kept for offline use. Your progress stays.

> Browser storage is lost if you clear site data or switch browsers, so keep a backup (or sign in to sync). Backup
> files do **not** include the Chess.com and Lichess sync state: the next sync re-fetches all months. While you are signed
> out, Overview reminds you to export one; **Not now** hides that for 30 days.

## Account and sync (optional)

**Settings → Account and sync.** Enter your email, type the 6-digit code you receive, and you are signed in. There are
no passwords.

- **What syncs**: games, engine reviews, board annotations, stars and lessons, your usernames, puzzle progress (rating, history,
  Storm/Streak/Rush runs, puzzles on repeat, puzzle sets), opening practice, your repertoire, saved analyses, and your default review method, board and puzzle preferences. Theme, engine
  and depth, and everything about lichess lookups stay per browser. **What this browser syncs** in Settings leaves out
  what you don't want on a device; games and usernames always sync.
- **When**: automatically a few seconds after changes, when the app opens, every few minutes, when you come
  back to the tab or online, plus a **Sync now** button. A cloud icon at the foot of the sidebar (at the top on small screens) shows the state.
  Offline, changes wait in the browser. If sync ever stops by itself (an expired sign-in), the icon says **Sync off**
  until you sign in again or dismiss the note in Settings.
- **Signing in on a new browser** downloads your whole cloud copy. When there is a lot of it, a dialog shows what is
  coming (games, reviews, annotations, puzzle results, practised opening lines), the download size and an estimated time, then live progress
  with the time left. You can keep using the app meanwhile: **Continue in background** hides it, and the sync indicator shows
  the percentage until it finishes; the stats pages say how many games are here so far. An interrupted download resumes
  where it stopped.
- **Signing in on a browser that already has data** asks first, then merges both libraries. Signing in to the same account
  again just carries on: what you deleted while signed out is deleted everywhere.
- **Sign out** uploads what is waiting and keeps everything in that browser. While signed in, **Delete all games** asks
  whether to delete them everywhere (all signed-in devices) or only in this browser, which signs it out first.
- **Change email** moves the account to another address, confirmed by a code sent there.
- **Signed-in browsers** lists every browser that is signed in, with when it signed in and was last used. Sign out one of them,
  or everywhere else at once, for example after losing a phone. They stop syncing and keep the data they have.
- **Recently deleted**: your account keeps deleted reviews and annotations for 30 days (or until it needs the space), so you
  can restore them. It shows only when there is something to restore.
- **Delete cloud copy** and **Delete account** remove your data from the server and sign out every browser that uses the
  account. Each browser keeps its own data.
- Analysis still runs only on your device. The server stores compressed data and never analyses it. It is
  not end-to-end encrypted: the owner of the server could read it.

## Install and offline

Chess Stats is a Progressive Web App. In Chrome, Edge and other Chromium browsers, use **Install app** in the sidebar
or in Settings, or the install icon in the address bar. On iPhone and iPad, tap Share, then **Add to Home Screen** in
Safari. The installed app opens in its own window, with shortcuts to To review, Puzzles and Import.

The app and the Lite engines (about 7.5 MB) are saved on your first visit. After that, games, stats, openings, the opening
trainer and reviews work with no connection. The Full engine and the puzzle batches, once downloaded, are cached too. When a new
version is out, a prompt offers to reload; it never reloads on its own, so a bulk review is not interrupted. After
**Later**, Settings > App keeps the update ready, with a link to what's new. Installing
also asks the browser to keep the app's storage persistent, so your games are not cleared under storage pressure.

## Privacy and network use

Without an account, your games never leave the browser. The only network requests are:

| Request | When | What is sent |
|---|---|---|
| `api.chess.com` | You start a Chess.com sync, or the app opens and **Check for new games** is on in Settings (off by default) | Your Chess.com username |
| `lichess.org` | The same, for Lichess | Your Lichess username and API token |
| `api.chess.com` or `lichess.org` | You fetch a player's games on **Scout an opponent** | That player's name; on Lichess also your API token |
| `explorer.lichess.ovh`, `tablebase.lichess.ovh` | Only if you turn on the explorer / tablebase, in Settings or in the Explorer tab | The board position (FEN); the explorer also gets the rating range and speeds to count, and your Lichess token if you set one |
| The app's own site | Loading the app, the engines (Full NNUE only when you choose it) and puzzles | Nothing |
| `api.chess.slowatcoding.com` | Only if you sign in to an account | Your email to sign in; then your games, reviews, annotations, stars and lessons, usernames, puzzle progress, opening practice, repertoire, saved analyses and preferences |

Fonts are self-hosted, and there is no telemetry or analytics.

---

# Part 2: Hosting your own copy

This part is for developers who want to run Chess Stats on their own domain. Architecture notes for contributors are
in [CLAUDE.md](CLAUDE.md).

## What you are hosting

- **The web app**: a static site (React, Vite, TypeScript, Tailwind CSS and shadcn/ui). It works on any static host, with no server code.
- **Puzzle shards** (optional): static gzip files built from the lichess puzzle database, served from the same site or
  another host. Without them, the puzzle pages say so and the rest of the app works.
- **The sync backend** (optional): a small PHP 8.1+ and MySQL API in `backend/`, made for shared hosting (cPanel).
  Without it, the app is fully local and the account card has nothing to talk to.

## Build the web app

Requires Node.js 22.15 or newer (the puzzle build uses its built-in zstd). The project is developed and deployed on
Node 26.

```
npm install                        # also copies the Stockfish builds into public/engines/
npm run opening-data               # optional: rebuild the opening pitfalls (needs a Lichess API token; hours)
npm run puzzles                    # optional: downloads ~310 MB (cached in .cache/), writes public/puzzles/ (~360 MB)
npm run build                      # type-check and build -> dist/
npm run preview                    # optional: serve dist/ locally with the right headers to check it
```

Build-time settings (Vite env vars, e.g. in `.env.production`):

| Variable | Purpose |
|---|---|
| `VITE_API_BASE` | URL of your sync backend. The repo's `.env.production` points at the official one, so change it (or leave sync unused). |
| `VITE_PUZZLES_BASE` | Where the puzzle shards live, if not `<site>/puzzles/`. |

To host under a sub-path, set Vite's `base` in `vite.config.ts`; the router, engine and puzzle URLs follow it.

## Configure the web server

Upload `dist/` and make sure the host does the following:

- **Cross-origin isolation headers** on every response, to enable the multi-thread engine:
  ```
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  ```
  Without them the app still works, but uses the single-thread engine.
- **SPA fallback**: serve `index.html` for any request that is not a file, so deep links and refreshes work
  (Netlify `_redirects`, nginx `try_files $uri /index.html`, and so on). `/puzzles` is both a page and the folder of
  puzzle files: `/puzzles` and `/puzzles/` must serve `index.html` too.
- **No caching** of `index.html`, `sw.js` and `manifest.webmanifest` (`Cache-Control: no-cache`), so users get new
  versions. Installing as an app needs HTTPS.
- **Puzzles on another host**: that host must send CORS and `Cross-Origin-Resource-Policy: cross-origin` headers,
  because the app runs with COEP `require-corp`.

**Apache / LiteSpeed (e.g. cPanel)**: `public/.htaccess` is copied into `dist/` and does the first three, plus an
HTTPS redirect.

## The sync backend (optional)

The backend stores each user's data as opaque gzip blobs and sends 6-digit sign-in codes by email. It needs PHP 8.1+,
MySQL and an SMTP mailbox. [backend/SETUP.md](backend/SETUP.md) is the step-by-step guide: creating the database,
`config.php`, email (with SPF/DKIM/DMARC), the daily cleanup cron job, and an end-to-end smoke test.

When it is running, build the app with `VITE_API_BASE` set to its URL, and add your app's origin to `cors_origins` in
the backend's `config.php`.

## Continuous deployment and releases

Pull requests and other branches are checked (format, lint, types, build, tests) by `.github/workflows/check.yml`.
The repo's GitHub Actions deploy and release from `master`. To use them for your own host:

- **Deploy** (`.github/workflows/deploy.yml`): a push that touches the app lints and tests it, builds it and uploads
  `dist/` to the web host over FTPS. A push that touches `backend/` runs the API smoke test against MySQL and uploads
  the API. Only changed files are uploaded. Puzzle shards, the server's `config.php` and `storage/` are never touched. If the
  database schema changed, the backend upload waits until you import the migration and run Deploy by hand. When a push changes both, the app goes
  live only after the API upload succeeded. Set these
  repository secrets: `FTP_SERVER`; `FTP_WEB_USERNAME`, `FTP_WEB_PASSWORD` and `FTP_WEB_DIR` for the app;
  `FTP_API_USERNAME`, `FTP_API_PASSWORD` and `FTP_API_DIR` for the API (the target folders as those accounts see them,
  ending in `/`). [backend/SETUP.md](backend/SETUP.md) 7.1 explains them.
- **Release** (`.github/workflows/release.yml`): when a push to `master` changes the `VERSION` file (it must match
  `package.json` and `package-lock.json`) and `CHANGELOG.md` has a section for that version, it tags `vX.Y.Z` and publishes a GitHub Release with the web zip, the backend
  zip (when the API changed) and checksums. Release zips are also a way to host without building yourself.
- In Claude Code, `/release X.Y.Z` prepares a release: it bumps the version, writes the CHANGELOG entry, runs the
  tests and builds a local dry run in `releases/vX.Y.Z/`. Review it, commit and push to publish.

The puzzle shards are not deployed by the workflow. Build them once with `npm run puzzles` and upload
`public/puzzles/` to the host by hand.

## Contributing

[CLAUDE.md](CLAUDE.md) has the commands (tests, scripts), architecture and conventions. [PRODUCT.md](PRODUCT.md) and
[DESIGN.md](DESIGN.md) are the product and visual design references.

---

## Licensing and credits

- **Stockfish 19** ([sf_19](https://github.com/official-stockfish/Stockfish/releases/tag/sf_19)), via
  [stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js) by Nathan Rugg, is GPLv3. If you host or distribute
  the built app, you distribute Stockfish. Keep `public/engines/LICENSE-GPL-3.0.txt`, `SOURCE.txt` and the credits in
  Settings.
- **Openings** come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
- **Board pieces** are the [Fresca set](https://github.com/lichess-org/lila/tree/master/public/piece/fresca) by
  sadsnake1, unmodified, under CC BY-NC-SA 4.0: non-commercial use only. Keep `public/pieces/fresca/LICENSE.txt`.
- **Common opening mistakes and move popularity** come from the lichess.org opening explorer, judged with Stockfish.
- **Puzzles** come from the [lichess.org open puzzle database](https://database.lichess.org/#puzzles) (CC0).
- **Opening explorer and tablebase** are provided by lichess.org (opt-in).
- **Font**: Onest, self-hosted via `@fontsource-variable/onest`.
