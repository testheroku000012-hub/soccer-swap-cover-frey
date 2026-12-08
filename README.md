# Swap & Cover — Harbourlight Soccer

[![make.fun bounty](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/testheroku000012-hub/soccer-swap-cover-frey/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/testheroku000012-hub/soccer-swap-cover-frey/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)

A complete 6v6 arcade soccer game for the browser, built around one idea:
you do not just switch control to another player, you **swap places** with a
covering teammate. The shirt you leave behind becomes the cover shadow, and
while that cover holds its zone it recharges your swap energy — defence
literally pays for your next teleport.

Harbourlight (teal) vs Embervale (coral) under the floodlights at
Harbourlight Park: full pitch, two goals with nets, goalkeepers who parry,
AI teammates who hold formation and cover goal-side, opponents who press and
tackle, a 90-minute clock compressed into 150 seconds, scoreboard, match
centre (possession, shots, difficulty), live commentary ticker, crowd banks,
floodlights, ad boards, confetti goals and a full-time result screen.

## Controls

- **WASD / arrows** — move the highlighted player, **Shift** — sprint
- **J** — pass to the best lane, **K** or click — shoot toward the mouse
- **Q / Space** — swap places with your cover mate (or click any teammate)
- **L** — tackle, **P** — pause, **R** — restart, **1/2/3** — difficulty

## Run it

Serve the `game/` folder with any static server and open it in a desktop
browser, for example `python3 -m http.server -d game 8080`, then visit
http://localhost:8080. No network requests, no libraries, no build step.

Hand in / verify the dossier locally with Node 22:
`mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`

Entered in the make.fun bounty
[Make the best soccer game](https://make.fun/bounty/best-soccer-game-20261207-1600)
via referral code rcae6s1a. MIT licensed; all teams, names, art and sounds
are original.
