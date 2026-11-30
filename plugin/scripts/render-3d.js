#!/usr/bin/env node
'use strict';

/**
 * render-3d.js - photographier un modèle 3D sous plusieurs angles.
 *
 * Une IA ne « voit » pas un modèle 3D en lisant son code ou son fichier. Ce
 * script en fait des images (face, dos, côtés, dessus, 3/4, et une vue filaire
 * en option) pour que Claude ET Gemini puissent juger ce qu'ils voient, puis
 * corriger, puis re-rendre : c'est la boucle de /critique-3d.
 *
 * Deux moteurs :
 *   navigateur (défaut) : Chrome sans fenêtre + three.js. Formats : .glb .gltf
 *                         .obj .stl .ply .fbx, ou une page .html qui affiche
 *                         déjà la scène (capture d'écran simple).
 *   blender             : Blender en ligne de commande. Formats : .blend, un
 *                         script .py qui construit la scène, et tout ce que
 *                         Blender importe (.glb .gltf .obj .stl .ply .fbx).
 *
 * Usage :
 *   node .claude/scripts/render-3d.js <modele> [--out <dossier>] [--taille 1024]
 *        [--vues face,dos,gauche,droite,dessus,trois-quarts] [--filaire]
 *        [--moteur navigateur|blender] [--fond #f2f2f2]
 *
 * Sortie : les PNG dans --out (défaut : ./rendus-3d/<nom>-<horodatage>), puis
 * une dernière ligne « IMAGES: a.png,b.png,... » à passer à ask-gemini.js --images.
 *
 * Variables : THREE_DIR (dossier du paquet three si pas dans node_modules),
 * CHROME_PATH (navigateur à utiliser), BLENDER_PATH (défaut : blender).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ALL_VIEWS = ['face', 'dos', 'gauche', 'droite', 'dessus', 'trois-quarts'];
// Direction de la caméra (depuis le centre de l'objet), Y vers le haut.
const VIEW_DIRS = {
  face: [0, 0.15, 1],
  dos: [0, 0.15, -1],
  gauche: [-1, 0.15, 0],
  droite: [1, 0.15, 0],
  dessus: [0, 1, 0.0001],
  'trois-quarts': [1, 0.7, 1],
};
const BROWSER_FORMATS = ['.glb', '.gltf', '.obj', '.stl', '.ply', '.fbx'];
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0';

function usage(code) {
  console.log('Usage : node render-3d.js <modele> [--out <dossier>] [--taille 1024] [--vues face,dos,...] [--filaire] [--moteur navigateur|blender] [--fond #f2f2f2]');
  console.log(`Vues possibles : ${ALL_VIEWS.join(', ')}`);
  process.exit(code);
}

function parseArgs(argv) {
  const o = { model: null, out: null, size: 1024, views: ALL_VIEWS.slice(), wireframe: false, engine: null, background: '#f2f2f2' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (!v || v.startsWith('--')) { console.error(`❌ ${a} attend une valeur`); process.exit(1); }
      return v;
    };
    if (a === '--help' || a === '-h') usage(0);
    else if (a === '--out') o.out = val();
    else if (a === '--taille') o.size = Math.max(256, Math.min(2048, parseInt(val(), 10) || 1024));
    else if (a === '--vues') o.views = val().split(',').map(s => s.trim()).filter(Boolean);
    else if (a === '--filaire') o.wireframe = true;
    else if (a === '--moteur') o.engine = val();
    else if (a === '--fond') o.background = val();
    else if (a.startsWith('--')) { console.error(`❌ Option inconnue : ${a}`); usage(1); }
    else if (!o.model) o.model = a;
    else { console.error(`❌ Argument en trop : ${a}`); usage(1); }
  }
  if (!o.model) usage(1);
  const bad = o.views.filter(v => !VIEW_DIRS[v]);
  if (bad.length) { console.error(`❌ Vue inconnue : ${bad.join(', ')}. Possibles : ${ALL_VIEWS.join(', ')}`); process.exit(1); }
  if (!/^#[0-9a-fA-F]{6}$/.test(o.background)) { console.error('❌ --fond attend une couleur #rrggbb'); process.exit(1); }
  return o;
}

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Dossier du paquet three : THREE_DIR, puis node_modules à côté des scripts ou du projet. */
function findThree() {
  if (process.env.THREE_DIR && fs.existsSync(path.join(process.env.THREE_DIR, 'build', 'three.module.js'))) {
    return path.resolve(process.env.THREE_DIR);
  }
  for (const base of [__dirname, path.join(__dirname, '..'), process.cwd()]) {
    try { return path.dirname(require.resolve('three/package.json', { paths: [base] })); } catch { /* suivant */ }
  }
  return null;
}

// ─── Moteur navigateur ──────────────────────────────────────────────────────

