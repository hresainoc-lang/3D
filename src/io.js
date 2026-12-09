// 匯入 / 匯出 STL、OBJ
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, worldManifold, manifoldToSource } from './geom.js';

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept;
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });
}

// 回傳世界座標 Manifold 陣列（排除孔洞與隱藏物件）
function worldSolids(items) {
  return items.filter((i) => i.kind === 'body' && !i.hole && i.visible !== false)
    .map((i) => worldManifold(i.src, new THREE.Matrix4().fromArray(i.matrix)));
}

function meshesOf(items, merge) {
  const ms = worldSolids(items);
  if (!ms.length) throw new Error('沒有可匯出的實體');
  let list = ms;
  if (merge && ms.length > 1) { list = [M.Manifold.union(ms)]; ms.forEach((m) => m.delete()); }
  const out = list.map((m) => { const mesh = m.getMesh(); m.delete(); return mesh; });
  return out;
}

export function exportSTL(items, name, merge = true) {
  const meshes = meshesOf(items, merge);
  let nTri = 0;
  for (const m of meshes) nTri += m.triVerts.length / 3;
  const buf = new ArrayBuffer(84 + nTri * 50);
  const dv = new DataView(buf);
  const header = 'Exported by Edu 3D Modeler (mm)';
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, nTri, true);
  let o = 84;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const m of meshes) {
    const P = m.vertProperties, np = m.numProp, T = m.triVerts;
    for (let t = 0; t < T.length; t += 3) {
      a.fromArray(P, T[t] * np); b.fromArray(P, T[t + 1] * np); c.fromArray(P, T[t + 2] * np);
      n.subVectors(c, b).cross(a.clone().sub(b)).normalize();
      for (const v of [n, a, b, c]) { dv.setFloat32(o, v.x, true); dv.setFloat32(o + 4, v.y, true); dv.setFloat32(o + 8, v.z, true); o += 12; }
      dv.setUint16(o, 0, true); o += 2;
    }
  }
  download(new Blob([buf], { type: 'model/stl' }), name + '.stl');
}

export function exportOBJ(items, name) {
  const solids = items.filter((i) => i.kind === 'body' && !i.hole && i.visible !== false);
  if (!solids.length) throw new Error('沒有可匯出的實體');
  let s = '# Edu 3D Modeler OBJ (mm)\n';
  let base = 1;
  for (const it of solids) {
    const m = worldManifold(it.src, new THREE.Matrix4().fromArray(it.matrix));
    const mesh = m.getMesh(); m.delete();
    s += `o ${it.name.replace(/\s+/g, '_')}\n`;
    const np = mesh.numProp, P = mesh.vertProperties, n = P.length / np;
    for (let i = 0; i < n; i++) s += `v ${P[i * np].toFixed(4)} ${P[i * np + 1].toFixed(4)} ${P[i * np + 2].toFixed(4)}\n`;
    const T = mesh.triVerts;
    for (let t = 0; t < T.length; t += 3) s += `f ${T[t] + base} ${T[t + 1] + base} ${T[t + 2] + base}\n`;
    base += n;
  }
  download(new Blob([s], { type: 'text/plain' }), name + '.obj');
}

export async function importMesh(file) {
  const buf = await file.arrayBuffer();
  const ext = file.name.split('.').pop().toLowerCase();
  let geo;
  if (ext === 'stl') geo = new STLLoader().parse(buf);
  else if (ext === 'obj') {
    const obj = new OBJLoader().parse(new TextDecoder().decode(buf));
    const gs = [];
    obj.updateMatrixWorld(true);
    obj.traverse((o) => { if (o.isMesh) { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k); gs.push(g.index ? g.toNonIndexed() : g); } });
    if (!gs.length) throw new Error('OBJ 中沒有網格');
    geo = mergeGeometries(gs);
  } else throw new Error('只支援 STL 或 OBJ 檔');
  for (const k of Object.keys(geo.attributes)) if (k !== 'position') geo.deleteAttribute(k);
  geo = mergeVertices(geo, 1e-4);
  const verts = new Float32Array(geo.attributes.position.array);
  const tris = new Uint32Array(geo.index.array);
  let m;
  try {
    const mesh = new M.Mesh({ numProp: 3, vertProperties: verts, triVerts: tris });
    mesh.merge();
    m = M.Manifold.ofMesh(mesh);
  } catch (e) {
    throw new Error('此模型不是封閉的實體（有破洞或重疊面），無法用於布林運算。請先用 Meshmixer 或切片軟體修復。');
  }
  if (m.isEmpty()) { m.delete(); throw new Error('模型是空的或無法修復'); }
  const { src, offset } = manifoldToSource(m);
  m.delete();
  return { src, offset, name: file.name.replace(/\.[^.]+$/, '') };
}
