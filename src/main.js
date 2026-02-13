import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GRAPH_CONFIG, SIM_CONFIG, VISUAL_CONFIG } from './config.js';

const PHASES = {
  HOME: 'HOME',
  CONVERGE: 'CONVERGE',
  REST: 'REST',
  CHECK: 'CHECK'
};

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function shuffle(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function buildGraph(config, rng) {
  const nodes = [];
  const edges = [];
  const adj = [];

  function addNode(pos) {
    const id = nodes.length;
    nodes.push(pos);
    adj.push([]);
    return id;
  }

  function addEdge(a, b) {
    if (a === b) return;
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push([a, b]);
    const w = nodes[a].distanceTo(nodes[b]);
    adj[a].push({ to: b, w });
    adj[b].push({ to: a, w });
  }

  const seen = new Set();
  const root = addNode(new THREE.Vector3(0, config.rootY ?? 0, 0));

  let frontier = [root];
  for (let level = 0; level < config.levels; level++) {
    const next = [];
    const radius = (level + 1) * config.spread * 0.35;

    for (const parent of frontier) {
      const minC = level === 0 ? config.rootChildrenMin : config.childMin;
      const maxC = level === 0 ? config.rootChildrenMax : config.childMax;
      const count = minC + Math.floor(rng() * (maxC - minC + 1));

      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rng() * 0.8;
        const r = radius * (0.6 + rng() * 0.75);
        const parentPos = nodes[parent];

        const pos = new THREE.Vector3(
          parentPos.x + Math.cos(a) * r + (rng() - 0.5) * config.jitter * 3,
          parentPos.y - config.verticalStep + (rng() - 0.5) * config.jitter,
          parentPos.z + Math.sin(a) * r + (rng() - 0.5) * config.jitter * 3
        );

        const id = addNode(pos);
        addEdge(parent, id);
        next.push(id);
      }
    }

    frontier = next;
  }

  for (let i = 0; i < config.crossLinks; i++) {
    const a = Math.floor(rng() * nodes.length);
    const b = Math.floor(rng() * nodes.length);
    if (a === b) continue;
    if (Math.abs(nodes[a].y - nodes[b].y) > config.maxCrossYGap) continue;
    if (nodes[a].distanceTo(nodes[b]) > config.maxCrossDistance) continue;
    addEdge(a, b);
  }

  return { nodes, edges, adj, root };
}

function graphDegrees(adj) {
  return adj.map((n) => n.length);
}

function chooseHomes(graph, nAgents) {
  const degrees = graphDegrees(graph.adj);
  const indices = graph.nodes.map((_, i) => i);
  indices.sort((a, b) => graph.nodes[a].y - graph.nodes[b].y);
  const lowerZone = indices.slice(0, Math.floor(indices.length * 0.6));

  let candidates = lowerZone.filter((i) => degrees[i] === 1 && i !== graph.root);
  if (candidates.length < nAgents) candidates = lowerZone.filter((i) => degrees[i] <= 2 && i !== graph.root);
  if (candidates.length < nAgents) candidates = indices.filter((i) => i !== graph.root);
  if (candidates.length < nAgents) return null;

  return candidates.slice(0, nAgents);
}

class MinHeap {
  constructor() {
    this.data = [];
  }
  push(item) {
    this.data.push(item);
    this.up(this.data.length - 1);
  }
  pop() {
    if (!this.data.length) return null;
    const root = this.data[0];
    const last = this.data.pop();
    if (this.data.length) {
      this.data[0] = last;
      this.down(0);
    }
    return root;
  }
  up(i) {
    while (i > 0) {
      const p = Math.floor((i - 1) / 2);
      if (this.data[p].d <= this.data[i].d) break;
      [this.data[p], this.data[i]] = [this.data[i], this.data[p]];
      i = p;
    }
  }
  down(i) {
    const n = this.data.length;
    while (true) {
      let s = i;
      const l = i * 2 + 1;
      const r = i * 2 + 2;
      if (l < n && this.data[l].d < this.data[s].d) s = l;
      if (r < n && this.data[r].d < this.data[s].d) s = r;
      if (s === i) break;
      [this.data[s], this.data[i]] = [this.data[i], this.data[s]];
      i = s;
    }
  }
  get size() {
    return this.data.length;
  }
}

function dijkstra(adj, nodes, source) {
  const dist = new Array(nodes.length).fill(Infinity);
  const prev = new Array(nodes.length).fill(-1);
  const heap = new MinHeap();
  dist[source] = 0;
  heap.push({ i: source, d: 0 });

  while (heap.size) {
    const cur = heap.pop();
    if (cur.d !== dist[cur.i]) continue;

    for (const edge of adj[cur.i]) {
      const nd = cur.d + edge.w;
      if (nd < dist[edge.to]) {
        dist[edge.to] = nd;
        prev[edge.to] = cur.i;
        heap.push({ i: edge.to, d: nd });
      }
    }
  }

  return prev;
}

