# Module: Game Connect4 ("4 Liên Tiếp")

## Purpose
Real-time four-in-a-row game over Socket.IO: anonymous players with auto-generated ids, room list, spectators, per-room chat persisted in DB, leaderboard.

## Source Map
```
src/module/game-connect4/
├── connect4.module.ts
├── connect4.gateway.ts          # namespace /connect4 (same HTTP port, path /socket.io)
├── connect4-room.service.ts     # in-memory rooms/games, forfeit timers, chat persistence
├── connect4-player.service.ts   # register/authenticate (id + secret), rename, leaderboard, results
├── connect4.logic.ts (+ spec)   # pure rules: 6×7 board, drop, win line, full board
├── connect4.types.ts            # views sent to clients, Connect4Error
└── _entities/ c4-player, c4-room, c4-chat-message
```
Migration: `1794000011000-CreateConnect4Tables`.

## Identity
No login. `hello {}` creates a player (8-char id from an unambiguous alphabet) and returns a `secret` once; only `sha256(secret)` is stored. Later `hello {playerId, secret}` restores the player; a wrong secret creates a new player (no impersonation). FE keeps `{playerId, secret}` in localStorage (`connect4_identity`).

## Events (all client events return ack `{ ok, data } | { ok: false, error }`)
| Client → server | Notes |
|---|---|
| `hello` | must be first |
| `player:rename {name}` | ≤ 24 chars, updates every room the player is in |
| `rooms:list`, `leaderboard:get` | leaderboard: top 20 by wins desc, losses asc (+ caller's own rank) |
| `room:create {name}`, `room:join {roomId}`, `room:leave` | join = spectator; returns room view + last 100 chat messages |
| `room:sit {seat: 1\|2}`, `room:stand` | game auto-starts when both seats are filled |
| `game:start`, `game:move {col}` | rematch alternates who moves first; all moves validated server-side |
| `chat:send {text}` | ≤ 500 chars, ≥ 400 ms between messages per player |

Server → client: `room:state` (to the room), `chat:message` (to the room), `rooms:update`, `leaderboard:update` (namespace-wide).

## Rules / Lifecycle
- Room state (board, seats, members) lives in memory; rooms active in the last 7 days (max 50) are loaded at boot with an empty board. Older rooms can still be joined by code.
- Leaving or standing up mid-game = forfeit. Disconnecting mid-game keeps the seat for 30 s (`forfeitAt` in the view); reconnecting + rejoining cancels it.
- Results: win/loss/draw counters on `c4_player`; forfeits count as wins/losses.

## Risks / Notes
- In-memory state → single BE instance only; a restart ends running games (no result recorded).
- Anyone with the room code can watch; no moderation of chat.
