// 3D Building: the CGK2 building, traced from the drawings, with the equipment of each discipline.
// Units are metres. X runs east-west from grid 1, Z north-south from grid A, Y up from GF floor level.
import { app, ask, html, $, $$, on, icon, badge, emptyState, calm, num, plural } from './core.js';
import { unpack } from './model.js';
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';

const DISC = [['Mechanical', 'mech'], ['Electrical', 'elec'], ['Fire', 'fire', 'Fire protection'], ['IT', 'it', 'IT racks']];
const LEVELS = [['all', 'All levels'], ['GF', 'Ground floor'], ['LR', 'Lower roof'], ['UR', 'Upper roof']];
const ORDER = { GF: 0, LR: 1, UR: 2 };
const PHASE_VAR = { CS: '--p-cs', 1.2: '--p-12', 1.3: '--p-13', 1.4: '--p-14' };
const HOW = {
  'drawing tag': 'Position and tag from the drawing.',
  'tag order in room': 'Position from the drawing. The tag is matched by its order in the room, so check it against the drawing.',
  'position only': 'Position from the drawing. The drawing gives no tag for this unit.',
  'placed in room': 'Placed in its room. The drawing shows the valve set but not exact positions.',
  'numbered by position': 'Position from the drawing. The drawing labels the units without numbers, so the tag is numbered west to east, north row first.',
  'drawing label': 'Position from the drawing label.'
};
const RACK_HEIGHT = 2.3;
const OPEN = new Set(['yard', 'circulation']); // drawn as a floor with a low edge, not as a closed room

let cache = null; // { gz, model }: the parsed model, kept while the session lasts

/* ---------- Matching drawing tags to Equipment IDs of the Cx data ---------- */
const ALIAS = [['DATA ?_?HA(LL)?', 'DH'], ['BATT_RM', 'BTRM'], ['ELEC_RM', 'ERM'], ['GEN_RM', 'GRM'], ['GEN_YD', 'GY'], ['STS_RM', 'STSRM'], ['MECH_CORR(IDOR)?', 'MC'],
  ['PRE-ACT_RM', 'PARM'], ['MVSG_RM', 'MVRM'], ['FUEL_PP_RM', 'FPRM'], ['ELEC_YD', 'EY'], ['(SUPER ?|S )CORE_RM', 'SUCR'], ['FLEX_SPC?', 'FS'], ['NER', 'NERM'], ['NIR', 'NIRM'], ['FER', 'FERM']]
  .map(([a, b]) => [new RegExp('(?<![A-Z])' + a + '(?![A-Z])', 'g'), b]);
const tagKey = t => {
  let s = t.toUpperCase();
  for (const [re, b] of ALIAS) s = s.replace(re, b);
  s = s.replace(/[^A-Z0-9]/g, '').replace(/(?<=[A-Z])0+(?=\d)/g, '');
  return /\d$/.test(s) ? s : s + '1';
};
function cxIndex() {
  const m = app.model;
  if (!m) return null;
  if (m.tag3d) return m.tag3d;
  m.tag3d = new Map();
  for (const e of m.eq) for (const id of [e.id, e.alias]) if (id) m.tag3d.set(tagKey(id), e);
  return m.tag3d;
}

/* ---------- Page ---------- */
export async function building3d(el, p) {
  el.innerHTML = html`<div class="b3-wrap"><section class="card skeleton tall" role="status" aria-label="Loading the 3D model"></section></div>`;
  let d;
  try { d = await ask('getBuilding3d'); } catch (err) {
    el.innerHTML = html`<section class="card">${emptyState('Couldn’t load the 3D model', err.message, html`<button class="btn primary" data-again>Try again</button>`)}</section>`;
    $('[data-again]', el).onclick = () => { app.kept.delete('getBuilding3d{}'); building3d(el, p); };
    return;
  }
  if (!el.isConnected) return;
  if (d.empty) {
    const dev = app.user.role === 'developer';
    el.innerHTML = html`<section class="card">${emptyState('The 3D model hasn’t been added yet', dev ? 'Build BSS_3D_Model.json with tools/cgk2-3d/build_model.py, then upload it to the BSS_Data folder in Google Drive.' : 'The building appears here after a developer adds the model.')}</section>`;
    return;
  }
  if (cache?.gz !== d.gz) cache = { gz: d.gz, model: await unpack(d.gz) };
  if (!el.isConnected) return;
  view(el, cache.model, new URLSearchParams(p.url || ''));
}