function viewerHtml({ threeBase, modelUrl, ext, views, size, wireframe, background, dirs }) {
  return `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;background:${background}}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"${threeBase}/build/three.module.js","three/addons/":"${threeBase}/examples/jsm/"}}</script>
</head><body><script type="module">
import * as THREE from 'three';
const ext = ${JSON.stringify(ext)};
const loaders = {
  '.glb': () => import('three/addons/loaders/GLTFLoader.js').then(m => new m.GLTFLoader()),
  '.gltf': () => import('three/addons/loaders/GLTFLoader.js').then(m => new m.GLTFLoader()),
  '.obj': () => import('three/addons/loaders/OBJLoader.js').then(m => new m.OBJLoader()),
  '.stl': () => import('three/addons/loaders/STLLoader.js').then(m => new m.STLLoader()),
  '.ply': () => import('three/addons/loaders/PLYLoader.js').then(m => new m.PLYLoader()),
  '.fbx': () => import('three/addons/loaders/FBXLoader.js').then(m => new m.FBXLoader()),
};
window.__shots = {};
try {
  const loader = await loaders[ext]();
  const res = await loader.loadAsync(${JSON.stringify(modelUrl)});
  let obj = res.scene || res;
  if (obj.isBufferGeometry) {
    if (!obj.attributes.normal) obj.computeVertexNormals();
    obj = new THREE.Mesh(obj, new THREE.MeshStandardMaterial({ color: 0x9aa4b1, roughness: 0.6, metalness: 0.05, vertexColors: !!obj.attributes.color }));
  }
  obj.traverse(o => { if (o.isMesh && (!o.material || o.material.type === 'MeshPhongMaterial') && ext === '.obj') o.material = new THREE.MeshStandardMaterial({ color: 0x9aa4b1, roughness: 0.6 }); });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(${JSON.stringify(background)});
  scene.add(obj);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(3, 5, 4); scene.add(sun);
  const back = new THREE.DirectionalLight(0xffffff, 0.8); back.position.set(-4, 2, -3); scene.add(back);

  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) throw new Error('Le modèle est vide (aucune géométrie visible).');
  const center = box.getCenter(new THREE.Vector3());
  const sizeV = box.getSize(new THREE.Vector3());
  const radius = Math.max(sizeV.length() / 2, 1e-6);
  const grid = new THREE.GridHelper(radius * 4, 20, 0x999999, 0xcccccc);
  grid.position.set(center.x, box.min.y, center.z); scene.add(grid);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(${size}, ${size});
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(35, 1, radius / 100, radius * 100);
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(35 / 2)) * 1.1;
  const dirs = ${JSON.stringify(dirs)};
  const shoot = (name, label = name) => {
    const d = new THREE.Vector3(...dirs[name]).normalize();
    camera.position.copy(center).addScaledVector(d, dist);
    camera.up.set(0, name === 'dessus' ? 0 : 1, name === 'dessus' ? -1 : 0);
    camera.lookAt(center);
    renderer.render(scene, camera);
    window.__shots[label] = renderer.domElement.toDataURL('image/png');
  };
  for (const v of ${JSON.stringify(views)}) shoot(v);
  if (${wireframe}) {
    obj.traverse(o => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { m.wireframe = true; }); } });
    const name = ${JSON.stringify(views)}.includes('trois-quarts') ? 'trois-quarts' : ${JSON.stringify(views[0])};
    shoot(name, 'filaire-' + name);
  }
  window.__info = { taille: [sizeV.x, sizeV.y, sizeV.z].map(n => +n.toFixed(4)), centre: [center.x, center.y, center.z].map(n => +n.toFixed(4)),
    maillages: (() => { let n = 0, t = 0; obj.traverse(o => { if (o.isMesh) { n++; const g = o.geometry; t += g.index ? g.index.count / 3 : g.attributes.position.count / 3; } }); return { objets: n, triangles: Math.round(t) }; })() };
  window.__done = true;
} catch (e) {
  window.__error = String(e && e.message || e);
}
</script></body></html>`;
}

