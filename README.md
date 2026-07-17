# CodeQuest: Light Runner

CodeQuest is a browser-based 3D programming puzzle game. Players guide Pip through increasingly difficult routes by assembling Blockly-inspired visual instructions and learning sequencing, conditions, loops, nesting, parameters, and debugging.

## Requirements

- Node.js 18 or newer
- PostgreSQL
- A modern browser

## Quick start

Install dependencies:

```powershell
npm.cmd install
```

Configure PostgreSQL and the application environment:

```powershell
Copy-Item .env.example .env
psql -U postgres -d postgres -f database/init-db.sql
```

Add the correct PostgreSQL connection values to `.env`, then start the application:

```powershell
npm.cmd start
```

Open `http://localhost:4173`.

The server applies `database/schema.sql` during startup. Keep PostgreSQL running while playing if progress should be scored and synchronized through the backend. The game falls back to browser storage when the database is temporarily unavailable.

## Guest mode

Social login is currently optional. The checked-in local configuration uses:

```env
AUTH_REQUIRED=false
```

With this setting, the game opens immediately and uses a locally generated player ID. To require authentication later, configure the OAuth providers and change the setting to:

```env
AUTH_REQUIRED=true
```

## Social login

The optional login page supports Google, Microsoft, and Facebook OAuth. Copy `.env.example` to `.env` and provide credentials issued by the provider developer consoles:

```env
APP_URL=http://localhost:4173

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

MICROSOFT_CLIENT_ID=
MICROSOFT_CLIENT_SECRET=
MICROSOFT_TENANT=common

FACEBOOK_APP_ID=
FACEBOOK_APP_SECRET=
```

Register these development callback URLs:

- `http://localhost:4173/auth/google/callback`
- `http://localhost:4173/auth/microsoft/callback`
- `http://localhost:4173/auth/facebook/callback`

For production, set `APP_URL` to the public HTTPS origin and register the matching HTTPS callback URLs. OAuth sessions use random tokens, store only SHA-256 token hashes in PostgreSQL, and send the browser a 30-day HttpOnly, SameSite cookie.

Players authenticated through Facebook receive a **Share score** button. Sharing opens Facebook's confirmation dialog; the game does not publish without the player's confirmation.

Never commit `.env` or OAuth secrets.

## Gameplay features

- Twenty authored teaching missions
- Continuous score-driven procedural missions after stage 20
- Reproducible generated stages saved with their difficulty profile
- Interactive 3D camera with rotation, tilt, pan, and zoom
- Raised path tiles that require the Jump block
- Height-aware `if tile ahead is higher` conditions
- Blockly-inspired puzzle-piece block styling
- Click-to-add and drag-and-drop controls
- Nestable loops and conditional blocks
- Loops nested inside other loops or conditions
- Editable loop counts from 1 to 20
- Per-block parameters such as `move_forward(2)`
- Equivalent indented Python-style code preview
- Run, pause, step, reset, undo, and execution-speed controls
- Beacons, portals, hazards, block limits, hints, and debugging feedback
- PostgreSQL scoring based on logic, efficiency, and completion time
- Local progress fallback and installable PWA support
- Optional Google, Microsoft, and Facebook accounts

## Block behavior

Simple blocks accept a repeat parameter:

```text
move_forward(2)
turn_left(1)
jump_forward(1)
```

Container blocks accept nested children:

```text
for step in range(3):
    if tile_ahead_is_higher():
        jump_forward(1)
    move_forward(1)
```

Moving forward cannot climb onto a higher tile. Jump moves Pip onto the next raised route tile. Descending and moving across equal-height tiles use Move Forward.

## Adaptive stages

Stages 1–20 form the authored curriculum. Completing stage 20 generates stage 21, and progression continues without a fixed final stage.

Generated difficulty considers:

- Total player score
- Current stage number
- Previous-stage progression
- Route length and number of segments
- Beacon count
- Block limit
- Target completion time

Generation profiles are stored locally so revisiting a generated stage produces the same puzzle.

## Database

The PostgreSQL schema contains:

- Players and total scores
- Authored and generated missions
- Mission attempts and completions
- Programs, block counts, elapsed time, and awarded points
- Social-account mappings
- Hashed authentication sessions

The server creates or upgrades the schema automatically during startup.

## Commands

Start the application:

```powershell
npm.cmd start
```

Run the tests:

```powershell
npm.cmd test
```

Run JavaScript syntax checks and tests:

```powershell
npm.cmd run check
```

## Project structure

- `index.html` — main game interface
- `login.html` — optional social-login interface
- `styles.css` — responsive UI, 3D board, and block styling
- `app.js` — block interpreter, stage generation, game state, and browser persistence
- `server.js` — static server, PostgreSQL API, scoring, sessions, and OAuth
- `database/schema.sql` — tables, constraints, indexes, and migrations
- `database/init-db.sql` — initial database setup
- `service-worker.js` — offline asset cache
- `manifest.webmanifest` — PWA metadata
- `tests/` — automated game-logic tests
- `.env.example` — environment-variable template

## Verification

```powershell
npm.cmd run check
```

This verifies both JavaScript files and runs the automated game-logic test suite.
