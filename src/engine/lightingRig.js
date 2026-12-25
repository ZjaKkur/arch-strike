// Pipeline PBR/IBL procedural ligero (RoomEnvironment + PMREMGenerator), Skydome atmosférico y sombras PCFSoft calibradas
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export function buildEnvironmentTexture(renderer, profile = 'exterior', mapDef = null, iblQuality = 'low') {
  if (!renderer || iblQuality === 'off') return null;

  let pmrem = null;
  let envScene = null;
  try {
    pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    envScene = new RoomEnvironment();

    // Tint RoomEnvironment panels to differentiate studio / exterior / interior reflections
    const skyTint = new THREE.Color(
      profile === 'studio'
        ? '#cfe8ff'
        : (mapDef?.zenithColor || mapDef?.skyColor || '#8ab8e6')
    );
    const bounceTint = new THREE.Color(
      profile === 'studio'
        ? '#263448'
        : (mapDef?.bounceColor || '#6e6252')
    );
    const sunTint = new THREE.Color(
      profile === 'studio'
        ? '#fff6e8'
        : (mapDef?.sunColor || '#fff2d6')
    );

    envScene.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      if (obj.material.isMeshBasicMaterial) {
        // Area light panels inside RoomEnvironment
        obj.material.color.copy(profile === 'interior' ? new THREE.Color('#eef4ff') : sunTint);
        obj.material.color.multiplyScalar(profile === 'studio' ? 1.15 : profile === 'interior' ? 0.85 : 1.0);
      } else if (obj.material.isMeshStandardMaterial) {
        if (obj.material.side === THREE.BackSide) {
          obj.material.color.copy(profile === 'studio' ? new THREE.Color('#283446') : skyTint.clone().lerp(bounceTint, 0.45));
        } else {
          obj.material.color.copy(bounceTint.clone().lerp(new THREE.Color('#ffffff'), 0.28));
        }
      }
    });

    const blur = iblQuality === 'high' ? 0.04 : 0.08;
    const rt = pmrem.fromScene(envScene, blur);
    return rt;
  } catch (_err) {
    return null;
  } finally {
    if (envScene && typeof envScene.dispose === 'function') envScene.dispose();
    if (pmrem) pmrem.dispose();
  }
}

export function createSkydome(mapDef, viewDistance = 220, lowPoly = false) {
  const radius = Math.max(95, (viewDistance || 220) * 0.92);
  const segW = lowPoly ? 16 : 28;
  const segH = lowPoly ? 10 : 16;
  const sunDirRaw = mapDef.sunDir || [0.55, 0.72, 0.42];
  const sunDir = new THREE.Vector3(sunDirRaw[0], sunDirRaw[1], sunDirRaw[2]).normalize();

  const geo = new THREE.SphereGeometry(radius, segW, segH);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(mapDef.zenithColor || '#386fa4') },
      uHorizonColor: { value: new THREE.Color(mapDef.horizonColor || mapDef.skyColor || '#d8e6f2') },
      uGroundColor: { value: new THREE.Color(mapDef.bounceColor || '#6b5e4c') },
      uFogColor: { value: new THREE.Color(mapDef.fogColor || mapDef.horizonColor || '#d8e6f2') },
      uSunColor: { value: new THREE.Color(mapDef.sunColor || '#fff2cc') },
      uSunDir: { value: sunDir },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uFogColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -1.0, 1.0);
        vec3 col;
        if (h >= 0.0) {
          float t = pow(h, 0.56);
          col = mix(uHorizonColor, uZenithColor, t);
          // Blend smoothly into map fog right at the horizon band
          float fogBand = pow(1.0 - h, 6.0);
          col = mix(col, uFogColor, fogBand * 0.62);
        } else {
          float t = clamp(-h * 2.8, 0.0, 1.0);
          col = mix(uFogColor, uGroundColor, t);
        }
        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        float halo = pow(sunAmt, 10.0) * 0.24 + pow(sunAmt, 64.0) * 0.35;
        float disk = smoothstep(0.9972, 0.9991, sunAmt) * 0.95;
        col += uSunColor * (halo + disk);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const dome = new THREE.Mesh(geo, mat);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  dome.userData.isSkydome = true;
  return dome;
}

export function getShadowMapSizeForProfile(shadowQuality, hwInfo) {
  if (shadowQuality === 'low') return 1024;
  if (shadowQuality === 'medium') return 2048;
  if (shadowQuality === 'high') {
    if (!hwInfo || hwInfo.webglVersion < 2 || hwInfo.isSoftwareRenderer) return 2048;
    // Clamp high shadow map to a clean power-of-two within device maxTextureSize
    return hwInfo.maxTextureSize >= 4096 ? 2048 : 1024;
  }
  return 0;
}

