# Anti-cheat

FaceOff online play is peer-to-peer: the host runs `sim.step`, the guest only sends
input commands. The host is therefore the only place where a guest's input can be
checked before it changes the simulation. This document describes that check first,
then the layers built on top of it (fog, mutual checks, self checks, accounts), their
limits, and how to verify them.

## What the host rejects

`_foAC(sim, command, playerId)` runs on the host for every remote command, immediately
before `sim.step`. It enforces invariants that a real client cannot violate:

| Field | Rule | Why |
| :--- | :--- | :--- |
| `yaw` | finite; at most **3 rad** of turn per 60 Hz tick | 3 rad is about 172 degrees in 16.7 ms, faster than any mouse flick; it blocks a single-tick 180 degree snap without touching normal play |
| `pitch` | finite; clamped to `[-1.55, 1.55]` | same limit the engine applies in `qe()` |
| `fwd`, `strafe` | finite; clamped to `[-1, 1]` | the client is only allowed to send a direction |
| `buttons` | integer inside the 8 defined bits (`1..128`) | no unknown button bits, no fractional or negative masks |
| `select` | string or `null` | a weapon name, never an object |
| `buy` | array of at most 8 entries | bounded command size; the shop already rejects unknown items |

A violation is **clamped, not dropped**: a malformed command still reaches the
simulation in its nearest legal form, so a packet glitch cannot freeze a player.
Every clamp is counted.

## Telemetry

The counters live on the simulation object, not in `sim.state`, so state hashes and
deterministic replays are unchanged:

```js
sim._ac = {
  tick,                  // remote commands seen
  flags,                 // total clamped violations
  players: { [id]: { yaw, pitch, turns, bad, maxTurn } },
  events: [ { tick, player, kind: "turn" | "input", rad? } ]  // last 64
}
```

### Input flooding

A guest controls both the number of commands in a network message and how fast they
arrive. Two bounds keep that from turning into memory or CPU abuse: at most 16 commands
are taken from one message (the newest ones; a normal batch is one per tick, at most six
catch-up ticks per frame), and the pending queue is capped at 240 entries (four seconds
at 60 Hz). Older entries beyond the cap are dropped and counted in `stats.dropped`.

### Lag compensation

A guest also supplies the view tick (`vt`) used to rewind the host's hitbox for lag
compensation. Before this change the host only clamped it to the last 15 ticks, so a
modified client could resolve its shots against the host pose from 250 ms ago (aim at the
old position, set `vt` to the same old tick, hit). The host now caps the rewind at the
measured one-way delay (RTT / 2) plus three ticks of jitter, never above `maxRewind`. A
client that reports its honest render tick is unaffected; a client that asks for the full
window gets a few ticks, not fifteen. If the session does not expose an RTT, the old
`maxRewind` behaviour is kept, so offline harnesses and single-player are unchanged.

### Wall-track telemetry

Every fourth tick the host also checks the guest's aim ray (yaw + pitch) against the
1v1 opponent. If the ray stays within about 3 degrees of the opponent's head while
`sim.canSee` is false for 45 consecutive samples (3 seconds), the match gets a
`wallTrack` event and `players[id].wallTracks` goes up. Tracking a hidden enemy is the
signature of ESP plus aimbot; a short pre-aim at a common angle never reaches the
threshold. This is telemetry only, it never changes the simulation.

`_foACReport(sim)` returns the same data as a plain object. A host can print it after a
match, or a diagnostics page can read it. The first version only records; it does not
kick or accuse, because a false positive on a legitimate high-sensitivity flick is
worse than one missed cheat.

## The layers on top of the command check

Command validation only covers what a guest *sends*. Four more layers (all in `src/meta/`,
no bundle patch) cover what a client *knows*, what the *host* does, and what a player
does to their *own* client. What happens on a finding depends on what
it is. **Broken rules** (edited state or weapon data, flying, walking through walls,
speeding, impossible fire rate, damage or money) end the match: the honest side enters it as
void (`peercheat`, no points lost), the cheater gets no shells and no points. **Statistics**
(aim, reaction time, an odd view turn, game speed) are only shown, logged (main menu > Labs >
Fair play) and, for a signed-in player, reported. Nothing bans an account by itself.

### 0. The console is shut (`entry.js`, bundle patches P43 to P48)

