const canvas = document.querySelector("#globeCanvas");
const glasgowLabel = document.querySelector("#glasgowLabel");
const karachiLabel = document.querySelector("#karachiLabel");
const boostBtn = document.querySelector("#boostBtn");
const calmBtn = document.querySelector("#calmBtn");
const loveBtn = document.querySelector("#loveBtn");
const modeText = document.querySelector("#modeText");
const signalText = document.querySelector("#signalText");
const activePlace = document.querySelector("#activePlace");
const textureStatus = document.querySelector("#textureStatus");
const textureControls = document.querySelector("#textureControls");

const locations = {
  glasgow: { name: "Glasgow", label: "Me", lat: 55.8642, lon: -4.2518, color: 0x35e8ff },
  karachi: { name: "Karachi", label: "Her", lat: 24.8607, lon: 67.0011, color: 0xff5fa2 }
};

let renderer;
let scene;
let camera;
let globeGroup;
let earthMesh;
let cloudLayer;
let nightLayer;
let arcCurve;
let thread;
let speed = 1;
let targetSpeed = 1;
let dragActive = false;
let lastPointer = { x: 0, y: 0 };
let frame = 0;
let targetQuaternion = null;
let focusKey = "karachi";
const travellingLights = [];
const loveHearts = [];
const cityAnchors = {};
const textureStore = {};
let currentTextureMode = "real";
let heartGeometry;

function latLonToVector3(lat, lon, radius) {
  const phi = (90 - lat) * Math.PI / 180;
  const theta = (lon + 180) * Math.PI / 180;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

function makeGlowMaterial(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
}

function init() {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 0.35, 6.4);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  globeGroup = new THREE.Group();
  globeGroup.rotation.set(-0.18, -0.74, 0.06);
  scene.add(globeGroup);

  addLights();
  addGlobe();
  addStarField();
  addConnection();
  addInteraction();
  flyToLocation("karachi");
  resize();
  animate();
}

function addLights() {
  scene.add(new THREE.AmbientLight(0x6f8fc5, 0.38));

  const key = new THREE.DirectionalLight(0xffffff, 1.35);
  key.position.set(-4, 3, 5);
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x35e8ff, 1.5);
  rim.position.set(5, 1, -4);
  scene.add(rim);

  const warmth = new THREE.PointLight(0xff5fa2, 1.8, 16);
  warmth.position.set(4, -1, 4);
  scene.add(warmth);
}

function addGlobe() {
  const radius = 2;
  const earthGeometry = new THREE.SphereGeometry(radius, 128, 128);
  earthMesh = new THREE.Mesh(earthGeometry, makeFallbackEarthMaterial());
  globeGroup.add(earthMesh);
  loadEarthTextures(earthMesh, radius);

  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(2.14, 128, 128),
    makeGlowMaterial(0x79dbff, 0.2)
  );
  globeGroup.add(atmosphere);

  addGridLines(radius + 0.014);
  addSurfaceLights(radius + 0.03);
}

function makeFallbackEarthMaterial() {
  return new THREE.MeshPhongMaterial({
    color: 0x183d55,
    emissive: 0x061529,
    shininess: 48,
    transparent: true,
    opacity: 0.98
  });
}

function loadEarthTextures(earth, radius) {
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin("anonymous");
  const globeBase = "https://cdn.jsdelivr.net/npm/three-globe/example/img/";
  const planetBase = "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/textures/planets/";
  const earthMap = `${globeBase}earth-blue-marble.jpg`;
  const bumpMap = `${globeBase}earth-topology.png`;
  const waterMap = `${globeBase}earth-water.png`;
  const nightMap = `${globeBase}earth-night.jpg`;
  const cloudMap = `${planetBase}earth_clouds_1024.png`;

  loader.load(
    earthMap,
    (texture) => {
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      texture.encoding = THREE.sRGBEncoding;
      textureStore.real = texture;
      textureStatus.textContent = "Blue Marble";
      applyTextureMode(currentTextureMode);

      loader.load(bumpMap, (bump) => {
        bump.anisotropy = renderer.capabilities.getMaxAnisotropy();
        textureStore.topology = bump;
        applyTextureMode(currentTextureMode);
      });

      loader.load(waterMap, (specular) => {
        specular.anisotropy = renderer.capabilities.getMaxAnisotropy();
        textureStore.water = specular;
        applyTextureMode(currentTextureMode);
      });

      loader.load(nightMap, (nightTexture) => {
        nightTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        nightTexture.encoding = THREE.sRGBEncoding;
        textureStore.night = nightTexture;
        nightLayer = new THREE.Mesh(
          new THREE.SphereGeometry(radius + 0.006, 128, 128),
          new THREE.MeshBasicMaterial({
            map: nightTexture,
            transparent: true,
            opacity: 0.2,
            blending: THREE.AdditiveBlending,
            depthWrite: false
          })
        );
        globeGroup.add(nightLayer);
        applyTextureMode(currentTextureMode);
      });
    },
    undefined,
    () => {
      textureStatus.textContent = "Fallback Earth";
    }
  );

  loader.load(cloudMap, (cloudTexture) => {
    cloudTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    cloudTexture.encoding = THREE.sRGBEncoding;
    cloudLayer = new THREE.Mesh(
      new THREE.SphereGeometry(radius + 0.032, 128, 128),
      new THREE.MeshPhongMaterial({
        map: cloudTexture,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      })
    );
    globeGroup.add(cloudLayer);
    applyTextureMode(currentTextureMode);
  });
}

