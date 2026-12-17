# Glint

A fast spot-the-match card game for the browser. It works on phones and desktops, and you can play solo or with up to 8 people.
It lives at **nitinsugu.io/glint**, the first game on the site.

## The game

Any two cards share exactly one symbol. Find it and tap it before anyone else.

- **Rush** (rooms, or solo against bots): everyone holds a card and races for the centre card.
  First to tap the shared symbol takes the centre card, and it becomes their new card.
  A wrong tap locks you out for 1 second. The most cards at the end wins.
- **Sprint** (solo): make as many matches as you can in 60 seconds.
  Every three in a row adds 2 seconds; a match slower than 4 seconds breaks the streak.
- **Freeze**: three wins in a row in Rush earn a freeze (hold up to 2). Using one blurs every opponent's cards for 1.6 seconds.
- **Decks**: every deck is a finite projective plane of order *q*. A plane has q² + q + 1 cards and the same number of symbols, with q + 1 symbols on each card.

  | Deck | Order | Cards | Symbols per card |
  |---|---|---|---|
  | Classic | 7 | 57 | 8 |
  | Mega | 9 (GF(9)) | 91 | 10 |
  | Insane | 11 | 133 | 12 |

  `shared/deck.test.ts` checks every pair of cards in every deck.
- **Twists**: *Greyscale* removes colour, so you match by shape alone. *Spin* keeps both cards slowly turning.
- **Bots**: Easy, Normal, Hard and Insane. Bots take longer on bigger cards and sometimes tap the wrong symbol.

Players pick a name with no password. The browser keeps a token for it.
Players also get a recovery code so they can sign in on another device.
The seeded player **Nitin Sugu** gets its recovery code from `SEED_RECOVERY_CODE`. If that isn't set, the server prints one the first time it starts.

## Code

```
shared/   rules engine, deck maths, card layout, bots, protocol (runs in the server and the browser)
server/   Fastify + WebSockets: rooms, accounts, history (SQLite via node:sqlite)
web/      React + Vite app
deploy/   Caddy + Docker Compose for the VPS
scripts/  symbol curation (symbols.list.mjs) and sprite build
```

Multiplayer is server-authoritative: the first valid tap to reach the server wins the round.
Solo games run the same engine in the browser, so they have no network lag.
The draw pile is never sent to clients.

Symbols are [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (Flat) by Microsoft, MIT licence.
`scripts/symbols.list.mjs` lists the 133 symbols in use. `npm run symbols` rebuilds the sprite.

## Develop

Needs Node 22.18 or newer, which runs the TypeScript server directly (`nvm use`).

```sh
npm install
npm run dev        # API on :8787, app on http://localhost:5173/glint/
npm test           # deck maths, rules, rooms over real WebSockets
npm run typecheck
```

## Deploy (Hostinger VPS)

The VPS runs Docker. Caddy serves HTTPS for `nitinsugu.io` and routes `/glint` to the game container.
The SQLite database is in the `glint_data` volume.

```sh
VPS=root@<vps-ip> ./deploy/deploy.sh
```

To add another game, add a service to `deploy/compose.yaml` and a `handle /<game>*` block to `deploy/caddy/Caddyfile`.