function buildPath(prev, source, target) {
  if (source === target) return [source];
  const path = [];
  let cur = target;

  while (cur !== -1 && cur !== source) {
    path.push(cur);
    cur = prev[cur];
  }

  if (cur === -1) return [source];
  path.push(source);
  path.reverse();
  return path;
}

function extractHomeBackbone(graph, homes, hub) {
  const keepNodes = new Set([hub]);
  const keepEdges = new Set();

  for (const home of homes) {
    const prev = dijkstra(graph.adj, graph.nodes, home);
    const path = buildPath(prev, home, hub);
    for (let i = 0; i < path.length; i++) keepNodes.add(path[i]);
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      keepEdges.add(key);
    }
  }

  const map = new Map();
  const nodes = [];
  for (const id of keepNodes) {
    map.set(id, nodes.length);
    nodes.push(graph.nodes[id].clone());
  }

  const edges = [];
  const adj = nodes.map(() => []);
  for (const key of keepEdges) {
    const [aStr, bStr] = key.split('_');
    const oldA = Number(aStr);
    const oldB = Number(bStr);
    const a = map.get(oldA);
    const b = map.get(oldB);
    if (!Number.isInteger(a) || !Number.isInteger(b)) continue;
    edges.push([a, b]);
    const w = nodes[a].distanceTo(nodes[b]);
    adj[a].push({ to: b, w });
    adj[b].push({ to: a, w });
  }

  return {
    graph: { nodes, edges, adj, root: map.get(hub) },
    homes: homes.map((h) => map.get(h))
  };
}

function createRenderer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(VISUAL_CONFIG.bgColor);
  container.appendChild(renderer.domElement);
  return renderer;
}

function curvedControlPoint(a, b, rng, bendScale) {
  const mid = new THREE.Vector3().copy(a).add(b).multiplyScalar(0.5);
  const dir = new THREE.Vector3().copy(b).sub(a);
  const len = dir.length();
  if (len === 0) return mid;

  dir.normalize();
  const up = Math.abs(dir.y) > 0.85 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3().crossVectors(dir, up).normalize();
  const normal = new THREE.Vector3().crossVectors(dir, side).normalize();

  const bend = len * bendScale * (0.45 + rng() * 0.9);
  const sideSign = rng() > 0.5 ? 1 : -1;

  return mid
    .addScaledVector(side, bend * sideSign)
    .addScaledVector(normal, bend * 0.4 * (rng() > 0.5 ? 1 : -1));
}

function edgeKeyDirected(a, b) {
  return `${a}_${b}`;
}

function buildEdgeCurves(graph, seed) {
  const rng = mulberry32(seed + 141);
  const edgeCurves = new Map();

  for (const [a, b] of graph.edges) {
    const pa = graph.nodes[a];
    const pb = graph.nodes[b];
    const distance = pa.distanceTo(pb);
    if (distance < 0.01) continue;

    const control = curvedControlPoint(pa, pb, rng, 0.14);
    const curve = new THREE.CatmullRomCurve3([pa, control, pb], false, 'catmullrom', 0.45);
    const length = curve.getLength();

    edgeCurves.set(edgeKeyDirected(a, b), { curve, length, reverse: false });
    edgeCurves.set(edgeKeyDirected(b, a), { curve, length, reverse: true });
  }

  return edgeCurves;
}

function createCurvedBranchGroup(graph, edgeCurves) {
  const material = new THREE.MeshPhysicalMaterial({
    color: VISUAL_CONFIG.branchColor,
    transparent: true,
    opacity: VISUAL_CONFIG.branchOpacity,
    roughness: VISUAL_CONFIG.branchRoughness,
    metalness: VISUAL_CONFIG.branchMetalness,
    clearcoat: 0.26,
    clearcoatRoughness: 0.42
  });

  const minY = Math.min(...graph.nodes.map((n) => n.y));
  const maxY = Math.max(...graph.nodes.map((n) => n.y));
  const yRange = Math.max(0.001, maxY - minY);
  const degree = graph.adj.map((v) => v.length);
  const nodeCapRadius = new Array(graph.nodes.length).fill(0);

  const group = new THREE.Group();
  for (const [a, b] of graph.edges) {
    const pa = graph.nodes[a];
    const pb = graph.nodes[b];
    const edge = edgeCurves.get(edgeKeyDirected(a, b));
    if (!edge) continue;
    const curve = edge.curve;
    const distance = edge.length;

    const avgY = (pa.y + pb.y) * 0.5;
    const topness = clamp((avgY - minY) / yRange, 0, 1);
    const legBoost = degree[a] === 1 || degree[b] === 1 ? 0.05 : 0;
    const radius = 0.28 + topness * 0.42 + legBoost * 2;
    const tubularSegments = Math.max(14, Math.floor(distance * 1.9));

    const geometry = new THREE.TubeGeometry(curve, tubularSegments, radius, 16, false);
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);

    nodeCapRadius[a] = Math.max(nodeCapRadius[a], radius * 1.06);
    nodeCapRadius[b] = Math.max(nodeCapRadius[b], radius * 1.06);
  }

  // Add small overlap caps at joints to hide tiny seam gaps where tubes meet.
  for (let i = 0; i < graph.nodes.length; i++) {
    if (degree[i] < 2) continue;
    const r = nodeCapRadius[i];
    if (r <= 0) continue;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 18), material);
    cap.position.copy(graph.nodes[i]);
    group.add(cap);
  }

  return group;
}