function applyTextureMode(mode) {
  currentTextureMode = mode;
  if (!earthMesh) return;

  if (!textureStore.real && mode !== "clean") {
    earthMesh.material = makeFallbackEarthMaterial();
    textureStatus.textContent = "Loading Earth";
    return;
  }

  const materials = {
    real: new THREE.MeshPhongMaterial({
      map: textureStore.real || null,
      bumpMap: textureStore.topology || null,
      bumpScale: textureStore.topology ? 0.06 : 0,
      specularMap: textureStore.water || null,
      color: 0xffffff,
      emissive: 0x030610,
      shininess: 24,
      specular: 0x9bb6c8
    }),
    night: new THREE.MeshPhongMaterial({
      map: textureStore.real || null,
      bumpMap: textureStore.topology || null,
      bumpScale: textureStore.topology ? 0.035 : 0,
      color: 0x8ea8c9,
      emissive: 0x020716,
      shininess: 12,
      specular: 0x405f7c
    }),
    topology: new THREE.MeshPhongMaterial({
      map: textureStore.topology || textureStore.real || null,
      color: 0x9fc8b6,
      emissive: 0x05110f,
      shininess: 18,
      specular: 0x7cb6a6
    }),
    clean: makeFallbackEarthMaterial()
  };

  earthMesh.material = materials[mode] || materials.real;
  earthMesh.material.needsUpdate = true;

  if (nightLayer) {
    nightLayer.visible = mode === "night" || mode === "real";
    nightLayer.material.opacity = mode === "night" ? 0.72 : 0.18;
  }

  if (cloudLayer) {
    cloudLayer.visible = mode !== "topology" && mode !== "clean";
    cloudLayer.material.opacity = mode === "night" ? 0.16 : 0.34;
  }

  const labels = {
    real: "Blue Marble",
    night: "Night Lights",
    topology: "Topology",
    clean: "Clean Globe"
  };
  textureStatus.textContent = labels[mode] || "Blue Marble";
}

function addGridLines(radius) {
  const material = new THREE.LineBasicMaterial({
    color: 0xc3f6ff,
    transparent: true,
    opacity: 0.028,
    blending: THREE.AdditiveBlending
  });

  for (let lat = -60; lat <= 60; lat += 20) {
    const points = [];
    for (let lon = -180; lon <= 180; lon += 4) {
      points.push(latLonToVector3(lat, lon, radius));
    }
    globeGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material));
  }

  for (let lon = -180; lon < 180; lon += 20) {
    const points = [];
    for (let lat = -86; lat <= 86; lat += 4) {
      points.push(latLonToVector3(lat, lon, radius));
    }
    globeGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material));
  }
}

function addSurfaceLights(radius) {
  const geometry = new THREE.BufferGeometry();
  const positions = [];

  for (let i = 0; i < 1300; i += 1) {
    const band = Math.sin(i * 12.9898) * 43758.5453;
    const lat = -58 + (Math.abs(Math.sin(band)) * 116);
    const lon = -180 + (Math.abs(Math.sin(band * 1.7)) * 360);
    const continentalBias = Math.sin((lon + 30) * 0.09) + Math.cos(lat * 0.18);
    if (continentalBias > -0.3 || Math.random() > 0.72) {
      positions.push(...latLonToVector3(lat, lon, radius).toArray());
    }
  }

  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  globeGroup.add(new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color: 0x9ff7ff,
      size: 0.008,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  ));
}