function view(el, M, query) {
  const rooms = new Map(M.rooms.map(r => [r.id, r]));
  const eqById = new Map(M.equipment.map(e => [e.id, e]));
  const disc = e => e.disc;
  const count = { IT: M.racks.length };
  for (const e of M.equipment) count[disc(e)] = (count[disc(e)] || 0) + 1;
  const state = { level: 'all', on: new Set(DISC.map(x => x[0])), phase: false, focus: null, pick: null };

  el.innerHTML = html`<div class="b3-wrap">
    <div class="b3-bar">
      <div class="seg" role="group" aria-label="Level">${LEVELS.map(([k, t]) => html`<button data-level="${k}" aria-pressed="${k === 'all'}">${t}</button>`)}</div>
      <div class="b3-disc" role="group" aria-label="Show equipment">${DISC.map(([k, c, t]) => html`<button class="btn b3-${c}" data-disc="${k}" aria-pressed="true"><i class="sw" aria-hidden="true"></i>${t || k}<small>${num(count[k] || 0)}</small></button>`)}</div>
      <button class="btn" data-phase aria-pressed="false" data-tip="Colour each room by its project phase">Colour rooms by phase</button>
    </div>
    <div class="b3-main">
      <div class="b3-view">
        <canvas aria-label="3D model of the CGK2 building. Use the room list beside the model to open a room with the keyboard." role="img"></canvas>
        <div class="b3-tools" role="group" aria-label="View">
          <button class="btn icon" data-do="in" aria-label="Zoom in" data-tip="Zoom in">${icon('plus')}</button>
          <button class="btn icon" data-do="out" aria-label="Zoom out" data-tip="Zoom out">${icon('minus')}</button>
          <button class="btn icon" data-do="fit" aria-label="Fit to view" data-tip="Fit to view">${icon('fit')}</button>
          <button class="btn icon" data-do="top" aria-label="Top view" data-tip="Top view, centred">${icon('top')}</button>
        </div>
        <div class="b3-north" aria-hidden="true"><svg viewBox="0 0 40 40"><path d="M20 3l6 14h-12z"/><text x="20" y="35">N</text></svg></div>
        <p class="b3-hint">Drag to orbit · right-drag to pan · scroll to zoom · select a room or a unit</p>
        <div class="b3-tip" hidden></div>
        <div class="b3-legend" hidden>${Object.entries(M.meta.phases).map(([k, t]) => html`<span class="key" style="--k:var(${PHASE_VAR[k]})">${t}</span>`)}</div>
      </div>
      <aside class="card b3-panel" aria-live="polite"></aside>
    </div></div>`;

  /* ----- Scene ----- */
  const canvas = $('canvas', el), box = $('.b3-view', el), panel = $('.b3-panel', el), tip = $('.b3-tip', el);
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); } catch {
    box.innerHTML = emptyState('This browser can’t show 3D graphics', 'Try another browser, or turn on hardware acceleration in the browser settings.');
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 3000);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: !calm(), dampingFactor: 0.12, zoomToCursor: true, minDistance: 4, maxDistance: 700, maxPolarAngle: Math.PI / 2 - 0.03, screenSpacePanning: true });
  const ext = M.meta.extent, root = new THREE.Group();
  root.position.set(-(ext.x0 + ext.x1) / 2, 0, -(ext.z0 + ext.z1) / 2);
  scene.add(root);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444466, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-60, 120, 80);
  scene.add(sun);

  const css = n => new THREE.Color(getComputedStyle(el).getPropertyValue(n).trim() || '#888');
  const unit = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 24), edges = new THREE.EdgesGeometry(unit);
  const mat = {
    ground: new THREE.MeshBasicMaterial(), floor: new THREE.MeshStandardMaterial({ roughness: 0.9 }), wall: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide }),
    edge: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55 }), focus: new THREE.LineBasicMaterial(), hover: new THREE.LineBasicMaterial(),
    rack: new THREE.MeshStandardMaterial({ roughness: 0.6 }), empty: new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.22, depthWrite: false }),
    pick: new THREE.LineBasicMaterial({ depthTest: false })
  };
  const discMat = Object.fromEntries(DISC.map(([k]) => [k, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 })]));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.scale.set(ext.x1 - ext.x0 + 60, ext.z1 - ext.z0 + 60, 1);
  ground.position.set((ext.x0 + ext.x1) / 2, -0.05, (ext.z0 + ext.z1) / 2);
  root.add(ground);

  const levelY = Object.fromEntries(M.meta.levels.map(l => [l.id, l.y]));
  const levelH = Object.fromEntries(M.meta.levels.map(l => [l.id, l.height]));
  const roomObj = new Map(); // id -> { floor, wall, line }
  for (const r of M.rooms) {
    const w = r.x1 - r.x0, dpt = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, y = levelY[r.level];
    const h = OPEN.has(r.kind) || r.level === 'UR' ? 1.1 : (levelH[r.level] || 4) - 0.3;
    const floor = new THREE.Mesh(unit, mat.floor.clone());
    floor.scale.set(w - 0.08, 0.14, dpt - 0.08); floor.position.set(cx, y + 0.07, cz);
    floor.userData = { room: r };
    const wall = new THREE.Mesh(unit, mat.wall);
    wall.scale.set(w, h, dpt); wall.position.set(cx, y + h / 2, cz);
    const line = new THREE.LineSegments(edges, mat.edge);
    line.scale.copy(wall.scale); line.position.copy(wall.position);
    root.add(floor, wall, line);
    roomObj.set(r.id, { floor, wall, line, r });
  }
  const eqMesh = [];
  for (const e of M.equipment) {
    const m = new THREE.Mesh(e.shape === 'cyl' ? cyl : unit, discMat[disc(e)]);
    m.scale.set(Math.max(e.x1 - e.x0, 0.2), e.h, Math.max(e.z1 - e.z0, 0.2));
    m.position.set((e.x0 + e.x1) / 2, e.y + e.h / 2 + 0.14, (e.z0 + e.z1) / 2);
    m.userData = { eq: e };
    root.add(m); eqMesh.push(m);
  }
  // Racks: one instanced mesh for racks in use, one for empty positions.
  const rackSets = [];
  {
    const kinds = M.meta.rackKinds, f = M.meta.rackFields, at = k => f.indexOf(k);
    const used = M.racks.filter(r => kinds[r[at('kind')]] !== 'empty'), free = M.racks.filter(r => kinds[r[at('kind')]] === 'empty');
    for (const [list, material] of [[used, mat.rack], [free, mat.empty]]) {
      const im = new THREE.InstancedMesh(unit, material, list.length), mx = new THREE.Matrix4();
      list.forEach((r, i) => {
        mx.compose(new THREE.Vector3((r[0] + r[2]) / 2, RACK_HEIGHT / 2 + 0.14, (r[1] + r[3]) / 2), new THREE.Quaternion(), new THREE.Vector3(r[2] - r[0], RACK_HEIGHT, r[3] - r[1]));
        im.setMatrixAt(i, mx);
      });
      im.userData = { racks: list, matrices: list.map((_, i) => { const m4 = new THREE.Matrix4(); im.getMatrixAt(i, m4); return m4; }) };
      root.add(im); rackSets.push(im);
    }
  }
  const rackColors = () => {
    const kinds = M.meta.rackKinds, k = M.meta.rackFields.indexOf('kind'), shade = { air: css('--c-it'), liquid: css('--c-it-2'), network: css('--c-it-3') };
    const im = rackSets[0];
    im.userData.racks.forEach((r, i) => im.setColorAt(i, shade[kinds[r[k]]] || shade.air));
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  };
  const pickBox = new THREE.Box3Helper(new THREE.Box3(), 0xffffff);
  pickBox.material = mat.pick; pickBox.visible = false; pickBox.renderOrder = 10;
  root.add(pickBox);

  function paint() {
    scene.background = css('--b3-bg');
    mat.ground.color = css('--b3-ground');
    mat.edge.color = css('--line-2');
    mat.wall.color = css('--line-2');
    mat.pick.color = css('--honey');
    mat.empty.color = css('--soft');
    for (const [k, c] of DISC) discMat[k].color = css('--c-' + c);
    for (const { floor, r } of roomObj.values()) floor.material.color = state.phase ? css(PHASE_VAR[r.phase] || '--p-cs') : css(r.level === 'GF' ? '--b3-floor' : '--b3-floor-2');
    rackColors();
    dirty = true;
  }

  /* ----- What is shown ----- */
  let pickables = [];
  function show() {
    const f = state.focus, top = f ? ORDER[f.level] : state.level === 'all' ? 2 : ORDER[state.level];
    const levelOn = l => (state.level === 'all' && !f ? true : f ? l === f.level : l === state.level) && ORDER[l] <= top;
    pickables = [];
    for (const { floor, wall, line, r } of roomObj.values()) {
      const on = levelOn(r.level), mine = !f || f.id === r.id;
      floor.visible = on; wall.visible = on && mine && !(f && OPEN.has(r.kind)); line.visible = on && (mine || !f);
      floor.material.transparent = !mine; floor.material.opacity = mine ? 1 : 0.35;
      if (on) pickables.push(floor);
    }
    for (const m of eqMesh) {
      const e = m.userData.eq;
      m.visible = state.on.has(disc(e)) && levelOn(e.level) && (!f || e.room === f.id);
      if (m.visible) pickables.push(m);
    }
    const roomAt = M.meta.rackFields.indexOf('room'), hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const im of rackSets) {
      im.visible = state.on.has('IT') && levelOn('GF');
      im.userData.racks.forEach((r, i) => im.setMatrixAt(i, !f || r[roomAt] === f.id ? im.userData.matrices[i] : hide));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      if (im.visible) pickables.push(im);
    }
    if (state.pick && !visibleItem(state.pick)) select(null);
    $('.b3-legend', el).hidden = !state.phase;
    $('.b3-hint', el).hidden = state.phase;
    dirty = true;
  }
  const visibleItem = p => p.eq ? eqMesh.find(m => m.userData.eq === p.eq)?.visible : p.rack ? state.on.has('IT') : true;

  /* ----- Camera ----- */
  let fly = null, dirty = true;
  const target = controls.target;
  function frame(bounds, dir, now) {
    const c = bounds.getCenter(new THREE.Vector3()), s = bounds.getSize(new THREE.Vector3());
    // Distance that keeps the bounding sphere in view, in the narrower of the two view angles.
    const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * Math.min(1, camera.aspect));
    const dist = Math.max(28, s.length() / 2 / Math.sin(half) * (camera.aspect < 1 ? 1.02 : 0.9));
    to(c.clone().add(dir.clone().normalize().multiplyScalar(dist)), c, now);
  }
  function to(pos, look, now) {
    if (now || calm()) { camera.position.copy(pos); target.copy(look); fly = null; controls.update(); dirty = true; return; }
    fly = { t0: performance.now(), p0: camera.position.clone(), l0: target.clone(), p1: pos, l1: look };
  }
  const ISO = new THREE.Vector3(0.62, 0.78, 0.95), TOP = new THREE.Vector3(0, 1, 0.0015);
  function bounds() {
    const b = new THREE.Box3();
    if (state.focus) {
      const r = state.focus, y = levelY[r.level], h = OPEN.has(r.kind) || r.level === 'UR' ? 3 : (levelH[r.level] || 4) - 0.3;
      b.set(new THREE.Vector3(r.x0, y, r.z0), new THREE.Vector3(r.x1, y + h, r.z1));
    } else {
      const shown = M.rooms.filter(r => roomObj.get(r.id).floor.visible);
      for (const r of shown) b.expandByPoint(new THREE.Vector3(r.x0, levelY[r.level], r.z0)).expandByPoint(new THREE.Vector3(r.x1, levelY[r.level] + 2, r.z1));
    }
    return b.translate(root.position);
  }
  // Fit keeps the current compass direction and returns to the standard 38 degree view from above.
  function fitView(now) {
    const o = camera.position.clone().sub(target), h = Math.hypot(o.x, o.z);
    frame(bounds(), h < 0.01 || now ? ISO : new THREE.Vector3(o.x / h * Math.cos(0.66), Math.sin(0.66), o.z / h * Math.cos(0.66)), now);
  }
  function zoom(f) {
    const off = camera.position.clone().sub(target), len = THREE.MathUtils.clamp(off.length() * f, controls.minDistance, controls.maxDistance);
    to(target.clone().add(off.setLength(len)), target.clone());
  }

  /* ----- Picking ----- */
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  function hit(ev) {
    const b = canvas.getBoundingClientRect();
    ptr.set((ev.clientX - b.left) / b.width * 2 - 1, -(ev.clientY - b.top) / b.height * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const h = ray.intersectObjects(pickables, false)[0];
    if (!h) return null;
    const o = h.object;
    if (o.isInstancedMesh) return { rack: o.userData.racks[h.instanceId] };
    return o.userData.eq ? { eq: o.userData.eq } : { room: o.userData.room };
  }
  const label = p => p.eq ? (p.eq.tag || p.eq.type) + (p.eq.tag ? ' · ' + p.eq.type : '') : p.rack ? 'Rack ' + (p.rack[5] || '') + ' · ' + rackKind(p.rack) : p.room.name + ' · ' + levelName(p.room.level);
  const rackKind = r => M.meta.rackKinds[r[4]];
  const levelName = l => M.meta.levels.find(x => x.id === l)?.name || l;
  let down = null, hoverQueued = false, lastMove = null;
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; tip.hidden = true; });
  canvas.addEventListener('pointerup', e => {
    if (!down || e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    down = null;
    const p = hit(e);
    if (!p) return;
    if (p.room && (!state.focus || state.focus.id !== p.room.id)) openRoom(p.room);
    else if (!p.room) select(p);
  });
  canvas.addEventListener('pointermove', e => {
    lastMove = e;
    if (hoverQueued || e.buttons) return;
    hoverQueued = true;
    requestAnimationFrame(() => {
      hoverQueued = false;
      const p = lastMove && hit(lastMove);
      canvas.style.cursor = p ? 'pointer' : '';
      if (!p) { tip.hidden = true; return; }
      const b = box.getBoundingClientRect();
      tip.textContent = label(p);
      tip.style.transform = `translate(${lastMove.clientX - b.left + 14}px, ${lastMove.clientY - b.top + 14}px)`;
      tip.hidden = false;
    });
  });
  canvas.addEventListener('pointerleave', () => { tip.hidden = true; });

  function select(p) {
    state.pick = p;
    pickBox.visible = !!p && !p.room;
    if (p?.eq) pickBox.box.setFromObject(eqMesh.find(m => m.userData.eq === p.eq)).expandByScalar(0.15).translate(root.position.clone().negate());
    if (p?.rack) { const r = p.rack; pickBox.box.set(new THREE.Vector3(r[0], 0.14, r[1]), new THREE.Vector3(r[2], RACK_HEIGHT + 0.14, r[3])).expandByScalar(0.08); }
    details();
    dirty = true;
  }
  function openRoom(r) {
    state.focus = r; state.pick = null; pickBox.visible = false;
    show();
    frame(bounds(), ISO.clone().multiplyScalar(1));
    details();
    history.replaceState(null, '', '#/building?room=' + r.id);
  }
  function closeRoom() {
    const was = state.focus;
    state.focus = null; state.pick = null; pickBox.visible = false;
    show(); details();
    if (was) frame(bounds(), ISO);
    history.replaceState(null, '', '#/building');
  }

  /* ----- Details panel ----- */
  const size = (a, b) => `${(a.x1 - a.x0).toFixed(1)} m × ${(a.z1 - a.z0).toFixed(1)} m`;
  const source = s => s.replace(/\.pdf$/i, '');
  function details() {
    const p = state.pick, r = state.focus;
    if (p?.eq) return panel.innerHTML = eqDetails(p.eq);
    if (p?.rack) return panel.innerHTML = rackDetails(p.rack);
    if (r) return panel.innerHTML = roomDetails(r);
    panel.innerHTML = overview();
  }
  function overview() {
    const byLevel = Object.fromEntries(M.meta.levels.map(l => [l.id, M.rooms.filter(r => r.level === l.id && r.kind !== 'circulation')]));
    return html`<h2>GAIA1 CGK2 building</h2>
      <dl class="rows">${M.meta.levels.map(l => html`<div><dt>${l.name} <small class="soft">FFL ${l.ffl}</small></dt><dd>${plural(byLevel[l.id].length, 'room')}</dd></div>`)}</dl>
      <label class="field">Find a room<input type="search" data-find placeholder="Room name or code" autocomplete="off"></label>
      <div class="b3-list" data-rooms>${roomButtons('')}</div>
      <p class="note">Rooms follow the GA general layout drawings. Equipment comes from the NV5 mechanical and electrical layouts, the cooling tower layout, the fire layouts (PAV, NG and ASD only) and the IR rack layout. Some positions are estimates: the details of each unit say how it was placed.</p>
      <p class="note">Model built ${M.meta.built || '–'}.</p>`;
  }
  function roomButtons(q) {
    q = q.trim().toLowerCase();
    const list = M.rooms.filter(r => r.kind !== 'circulation' && (!q || (r.name + ' ' + r.code).toLowerCase().includes(q)));
    if (!list.length) return html`<p class="soft">No room matches “${q}”.</p>`;
    return html`${list.slice(0, 60).map(r => html`<button data-room="${r.id}"><b>${r.name}</b><small>${levelName(r.level)}${r.code ? ' · ' + r.code : ''}</small></button>`)}${list.length > 60 ? html`<p class="soft">${list.length - 60} more. Type to narrow the list.</p>` : ''}`;
  }
  function roomDetails(r) {
    const inside = M.equipment.filter(e => e.room === r.id);
    const ri = M.meta.rackFields.indexOf('room'), racks = M.racks.filter(x => x[ri] === r.id);
    const kinds = {};
    for (const x of racks) kinds[rackKind(x)] = (kinds[rackKind(x)] || 0) + 1;
    const kw = racks.reduce((s, x) => s + (parseFloat(x[6]) || 0), 0);
    const groups = DISC.slice(0, 3).map(([k, c, t]) => [k, c, t || k, inside.filter(e => e.disc === k)]).filter(g => g[3].length);
    return html`<div class="b3-head"><h2>${r.name}</h2><button class="btn" data-close>${icon('left')}Whole building</button></div>
      <dl class="rows">${[['Room code', r.code], ['Level', levelName(r.level)], ['Phase', M.meta.phases[r.phase]], ['Size', `${size(r)}, ${num(Math.round((r.x1 - r.x0) * (r.z1 - r.z0)))} m²`]].filter(x => x[1]).map(([k, v]) => html`<div><dt>${k}</dt><dd class="can-copy">${v}</dd></div>`)}</dl>
      ${racks.length ? html`<h3>IT racks</h3><dl class="rows"><div><dt>Positions</dt><dd>${num(racks.length)}</dd></div>${Object.entries(kinds).map(([k, n]) => html`<div><dt>${k[0].toUpperCase() + k.slice(1)}</dt><dd>${num(n)}</dd></div>`)}${kw ? html`<div><dt>Design load</dt><dd>${num(Math.round(kw))} kW</dd></div>` : ''}</dl>` : ''}
      ${groups.map(([k, c, t, list]) => html`<h3><i class="sw b3-${c}" aria-hidden="true"></i>${t} <small class="soft">${num(list.length)}</small></h3><div class="b3-list">${list.sort((a, b) => (a.tag || '~').localeCompare(b.tag || '~', 'en', { numeric: true })).map(e => html`<button data-unit="${e.id}"><b>${e.tag || e.type}</b><small>${e.tag ? e.type : 'No tag on the drawing'}</small></button>`)}</div>`)}
      ${!groups.length && !racks.length ? html`<p class="soft">No equipment from the layouts in this room.</p>` : ''}`;
  }
  function eqDetails(e) {
    const r = rooms.get(e.room), cx = e.tag && cxIndex()?.get(tagKey(e.tag));
    const cxPart = !e.tag ? '' : !app.model ? html`<p class="note">Cx status appears here after the Cx data is published.</p>`
      : cx ? html`<h3>Cx status</h3><dl class="rows"><div><dt>Equipment ID</dt><dd><button class="btn link" data-eq="${cx.id}">${cx.id}</button></dd></div>${cx.lv.slice(0, 3).map((c, i) => c ? html`<div><dt>CxL${i + 1}</dt><dd>${badge(c.now)}</dd></div>` : '')}</dl>`
        : html`<p class="note">No Equipment ID in the Cx data matches this tag.</p>`;
    return html`<div class="b3-head"><h2>${e.tag || e.type}</h2><button class="btn" data-back>${icon('left')}${r && state.focus ? 'Room' : 'Back'}</button></div>
      <dl class="rows">${[['Type', e.type], ['Discipline', DISC.find(x => x[0] === e.disc)?.[2] || e.disc], ['Level', levelName(e.level)], ['Size', `${size(e)} × ${e.h.toFixed(1)} m high`]].map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}
        ${r ? html`<div><dt>Room</dt><dd><button class="btn link" data-room="${r.id}">${r.name}</button></dd></div>` : ''}</dl>
      ${cxPart}
      <h3>Placement</h3><p class="note">${HOW[e.how] || e.how}</p><p class="note">Drawing: ${source(e.src)}</p>`;
  }
  function rackDetails(x) {
    const r = rooms.get(x[7]);
    return html`<div class="b3-head"><h2>Rack ${x[5] || ''}</h2><button class="btn" data-back>${icon('left')}Back</button></div>
      <dl class="rows">${[['Use', rackKind(x)[0].toUpperCase() + rackKind(x).slice(1)], ['Design load', x[6] ? x[6].replace(/KW$/i, ' kW') : ''], ['Size', `${(x[2] - x[0]).toFixed(1)} m × ${(x[3] - x[1]).toFixed(1)} m`]].filter(y => y[1]).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}
        ${r ? html`<div><dt>Room</dt><dd><button class="btn link" data-room="${r.id}">${r.name}</button></dd></div>` : ''}</dl>
      <p class="note">Drawing: ${source(M.meta.sources.rack)}</p>`;
  }
  on(panel, 'input', '[data-find]', (e, i) => { $('[data-rooms]', panel).innerHTML = roomButtons(i.value); });
  on(panel, 'click', '[data-room]', (e, b) => openRoom(rooms.get(b.dataset.room)));
  on(panel, 'click', '[data-unit]', (e, b) => select({ eq: eqById.get(b.dataset.unit) }));
  on(panel, 'click', '[data-close]', () => closeRoom());
  on(panel, 'click', '[data-back]', () => select(null));

  /* ----- Toolbar ----- */
  on(el, 'click', '[data-level]', (e, b) => {
    state.level = b.dataset.level;
    $$('[data-level]', el).forEach(x => x.setAttribute('aria-pressed', x === b));
    if (state.focus) { state.focus = null; history.replaceState(null, '', '#/building'); }
    show(); details(); fitView();
  });
  on(el, 'click', '[data-disc]', (e, b) => {
    const k = b.dataset.disc, was = state.on.has(k);
    if (was) state.on.delete(k); else state.on.add(k);
    b.setAttribute('aria-pressed', !was);
    show();
  });
  on(el, 'click', '[data-phase]', (e, b) => { state.phase = !state.phase; b.setAttribute('aria-pressed', state.phase); paint(); show(); });
  on(el, 'click', '[data-do]', (e, b) => ({
    in: () => { moved = true; zoom(0.65); }, out: () => zoom(1.5), fit: () => fitView(),
    top: () => frame(bounds(), TOP)
  })[b.dataset.do]());

  /* ----- Loop, size, theme, clean-up ----- */
  const north = $('.b3-north svg', el), a = new THREE.Vector3(), b2 = new THREE.Vector3();
  function compass() {
    // Plan north points to -X.
    a.copy(target).project(camera); b2.copy(target).add(new THREE.Vector3(-10, 0, 0)).project(camera);
    north.style.transform = `rotate(${Math.atan2(b2.x - a.x, b2.y - a.y)}rad)`;
  }
  function resize() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    if (!moved && !fly) frame(bounds(), ISO, true); // keep the first view framed until the user moves the camera
    dirty = true;
  }
  let moved = false;
  controls.addEventListener('start', () => { moved = true; });
  controls.addEventListener('change', () => { dirty = true; });
  renderer.setAnimationLoop(now => {
    if (fly) {
      const t = Math.min(1, (now - fly.t0) / 650), k = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      camera.position.lerpVectors(fly.p0, fly.p1, k); target.lerpVectors(fly.l0, fly.l1, k);
      if (t === 1) fly = null;
      dirty = true;
    }
    if (controls.update() || dirty) { renderer.render(scene, camera); compass(); dirty = false; }
  });
  const sizer = new ResizeObserver(resize);
  sizer.observe(box);
  const themer = new MutationObserver(() => paint());
  themer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-contrast'] });
  const watch = setInterval(() => {
    if (el.isConnected) return;
    clearInterval(watch); sizer.disconnect(); themer.disconnect();
    renderer.setAnimationLoop(null); controls.dispose();
    scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.dispose()); });
    mat.floor.dispose();
    [unit, cyl, edges, ground.geometry].forEach(g => g.dispose());
    renderer.dispose();
  }, 1000);

  resize(); paint(); show(); details();
  const start = query.get('room') && rooms.get(query.get('room'));
  if (start) { state.focus = start; show(); details(); }
  frame(bounds(), ISO, true);
}
