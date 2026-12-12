// Live 3D preview of the sphere, lit from inside.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { deriveGeometry, spherePoint } from './mesh.js';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D map;
  uniform float tMin, tMax, gamma, mu, exposure;
  uniform float collarTop, collarBottom, thetaStart, thetaRange;
  uniform vec3 lightColor;
  uniform float lightOn;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewPos;

  void main() {
    vec3 src = texture2D(map, vUv).rgb;
    float lum = dot(src, vec3(0.2126, 0.7152, 0.0722));
    float theta = thetaStart + vUv.y * thetaRange;
    float t = tMax - pow(clamp(lum, 0.0, 1.0), gamma) * (tMax - tMin);
    if (theta <= collarTop || theta >= collarBottom) t = tMax;

    vec3 n = normalize(vNormalV);
    vec3 v = normalize(-vViewPos);
    float facing = dot(n, v);
    vec3 col;
    if (lightOn > 0.5) {
      // Light from a source near the centre crosses the shell roughly along the normal,
      // but we see it through a slanted path near the silhouette.
      float cosA = max(abs(facing), 0.3);
      float path = t / cosA;
      float trans = exp(-mu * (path - tMin));
      // Inside-facing surfaces (seen through an opening) glow brightly.
      if (!gl_FrontFacing) trans = 1.4;
      col = lightColor * trans * exposure;
      col = vec3(1.0) - exp(-col * 1.6); // soft tone map
    } else {
      vec3 l = normalize(vec3(0.4, 0.8, 0.6));
      float diff = max(dot(gl_FrontFacing ? n : -n, l), 0.0);
      float shade = 0.35 + 0.65 * diff;
      // Unlit lithophanes show only a faint hint of the image.
      float hint = 1.0 - 0.06 * (t - tMin) / max(tMax - tMin, 0.001);
      col = vec3(0.93, 0.92, 0.88) * shade * hint;
    }
    gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
  }
