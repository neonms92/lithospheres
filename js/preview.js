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
  uniform float collarTop, collarBottom;
  uniform vec3 lightColor;
  uniform float lightOn;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewPos;

  void main() {
    vec3 src = texture2D(map, vUv).rgb;
    float lum = dot(src, vec3(0.2126, 0.7152, 0.0722));
    float theta = vUv.y * 3.14159265;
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
      collarTop: { value: -1 }, collarBottom: { value: 10 },
      lightColor: { value: new THREE.Color(1.0, 0.85, 0.65) },
      lightOn: { value: 1 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.scene.add(this.mesh);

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
        uv.push(u, theta / Math.PI);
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
    u.mu.value = p.attenuation;
    u.exposure.value = p.exposure;
    u.lightOn.value = p.lightOn ? 1 : 0;
    u.lightColor.value.set(p.lightColor);
    this.glow.visible = !!p.lightOn;
    this.glow.material.color.set(p.lightColor);
  }

  setAutoRotate(on) { this.controls.autoRotate = on; }

  updateTexture() { this.texture.needsUpdate = true; }

  snapshot() { return this.renderer.domElement.toDataURL('image/png'); }
}
