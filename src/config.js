export const SIM_CONFIG = {
  nAgents: 20,
  p1: 0.3,
  p2: 0.08,
  persistence: 0.6,
  convergeDuration: 10,
  restDuration: 6,
  checkDuration: 15,
  checkTravelDuration: 2.5,
  checkGatherDuration: 10,
  travelWindowSeconds: 3.5,
  speedScale: 1,
  seed: 23,
  trails: true,
  trailLength: 18,
  glow: true,
  bloom: true,
  bloomStrength: 0.95
};

export const GRAPH_CONFIG = {
  levels: 4,
  rootY: 34,
  rootChildrenMin: 3,
  rootChildrenMax: 5,
  childMin: 1,
  childMax: 3,
  spread: 11,
  verticalStep: 10.5,
  jitter: 0.28,
  crossLinks: 6,
  maxCrossYGap: 6,
  maxCrossDistance: 10
};

export const VISUAL_CONFIG = {
  bgColor: 0x000000,
  branchColor: 0xb5651d,
  branchOpacity: 0.98,
  branchMetalness: 0.22,
  branchRoughness: 0.46,
  hubColor: 0x8cffb6,
  agentColor: 0x4fd6cf,
  agentEmissive: 0x18b7af,
  rootPulseColor: 0xfff1a8,
  checkColorA: 0xffdd99,
  trailColor: 0x8af5bc
};