The first 26 reports were almost all the same thing: a script editing the weapon table through
`window.__game.ctx` and clicking with synthetic mouse events. On the public site the game's
objects are no longer on `window`: `__game` is an empty stub, `__net`, `__account` and
`__ranked` are gone, and every meta and zombie script is evaluated as a function with a private
stand-in for `globalThis`, so `_foM`, `_foZ` and `_foHooks` exist only inside it. On localhost
everything stays reachable for tests and debugging (`?seal` switches that off); a localhost
build says so in the handshake and the other player is told. Key, mouse and wheel events made
by a script are dropped during a match before the game sees them (the touch pad marks its own).

### 1. Fog: the guest is not told where a hidden host is (`acfog.js`)

In a duel the host used to send its own exact position in every snapshot. Now, while the
guest cannot see or hear the host, the snapshot carries the host's **last known**
position (`hid: 1`), the guest does not draw the model, and events the guest could not
hear (steps, landings, reloads, weapon switches) are dropped from the event stream. A
wallhack or radar on the guest has nothing to read.

The host player is revealed when any of these holds: not in combat (buy time, round end),
dead, tagged by the sim's own reveal (`revealUntil`), within 5 m, or a line of sight
exists between a few points of either body (eyes, chest, feet, half a metre to each side,
plus where each will be in a moment at its current speed and the guest's ping). A reveal
lasts at least 0.35 s, so a peek never pops in late. Sounds the guest can hear (shots at
120 m, steps at 28 m, silenced shots at 30 m) move the last known position, as they
would for a listening player.

Both sides say `fog: 1` in a hello message before the match; with an old client on either
side the fog stays off and the match runs as before. Smoke does not hide a player from the
fog (the client already draws the smoke), and in 3v3 / 5v5 the same rule is applied to the
enemy team as a whole.

### 2. Each side checks the other (`acwatch.js`, `anticheat.js`)

- **Aim statistics**, both directions. Each side samples where the other is looking
  against its own head position 60 times a second and counts four things a hand does not
  do: the crosshair glued to a *moving* head (within 0.12 degrees for half a second while
  the angle to the target changes), large flicks that end exactly on the head and fire
  within 5 ticks, first shots under 120 ms after a target appears well off the crosshair,
  and a crosshair already on the head when an enemy who moved silently for 1.5 s walks
  out. The built-in aim assist (1.4 degrees per frame towards the chest) stays far below
  every threshold. A verdict needs several events in one match; two lucky flicks are not
  one.
- **Host audit**, guest side. The guest cannot stop the host from editing its simulation,
  but it can see the result. Every snapshot and event is checked against the rules: hp,
  armour and money inside their limits; money only moves by kills, round pay and
  purchases; no health gained mid-round; a dead player stays dead; no more damage than the
  weapon can do; no faster shots than the weapon's rate; no shot without ammunition; no
  speed above the run limit, no teleport, no flight; no damage that comes from nobody.
- **Movement**, guest side, and each client on its own player. Works on positions alone with the
  watcher's own map: off the ground the height must stay under the curve of the highest possible
  jump from the last place that carried the player (hovering, slow rising and low gravity leave
  it within 0.6 to 1.6 s); the body's middle must not pass through solid geometry; no more than
  the ground speed cap for two seconds. Touching a wall, a player close by or a lost snapshot
  suspends or loosens the test.
- **Spin, trigger, game speed**: four full turns the same way inside two seconds, three times;
  first shots within two ticks of touching a head in 85% of at least 15 cases; a host whose
  simulation runs more than 12% fast for half a minute.
- **Command telemetry**, host side: the counters of `_foAC` (turn clamps, malformed
  commands, wall tracks) are read at the end of every 2 s window and turned into findings.

### 3. Each client checks itself

The game is JavaScript in the player's own browser, so a cheat is usually a console
command or a userscript. The client therefore watches itself and **tells the other
player** when it sees one:

- between two simulation steps (also in a match against bots) nothing may change the local player's hp, armour, money,
  ammunition, position or the match clock (`self_state`, with what changed);
- the view may only turn by what the mouse (and the aim assist) moved it (`self_input`):
  a script writing `view.yaw` is caught within a few frames; synthetic mouse and key
  events (`isTrusted === false`) are counted;
- the weapon table is hashed at match start and compared every 2 s (`self_data`:
  no-recoil, damage or fire-rate edits).

A tainted match earns no shells and cannot raise the rank: a win, a draw, or a win handed over by the
other side leaving is entered in the rank history as unscored (reason `cheat`, bundle patch P42 for the
text on the result card). A loss still counts, so getting caught on purpose is not a way out of a lost match. Of course a determined cheater can remove these checks
from their own copy; the first two layers do not depend on them.

### 4. Accounts: who was it, and shells that cannot be edited

- **Verified identity.** Before a match each side sends a random nonce; a signed-in
  player answers with a ticket the database made for that nonce (`fo_ticket`), and the
  other side asks the database whose ticket it is (`fo_ticket_check`): name, account age,
  developer flag. The toast says "verified" or "not signed in". A ticket fits one nonce,
  so it cannot be replayed to a third player.
- **Reports.** A finding of 60 points or more is stored with the reporter's account, the
  ticket of the reported player (which names the account, whatever nickname was typed),
  the kind, the score and the room (`fo_report`, 30 per account and day). `cheat_summary`
  lists accounts by number of distinct reporters. A ban (`profiles.banned`) stops
  tickets, so a banned account always shows as "not verified" to its opponent, and its
  wallet stops paying out.
- **Server wallet.** For a signed-in account the shell balance, the owned paints and
  knives, the sign-in streak and the gift live in tables the client cannot write. Every
  change goes through a database function that applies its own caps (40 per match, 400
  per zombie run, 3000 a day, one match reward per 40 s, prices from the server's own
  list). Editing `localStorage` or `_foM.data.shells` changes what the screen shows until
  the next sync and nothing else. Guests keep the old local wallet.

## What this still does not stop

- **The host sees everything.** In peer-to-peer the host's machine runs the simulation
  and so knows where the guest is. A host with a wallhack is only caught indirectly (the
  pre-aim and reaction statistics on the guest's side). The real fix is a dedicated
  server, which this project does not have.
- **A patient aimbot.** Statistics catch the blatant ones. A cheat tuned to look like a
  very good player for a whole match gets a "watch" at most.
- **A modified client that removes layer 3**, as said above.
- **Career numbers and rank** are still written by the client. Only shells and items
  moved to the server.
- **Guests.** A player who is not signed in cannot be named in a report and cannot be
  banned; the opponent is told they are unverified before the match.
- **False positives.** The thresholds were tuned against synthetic human traces (skill
  from average to very good, with and without aim assist) with zero findings, and against
  a 3 minute bot-driven browser soak, but not yet against hundreds of real matches. That
  is why nothing is automatic: look at `cheat_summary` and decide.

## Running the database part

Run `tools/accounts.sql` once more in the Supabase SQL editor (the whole file; it can be
re-run). Until then the client notices that the functions are missing and keeps the old
client-side wallet; fog, the peer checks and the self checks need no database. Useful
queries are at the top of that file: the suspects list, banning an account, setting a
balance, adding a gift.

## Co-op desync hash

Zombie co-op compares a state hash between host and guest at every wave start. It used
to cover only wave, kills, alive, money and HP, so a modified position, weapon, ammo or
armor change went unnoticed. The hash now also includes the player position rounded to
1 m (so a one-frame snapshot delay cannot raise a false desync), the held weapon,
magazine and reserve ammo, armor and armor type. It stays a detection aid: a mismatch
shows the existing reconnect toast, it does not roll the match back.

## Verifying

```bash
node tools/anticheat-test.js          # the command check
node tools/anticheat-meta-test.js     # detectors on synthetic human and bot traces, fog on the real sim
node tools/anticheat-move-test.js     # hours of random honest movement on every map, then eight movement cheats
node tools/anticheat-loop-test.js     # a whole online match in memory: real sim, real host and client engines
node tools/wallet-test.js             # the client side of the server wallet
node tools/wallet-sql-test.mjs        # the SQL in a real Postgres (needs @electric-sql/pglite; skipped without it)
node tools/rank-test.js               # the client side of the server rank
node tools/rank-sql-test.mjs          # its SQL in a real Postgres (needs --psql "<psql options>"; skipped without it)
```

The loop test plays fair rounds (no finding on either side), then: the guest walks behind
cover and the snapshots stop carrying the host's position; the host edits its hp, money,
speed, damage and fire rate and the guest names each one; either side aims with a program
and the other side flags it; a console edit and a scripted view turn are reported by the
client they happen on; two signed-in players learn each other's account and the report
carries the right ticket.

The test slices the simulation section, builds a 1v1 sim, and asserts that a >172 degree
snap is clamped to 3 rad, that NaN/Infinity, `fwd = 5`, `buttons = 0xffff` and a
100-entry buy list are normalised, and that a 600-tick stream of legal 36 degree turns is
never clamped or flagged. `node tools/regress.js --check` is unchanged apart from the two
pre-existing baseline mismatches, because bot commands never pass through the sanitiser.