function createTextPanel(title, paragraph, options = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 960;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = options.bg || 'rgba(8, 8, 8, 0.78)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = options.border || 'rgba(210, 190, 160, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.fillStyle = 'rgba(255, 245, 220, 0.95)';
  ctx.font = '700 46px Georgia, serif';
  ctx.fillText(title, 54, 88);

  ctx.font = '24px Georgia, serif';
  ctx.fillStyle = 'rgba(245, 237, 218, 0.92)';

  const maxWidth = 920;
  const lineHeight = 34;
  const words = paragraph.split(' ');
  let line = '';
  let y = 152;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth) {
      ctx.fillText(line, 54, y);
      line = words[i];
      y += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, 54, y);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0.98,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(27, 25.3), material);
  return mesh;
}

function createPanelOverlay() {
  const overlay = document.createElement('div');
  overlay.style.position = 'fixed';
  overlay.style.inset = '0';
  overlay.style.display = 'none';
  overlay.style.alignItems = 'center';
  overlay.style.justifyContent = 'center';
  overlay.style.background = 'rgba(0, 0, 0, 0.45)';
  overlay.style.backdropFilter = 'blur(3px)';
  overlay.style.zIndex = '50';
  overlay.style.padding = '24px';

  const card = document.createElement('div');
  card.style.width = 'min(820px, 92vw)';
  card.style.maxHeight = '88vh';
  card.style.overflow = 'auto';
  card.style.background = 'rgba(12, 10, 8, 0.96)';
  card.style.border = '1px solid rgba(186, 140, 102, 0.55)';
  card.style.borderRadius = '12px';
  card.style.boxShadow = '0 20px 50px rgba(0,0,0,0.45)';
  card.style.padding = '24px 24px 20px';

  const title = document.createElement('h2');
  title.style.margin = '0 0 12px';
  title.style.color = 'rgba(255, 245, 220, 0.96)';
  title.style.font = '700 30px Georgia, serif';

  const body = document.createElement('p');
  body.style.margin = '0';
  body.style.whiteSpace = 'pre-wrap';
  body.style.color = 'rgba(245, 237, 218, 0.94)';
  body.style.font = '400 19px/1.55 Georgia, serif';

  const close = document.createElement('button');
  close.textContent = 'Close';
  close.style.marginTop = '18px';
  close.style.padding = '10px 14px';
  close.style.border = '1px solid rgba(186, 140, 102, 0.55)';
  close.style.borderRadius = '8px';
  close.style.background = 'rgba(58, 40, 24, 0.95)';
  close.style.color = 'rgba(255, 245, 220, 0.95)';
  close.style.cursor = 'pointer';

  card.appendChild(title);
  card.appendChild(body);
  card.appendChild(close);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const hide = () => {
    overlay.style.display = 'none';
  };
  const show = (panelTitle, panelBody) => {
    title.textContent = panelTitle;
    body.textContent = panelBody;
    overlay.style.display = 'flex';
  };

  close.addEventListener('click', hide);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) hide();
  });

  return { show, hide, isOpen: () => overlay.style.display !== 'none' };
}

