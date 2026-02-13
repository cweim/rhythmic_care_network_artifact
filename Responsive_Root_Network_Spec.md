# Responsive Root Network — 3D Web Artefact Spec

## 0) One-sentence concept
A messy, organic root-like network where individual “lights” (people) repeatedly converge to a shared root (community rhythm), then return home; when absence repeats, the whole system reroutes to check in—turning rhythm disruption into care.

---

## 1) What you’re building
A **3D website** that shows:

- A **complex “root network”** (branching + tangled), like roots / mycelium / nervous system.
- **N light agents** that each have a **home** on the network.
- A repeating **ritual cycle**:
  - **Converge phase**: lights travel from home → root hub
  - **Rest phase**: lights travel root hub → home
- Occasionally, some lights **stay home** (absence).
- If a light is missing repeatedly, **all lights reroute** to check on that home.
- If two lights are missing repeatedly, the group **splits** to check both.

This is not a “product”; it’s a **materialized protocol**: rhythm → convergence → absence detection → care response.

---

## 2) Visual goals (must-have)
### Root network look
- Visually **messy/complex** (tangles, overlaps), but still clearly a single connected system.
- A **root hub** that reads as the convergence point (slightly brighter, thicker, or more luminous).

### Light behavior look
- Each light:
  - starts at a distinct “home” location on the network
  - travels along branches (not free-floating)
  - has a faint trail (optional but recommended)

### Root “bigger light”
- During convergence, as lights arrive, the hub glow **grows**:
  - glow intensity/radius increases with number of arrivals
- After convergence, hub glow stabilizes briefly, then transitions into rest.

### Check-in moment
When care triggers (missing streak):
- hub glow dims or “pauses”
- group movement becomes directional toward missing home(s)
- if split: clearly show two groups diverging

---

## 3) The simulation model (core design)
### Entities
#### A) Graph (root network)
- Nodes: 3D points
- Edges: connections between nodes (polyline segments)
- Must be connected (one component)

#### B) Agents (lights)
For each agent `i`:
- `homeNode`: a leaf/near-leaf node
- `state`: moving along a planned path
- `currentPath`: list of node indices (precomputed route)
- `progress`: where it is along the path
- `consecutiveStayHome`: 0/1/2 (resets after returning to normal)

#### C) Global rhythm clock
- `phase`: `CONVERGE | REST | CHECK`
- `phaseTimer`: seconds elapsed in the current phase
- `cycleIndex`: integer

---

## 4) Timing rules
- `CONVERGE` duration: **30 seconds**
- `REST` duration: **30 seconds**
- `CHECK` duration: choose **15 seconds** (or tuneable)

**Important:**  
The system only “counts” presence/absence **at the end of the phase**, when:
- converge ends (arrived at root OR declared stayed-home)
- rest ends (arrived at home)

Use a **fixed timestep** simulation (e.g., 60 Hz) so timing is stable across devices.

---

## 5) Absence / probability rules (exact behavior)
### 5.1 Base “stay home” event per converge
At the **start of each CONVERGE**, decide if some agents stay home this cycle:

- With small probability `p1`, **exactly 1** agent stays home.
- With smaller probability `p2`, **exactly 2** agents stay home.
- Otherwise none.

Selection among agents is random **subject to persistence rule below**.

Recommended starting values:
- `p1 = 0.08` (8% cycles have 1 missing)
- `p2 = 0.02` (2% cycles have 2 missing)

(These are tuneable UI sliders.)

### 5.2 Persistence rule (60% chance to repeat)
If agent `i` stayed home last converge, then on the next converge:
- `P(stay home again) = 0.60`

### 5.3 “Two-in-a-row then reset” rule
If an agent stays home **two convergences in a row**, then:
- it **must return to normal** on the next converge (cannot stay home 3 times in a row)

### 5.4 What “staying home” means
If an agent is chosen to stay home on a converge:
- it does not travel to the root
- it remains at its home node during the entire CONVERGE phase
- it is counted as “missing at root” for that converge

---

## 6) Care / checking rules (group response)
Track for each agent `i` a `missingStreak[i]` = number of consecutive converges it was missing at root.

At the **end of each CONVERGE**:
- if agent `i` was missing this converge:
  - `missingStreak[i] += 1`
- else:
  - `missingStreak[i] = 0`

### 6.1 Trigger condition
If **any** agent has `missingStreak[i] >= 2`:
- the system triggers a `CHECK` phase next (instead of going straight to REST)

