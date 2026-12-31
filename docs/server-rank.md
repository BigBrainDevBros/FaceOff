# Server Rank

The rank of a signed-in account is kept by the database (`tools/rank.sql`), not by the browser.
`src/meta/rank.js` is the game's side. Until the SQL has been run in the Supabase project the
game works exactly as before; after it, nothing else has to be switched on.

## Why

The base game works out rank points in the browser and `src/meta/cloudacct.js` uploads the
result in `profiles.data.acct`, a field the player's own browser may write. Anyone could give
themselves any rank. The wallet had the same problem and was moved to the server on
16 December; this does the same for the rank.

## How It Works

- A ranked match is registered when it starts (`fo_rank_begin`) and reported when it ends
  (`fo_rank_finish`). The server works out the points with the rules the game has always used
  (placement, shield, floor, bot ceiling, repeat opponents) and answers with the rank. How
  often two accounts met is counted from the server's own record of their matches.
- The game copies that rank over the one in the save after every answer and every time the
  save comes back from another device. The copy is what the menus show and what a page of the
  old version reads. Editing it changes nothing.
- A match against a bot is scored at once. The bot the server counts is the one the game
  gives a player of that rank; a stronger one named by the page is not taken on trust.
- An online match counts only when both players are signed in, each sent the server the
  other's ticket (`fo_ticket`; the server checks that the ticket exists and whose it is) and
  both registered the match under the same key within a few minutes of each other. A loss is
  scored at once. A win is scored when the other side reports its loss, or after six hours
  if the other side registered the match and never said anything. Six hours is how long the
  game keeps a result it could not send, so a player who was only offline is heard first.
- When the two reports do not agree, or one side reports that its game threw the match out,
  neither rank moves. Nobody is charged for a match on the other side's word alone.
- Not registered, so never ranked: practice, rooms, the developer auto mode, a visit without
  an account, zombie mode. A match the anti-cheat marked is registered like any other and
  then reported as thrown out (a marked player's loss is still reported as a loss).
- The first time an account asks for its rank, the server starts from the rank in the
  uploaded save, once. The game uploads the save first and waits for the upload, so players
  keep what they have. This holds for accounts made before 1 February 2027; an account made
  later starts from zero.

## What The Server Adds

| Kind | Names |
| --- | --- |
| Tables | `ranks`, `rank_matches` |
| Functions the game calls | `fo_rank`, `fo_rank_begin`, `fo_rank_finish` |
| Internal functions | `fo_rank_round`, `fo_rank_yl`, `fo_rank_margin`, `fo_rank_net`, `fo_rank_bot`, `fo_rank_apply`, `fo_rank_void`, `fo_rank_score`, `fo_rank_pair`, `fo_rank_settle`, `fo_rank_state` |

No table, row, policy or function that existed before is changed. Both tables have row level
security on and no access for browsers; only the three functions can be called, by a
signed-in account, for itself.

## Pages Of The Old Version

A page that was loaded before the update keeps working: it does not know the functions and
goes on as before. Its matches are not counted by the server once the account has a server
rank, and a player on the new version gets no points, and loses none, for a match against a
player on an old page (the old page never registers the match).

## Limits

The server cannot watch a match. It limits what a report can do; it cannot prove a report.

- A bot match is taken on the player's word. Bots only raise a rank up to 1200 points, a win
  needs a believable playing time, and at most 40 matches an hour are accepted.
- A modified game can get out of an online loss: it claims a win too, or reports the match
  as thrown out, and then nobody is paid. It cannot gain points that way, but the honest
  winner loses the points of that match. Every such case is kept in `rank_matches` with the
  note `dispute` or `client-late`, so an account that does it often can be found and banned
  (`profiles.banned`); nothing is done automatically.
- A modified game can stay silent after a loss. The winner is then paid after six hours.
- Accounts that work together can trade wins. Each pair is limited a day (five full, five
  half, then nothing), but one account can be fed by many. The record of who played whom is
  in `rank_matches`.
- A player who really won, was offline for more than six hours and whose opponent claimed
  the win is booked a forfeit loss.
- The rank carried over at the first visit comes from the browser. Points are capped by the
  number of games the save claims and at 1500, the rating by what that many games can move
  it. The highest rank on 31 December 2026 was 1200.
- After two accounts are merged (bbarcade's `bb_merge` functions) the kept account keeps its
  own server rank; the other account's rank row goes with that account.

## Installing And Removing

Run `tools/rank.sql` in the SQL editor of the Supabase project, after `tools/accounts.sql`.
It runs as one transaction and can be run again. To remove it, run the commented block at the
end of the file: the two tables and the functions are dropped and the game goes back to the
browser's copy, which the game kept equal to the server's rank. Running the script again
after a removal starts every rank from that copy again, with the same caps.

## Verifying

```bash
node tools/rank-test.js                               # the game's side, in simulated browsers
node tools/rank-sql-test.mjs --psql "<psql options>"  # the SQL in a real Postgres (skipped without one)
```
