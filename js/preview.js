// Live 3D preview of the sphere, lit from inside.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { deriveGeometry, spherePoint, vOfTheta } from './mesh.js';

const RELIEF_SHARE = { inside: 0, outside: 1, shared: 0.5, dynamic: -1, internal: -1 };

const roomLight = /* glsl */ `
  // Roomlight on the plastic, so the relief shows where little light comes through.
  vec3 roomLight(vec3 n, vec3 v) {
    vec3 l = normalize(vec3(-0.75, 0.6, 0.45));
    float spec = pow(max(dot(n, normalize(l + v)), 0.0), 24.0);
    return vec3(0.80, 0.90, 1.0) * (0.008 + 0.07 * max(dot(n, l), 0.0) + 0.02 * spec);
  }
`;

// The lithophane's real relief, worked out on the GPU from the design texture so it follows every edit
// live. This mirrors thicknessAt, rangeAt, outerShare and buildShell in mesh.js: keep them in step.
const reliefCommon = /* glsl */ `
  uniform sampler2D map;
  uniform float tMin, tMax, gamma, lumLo, lumHi;
  uniform float collarTop, collarBottom, thetaStart, thetaRange;
  uniform float radius, topBright, bottomDark, reliefShare, neckDown; // reliefShare < 0: dynamic
  uniform float tLight, internalRelief; // tLight: thickness of white (both walls with internal relief)

  bool isCollar(float theta) { return theta <= collarTop + 1e-5 || theta >= collarBottom - 1e-5; }
  // 0 (max thickness) .. 1 (min thickness), after auto contrast and gamma.
  float openness(vec2 at) {
    float lum = (dot(textureLod(map, at, 0.0).rgb, vec3(0.2126, 0.7152, 0.0722)) - lumLo) / (lumHi - lumLo);
    return pow(clamp(lum, 0.0, 1.0), gamma);
  }
  // Radius of the outer (x) and inner (y) skin.
  vec2 skinRadii(vec2 at) {
    float theta = thetaStart + at.y * thetaRange;
    if (isCollar(theta)) return vec2(radius, radius - tMax);
    float h = 0.5 + 0.5 * (neckDown > 0.5 ? -cos(theta) : cos(theta)); // print height
    float hi = min(tMax * (1.0 + (bottomDark - 1.0) * (1.0 - h)), radius * 0.5);
    float lo = min(tLight * (1.0 + (topBright - 1.0) * h), hi);
    if (internalRelief > 0.5) return vec2(radius, radius - hi); // smooth both sides
    float t = hi - openness(at) * (hi - lo);
    float outer = radius - (reliefShare < 0.0 ? h : reliefShare) * (hi - t);
    return vec2(outer, outer - t);
  }
`;

// position is a unit direction; aSkin: 0 = outer skin, 1 = inner; aRim: the flat edge of an opening.
const vertexShader = /* glsl */ `
  attribute float aSkin, aRim;
  varying vec2 vUv;
  varying vec3 vDir, vPos, vViewPos;
  varying float vSkin, vRim;
  ${reliefCommon}
  void main() {
    vUv = uv; vDir = position; vSkin = aSkin; vRim = aRim;
    vec2 r = skinRadii(uv);
    vPos = position * (aSkin > 0.5 ? r.y : r.x);
    vec4 mv = modelViewMatrix * vec4(vPos, 1.0);
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float mu, exposure;
  uniform vec3 lightColor;
  uniform mat3 normalMatrix;
  varying vec2 vUv;
  varying vec3 vDir, vPos, vViewPos;
  varying float vSkin, vRim;
  ${reliefCommon}
  ${roomLight}

  // Surface normal from the slope of the skin around this point (pointing away from the centre).
  vec3 reliefNormal(vec3 dir, float theta) {
    const vec2 e = vec2(1.0 / 1024.0, 1.0 / 512.0);
    float s = max(sin(theta), 0.02);
    vec2 a = skinRadii(vUv - vec2(e.x, 0.0)), b = skinRadii(vUv + vec2(e.x, 0.0));
    vec2 c = skinRadii(vUv - vec2(0.0, e.y)), d = skinRadii(vUv + vec2(0.0, e.y));
    bool inner = vSkin > 0.5;
    float du = (inner ? b.y - a.y : b.x - a.x) / (2.0 * e.x * 6.2831853);
    float dt = (inner ? d.y - c.y : d.x - c.x) / (2.0 * e.y * thetaRange);
    vec3 east = normalize(vec3(dir.z, 0.0, -dir.x) + vec3(1e-6, 0.0, 0.0));
    vec3 south = cross(east, dir);
    return normalize(dir - (east * du / s + south * dt) / length(vPos));
  }

  void main() {
    vec3 dir = normalize(vDir);
    vec3 v = normalize(-vViewPos);
    float theta = thetaStart + vUv.y * thetaRange;
    vec3 col;
    if (vRim > 0.5) {
      vec3 n = normalize(normalMatrix * vec3(0.0, sign(dir.y), 0.0));
      col = lightColor * exp(-mu * (tMax - tMin)) * exposure + roomLight(n, v);
    } else if (vSkin > 0.5) {
      // The inside, seen through an opening, faces the light and glows brightly.
      col = lightColor * 1.4 * (0.5 + 0.5 * dot(reliefNormal(dir, theta), dir)) * exposure;
    } else {
      // The glow uses the thickness without height compensation: that only evens out how the top and
      // bottom of a print look, so this is what the print should look like lit. Light from near the
      // centre crosses the shell along the radius, but is seen through a slanted path near the edge.
      float t = isCollar(theta) ? tMax : tMax - openness(vUv) * (tMax - tLight);
      float cosA = max(abs(dot(normalize(normalMatrix * dir), v)), 0.3);
      col = lightColor * exp(-mu * (t / cosA - tMin)) * exposure
        + roomLight(normalize(normalMatrix * reliefNormal(dir, theta)), v);
    }
    col = vec3(1.0) - exp(-col * 1.6); // soft tone map
    gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
  }
`;

