# Sunday League

Sunday League is a browser-based, top-down soccer match simulation. Blue is the human-controlled team; every other player is driven by a role-aware, shape-preserving match AI. A modular referee observes the same game state as the renderer and owns restarts, goals, out-of-bounds decisions, fouls, cards, advantage, and simplified offside.

## Run locally

The game uses native JavaScript modules, so serve the `Game` directory over HTTP:

```bash
cd ~/codex/Football/Game
python3 -m http.server 8000
```

Open <http://localhost:8000> in a browser. No package install or build step is required.

## Controls

- `W A S D` (or arrow keys) moves the controlled home-team number 10.
- Hold `Shift` with movement to trigger a short sprint burst. The sprint meter under the pitch shows remaining energy; energy regenerates after a burst.
- Move the mouse to aim. The dashed line is the aim direction and its endpoint indicates the current shot power.
- Click the pitch (or press Space) to kick when close enough to the ball. A farther cursor produces a stronger shot, with a capped maximum.
- During a home-team restart, click to take the restart immediately when the controlled player is assigned; otherwise restarts are taken automatically after the brief setup pause.
- Use **Pause**, **New match**, team selectors, **Leaderboard**, and **Show AI / offside debug** in the referee desk. Press `L` to toggle the leaderboard.

## AI model

The AI is organized around soccer intentions rather than a shared “chase the ball” target:

- roles include goalkeeper, center back, fullback, central/attacking midfielder, wide midfielder, and striker;
- team modes include build-up, attack, counterattack, defend, press, recover shape, protect lead, and chase game;
- attacking players keep width, offer support triangles, make forward runs, receive between lines, and recycle possession;
- defenders select a presser, a cover player, and marking targets while the rest recover goal-side;
- passes are scored for openness, forward progress, space, shooting threat, interception risk, distance, and offside position;
- ball carriers choose between dribbling, holding, clearing, passing, and shooting based on pressure, role, field zone, and score context;
- acceleration, braking, turning, stamina, reaction delay, teammate separation, and opponent avoidance keep movement from snapping between targets;
- goalkeepers hold a goal-oriented position, track the shot angle, step out in their box, and can deflect high-speed shots.
- sprint bursts are used for forward runs, pressing, recovery, dangerous loose balls, and through-ball movement, while shape-holding players conserve energy.

## Players, teams, and stats

Player identities, attributes, career totals, and team records are stored in browser `localStorage` under `sunday-league-teams-v2`. If storage is unavailable, the same data model remains available in memory for the session. The default data contains Blue FC, Red United, Green Athletic, Yellow City, Orange Rovers, Pink Town, Black Athletic, and White Albion; the home and away selectors can pair any two different teams.

Each squad has persistent names and role-based 1–100 attributes covering pace, stamina, passing, vision, shooting, finishing, tackling, marking, positioning, composure, decisions, goalkeeping, reflexes, handling, and distribution. Match stats are rolled into career stats at full time. The leaderboard can sort match or career data by goals, assists, shots, passing, tackles, interceptions, saves, clean sheets, discipline, distance, sprints, or rating.

Shots, passes, crosses, corners, throw-ins, and goalkeeper distribution use a shared angular-accuracy model. Skill, distance, pressure, movement speed, sprinting, fatigue, and composure influence the result. Goalkeepers have dedicated positioning, shot-setting, catch/parry, sweep, and distribution behavior.

Enable **Show AI / offside debug** to see intent labels, support/marking/pass links, tactical modes, defensive lines, possession, offside, and the carrier’s scored pass options.

## Project map

```text
Game/
  index.html       UI shell and canvas
  styles.css       responsive matchday interface
  src/
    main.js        browser bootstrap and UI wiring
    game.js        match loop, state machine, possession and kicks
    player.js      persistent player model, attributes, stats and formations
    ball.js        ball state and last-touch tracking
    ai.js          role-aware intents, team tactics, passing, pressing and kicks
    accuracy.js    skill/context-based shot and pass error model
    data.js        team definitions, role templates and stat schemas
    storage.js     localStorage/in-memory team and career persistence
    leaderboard.js leaderboard metric definitions and sorting
    input.js       keyboard, pointer and shot requests
    physics.js     shared pitch geometry, movement, sprint and ball helpers
    renderer.js    pitch, players, pointers, ball, debug and HUD drawing
    rules.js       pure offside, attack and restart rule helpers
    referee.js     autonomous decisions, stoppages, restarts, cards and log
```

## Rules included

The simulation intentionally simplifies some match details while keeping the important rule boundaries explicit:

- goals, kickoff after a goal, halftime and full time;
- touchlines (throw-ins) and goal lines (goal kicks/corners);
- last-touch ownership for restarts;
- contact-based direct fouls, penalty-area penalties, free kicks and penalties;
- yellow cards, second-yellow dismissals and straight red cards;
- short advantage windows that recall a foul if the attack breaks down;
- offside captured at pass time and called when an offside receiver becomes involved;
- stoppage tracking surfaced as added-time information in the match clock.

The referee is deliberately separated from `game.js`, so additional IFAB rules can be added without putting rule decisions in rendering or input code.