class TrailSystem {
  constructor(scene, count, length) {
    this.length = Math.max(6, Math.floor(length));
    this.lines = [];

    for (let i = 0; i < count; i++) {
      const positions = new Float32Array(this.length * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.LineBasicMaterial({
        color: VISUAL_CONFIG.trailColor,
        transparent: true,
        opacity: 0.2
      });
      const line = new THREE.Line(geometry, material);
      scene.add(line);
      this.lines.push({ line, positions });
    }
  }

  resetAt(index, pos) {
    const t = this.lines[index];
    for (let i = 0; i < this.length; i++) {
      const p = i * 3;
      t.positions[p] = pos.x;
      t.positions[p + 1] = pos.y;
      t.positions[p + 2] = pos.z;
    }
    t.line.geometry.attributes.position.needsUpdate = true;
  }

  push(index, pos, color) {
    const t = this.lines[index];
    t.positions.copyWithin(0, 3);
    const p = (this.length - 1) * 3;
    t.positions[p] = pos.x;
    t.positions[p + 1] = pos.y;
    t.positions[p + 2] = pos.z;
    t.line.geometry.attributes.position.needsUpdate = true;
    if (color) t.line.material.color.copy(color);
  }

  setVisible(v) {
    for (const t of this.lines) t.line.visible = v;
  }

  dispose(scene) {
    for (const t of this.lines) {
      scene.remove(t.line);
      t.line.geometry.dispose();
      t.line.material.dispose();
    }
  }
}

class Simulation {
  constructor(params) {
    this.params = params;
    this.rng = mulberry32(params.seed);

    this.graph = null;
    this.hub = 0;
    this.homes = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      const candidate = buildGraph(GRAPH_CONFIG, this.rng);
      const homes = chooseHomes(candidate, params.nAgents);
      if (homes) {
        const reduced = extractHomeBackbone(candidate, homes, candidate.root);
        if (reduced.homes.length !== params.nAgents) continue;
        this.graph = reduced.graph;
        this.hub = reduced.graph.root;
        this.homes = reduced.homes;
        break;
      }
    }
    if (!this.graph || !this.homes) {
      throw new Error('Unable to generate enough unique home endpoints for all agents.');
    }
    this.edgeCurves = buildEdgeCurves(this.graph, this.params.seed);
    this.prevBySource = new Map();

    this.agents = this.homes.map((home, id) => ({
      id,
      home,
      currentNode: home,
      path: [home],
      segmentIndex: 0,
      segmentProgress: 0,
      speed: 0,
      checkTargetNode: null,
      stayedHomeThisConverge: false,
      consecutiveStayHome: 0,
      missingStreak: 0,
      checkGroup: 0
    }));

    this.phase = PHASES.HOME;
    this.phaseTimer = 0;
    this.cycleIndex = 0;
    this.currentCheckTargets = [];
    this.currentCheckHomeNodes = [];
    this.checkGatherTimer = 0;
    this.checkingAgentIds = [];
    this.lastMissing = [];

    this.planHome();
  }

  durationForPhase(phase) {
    if (phase === PHASES.HOME) return Infinity;
    if (phase === PHASES.CONVERGE) return this.params.convergeDuration;
    if (phase === PHASES.REST) return this.params.restDuration;
    return this.params.checkDuration;
  }

  triggerGathering() {
    if (this.phase !== PHASES.HOME) return false;
    this.phase = PHASES.CONVERGE;
    this.phaseTimer = 0;
    this.cycleIndex += 1;
    this.planConverge();
    return true;
  }

  prevForSource(source) {
    if (!this.prevBySource.has(source)) {
      this.prevBySource.set(source, dijkstra(this.graph.adj, this.graph.nodes, source));
    }
    return this.prevBySource.get(source);
  }

  pathBetween(a, b) {
    return buildPath(this.prevForSource(a), a, b);
  }

  assignPath(agent, path, duration) {
    agent.path = path;
    agent.segmentIndex = 0;
    agent.segmentProgress = 0;

    let total = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const edge = this.edgeCurves.get(edgeKeyDirected(path[i], path[i + 1]));
      total += edge ? edge.length : this.graph.nodes[path[i]].distanceTo(this.graph.nodes[path[i + 1]]);
    }

