# Responsive Root Network Prototype

This is a Vanilla Three.js + Vite implementation of the responsive root network artifact.

## Run

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
```

## Where to edit settings

All runtime settings are now in:

- `src/config.js`

This includes:
- number of individuals (`nAgents`, currently `20`),
- phase durations (`convergeDuration`, `restDuration`, `checkDuration`),
- movement timing window (`travelWindowSeconds`),
- absence probabilities (`p1`, `p2`, `persistence`),
- visual toggles and bloom/trail strengths,
- graph complexity controls.

## Current behavior

- 20 individuals.
- 30s home phase (`REST`) and 30s root phase (`CONVERGE`) with fast travel windows so agents dwell at endpoints.
- Curved branch rendering (tube geometry over spline curves).
- Root glow grows with arrivals.
- Agents at root pulse brighter instead of looking static.
- Care checks still trigger and reroute based on repeated absences.

