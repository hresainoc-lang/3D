// 右上角方位方塊：點面、邊、角切換視角
import * as THREE from 'three';

export class ViewCube {
  constructor(vp) {
    this.vp = vp;
    const wrap = document.createElement('div');
    wrap.className = 'viewcube';
    const home = document.createElement('button');
    home.className = 'vc-home'; home.title = '主視圖'; home.textContent = '⌂';
    home.onclick = () => vp.setView('iso');
    wrap.appendChild(home);
    vp.container.appendChild(wrap);
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.r.setSize(110, 110);
    wrap.appendChild(this.r.domElement);
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-0.95, 0.95, 0.95, -0.95, 0.1, 10);
    const labels = ['右', '左', '上', '下', '前', '後'];
    const mats = labels.map((t, i) => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      const grd = g.createLinearGradient(0, 0, 0, 128);
      grd.addColorStop(0, '#fafafa'); grd.addColorStop(1, '#dcdfe3');
      g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
      g.strokeStyle = '#9aa3ad'; g.lineWidth = 4; g.strokeRect(2, 2, 124, 124);
      g.fillStyle = '#4a5560';
      g.font = 'bold 60px "Noto Sans TC","Microsoft JhengHei",sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(t, 64, 68);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshBasicMaterial({ map: tex });
    });
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.rotateX(Math.PI / 2);
    this.cube = new THREE.Mesh(geo, mats);
    this.scene.add(this.cube);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x7d8790 }));
    this.scene.add(edges);
    this.hl = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: 0x1e88e5, transparent: true, opacity: 0.7, depthTest: false }));
    this.hl.visible = false;
    this.scene.add(this.hl);
    this.ray = new THREE.Raycaster();
    const el = this.r.domElement;
    el.addEventListener('pointermove', (e) => { const d = this.dirAt(e); this.hl.visible = !!d; if (d) this.hl.position.copy(d.clone().multiplyScalar(0.5)); });
    el.addEventListener('pointerleave', () => { this.hl.visible = false; });
    el.addEventListener('click', (e) => { const d = this.dirAt(e); if (d) vp.setViewDir(d); });
  }
  dirAt(e) {
    const rect = this.r.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(v, this.cam);
    const h = this.ray.intersectObject(this.cube)[0];
    if (!h) return null;
    const p = h.point;
    const d = new THREE.Vector3(Math.abs(p.x) > 0.3 ? Math.sign(p.x) : 0, Math.abs(p.y) > 0.3 ? Math.sign(p.y) : 0, Math.abs(p.z) > 0.3 ? Math.sign(p.z) : 0);
    return d.lengthSq() ? d : null;
  }
  render() {
    const vp = this.vp;
    const dir = vp.camera.position.clone().sub(vp.controls.target).normalize();
    this.cam.position.copy(dir.multiplyScalar(3));
    this.cam.up.copy(vp.camera.up);
    this.cam.lookAt(0, 0, 0);
    this.r.render(this.scene, this.cam);
  }
}
