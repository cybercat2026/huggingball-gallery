// HuggingBall gallery stage engine: the cinematic layer shared by the full-screen pieces.
// One glowing point shader for every particle (stars, swarms, snow, fireworks), a swarm that
// flies between shapes, pooled fireworks, bloom, pointer parallax and a frame loop that rests
// while the piece is hidden. A pack lists it in piece.json "include"; the build copies it in.
//
//   const stage = await hbStage({ canvas, palette: ["#f6c56f", …] });
//   if (!stage) showStillVersion();   // no WebGL, no network: the page stays whole without 3D
//
// Loaded as a classic script; three.js comes from the page's import map.

window.hbStage = async function hbStage(options) {
  const {
    canvas,
    palette,
    background = null,
    fog = 0x08060c,
    fogDensity = 0.03,
    bloom: bloomSettings = [0.7, 0.55, 0.12],
    camera: cameraAt = [0, 0.6, 15],
    look = [0, 0.9, 0],
    fov = 50,
    parallax = 1.6,
  } = options;
  let THREE, EffectComposer, RenderPass, UnrealBloomPass, OutputPass;
  try {
    THREE = await import("three");
    ({ EffectComposer } = await import("three/addons/postprocessing/EffectComposer.js"));
    ({ RenderPass } = await import("three/addons/postprocessing/RenderPass.js"));
    ({ UnrealBloomPass } = await import("three/addons/postprocessing/UnrealBloomPass.js"));
    ({ OutputPass } = await import("three/addons/postprocessing/OutputPass.js"));
  } catch (error) {
    console.warn("3D unavailable, showing the still version", error);
    return null;
  }
  if (!window.gsap) return null;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  } catch (error) {
    console.warn("WebGL unavailable", error);
    return null;
  }
  const reduced = window.hb?.reduced?.() ?? false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  if (background !== null) scene.background = new THREE.Color(background);
  scene.fog = new THREE.FogExp2(fog, fogDensity);
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 240);
  camera.position.set(...cameraAt);
  const lookAt = new THREE.Vector3(...look);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), ...bloomSettings);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const colors = palette.map((hex) => new THREE.Color(hex));
  const animated = new Set();

  // ── Points ───────────────────────────────────────────────────────────────────────────
  const material = (scale) =>
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: scale },
        uRatio: { value: renderer.getPixelRatio() },
        uFade: { value: 1 },
        uTwinkle: { value: 0.35 },
      },
      vertexShader: `
        attribute float aSize; attribute float aAlpha; attribute float aPhase; attribute vec3 aColor;
        uniform float uTime, uScale, uRatio, uTwinkle; varying vec3 vColor; varying float vAlpha;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * view;
          float twinkle = (1.0 - uTwinkle) + uTwinkle * sin(uTime * 2.2 + aPhase * 6.2831);
          gl_PointSize = aSize * uScale * uRatio * (1.0 / -view.z) * (0.85 + 0.3 * twinkle);
          vColor = aColor; vAlpha = aAlpha * twinkle;
        }`,
      fragmentShader: `
        uniform float uFade; varying vec3 vColor; varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(vColor * (0.6 + core), pow(core, 1.6) * vAlpha * uFade);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  const tint = (array, i, color) => {
    array[i * 3] = color.r;
    array[i * 3 + 1] = color.g;
    array[i * 3 + 2] = color.b;
  };
  /** A cloud of glowing points; fill(i, position, color, size, alpha, phase) sets each one. */
  const points = (count, scale, fill) => {
    const geometry = new THREE.BufferGeometry();
    const attributes = {
      position: new Float32Array(count * 3),
      aColor: new Float32Array(count * 3),
      aSize: new Float32Array(count),
      aAlpha: new Float32Array(count),
      aPhase: new Float32Array(count),
    };
    for (let i = 0; i < count; i += 1)
      fill(i, attributes.position, attributes.aColor, attributes.aSize, attributes.aAlpha, attributes.aPhase);
    for (const [name, array] of Object.entries(attributes))
      geometry.setAttribute(name, new THREE.BufferAttribute(array, name === "position" || name === "aColor" ? 3 : 1));
    const cloud = new THREE.Points(geometry, material(scale));
    cloud.frustumCulled = false;
    animated.add(cloud);
    return cloud;
  };
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  /** A deep sphere of stars behind everything. */
  const sky = (count = 5000, { accent = 0.15, radius = [40, 90] } = {}) => {
    const cloud = points(count, 60, (i, p, c, s, a, ph) => {
      const r = radius[0] + Math.random() * (radius[1] - radius[0]);
      const u = Math.random() * Math.PI * 2;
      const v = Math.acos(2 * Math.random() - 1);
      p.set([r * Math.sin(v) * Math.cos(u), r * Math.cos(v), r * Math.sin(v) * Math.sin(u) - 20], i * 3);
      tint(c, i, Math.random() < accent ? colors[0] : colors[colors.length - 1]);
      s[i] = 1 + Math.random() * 2.4;
      a[i] = 0.35 + Math.random() * 0.65;
      ph[i] = Math.random();
    });
    scene.add(cloud);
    onFrame((time) => (cloud.rotation.y = time * 0.006));
    return cloud;
  };

  // ── Shapes: Float32Array(count * 3) targets for a swarm ─────────────────────────────
  const shapes = {
    /** Text drawn on a canvas and sampled into points, centred, `width` world units wide. */
    text(count, label, width, font, { depth = 0.5, step = 3 } = {}) {
      const board = document.createElement("canvas");
      const context = board.getContext("2d", { willReadFrequently: true });
      board.width = 1600;
      board.height = 560;
      context.font = font;
      const measured = context.measureText(label).width;
      if (measured > board.width * 0.94) {
        const size = parseFloat(/(\d+)px/.exec(font)?.[1] ?? "400");
        context.font = font.replace(/\d+px/, `${Math.floor((size * board.width * 0.94) / measured)}px`);
      }
      context.fillStyle = "#fff";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(label, board.width / 2, board.height / 2);
      const pixels = context.getImageData(0, 0, board.width, board.height).data;
      const hits = [];
      let minX = board.width;
      let maxX = 0;
      for (let y = 0; y < board.height; y += step)
        for (let x = 0; x < board.width; x += step)
          if (pixels[(y * board.width + x) * 4 + 3] > 140) {
            hits.push(x, y);
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
          }
      const out = new Float32Array(count * 3);
      if (!hits.length) return out;
      const scale = width / Math.max(1, maxX - minX);
      const centre = (minX + maxX) / 2;
      for (let i = 0; i < count; i += 1) {
        const at = Math.floor(Math.random() * (hits.length / 2)) * 2;
        out.set(
          [
            (hits[at] - centre) * scale + (Math.random() - 0.5) * 0.04,
            (board.height / 2 - hits[at + 1]) * scale + (Math.random() - 0.5) * 0.04,
            (Math.random() - 0.5) * depth,
          ],
          i * 3,
        );
      }
      return out;
    },
    sphere(count, radius, { shell = 0.2 } = {}) {
      const out = new Float32Array(count * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < count; i += 1) {
        v.randomDirection().multiplyScalar(radius * (1 - shell * Math.random()));
        out.set([v.x, v.y, v.z], i * 3);
      }
      return out;
    },
    core(count, radius = 0.35) {
      const out = new Float32Array(count * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < count; i += 1) {
        v.randomDirection().multiplyScalar(Math.pow(Math.random(), 2) * radius);
        out.set([v.x, v.y, v.z], i * 3);
      }
      return out;
    },
    scatter(count, [w, h, d] = [30, 18, 14]) {
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1)
        out.set([(Math.random() - 0.5) * w, (Math.random() - 0.5) * h, (Math.random() - 0.5) * d - 2], i * 3);
      return out;
    },
    galaxy(count, radius = 6.8) {
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        const inCore = i % 6 === 0;
        const r = inCore ? Math.pow(Math.random(), 2) * 1.2 : 0.4 + Math.pow(Math.random(), 1.4) * radius;
        const arm = (i % 4) * (Math.PI / 2);
        const spread = (Math.random() - 0.5) * (inCore ? Math.PI * 2 : 0.55 / (0.6 + r * 0.25));
        const angle = r * 1.35 + arm + spread;
        const lift = (Math.random() - 0.5) * (inCore ? 0.7 : 0.25) * Math.exp(-r * 0.25);
        out.set([Math.cos(angle) * r, lift, Math.sin(angle) * r], i * 3);
      }
      return out;
    },
    heart(count, size = 0.155) {
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        const t = Math.random() * Math.PI * 2;
        const fill = i % 4 === 0 ? Math.sqrt(Math.random()) : 0.92 + Math.random() * 0.08;
        const x = 16 * Math.pow(Math.sin(t), 3);
        const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        out.set([x * size * fill, y * size * fill + 0.9, (Math.random() - 0.5) * 2.4 * (1 - fill * 0.6)], i * 3);
      }
      return out;
    },
    /** Any parametric shape: fn(i, count) returns [x, y, z]. */
    from(count, fn) {
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) out.set(fn(i, count), i * 3);
      return out;
    },
  };

  /** Particles that fly from shape to shape. color(i) returns a THREE.Color. */
  const swarm = (count, scale, { color = () => pick(colors), size = [0.6, 2.2] } = {}) => {
    const cloud = points(count, scale, (i, p, c, s, a, ph) => {
      tint(c, i, color(i));
      s[i] = size[0] + Math.random() * (size[1] - size[0]);
      a[i] = 0.55 + Math.random() * 0.45;
      ph[i] = Math.random();
    });
    const group = new THREE.Group();
    group.add(cloud);
    scene.add(group);
    const current = cloud.geometry.attributes.position.array;
    const speed = Float32Array.from({ length: count }, () => 0.02 + Math.random() * 0.05);
    let target = new Float32Array(count * 3);
    let drift = 0.0016;
    onFrame((time, delta) => {
      for (let i = 0; i < count; i += 1) {
        const k = 1 - Math.pow(1 - Math.min(0.9, speed[i] * (reduced ? 4 : 1)), delta * 60);
        const j = i * 3;
        current[j] += (target[j] - current[j]) * k + Math.sin(time * 0.9 + i) * drift;
        current[j + 1] += (target[j + 1] - current[j + 1]) * k + Math.cos(time * 0.7 + i * 1.3) * drift;
        current[j + 2] += (target[j + 2] - current[j + 2]) * k;
      }
      cloud.geometry.attributes.position.needsUpdate = true;
    });
    return {
      cloud,
      group,
      count,
      morph(next, [low, high] = [0.02, 0.07]) {
        target = next;
        for (let i = 0; i < count; i += 1) speed[i] = low + Math.random() * (high - low);
      },
      set(shape) {
        current.set(shape);
        target = shape;
        cloud.geometry.attributes.position.needsUpdate = true;
      },
      drift(amount) {
        drift = amount;
      },
      recolor(fn) {
        const array = cloud.geometry.attributes.aColor.array;
        for (let i = 0; i < count; i += 1) tint(array, i, fn(i));
        cloud.geometry.attributes.aColor.needsUpdate = true;
      },
    };
  };

  // ── Fireworks: pooled bursts that fall, fade and free themselves ────────────────────
  const bursts = [];
  const burst = (origin, burstPalette = colors, amount = 220, { power = 1, gravity = 0.0016, size = [1.2, 3.6], life = 0.45 } = {}) => {
    if (reduced) return;
    const velocities = [];
    const cloud = points(amount, 34, (i, p, c, s, a, ph) => {
      p.set([origin.x, origin.y, origin.z], i * 3);
      velocities.push(new THREE.Vector3().randomDirection().multiplyScalar((0.07 + Math.random() * 0.1) * power));
      tint(c, i, pick(burstPalette));
      s[i] = size[0] + Math.random() * (size[1] - size[0]);
      a[i] = 1;
      ph[i] = Math.random();
    });
    scene.add(cloud);
    bursts.push({ cloud, velocities, life: 1, gravity, fade: life });
  };
  const volley = (count, delay = 260, area = [16, [2, 7], [-4, -10]]) => {
    for (let i = 0; i < count; i += 1)
      setTimeout(() => {
        burst(
          new THREE.Vector3(
            (Math.random() - 0.5) * area[0],
            area[1][0] + Math.random() * (area[1][1] - area[1][0]),
            area[2][0] + Math.random() * (area[2][1] - area[2][0]),
          ),
          [colors[i % Math.max(1, colors.length - 1)], colors[colors.length - 1]],
        );
      }, i * delay + Math.random() * 120);
  };

  // ── Input and loop ──────────────────────────────────────────────────────────────────
  const frames = [];
  function onFrame(fn) {
    frames.push(fn);
  }
  const pointer = { x: 0, y: 0 };
  addEventListener("pointermove", (event) => {
    pointer.x = event.clientX / innerWidth - 0.5;
    pointer.y = event.clientY / innerHeight - 0.5;
  });
  const raycaster = new THREE.Raycaster();
  /** Where a click lands on the plane facing the camera at depth z. */
  const worldAt = (event, z = -4) => {
    const ndc = new THREE.Vector2((event.clientX / innerWidth) * 2 - 1, -(event.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = new THREE.Vector3();
    return raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), hit) ? hit : null;
  };
  const resize = () => {
    const width = innerWidth;
    const height = innerHeight;
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    bloom.resolution.set(width, height);
    camera.aspect = width / height;
    // Narrow screens pull back so the centrepiece always fits.
    camera.fov = camera.aspect < 1.2 ? fov * (1.2 / camera.aspect) ** 0.6 : fov;
    camera.updateProjectionMatrix();
  };
  addEventListener("resize", resize);
  resize();

  const clock = new THREE.Clock();
  let base = new THREE.Vector3(...cameraAt);
  const loop = () => {
    requestAnimationFrame(loop);
    if (document.documentElement.dataset.visible === "false") {
      clock.getDelta();
      return;
    }
    const delta = Math.min(clock.getDelta(), 0.05);
    const time = clock.elapsedTime;
    for (const cloud of animated) cloud.material.uniforms.uTime.value = time;
    for (const fn of frames) fn(time, delta);
    for (let b = bursts.length - 1; b >= 0; b -= 1) {
      const item = bursts[b];
      const position = item.cloud.geometry.attributes.position.array;
      const step = delta * 60;
      item.velocities.forEach((velocity, i) => {
        velocity.multiplyScalar(Math.pow(0.965, step));
        velocity.y -= item.gravity * step;
        position[i * 3] += velocity.x * step;
        position[i * 3 + 1] += velocity.y * step;
        position[i * 3 + 2] += velocity.z * step;
      });
      item.life -= delta * item.fade;
      item.cloud.material.uniforms.uFade.value = Math.max(0, item.life);
      item.cloud.material.uniforms.uTime.value = time * 3;
      item.cloud.geometry.attributes.position.needsUpdate = true;
      if (item.life <= 0) {
        scene.remove(item.cloud);
        item.cloud.geometry.dispose();
        item.cloud.material.dispose();
        animated.delete(item.cloud);
        bursts.splice(b, 1);
      }
    }
    camera.position.x += (base.x + pointer.x * parallax - camera.position.x) * 0.03;
    camera.lookAt(lookAt.x, lookAt.y - pointer.y * 0.6, lookAt.z);
    composer.render();
  };

  return {
    THREE,
    gsap: window.gsap,
    renderer,
    scene,
    camera,
    bloom,
    colors,
    reduced,
    points,
    tint,
    pick,
    sky,
    shapes,
    swarm,
    burst,
    volley,
    onFrame,
    worldAt,
    lookAt,
    /** Moves the camera's resting point (parallax keeps working around it). */
    rest(x, y, z) {
      base = new THREE.Vector3(x, y, z);
    },
    start() {
      loop();
    },
  };
};
