# Anti-cheat: host-side command validation

FaceOff online play is peer-to-peer: the host runs `sim.step`, the guest only sends
input commands. The host is therefore the only place where a guest's input can be
checked before it changes the simulation. This document describes the first layer of
that check, its limits, and how to verify it.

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

## What this does not stop

- **ESP / wallhack.** The host still sends the guest the full snapshot, so positions of
  players behind walls are in the guest's memory. Fixing this needs a visibility filter
  in the snapshot builder, not a command check.
- **Aimbots that stay under 172 degrees per tick.** A human-plausible turn limit does
  not distinguish "turned to the target" from "turned to the target perfectly". Catching
  that needs statistics: angular error at the moment of fire, time from target entering
  view to first shot, and hit/headshot ratios over many rounds.
- **Memory editing / console cheats on the host itself.** The host owns the simulation;
  no client-side check can police the machine that runs it.
- **Save editing.** Shells and career numbers are localStorage plus an unkeyed FNV
  checksum. That is an economy problem and needs a server, not a command check.

## Co-op desync hash

Zombie co-op compares a state hash between host and guest at every wave start. It used
to cover only wave, kills, alive, money and HP, so a modified position, weapon, ammo or
armor change went unnoticed. The hash now also includes the player position rounded to
1 m (so a one-frame snapshot delay cannot raise a false desync), the held weapon,
magazine and reserve ammo, armor and armor type. It stays a detection aid: a mismatch
shows the existing reconnect toast, it does not roll the match back.

## Verifying

```bash
node tools/anticheat-test.js
```

The test slices the simulation section, builds a 1v1 sim, and asserts that a >172 degree
snap is clamped to 3 rad, that NaN/Infinity, `fwd = 5`, `buttons = 0xffff` and a
100-entry buy list are normalised, and that a 600-tick stream of legal 36 degree turns is
never clamped or flagged. `node tools/regress.js --check` is unchanged apart from the two
pre-existing baseline mismatches, because bot commands never pass through the sanitiser.