function addStarField() {
  const smallGeometry = new THREE.BufferGeometry();
  const brightGeometry = new THREE.BufferGeometry();
  const smallPositions = [];
  const brightPositions = [];

  for (let i = 0; i < 1700; i += 1) {
    const radius = 12 + Math.random() * 10;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const target = Math.random() > 0.88 ? brightPositions : smallPositions;
    target.push(
      radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.sin(phi) * Math.sin(theta),
      radius * Math.cos(phi)
    );
  }

  smallGeometry.setAttribute("position", new THREE.Float32BufferAttribute(smallPositions, 3));
  brightGeometry.setAttribute("position", new THREE.Float32BufferAttribute(brightPositions, 3));
  scene.add(new THREE.Points(
    smallGeometry,
    new THREE.PointsMaterial({
      color: 0xcfeaff,
      size: 0.018,
      transparent: true,
      opacity: 0.62
    })
  ));
  scene.add(new THREE.Points(
    brightGeometry,
    new THREE.PointsMaterial({
      color: 0xfff0b8,
      size: 0.042,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending
    })
  ));
}

function addConnection() {
  const glasgow = latLonToVector3(locations.glasgow.lat, locations.glasgow.lon, 2.06);
  const karachi = latLonToVector3(locations.karachi.lat, locations.karachi.lon, 2.06);
  const mid = glasgow.clone().add(karachi).normalize().multiplyScalar(3.22);

  arcCurve = new THREE.QuadraticBezierCurve3(glasgow, mid, karachi);
  thread = new THREE.Mesh(
    new THREE.TubeGeometry(arcCurve, 160, 0.014, 12, false),
    makeGlowMaterial(0xff5fa2, 0.84)
  );
  globeGroup.add(thread);

  addCityPin("glasgow", glasgow, locations.glasgow.color);
  addCityPin("karachi", karachi, locations.karachi.color);

  for (let i = 0; i < 9; i += 1) {
    const light = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 18, 18),
      makeGlowMaterial(i % 2 ? 0xffd36a : 0x35e8ff, 1)
    );
    light.userData.offset = i / 9;
    travellingLights.push(light);
    globeGroup.add(light);
  }
}

function makeHeartShape() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.24);
  shape.bezierCurveTo(0, 0.24, -0.34, -0.06, -0.34, -0.26);
  shape.bezierCurveTo(-0.34, -0.5, -0.06, -0.58, 0, -0.36);
  shape.bezierCurveTo(0.06, -0.58, 0.34, -0.5, 0.34, -0.26);
  shape.bezierCurveTo(0.34, -0.06, 0, 0.24, 0, 0.24);
  return shape;
}

function launchLoveHearts() {
  heartGeometry = heartGeometry || new THREE.ShapeGeometry(makeHeartShape());

  for (let i = 0; i < 18; i += 1) {
    const heart = new THREE.Mesh(
      heartGeometry,
      makeGlowMaterial(0xff1f3d, 1)
    );
    heart.userData.t = i * -0.045;
    heart.userData.speed = 0.009 + Math.random() * 0.006;
    heart.userData.wobble = Math.random() * Math.PI * 2;
    heart.scale.setScalar(0.12 + Math.random() * 0.05);
    loveHearts.push(heart);
    globeGroup.add(heart);
  }

  targetSpeed = 1.75;
  modeText.textContent = "Love";
  signalText.textContent = "Hearts sent from Karachi";
  activePlace.textContent = "Karachi -> Glasgow";
}

function addCityPin(key, position, color, scale = 1) {
  const pin = new THREE.Group();
  pin.position.copy(position);
  pin.lookAt(position.clone().multiplyScalar(2));

  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.055 * scale, 24, 24), makeGlowMaterial(color, 1));
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.12 * scale, 0.006, 10, 48),
    makeGlowMaterial(color, 0.74)
  );
  ring.rotation.x = Math.PI / 2;

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01 * scale, 0.03 * scale, 0.46 * scale, 16),
    makeGlowMaterial(color, 0.5)
  );
  beam.position.z = 0.22 * scale;
  beam.rotation.x = Math.PI / 2;

  pin.add(dot, ring, beam);
  globeGroup.add(pin);
  cityAnchors[key] = position.clone();
}