async function renderBrowser(o, modelPath, outDir) {
  let chromium;
  try { ({ chromium } = require('playwright-core')); } catch {
    throw new Error('playwright-core manque. Lance : npm install (dans le dossier des scripts de la boîte à outils).');
  }
  const ext = path.extname(modelPath).toLowerCase();
  const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  const candidates = [process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean);
  let browser; let lastErr;
  for (const c of candidates) {
    try { browser = await chromium.launch({ headless: true, args, ...c }); break; } catch (e) { lastErr = e; }
  }
  if (!browser) throw new Error(`Aucun navigateur Chrome/Edge trouvé. Installe Chrome ou règle CHROME_PATH.\n${lastErr && lastErr.message}`);

  const files = [];
  try {
    const page = await browser.newPage({ viewport: { width: o.size, height: o.size } });
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));

    if (ext === '.html' || ext === '.htm') {
      // Une scène déjà montée dans une page : une capture simple.
      await page.goto('file://' + path.resolve(modelPath).replace(/\\/g, '/'));
      await page.waitForTimeout(2500);
      const file = path.join(outDir, 'page.png');
      await page.screenshot({ path: file });
      files.push(file);
      if (pageErrors.length) console.error(`⚠️  Erreurs dans la page : ${pageErrors.join(' | ')}`);
      return { files, info: null };
    }

    const threeDir = findThree();
    const ORIGIN = 'http://llm-council.local';
    const modelDir = path.dirname(path.resolve(modelPath));
    await page.route(`${ORIGIN}/**`, route => {
      const u = new URL(route.request().url());
      const rel = decodeURIComponent(u.pathname);
      let file = null;
      if (rel === '/') return route.fulfill({ contentType: 'text/html', body: html });
      if (rel.startsWith('/three/') && threeDir) file = path.join(threeDir, rel.slice('/three/'.length));
      if (rel.startsWith('/modele/')) file = path.join(modelDir, rel.slice('/modele/'.length));
      if (!file || !path.resolve(file).startsWith(path.resolve(rel.startsWith('/three/') ? threeDir : modelDir))) return route.fulfill({ status: 403, body: '' });
      if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
      const type = file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
      return route.fulfill({ contentType: type, body: fs.readFileSync(file) });
    });
    if (!threeDir) console.error(`ℹ️  three.js non trouvé en local (npm install), chargement depuis ${THREE_CDN}`);
    const html = viewerHtml({
      threeBase: threeDir ? `${ORIGIN}/three` : THREE_CDN,
      modelUrl: `${ORIGIN}/modele/${encodeURIComponent(path.basename(modelPath))}`,
      ext, views: o.views, size: o.size, wireframe: o.wireframe, background: o.background, dirs: VIEW_DIRS,
    });
    await page.goto(`${ORIGIN}/`);
    await page.waitForFunction(() => window.__done || window.__error, null, { timeout: 120000 });
    const err = await page.evaluate(() => window.__error);
    if (err) throw new Error(`Rendu impossible : ${err}${pageErrors.length ? ' | ' + pageErrors.join(' | ') : ''}`);
    const shots = await page.evaluate(() => window.__shots);
    const info = await page.evaluate(() => window.__info);
    for (const [name, url] of Object.entries(shots)) {
      const file = path.join(outDir, `${name}.png`);
      fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
      files.push(file);
    }
    return { files, info };
  } finally {
    await browser.close();
  }
}

// ─── Moteur Blender ─────────────────────────────────────────────────────────

const BLENDER_PY = `
import bpy, sys, os, json, math
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
cfg = json.loads(argv[0])
src, ext = cfg['model'], os.path.splitext(cfg['model'])[1].lower()
if ext == '.py':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    exec(compile(open(src, encoding='utf-8').read(), src, 'exec'), {'__name__': '__main__'})
elif ext != '.blend':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    imp = {'.glb': lambda: bpy.ops.import_scene.gltf(filepath=src), '.gltf': lambda: bpy.ops.import_scene.gltf(filepath=src),
           '.fbx': lambda: bpy.ops.import_scene.fbx(filepath=src),
           '.obj': lambda: bpy.ops.wm.obj_import(filepath=src), '.stl': lambda: bpy.ops.wm.stl_import(filepath=src),
           '.ply': lambda: bpy.ops.wm.ply_import(filepath=src)}
    if ext not in imp: raise SystemExit('Format non pris en charge par Blender : ' + ext)
    imp[ext]()
scene = bpy.context.scene
meshes = [o for o in scene.objects if o.type == 'MESH' and not o.hide_render]
if not meshes: raise SystemExit('Aucun maillage visible dans la scène.')
pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
center, radius = (mn + mx) / 2, max((mx - mn).length / 2, 1e-6)
for o in [o for o in scene.objects if o.type in ('CAMERA', 'LIGHT')]: bpy.data.objects.remove(o, do_unlink=True)
cam_data = bpy.data.cameras.new('cam'); cam_data.lens_unit = 'FOV'; cam_data.angle = math.radians(35)
cam = bpy.data.objects.new('cam', cam_data); scene.collection.objects.link(cam); scene.camera = cam
cam_data.clip_start, cam_data.clip_end = radius / 100, radius * 100
for name, rot, power in [('soleil', (math.radians(50), 0, math.radians(30)), 3.0), ('contre', (math.radians(60), 0, math.radians(210)), 1.2)]:
    ld = bpy.data.lights.new(name, 'SUN'); ld.energy = power
    lo = bpy.data.objects.new(name, ld); lo.rotation_euler = rot; scene.collection.objects.link(lo)
if scene.world is None: scene.world = bpy.data.worlds.new('monde')
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get('Background')
h = cfg['background'].lstrip('#'); rgb = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
if bg: bg.inputs[0].default_value = (*rgb, 1); bg.inputs[1].default_value = 1.0
scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
scene.render.resolution_x = scene.render.resolution_y = cfg['size']
scene.render.image_settings.file_format = 'PNG'
dist = radius / math.sin(math.radians(35 / 2)) * 1.1
out = []
# Blender : Z vers le haut, face = -Y.
dirs = {k: Vector((v[0], -v[2], v[1])).normalized() for k, v in cfg['dirs'].items()}
def shoot(name, label):
    cam.location = center + dirs[name] * dist
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    path = os.path.join(cfg['out'], label + '.png'); scene.render.filepath = path
    bpy.ops.render.render(write_still=True); out.append(path)
for v in cfg['views']: shoot(v, v)
if cfg['wireframe']:
    for o in meshes: o.modifiers.new('filaire', 'WIREFRAME').thickness = radius / 400
    v = 'trois-quarts' if 'trois-quarts' in cfg['views'] else cfg['views'][0]
    shoot(v, 'filaire-' + v)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
print('LLMC_JSON ' + json.dumps({'files': out, 'info': {'taille': [round(x, 4) for x in (mx - mn)], 'maillages': {'objets': len(meshes), 'triangles': tris}}}))
`;

