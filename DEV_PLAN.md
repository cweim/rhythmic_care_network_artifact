# Responsive Root Network - Dev Plan

## Current status
- Working Vanilla Three.js prototype with fixed-step simulation.
- Second visual pass complete:
  - thick branch mesh,
  - bloom,
  - trails,
  - improved check visual emphasis.
- Core behavior implemented:
  - converge/rest/check cycle,
  - absence persistence and two-in-a-row reset,
  - one-target and two-target care routing.
- Pathfinding cache added for better runtime performance.

## Next milestones
1. Correctness hardening
- Add deterministic simulation tests for:
  - phase transitions,
  - missing streak updates,
  - check trigger routing decisions.
- Validate empirical event rates for `p1`, `p2`, and persistence under constraints.

2. Visual refinement
- Explore more organic tube look (merged branch continuity, not per-edge cylinders).
- Add subtle atmospheric depth/fog and restrained color grading.

3. UX and diagnostics
- Add presets (calm / active / high-care).
- Add compact event log (who missed, who was checked, group splits).

4. Delivery
- Add deployment config (Vercel/Netlify/GitHub Pages).
- Add lightweight CI check for syntax/build.