function addInteraction() {
  window.addEventListener("resize", resize);

  canvas.addEventListener("pointerdown", (event) => {
    dragActive = true;
    targetQuaternion = null;
    lastPointer = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!dragActive) return;
    const dx = event.clientX - lastPointer.x;
    const dy = event.clientY - lastPointer.y;
    globeGroup.rotation.y += dx * 0.006;
    globeGroup.rotation.x += dy * 0.004;
    lastPointer = { x: event.clientX, y: event.clientY };
  });

  canvas.addEventListener("pointerup", () => {
    dragActive = false;
  });

  boostBtn.addEventListener("click", () => {
    targetSpeed = 3.4;
    modeText.textContent = "Boost";
    signalText.textContent = "Signal boosted";
    setTimeout(() => {
      targetSpeed = 1.25;
      modeText.textContent = "Orbit";
      signalText.textContent = "Signal travelling...";
    }, 2600);
  });

  calmBtn.addEventListener("click", () => {
    targetSpeed = 0.32;
    modeText.textContent = "Calm";
    signalText.textContent = "Soft orbit";
  });

  loveBtn.addEventListener("click", launchLoveHearts);

  textureControls.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-texture]");
    if (!button) return;
    applyTextureMode(button.dataset.texture);
    textureControls.querySelectorAll("button").forEach((item) => {
      item.classList.toggle("active", item === button);
    });
  });

  document.querySelectorAll("[data-focus]").forEach((button) => {
    button.addEventListener("click", () => flyToLocation(button.dataset.focus));
  });
}

function flyToLocation(key) {
  const location = locations[key];
  if (!location) return;

  focusKey = key;
  const point = latLonToVector3(location.lat, location.lon, 1).normalize();
  targetQuaternion = new THREE.Quaternion().setFromUnitVectors(point, new THREE.Vector3(0, 0, 1));
  targetSpeed = 0.85;
  modeText.textContent = "Home";
  signalText.textContent = `Flying to ${location.name}`;
  activePlace.textContent = location.name;

}

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
  renderer.setSize(rect.width, rect.height, false);
}

function updateLabels() {
  positionLabel(glasgowLabel, cityAnchors.glasgow, "glasgow");
  positionLabel(karachiLabel, cityAnchors.karachi, "karachi");
}

function positionLabel(label, localPosition, key) {
  const world = localPosition.clone().applyMatrix4(globeGroup.matrixWorld);
  const facing = world.clone().sub(camera.position).normalize();
  const visible = world.clone().normalize().dot(facing) < -0.05;
  const projected = world.clone().project(camera);
  const rect = canvas.getBoundingClientRect();

  label.style.left = `${((projected.x + 1) / 2) * rect.width}px`;
  label.style.top = `${((-projected.y + 1) / 2) * rect.height}px`;
  label.style.opacity = visible || focusKey === key ? "1" : "0.12";
}

function animate() {
  frame += 0.01;
  speed += (targetSpeed - speed) * 0.025;

  if (targetQuaternion && !dragActive) {
    globeGroup.quaternion.slerp(targetQuaternion, 0.045);
  } else if (!dragActive) {
    globeGroup.rotation.y += 0.0022 * speed;
    globeGroup.rotation.x += Math.sin(frame * 0.7) * 0.0007;
  }

  if (cloudLayer) {
    cloudLayer.rotation.y += 0.0009 * speed;
  }

  thread.material.opacity = 0.58 + Math.sin(frame * 5 * speed) * 0.24;
  thread.scale.setScalar(1 + Math.sin(frame * 3.2) * 0.01);

  travellingLights.forEach((light) => {
    const t = (frame * 0.26 * speed + light.userData.offset) % 1;
    light.position.copy(arcCurve.getPoint(t));
    light.scale.setScalar(0.75 + Math.sin((t + frame) * 20) * 0.28);
  });

  for (let i = loveHearts.length - 1; i >= 0; i -= 1) {
    const heart = loveHearts[i];
    heart.userData.t += heart.userData.speed * speed;
    if (heart.userData.t > 1.08) {
      globeGroup.remove(heart);
      heart.material.dispose();
      loveHearts.splice(i, 1);
      continue;
    }

    const t = THREE.MathUtils.clamp(1 - heart.userData.t, 0, 1);
    heart.position.copy(arcCurve.getPoint(t));
    heart.position.x += Math.sin(frame * 8 + heart.userData.wobble) * 0.035;
    heart.position.y += Math.cos(frame * 7 + heart.userData.wobble) * 0.035;
    heart.lookAt(camera.position);
    heart.rotation.z += 0.08;
    heart.material.opacity = Math.max(0, Math.min(1, heart.userData.t < 0 ? 0 : 1.08 - heart.userData.t));
  }

  renderer.render(scene, camera);
  updateLabels();
  requestAnimationFrame(animate);
}

if (window.THREE) {
  init();
} else {
  signalText.textContent = "Three.js could not load";
}