    const baseSpeed = duration <= 0 ? 0 : total / duration;
    agent.speed = baseSpeed * this.params.speedScale;
  }

  sampleConvergeMissing() {
    const roll = this.rng();
    let desired = 0;
    if (roll < this.params.p2) desired = 2;
    else if (roll < this.params.p2 + this.params.p1) desired = 1;

    const blocked = new Set(this.agents.filter((a) => a.consecutiveStayHome >= 2).map((a) => a.id));
    const eligible = this.agents.map((a) => a.id).filter((id) => !blocked.has(id));

    if (!eligible.length) return new Set();
    const selected = new Set();

    // Persistence rule from previous converge:
    // - If exactly 1 was missing, same person has 60% chance to stay behind again.
    // - If exactly 2 were missing, one of those two is guaranteed to stay behind again.
    const prevMissing = this.lastMissing.filter((id) => !blocked.has(id));
    if (prevMissing.length === 1) {
      if (this.rng() < this.params.persistence) selected.add(prevMissing[0]);
    } else if (prevMissing.length >= 2) {
      const pair = [...prevMissing];
      shuffle(this.rng, pair);
      selected.add(pair[0]);
    }

    desired = Math.min(Math.max(desired, selected.size), eligible.length);

    if (selected.size < desired) {
      const remain = eligible.filter((id) => !selected.has(id));
      shuffle(this.rng, remain);
      while (remain.length && selected.size < desired) selected.add(remain.pop());
    }

    return selected;
  }

  planConverge() {
    const missing = this.sampleConvergeMissing();
    this.lastMissing = [...missing];
    this.currentCheckTargets = [];

    for (const a of this.agents) {
      a.stayedHomeThisConverge = missing.has(a.id);
      a.checkGroup = 0;

      if (a.stayedHomeThisConverge) {
        this.assignPath(a, [a.currentNode], this.params.convergeDuration);
      } else {
        const path = this.pathBetween(a.currentNode, this.hub);
        const travelTime = Math.min(this.params.travelWindowSeconds, this.params.convergeDuration);
        this.assignPath(a, path, travelTime);
      }
      a.checkTargetNode = null;
    }
  }

  planRest() {
    this.currentCheckTargets = [];
    this.currentCheckHomeNodes = [];
    this.checkingAgentIds = [];
    this.checkGatherTimer = 0;
    for (const a of this.agents) {
      const path = this.pathBetween(a.currentNode, a.home);
      const travelTime = Math.min(this.params.travelWindowSeconds, this.params.restDuration);
      this.assignPath(a, path, travelTime);
      a.checkGroup = 0;
      a.checkTargetNode = null;
    }
  }

  planHome() {
    this.currentCheckTargets = [];
    this.currentCheckHomeNodes = [];
    this.checkingAgentIds = [];
    this.checkGatherTimer = 0;
    for (const a of this.agents) {
      this.assignPath(a, [a.currentNode], 0);
      a.checkGroup = 0;
      a.checkTargetNode = null;
    }
  }

  planCheck(targets) {
    this.currentCheckTargets = targets;
    this.checkGatherTimer = 0;
    this.checkingAgentIds = [];

    if (targets.length === 1) {
      const t = targets[0];
      const targetHome = this.agents[t].home;
      this.currentCheckHomeNodes = [targetHome];

      for (const a of this.agents) {
        if (a.id === t) {
          this.assignPath(a, [a.currentNode], this.params.checkDuration);
          a.checkTargetNode = null;
          continue;
        }

        const path = this.pathBetween(a.currentNode, targetHome);
        this.assignPath(a, path, this.params.checkTravelDuration);
        a.checkGroup = 1;
        a.checkTargetNode = targetHome;
        this.checkingAgentIds.push(a.id);
      }
      return;
    }

    if (targets.length === 2) {
      const [ta, tb] = targets;
      const homeA = this.agents[ta].home;
      const homeB = this.agents[tb].home;
      this.currentCheckHomeNodes = [homeA, homeB];

      const checkers = this.agents.map((a) => a.id).filter((id) => id !== ta && id !== tb);
      shuffle(this.rng, checkers);
      const split = Math.floor(checkers.length / 2);

      for (let i = 0; i < checkers.length; i++) {
        const id = checkers[i];
        const targetHome = i < split ? homeA : homeB;
        const path = this.pathBetween(this.agents[id].currentNode, targetHome);
        this.assignPath(this.agents[id], path, this.params.checkTravelDuration);
        this.agents[id].checkGroup = i < split ? 1 : 2;
        this.agents[id].checkTargetNode = targetHome;
        this.checkingAgentIds.push(id);
      }

      this.assignPath(this.agents[ta], [this.agents[ta].currentNode], this.params.checkDuration);
      this.assignPath(this.agents[tb], [this.agents[tb].currentNode], this.params.checkDuration);
      this.agents[ta].checkTargetNode = null;
      this.agents[tb].checkTargetNode = null;
    }
  }

  concludeConverge() {
    for (const a of this.agents) {
      if (a.stayedHomeThisConverge) {
        a.missingStreak += 1;
        a.consecutiveStayHome += 1;
      } else {
        a.missingStreak = 0;
        a.consecutiveStayHome = 0;
      }
    }

    const flagged = this.agents
      .filter((a) => a.missingStreak >= 2)
      .map((a) => a.id)
      .slice(0, 2);

    if (flagged.length) {
      this.phase = PHASES.CHECK;
      this.phaseTimer = 0;
      this.planCheck(flagged);
    } else {
      this.phase = PHASES.REST;
      this.phaseTimer = 0;
      this.planRest();
    }
  }

  concludeRest() {
    this.phase = PHASES.HOME;
    this.phaseTimer = 0;
    this.planHome();
  }

  concludeCheck() {
    this.phase = PHASES.REST;
    this.phaseTimer = 0;
    this.planRest();
  }

  updateAgents(dt) {
    for (const a of this.agents) {
      if (a.path.length <= 1 || a.speed <= 0) continue;

      let travel = a.speed * dt;
      while (travel > 0 && a.segmentIndex < a.path.length - 1) {
        const from = a.path[a.segmentIndex];
        const to = a.path[a.segmentIndex + 1];
        const edge = this.edgeCurves.get(edgeKeyDirected(from, to));
        const segLen = edge ? edge.length : this.graph.nodes[from].distanceTo(this.graph.nodes[to]);
        const remain = segLen - a.segmentProgress;

        if (travel < remain) {
          a.segmentProgress += travel;
          travel = 0;
        } else {
          travel -= remain;
          a.segmentIndex += 1;
          a.segmentProgress = 0;
          a.currentNode = a.path[a.segmentIndex];
        }
      }
    }
  }

  getAgentPosition(agent, out) {
    if (agent.path.length <= 1 || agent.segmentIndex >= agent.path.length - 1) {
      out.copy(this.graph.nodes[agent.currentNode]);
      return out;
    }

    const from = agent.path[agent.segmentIndex];
    const to = agent.path[agent.segmentIndex + 1];
    const edge = this.edgeCurves.get(edgeKeyDirected(from, to));
    if (!edge) {
      const a = this.graph.nodes[from];
      const b = this.graph.nodes[to];
      const segLen = a.distanceTo(b);
      const t = segLen === 0 ? 1 : agent.segmentProgress / segLen;
      out.copy(a).lerp(b, clamp(t, 0, 1));
      return out;
    }

    const t = edge.length === 0 ? 1 : clamp(agent.segmentProgress / edge.length, 0, 1);
    const curveT = edge.reverse ? 1 - t : t;
    out.copy(edge.curve.getPointAt(curveT));
    return out;
  }

  arrivedAtHubCount() {
    if (this.phase !== PHASES.CONVERGE) return 0;
    return this.agents.filter((a) => !a.stayedHomeThisConverge && a.currentNode === this.hub).length;
  }

  tick(dt) {
    if (this.phase === PHASES.HOME) return;

    this.phaseTimer += dt;
    this.updateAgents(dt);

    if (this.phase === PHASES.CHECK) {
      const allArrived = this.checkingAgentIds.every(
        (id) =>
          Number.isInteger(this.agents[id].checkTargetNode) &&
          this.agents[id].currentNode === this.agents[id].checkTargetNode
      );
      if (allArrived) this.checkGatherTimer += dt;
      if (this.checkGatherTimer >= this.params.checkGatherDuration) this.concludeCheck();
      return;
    }

    const duration = this.durationForPhase(this.phase);
    if (this.phaseTimer < duration) return;

    if (this.phase === PHASES.CONVERGE) this.concludeConverge();
    else if (this.phase === PHASES.REST) this.concludeRest();
    else this.concludeCheck();
  }
}