function renderBlender(o, modelPath, outDir) {
  const blender = (process.env.BLENDER_PATH || 'blender').trim();
  const pyFile = path.join(os.tmpdir(), `llm-council-render-${process.pid}.py`);
  fs.writeFileSync(pyFile, BLENDER_PY);
  const cfg = JSON.stringify({ model: path.resolve(modelPath), out: path.resolve(outDir), size: o.size, views: o.views, wireframe: o.wireframe, background: o.background, dirs: VIEW_DIRS });
  const ext = path.extname(modelPath).toLowerCase();
  const args = ['-b', ...(ext === '.blend' ? [path.resolve(modelPath)] : []), '--python', pyFile, '--', cfg];
  const r = spawnSync(blender, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
  try { fs.unlinkSync(pyFile); } catch { /* sans gravité */ }
  if (r.error && r.error.code === 'ENOENT') throw new Error(`Blender introuvable ("${blender}"). Installe-le ou règle BLENDER_PATH, ou utilise --moteur navigateur.`);
  const line = (r.stdout || '').split(/\r?\n/).find(l => l.startsWith('LLMC_JSON '));
  if (!line) throw new Error(`Rendu Blender échoué :\n${((r.stderr || '') + (r.stdout || '')).split(/\r?\n/).slice(-15).join('\n')}`);
  return JSON.parse(line.slice('LLMC_JSON '.length));
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const modelPath = path.resolve(o.model);
  if (!fs.existsSync(modelPath)) { console.error(`❌ Fichier introuvable : ${o.model}`); process.exit(1); }
  const ext = path.extname(modelPath).toLowerCase();
  const engine = o.engine || (['.blend', '.py'].includes(ext) ? 'blender' : 'navigateur');
  if (!['navigateur', 'blender'].includes(engine)) { console.error('❌ --moteur : navigateur ou blender'); process.exit(1); }
  if (engine === 'navigateur' && ![...BROWSER_FORMATS, '.html', '.htm'].includes(ext)) {
    console.error(`❌ Le moteur navigateur lit ${BROWSER_FORMATS.join(' ')} et .html. Pour ${ext}, utilise --moteur blender (ou exporte en .glb).`);
    process.exit(1);
  }
  const outDir = path.resolve(o.out || path.join('rendus-3d', `${path.basename(modelPath, ext)}-${stamp()}`));
  fs.mkdirSync(outDir, { recursive: true });
  console.error(`🎥 Rendu de ${path.basename(modelPath)} (moteur : ${engine}, vues : ${o.views.join(', ')}${o.wireframe ? ' + filaire' : ''})`);
  const { files, info } = engine === 'blender' ? renderBlender(o, modelPath, outDir) : await renderBrowser(o, modelPath, outDir);
  if (info) {
    fs.writeFileSync(path.join(outDir, 'infos.json'), JSON.stringify(info, null, 2));
    console.log(`Dimensions (unités du modèle) : ${info.taille.join(' x ')} | objets : ${info.maillages.objets} | triangles : ${info.maillages.triangles}`);
  }
  files.forEach(f => console.log(`  ${f}`));
  console.log(`IMAGES: ${files.join(',')}`);
}

main().catch(e => { console.error(`❌ ${e.message}`); process.exit(1); });