### 6.2 One missing agent (streak >= 2)
If exactly **one** agent `A` is in streak >= 2:
- **All other agents** travel to `home(A)` during CHECK
- Agent `A` stays at home (or can “meet” them there)

After CHECK ends:
- everyone goes to REST (return to own homes), then next cycle continues.

### 6.3 Two missing agents (streak >= 2)
If **two** agents `A` and `B` are in streak >= 2 (choose the first two if more):
- Split the agents into two groups (roughly half/half):
  - group 1 checks `home(A)`
  - group 2 checks `home(B)`
- `A` and `B` remain at their homes (or are already there)

After CHECK ends:
- everyone goes to REST (return to own homes), then continue.

**Note:**  
If more than 2 are missing for >=2 streak, still only check 2 per cycle (keeps it legible).

---

## 7) Convergence / return movement rules
### Movement constraint
Agents move **only along graph edges** (like traveling through branches).

### Path planning
Precompute shortest paths on the graph:
- home → root hub
- root hub → home
- root hub → any home (for check-in)

Use Dijkstra (edge weights = Euclidean distance) or BFS if uniform.

### Motion
Agents traverse their current path at a constant speed such that:
- typical path completes within the phase duration (or slightly before).
If an agent arrives early, it stays at the destination node until phase ends.

---

## 8) Rendering / interaction requirements
### Rendering
- Root network:
  - TubeGeometry or thick polyline rendering
  - subtle variation in thickness
- Lights:
  - InstancedMesh spheres for performance (N could be 50–400)
  - Emissive material + bloom pass recommended
- Hub glow:
  - billboard sprite or sphere with additive blending
  - intensity proportional to number of arrivals at hub

### Recommended UI controls (small panel)
- `N` number of lights
- `p1`, `p2`
- persistence (0.60)
- phase durations (30/30/15)
- speed scale
- random seed (for reproducibility)
- toggle trails
- toggle bloom

---

## 9) Implementation plan (website)
### Option A (recommended for UI): React + react-three-fiber
- React for UI and state
- `@react-three/fiber` for Three.js rendering
- `@react-three/drei` helpers
- postprocessing bloom (optional but high impact)

### Option B: Vanilla Three.js
- Simple, fewer dependencies
- UI via dat.GUI / lil-gui

Either is fine. Pick based on your comfort:
- If you want a polished site with controls: **React + R3F**
- If you want minimal setup: **Vanilla Three.js**

---

## 10) Step-by-step build checklist
### Step 1 — Generate root graph
Pick one:
1) **Procedural branching**
   - trunk → recursive branches → jitter
   - add random cross-links for “mess”
2) **Space colonization** (more organic)
3) Load a handcrafted graph from JSON

Output:
- `nodes: {id, x,y,z}[]`
- `edges: {a,b}[]`

### Step 2 — Choose hub + homes
- Hub node:
  - central-ish / visually highest density node
- Homes:
  - pick leaf nodes near “bottom” region
  - assign one home per agent

### Step 3 — Precompute paths
Run Dijkstra:
- home→hub for each agent
- hub→home for each agent
- hub→home(any) for checks
Cache as arrays of node indices.

### Step 4 — Implement simulation loop (fixed timestep)
- Maintain global `phase`, `phaseTimer`
- At phase boundaries:
  - plan agent paths for next phase
  - sample stay-home events
  - update missing streaks
  - determine if CHECK triggers and who to check

### Step 5 — Animate agents along their current paths
- Convert path (node list) into segment distances
- Move by speed * dt
- Update instanced mesh transforms

### Step 6 — Hub glow logic
During CONVERGE:
- `arrivedCount` = number of agents at hub (not missing)
- glow intensity/radius = f(arrivedCount / N)

### Step 7 — Add CHECK visuals
- When CHECK:
  - dim hub glow
  - optionally color-code group 1 vs group 2 (subtle)
  - emphasize destination homes (temporary halo)

### Step 8 — Polish + deploy
- Add UI controls
- Add seed for repeatable runs
- Deploy (Vercel / Netlify / GitHub Pages)

---

## 11) “Definition of Done”
The artefact is complete when:
- A complex root network is visible in 3D.
- Lights converge every 30s and return every 30s.
- Random absence occurs (1 or 2 lights) with persistence.
- After 2 consecutive misses, all lights reroute to that home (or split if 2).
- Hub glow grows with convergence and visually “pauses” during care checks.
- Runs are stable (fixed timestep) and controllable (seed + UI sliders).

---

## 12) Notes (design intent)
This is a **care protocol encoded in rhythm**:
- convergence = low-commitment belonging
- absence = detectable signal
- check-in = distributed response
- return = independence restored