function start(params) {
  const container = document.getElementById('app');
  container.innerHTML = '';

  const sim = new Simulation(params);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.1, 1200);
  camera.position.set(88, 74, 88);

  const renderer = createRenderer(container);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.target.set(0, 4, 0);

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    params.bloomStrength,
    0.8,
    0.2
  );
  bloomPass.threshold = 0.02;
  composer.addPass(renderPass);
  composer.addPass(bloomPass);

  scene.add(new THREE.AmbientLight(0xb4ffd8, 0.4));
  const key = new THREE.DirectionalLight(0xd7ffe5, 0.7);
  key.position.set(22, 35, 12);
  scene.add(key);

  const branches = createCurvedBranchGroup(sim.graph, sim.edgeCurves);
  scene.add(branches);

  const panelOverlay = createPanelOverlay();
  const interactivePanels = [];
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  const panelTextA =
    'This work models care as rhythm. Each light represents a person; each branch, a habitual path; each cycle, a shared social pulse. Gathering is not staged but as recurrence. Through repetition, bodies become legible to one another. Presence accumulates meaning. Absence acquires weight. The installation proposes that social infrastructure can emerge from routine rather than design. Before institutions intervene, before data registers risk, rhythm already knows. Care is encoded in the everyday.';
  const panelA = createTextPanel(
    'Rhythm as Social Infrastructure',
    panelTextA
  );
  if (panelA) {
    panelA.position.set(-58, 8, 0);
    panelA.rotation.y = Math.PI / 2;
    panelA.userData.panelTitle = 'Rhythm as Social Infrastructure';
    panelA.userData.panelBody = panelTextA;
    interactivePanels.push(panelA);
    scene.add(panelA);
  }

  const panelTextB =
    'Across many neighborhoods, older adults gather at the same bench, void deck, tea stall, or shaded corner at roughly the same hour each day. No invitations are issued. No attendance is recorded. The route is remembered by the body. The meeting is informal yet dependable. What appears casual is in fact a quiet support system: conversation as monitoring, familiarity as reassurance, shared presence as proof of continuity. These daily convergences anchor later life to place and to others. They are low in commitment, but high in relational value.';
  const panelB = createTextPanel(
    'Elderly Rhythmic Gathering',
    panelTextB,
    { bg: 'rgba(10, 8, 6, 0.82)', border: 'rgba(186, 140, 102, 0.5)' }
  );
  if (panelB) {
    panelB.position.set(58, 8, 0);
    panelB.rotation.y = -Math.PI / 2;
    panelB.userData.panelTitle = 'Elderly Rhythmic Gathering';
    panelB.userData.panelBody = panelTextB;
    interactivePanels.push(panelB);
    scene.add(panelB);
  }

  const panelTextC =
    'Absence is rarely dramatic. It begins as a slight thinning of rhythm: one light does not arrive. The cycle continues. The system does not react to a single deviation. When absence repeats, it becomes legible. A pattern has shifted. What was once background presence becomes foregrounded through its disappearance. The network responds to sustained silence. Paths bend. Attention reorients. Care is mobilized by repetition broken twice. Here, absence is not treated as error, but as information. It is through rhythm that the missing body becomes visible. The work asks: how might communities detect risk not through surveillance, but through shared routine?';
  const panelC = createTextPanel(
    'When Absence Becomes Visible',
    panelTextC
  );
  if (panelC) {
    panelC.position.set(0, 8, -58);
    panelC.rotation.y = 0;
    panelC.userData.panelTitle = 'When Absence Becomes Visible';
    panelC.userData.panelBody = panelTextC;
    interactivePanels.push(panelC);
    scene.add(panelC);
  }

  const panelTextD =
    'This work proposes a distributed ethics of attention—habitual, spatial, and collective. Participants gather, disperse, and return to autonomy without hierarchy or surveillance. Care does not centralize; it circulates. Independence and connection coexist. Response is temporary. After checking in, each light returns home. Belonging is sustained not through intensity, but through recurrence. Press Space to begin a cycle and observe how rhythm renders presence visible, absence detectable, and care operational over time.';
  const panelD = createTextPanel(
    'Ethics of Light-Touch Care',
    panelTextD,
    { bg: 'rgba(10, 8, 6, 0.82)', border: 'rgba(186, 140, 102, 0.5)' }
  );
  if (panelD) {
    panelD.position.set(0, 8, 58);
    panelD.rotation.y = Math.PI;
    panelD.userData.panelTitle = 'Ethics of Light-Touch Care';
    panelD.userData.panelBody = panelTextD;
    interactivePanels.push(panelD);
    scene.add(panelD);
  }

  const hubMat = new THREE.MeshBasicMaterial({
    color: VISUAL_CONFIG.hubColor,
    transparent: true,
    opacity: 0
  });
  const hubGlow = new THREE.Mesh(new THREE.SphereGeometry(0.85, 20, 20), hubMat);
  hubGlow.position.copy(sim.graph.nodes[sim.hub]);
  hubGlow.visible = false;
  scene.add(hubGlow);

  const checkHaloA = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 18, 18),
    new THREE.MeshBasicMaterial({
      color: VISUAL_CONFIG.hubColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending
    })
  );
  const checkHaloB = checkHaloA.clone();
  checkHaloB.material = checkHaloA.material.clone();
  scene.add(checkHaloA);
  scene.add(checkHaloB);

  const agentMaterial = new THREE.MeshStandardMaterial({
    color: VISUAL_CONFIG.agentColor,
    emissive: VISUAL_CONFIG.agentEmissive,
    emissiveIntensity: 0.38,
    roughness: 0.42,
    metalness: 0.86
  });

  const agentGeometry = new THREE.SphereGeometry(0.945, 12, 12);
  const instanced = new THREE.InstancedMesh(agentGeometry, agentMaterial, sim.agents.length);
  scene.add(instanced);

  const groupColors = [
    new THREE.Color(0x8f939c),
    new THREE.Color(0xc8ae8f),
    new THREE.Color(0xc29a8e)
  ];

  const rootPulseColor = new THREE.Color(VISUAL_CONFIG.rootPulseColor);

  const trails = new TrailSystem(scene, sim.agents.length, params.trailLength);
  trails.setVisible(params.trails);

  const tempPos = new THREE.Vector3();
  const tempScale = new THREE.Vector3(1, 1, 1);
  const tempQuat = new THREE.Quaternion();
  const tempMat = new THREE.Matrix4();
  const tempColor = new THREE.Color();

  for (let i = 0; i < sim.agents.length; i++) {
    sim.getAgentPosition(sim.agents[i], tempPos);
    trails.resetAt(i, tempPos);
  }

  const clock = new THREE.Clock();
  const fixed = 1 / 60;
  let accumulator = 0;
  let trailAccumulator = 0;

  function renderFrame() {
    const dt = Math.min(clock.getDelta(), 0.2);
    accumulator += dt;
    trailAccumulator += dt;

    while (accumulator >= fixed) {
      sim.tick(fixed);
      accumulator -= fixed;
    }

    for (let i = 0; i < sim.agents.length; i++) {
      const agent = sim.agents[i];
      sim.getAgentPosition(agent, tempPos);

      const inRootGlowState =
        sim.phase === PHASES.CONVERGE && !agent.stayedHomeThisConverge && agent.currentNode === sim.hub;
      const inCheckGlowState =
        sim.phase === PHASES.CHECK &&
        sim.checkGatherTimer > 0 &&
        agent.checkGroup > 0 &&
        Number.isInteger(agent.checkTargetNode) &&
        agent.currentNode === agent.checkTargetNode;

      if (inRootGlowState) {
        const pulse = 1.32 + Math.sin(clock.elapsedTime * 4 + i * 0.37) * 0.16;
        tempScale.setScalar(pulse);
        tempColor.copy(rootPulseColor).multiplyScalar(1.24);
      } else if (inCheckGlowState) {
        const pulse = 1.2 + Math.sin(clock.elapsedTime * 3.6 + i * 0.33) * 0.12;
        tempScale.setScalar(pulse);
        tempColor.copy(rootPulseColor).multiplyScalar(1.16);
      } else if (agent.stayedHomeThisConverge && sim.phase === PHASES.CONVERGE) {
        tempScale.setScalar(1.12);
        tempColor.copy(groupColors[0]);
      } else {
        tempScale.setScalar(1);
        const g = sim.phase === PHASES.CHECK ? agent.checkGroup : 0;
        tempColor.copy(groupColors[g]);
      }

      tempMat.compose(tempPos, tempQuat, tempScale);
      instanced.setMatrixAt(i, tempMat);
      instanced.setColorAt(i, tempColor);

      if (params.trails && trailAccumulator >= 1 / 30) {
        trails.push(i, tempPos, tempColor);
      }
    }

    if (trailAccumulator >= 1 / 30) trailAccumulator = 0;

    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;

    const arrival = sim.arrivedAtHubCount() / sim.agents.length;
    if (params.glow && sim.phase === PHASES.CONVERGE && arrival > 0) {
      hubGlow.visible = true;
      const pulse = 1 + Math.sin(clock.elapsedTime * 3.4) * 0.12;
      hubGlow.scale.setScalar((0.85 + arrival * 1.25) * pulse);
      hubMat.opacity = 0.18 + arrival * 0.5;
    } else {
      hubGlow.visible = false;
      hubMat.opacity = 0;
    }

    const halos = [checkHaloA, checkHaloB];
    for (let i = 0; i < halos.length; i++) {
      const halo = halos[i];
      const targetId = sim.currentCheckTargets[i];

      if (sim.phase === PHASES.CHECK && Number.isInteger(targetId)) {
        const targetNode = sim.agents[targetId].home;
        const group = i + 1;
        const checkers = sim.agents.filter((a) => a.checkGroup === group);
        const arrived = checkers.filter((a) => a.currentNode === targetNode).length;
        const ratio = checkers.length ? arrived / checkers.length : 0;
        const pulse = Math.sin(clock.elapsedTime * 3.2 + i) * 0.08;

        halo.position.copy(sim.graph.nodes[targetNode]);
        halo.material.opacity = 0.24 + ratio * 0.52;
        halo.scale.setScalar(1.0 + ratio * 1.5 + pulse);
      } else {
        halo.material.opacity = 0;
      }
    }

    bloomPass.strength = params.bloom ? params.bloomStrength : 0;

    controls.update();
    if (params.bloom) composer.render();
    else renderer.render(scene, camera);

    requestAnimationFrame(renderFrame);
  }

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
  });

  window.addEventListener('keydown', (ev) => {
    if (ev.code === 'Escape' && panelOverlay.isOpen()) {
      panelOverlay.hide();
      return;
    }
    if (ev.code !== 'Space') return;
    ev.preventDefault();
    sim.triggerGathering();
  });

  renderer.domElement.addEventListener('pointerdown', (ev) => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(interactivePanels, false);
    if (!hits.length) return;
    const panel = hits[0].object;
    panelOverlay.show(panel.userData.panelTitle || 'Panel', panel.userData.panelBody || '');
  });

  renderFrame();
}

start(SIM_CONFIG);