// Backlit look for the solid parts (String Light cap, neck and hook ring): light through a wall of
// fixed thickness, using the same transmission model as the lithophane.
const solidVertex = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mvPosition.xyz;
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;
const solidFragment = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  uniform float thickness, tMin, mu, exposure, lightOn;
  uniform vec3 lightColor, tint;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  ${roomLight}
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormalV);
    vec3 v = normalize(-vViewPos);
    vec3 col;
    if (lightOn > 0.5) {
      float cosA = max(abs(dot(n, v)), 0.3);
      float trans = exp(-mu * (thickness / cosA - tMin));
      col = lightColor * tint * trans * exposure + roomLight(gl_FrontFacing ? n : -n, v);
      col = vec3(1.0) - exp(-col * 1.6);
    } else {
      vec3 l = normalize(vec3(0.4, 0.8, 0.6));
      float diff = max(dot(gl_FrontFacing ? n : -n, l), 0.0);
      col = vec3(0.93, 0.92, 0.88) * tint * (0.35 + 0.65 * diff);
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
      tMin: { value: 0.5 }, tMax: { value: 4 }, gamma: { value: 1 }, lumLo: { value: 0 }, lumHi: { value: 1 },
      mu: { value: 1 }, exposure: { value: 1 }, // fixed preview material opacity and brightness
      collarTop: { value: -1 }, collarBottom: { value: 10 }, thetaStart: { value: 0 }, thetaRange: { value: Math.PI },
      lightColor: { value: new THREE.Color(1.0, 0.85, 0.65) },
      lightOn: { value: 1 },
      radius: { value: 40 }, topBright: { value: 1 }, bottomDark: { value: 1 },
      tLight: { value: 0.5 }, internalRelief: { value: 0 },
      reliefShare: { value: -1 }, neckDown: { value: 1 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false; // the shader places the vertices
    this.scene.add(this.mesh);

    // The String Light's cap, neck and hook ring above the lithophane, from the real printable model.
    this.renderer.localClippingEnabled = true;
    this.capPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.modelGeo = new THREE.BufferGeometry();
    this.model = 'tealight';
    const solid = (tint) => new THREE.ShaderMaterial({
      vertexShader: solidVertex, fragmentShader: solidFragment, clipping: true,
      uniforms: {
        thickness: { value: 3 }, tint: { value: new THREE.Color(tint) },
        tMin: this.uniforms.tMin, mu: this.uniforms.mu, exposure: this.uniforms.exposure,
        lightOn: this.uniforms.lightOn, lightColor: this.uniforms.lightColor,
      },
    });
    this.shellGlowMat = solid(0xffffff);
    this.partGlowMat = solid(0xc9f0d6);
    for (const m of [this.shellGlowMat, this.partGlowMat]) m.clippingPlanes = [this.capPlane];
    this.modelMesh = new THREE.Mesh(this.modelGeo, [this.shellGlowMat, this.partGlowMat, this.partGlowMat]);
    this.scene.add(this.modelMesh);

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
      this._placeGlow();
      this.renderer.render(this.scene, this.camera);
      this._frame = requestAnimationFrame(loop);
    };
    loop();
  }

  /** Keep the halo well behind the sphere (as seen from the camera), so it never shows inside it. */
  _placeGlow() {
    const R = this._R || 40;
    const target = this.controls.target;
    const toCam = this.camera.position.clone().sub(target);
    const dist = toCam.length() || 1;
    const back = R * 2.5;
    this.glow.position.copy(target).addScaledVector(toCam, -back / dist);
    this.glow.scale.setScalar(R * 4.5 * ((dist + back) / dist));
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

  /** Grid for both skins of the shell and the flat rims of its openings; the shader adds the relief. */
  _buildGeometry(g) {
    const pos = [], uv = [], skin = [], rim = [], idx = [];
    const vert = (u, theta, s, r) => {
      pos.push(...spherePoint(u, theta, 1));
      uv.push(u, vOfTheta(g, theta)); skin.push(s); rim.push(r);
    };
    const strip = (base, N, rows) => {
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < N; j++) {
          const a = base + i * (N + 1) + j, b = a + N + 1;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    };
    const grid = (N, M, t0, t1, s) => {
      const base = skin.length;
      for (let i = 0; i <= M; i++) for (let j = 0; j <= N; j++) vert(j / N, t0 + ((t1 - t0) * i) / M, s, 0);
      strip(base, N, M);
    };
    grid(768, 384, g.theta0, g.theta1, 0); // about 0.33 mm on an 80 mm sphere
    grid(256, 128, g.theta0Inner, g.theta1Inner, 1); // only glimpsed through an opening
    const edge = (outer, inner) => {
      const base = skin.length, N = 256;
      for (let j = 0; j <= N; j++) vert(j / N, outer, 0, 1);
      for (let j = 0; j <= N; j++) vert(j / N, inner, 1, 1);
      strip(base, N, 1);
    };
    if (g.theta0 > 0 && !g.topProfile) edge(g.theta0, g.theta0Inner); // the String Light's cap closes its own
    if (g.theta1 < Math.PI) edge(g.theta1, g.theta1Inner);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aSkin', new THREE.Float32BufferAttribute(skin, 1));
    geo.setAttribute('aRim', new THREE.Float32BufferAttribute(rim, 1));
    geo.setIndex(idx);
    return geo;
  }

  setParams(p) {
    const g = deriveGeometry(p);
    this._R = g.R;
    const key = [g.R, g.theta0, g.theta1, g.theta0Inner, g.theta1Inner, !!g.topProfile].join(',');
    if (key !== this._geomKey) {
      this._geomKey = key;
      this.mesh.geometry.dispose();
      this.mesh.geometry = this._buildGeometry(g);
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
    u.thetaStart.value = g.vTheta0; u.thetaRange.value = g.vTheta1 - g.vTheta0;
    u.radius.value = g.R; u.topBright.value = g.topBright; u.bottomDark.value = g.bottomDark;
    u.tLight.value = g.tLight; u.internalRelief.value = g.reliefSide === 'internal' ? 1 : 0;
    u.reliefShare.value = RELIEF_SHARE[g.reliefSide]; u.neckDown.value = g.model === 'stringlight' ? 1 : 0;
    u.lumLo.value = g.lumLo; u.lumHi.value = g.lumHi;
    u.lightOn.value = p.lightOn ? 1 : 0;
    u.lightColor.value.set(p.lightColor);
    this._lightOn = !!p.lightOn;
    this.glow.material.color.set(p.lightColor);
    this.model = g.model;
    this.shellGlowMat.uniforms.thickness.value = g.tMax;
    this.partGlowMat.uniforms.thickness.value = g.neck ? g.neck.H : g.tMax;
    this._capY = g.model === 'stringlight' ? g.R * Math.cos(g.theta0) - 0.05 : undefined;
    this._applyView();
  }

  setAutoRotate(on) { this.controls.autoRotate = on; }

  /** Back to the default framing (also undoes zoom and pan). */
  resetCamera() {
    const R = this._R || 40;
    const dir = new THREE.Vector3(0, 0.115, 1).normalize();
    this.controls.target.set(0, this.model === 'stringlight' ? R * 0.1 : 0, 0);
    this.camera.position.copy(dir.multiplyScalar(R * 5.2)).add(this.controls.target);
    this.controls.update();
  }

  /**
   * Replace the printable-model geometry (also drawn by the Export dialog's cut-aways). Groups:
   * 0 = shell, 1 = hook ring, 2 = hooks; the backlit view draws both parts with one material.
   */
  setModelMesh(mesh) {
    const partStart = mesh.shellIndexCount, hookStart = mesh.hookIndexStart ?? mesh.indices.length;
    let geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    geo.addGroup(0, partStart, 0);
    geo.addGroup(partStart, hookStart - partStart, 1);
    if (hookStart < mesh.indices.length) geo.addGroup(hookStart, mesh.indices.length - hookStart, 2);
    // Smooth shading only across gentle curves: flat faces and sharp edges stay crisp,
    // so a flat face never looks rounded.
    const shaded = toCreasedNormals(geo, (25 * Math.PI) / 180);
    geo.dispose();
    this.modelGeo.dispose();
    geo = shaded;
    this.modelGeo = geo;
    this.modelMesh.geometry = geo;
    this._applyView();
  }

  _applyView() {
    this.glow.visible = this._lightOn;
    // Only the solid cap/neck/hook ring above the lithophane: everything below is drawn by the shader.
    // They glow like the lithophane would at their thickness.
    this.modelMesh.visible = this._capY !== undefined;
    if (this._capY !== undefined) this.capPlane.constant = -this._capY;
  }

  updateTexture() { this.texture.needsUpdate = true; }

  snapshot() { return this.renderer.domElement.toDataURL('image/png'); }
}