export function setupWorldLighting(scene, renderer, mapDef, mapData, settings, hwInfo) {
  const shadowQ = settings.shadows || 'off';
  const useShadowMap = shadowQ === 'low' || shadowQ === 'medium' || shadowQ === 'high';
  const isInterior = mapDef.envType === 'interior';
  const hasIbl = settings.iblQuality && settings.iblQuality !== 'off';

  // Tone mapping calibration
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = mapDef.exposure ?? (isInterior ? 1.08 : 1.04);

  // Build PMREM IBL only when enabled (zero floating PMREM on ultra_low / performance)
  const envRT = hasIbl
    ? buildEnvironmentTexture(renderer, isInterior ? 'interior' : 'exterior', mapDef, settings.iblQuality)
    : null;
  if (envRT) {
    scene.environment = envRT.texture;
    if ('environmentIntensity' in scene) {
      scene.environmentIntensity = settings.iblQuality === 'high'
        ? (isInterior ? 0.62 : 0.56)
        : (isInterior ? 0.44 : 0.36);
    }
  } else {
    scene.environment = null;
  }

  // Calibrated HemisphereLight + bounce directional fill so ceilings (e.g. Nuketown) are NEVER pure black
  const hemiInt = hasIbl ? (isInterior ? 0.88 : 0.72) : (isInterior ? 1.15 : 1.02);
  const hemi = new THREE.HemisphereLight(
    mapDef.skyColor || '#c9d9e8',
    mapDef.bounceColor || '#6b5e4c',
    hemiInt
  );
  scene.add(hemi);

  const sunDirRaw = mapDef.sunDir || [0.55, 0.72, 0.42];
  const sunDir = new THREE.Vector3(sunDirRaw[0], sunDirRaw[1], sunDirRaw[2]).normalize();
  const sun = new THREE.DirectionalLight(mapDef.sunColor || '#fff2cc', hasIbl ? 1.65 : 1.38);
  const sunDist = Math.max(60, mapData.halfSize * 1.35);
  sun.position.copy(sunDir).multiplyScalar(sunDist);
  scene.add(sun);
  scene.add(sun.target);

  // Upward ground-bounce fill light: softly illuminates overhangs, container interiors, and 2nd-floor ceilings
  const bounceLight = new THREE.DirectionalLight(
    mapDef.bounceColor || '#a89f91',
    isInterior ? 0.58 : 0.38
  );
  bounceLight.position.set(-sunDir.x * 22, -32, -sunDir.z * 22);
  bounceLight.castShadow = false;
  scene.add(bounceLight);

  let shadowMapSize = 0;
  let shadowExtent = 0;
  if (useShadowMap) {
    shadowMapSize = getShadowMapSizeForProfile(shadowQ, hwInfo);
    shadowExtent = Math.min(
      mapData.halfSize * 1.08,
      Math.max(24, Number(settings.shadowDistance) || (shadowQ === 'high' ? 110 : shadowQ === 'medium' ? 84 : 58))
    );
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;

    sun.castShadow = true;
    sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    sun.shadow.camera.left = -shadowExtent;
    sun.shadow.camera.right = shadowExtent;
    sun.shadow.camera.top = shadowExtent;
    sun.shadow.camera.bottom = -shadowExtent;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = sunDist * 2.4 + shadowExtent;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 0.028;
    sun.shadow.camera.updateProjectionMatrix();
  } else {
    renderer.shadowMap.enabled = false;
    sun.castShadow = false;
  }

  // Skydome
  const skydome = createSkydome(mapDef, settings.viewDistance || 220, Boolean(settings.performanceMode));
  scene.add(skydome);

  // Snap shadow frustum center to texel grid to prevent shimmering/swimming
  const updateSunShadowFrustum = (focusPos) => {
    if (!useShadowMap || !focusPos || shadowMapSize <= 0) return;
    const worldUnitsPerTexel = (shadowExtent * 2) / shadowMapSize;
    const cx = Math.round(focusPos.x / worldUnitsPerTexel) * worldUnitsPerTexel;
    const cz = Math.round(focusPos.z / worldUnitsPerTexel) * worldUnitsPerTexel;
    sun.target.position.set(cx, 0, cz);
    sun.position.set(
      cx + sunDir.x * sunDist,
      sunDir.y * sunDist,
      cz + sunDir.z * sunDist
    );
    sun.target.updateMatrixWorld();
  };

  return {
    envRT,
    hemi,
    sun,
    bounceLight,
    skydome,
    shadowMapSize,
    shadowExtent,
    useShadowMap,
    updateSunShadowFrustum,
    dispose() {
      if (envRT) {
        if (scene.environment === envRT.texture) scene.environment = null;
        envRT.dispose();
      }
      if (sun?.shadow?.map) {
        sun.shadow.map.dispose();
      }
    },
  };
}
