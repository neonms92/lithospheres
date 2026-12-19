// Small, fixed cut-away views of the String Light's print-in-place parts, shown in the Export dialog:
// the hook ring captured in the neck, and one hook's hinge. They draw the same draft model as the
// backlit preview's cap, sliced by a plane, and only redraw when the model or their size changes.
import * as THREE from 'three';

const VIEWS = {
  // Through the ring's axis, square to the hinges: the neck's lip and stop flange holding the
  // ring's cone and chamfer, on one side (the other side is its mirror image).
  ring: (n) => {
    const x0 = n.rA - 3, x1 = n.rTop + 3;
    return {
      cut: new THREE.Plane(new THREE.Vector3(0, 0, -1), 0),         // keep z <= 0
      center: new THREE.Vector3((x0 + x1) / 2, (n.yTop + n.yNeckBottom) / 2, 0),
      width: x1 - x0,
      height: n.yTop - n.yNeckBottom + 4,
    };
  },
  // Along hook A's hinge axis (it runs along x at z = -ra, one hinge radius below the ring's top).
  hinge: (n) => {
    const h = n.hooks, z = -h.ra;
    return {
      cut: new THREE.Plane(new THREE.Vector3(0, 0, -1), z),          // keep z <= -ra
      center: new THREE.Vector3(0, n.yTop - h.r, z),
      width: h.Lm + 2 * (h.ct + h.e) + 6,
      height: n.H + 6,
    };
  },
};

export class CutawayView {
  /** which: 'ring' | 'hinge' */
  constructor(container, which) {
    this.container = container;
    this.which = which;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.localClippingEnabled = true;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1d212b);
    this.camera = new THREE.PerspectiveCamera(22, 1, 0.5, 2000);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(80, 140, 160);
    this.scene.add(sun);

    this.plane = new THREE.Plane();
    const planes = [this.plane];
    const mat = (color, side) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, side, clippingPlanes: planes });
    const cut = (color) => new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, clippingPlanes: planes });
    // Geometry groups: shell, hook ring, hooks. Front faces are shaded (off-white, green, pink);
    // back faces fill the cut in a flat colour per part (red, light green, light pink), so each
    // part and the print-in-place gaps between them read clearly.
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), [mat(0xf1ede4, THREE.FrontSide), mat(0x4fb37a, THREE.FrontSide), mat(0xd9808f, THREE.FrontSide)]);
    this.back = new THREE.Mesh(this.mesh.geometry, [cut(0xd9534f), cut(0x93e0b3), cut(0xf6bcc6)]);
    this.scene.add(this.mesh, this.back);

    new ResizeObserver(() => this.render()).observe(container);
  }

  /** geo: the model geometry (groups 0 = shell, 1 = parts); g: deriveGeometry() of a String Light. */
  setModel(geo, g) {
    this.mesh.geometry = geo;
    this.back.geometry = geo;
    this.neck = g.neck;
    this.render();
  }

  render() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h || !this.neck) return;
    this.renderer.setSize(w, h, false);
    const v = VIEWS[this.which](this.neck);
    this.plane.copy(v.cut);
    // Look at the cut face from a little above, framing the part's size.
    const aspect = w / h;
    this.camera.aspect = aspect;
    const tanH = Math.tan((this.camera.fov * Math.PI) / 360);
    const dist = Math.max(v.height / 2 / tanH, v.width / 2 / (tanH * aspect));
    const dir = new THREE.Vector3(0, Math.sin(0.15), Math.cos(0.15));
    this.camera.position.copy(v.center).addScaledVector(dir, dist);
    this.camera.lookAt(v.center);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }
}