`;

export class SpherePreview {
  constructor(container, sourceCanvas) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0d12);
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    this.camera.position.set(0, 30, 260);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.2;

    this.texture = new THREE.CanvasTexture(sourceCanvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.flipY = false; // v = 0 is the top of the design (north pole)
    this.texture.anisotropy = 8;

    this.uniforms = {
      map: { value: this.texture },
      tMin: { value: 0.8 }, tMax: { value: 3 }, gamma: { value: 1 },
      mu: { value: 1.4 }, exposure: { value: 1.2 },
      collarTop: { value: -1 }, collarBottom: { value: 10 }, thetaStart: { value: 0 }, thetaRange: { value: Math.PI },
      lightColor: { value: new THREE.Color(1.0, 0.85, 0.65) },
      lightOn: { value: 1 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.scene.add(this.mesh);

    // The real printable model (shell + any extra parts), for Model / Cut-away views and the
    // String Light cap in the backlit view.
    this.renderer.localClippingEnabled = true;
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.55, metalness: 0, side: THREE.FrontSide });
    this.partMat = new THREE.MeshStandardMaterial({ color: 0x4fb37a, roughness: 0.5, metalness: 0, side: THREE.FrontSide });
    this.cutMat = new THREE.MeshBasicMaterial({ color: 0xd9534f, side: THREE.BackSide });
    this.modelGeo = new THREE.BufferGeometry();
    this.modelMesh = new THREE.Mesh(this.modelGeo, [this.shellMat, this.partMat]);
    this.modelBack = new THREE.Mesh(this.modelGeo, this.cutMat); // back faces fill the cut in section view
    this.scene.add(this.modelMesh, this.modelBack);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(80, 140, 160);
    this.scene.add(sun);
    this.viewMode = 'backlit';
    this.model = 'tealight';

    // Soft glow behind the sphere to sell the "lamp" look.
    const glowTex = this._makeGlowTexture();
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0.35 }));
    this.glow.renderOrder = -1;
    this.scene.add(this.glow);

    this._geomKey = '';
    new ResizeObserver(() => this._resize()).observe(container);
    this._resize();
    const loop = () => {
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this._frame = requestAnimationFrame(loop);
    };
    loop();
  }

  _makeGlowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,200,140,1)');
    g.addColorStop(1, 'rgba(255,200,140,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  _resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Build the preview shell surface (outer skin only, open at the openings). */
  _buildGeometry(g) {
    const N = 192, M = 96;
    const pos = [], nor = [], uv = [], idx = [];
    for (let i = 0; i <= M; i++) {
      const theta = g.theta0 + ((g.theta1 - g.theta0) * i) / M;
      for (let j = 0; j <= N; j++) {
        const u = j / N;
        const p = spherePoint(u, theta, g.R);
        pos.push(...p);
        nor.push(p[0] / g.R, p[1] / g.R, p[2] / g.R);
        uv.push(u, i / M);
      }
    }
    const row = N + 1;
    for (let i = 0; i < M; i++) {
      for (let j = 0; j < N; j++) {
        const a = i * row + j, b = a + row;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    return geo;
  }

  setParams(p) {
    const g = deriveGeometry(p);
    const key = [g.R, g.theta0, g.theta1].join(',');
    if (key !== this._geomKey) {
      this._geomKey = key;
      this.mesh.geometry.dispose();
      this.mesh.geometry = this._buildGeometry(g);
      this.glow.scale.setScalar(g.R * 4.5);
      // Keep the sphere framed when the diameter changes a lot.
      const want = g.R * 5.2;
      const cur = this.camera.position.length();
      if (!this._framedR || Math.abs(this._framedR - g.R) / g.R > 0.25) {
        this.camera.position.multiplyScalar(want / cur);
        this._framedR = g.R;
      }
    }
    const u = this.uniforms;
    u.tMin.value = g.tMin; u.tMax.value = g.tMax; u.gamma.value = g.gamma;
    u.collarTop.value = g.collarTop; u.collarBottom.value = g.collarBottom;
    u.thetaStart.value = g.theta0; u.thetaRange.value = g.theta1 - g.theta0;
    u.mu.value = p.attenuation;
    u.exposure.value = p.exposure;
    u.lightOn.value = p.lightOn ? 1 : 0;
    u.lightColor.value.set(p.lightColor);
    this._lightOn = !!p.lightOn;
    this.glow.material.color.set(p.lightColor);
    this.model = g.model;
    this._capY = g.model === 'stringlight' ? g.R * Math.cos(g.theta0) - 0.05 : undefined;
    this._applyView();
  }

  setAutoRotate(on) { this.controls.autoRotate = on; }

  /** Replace the printable-model geometry. `partStart` = first index of the extra parts (hook ring). */
  setModelMesh(mesh, partStart) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    geo.computeVertexNormals();
    geo.addGroup(0, partStart, 0);
    geo.addGroup(partStart, mesh.indices.length - partStart, 1);
    this.modelGeo.dispose();
    this.modelGeo = geo;
    this.modelMesh.geometry = geo;
    this.modelBack.geometry = geo;
    this._applyView();
  }

  /** 'backlit' | 'model' | 'section' */
  setViewMode(mode) { this.viewMode = mode; this._applyView(); }

  _applyView() {
    const mode = this.viewMode;
    const backlit = mode === 'backlit';
    this.mesh.visible = backlit;
    this.glow.visible = backlit && this._lightOn;
    this.scene.background.set(backlit ? 0x0b0d12 : 0x1d212b);
    let planes = [];
    if (mode === 'section') {
      planes = [this.clipPlane];
    } else if (backlit && this._capY !== undefined) {
      // Only the solid cap/neck/hook ring above the lithophane: everything below is drawn by the shader.
      planes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -this._capY)];
    }
    const showModel = !backlit || this.model === 'stringlight';
    this.modelMesh.visible = showModel;
    this.modelBack.visible = mode === 'section';
    for (const m of [this.shellMat, this.partMat, this.cutMat]) { m.clippingPlanes = planes; m.needsUpdate = true; }
    if (backlit) {
      // Thick, opaque plastic lit from inside: mostly dark with a warm edge.
      this.shellMat.color.set(this._lightOn ? 0x2a2620 : 0xe8e4da);
      this.shellMat.emissive.set(this._lightOn ? 0x3a2a18 : 0x000000);
    } else {
      this.shellMat.color.set(0xf1ede4);
      this.shellMat.emissive.set(0x000000);
    }
  }

  updateTexture() { this.texture.needsUpdate = true; }

  snapshot() { return this.renderer.domElement.toDataURL('image/png'); }
}
