import * as THREE from 'three';
import { BLOOM_DOWN_FRAGMENT, BLOOM_UP_FRAGMENT, FINAL_VERTEX, FINAL_FRAGMENT, BLOOM_VERTEX } from './shaders.js';

const BLOOM_LEVELS = 6;

function renderTarget(type, filter = THREE.LinearFilter) {
  return new THREE.WebGLRenderTarget(2, 2, {
    type,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: false,
    generateMipmaps: false
  });
}

export function createPipeline({ renderer, scene, camera, time, strength, threshold, perf }) {
  const sceneTarget = renderTarget(THREE.HalfFloatType);
  const levels = Array.from({ length: BLOOM_LEVELS }, () => renderTarget(THREE.HalfFloatType));
  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  quadScene.add(quad);

  const downMaterial = new THREE.ShaderMaterial({
    uniforms: { tSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: threshold }, uPrefilter: { value: 0 } },
    vertexShader: BLOOM_VERTEX,
    fragmentShader: BLOOM_DOWN_FRAGMENT,
    depthTest: false,
    depthWrite: false
  });
  const upMaterial = new THREE.ShaderMaterial({
    uniforms: { tSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } },
    vertexShader: BLOOM_VERTEX,
    fragmentShader: BLOOM_UP_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor
  });
  const finalUniforms = {
    tDiffuse: { value: sceneTarget.texture },
    tBloom: { value: levels[0].texture },
    uBloom: { value: strength },
    uTime: time,
    uResolution: { value: new THREE.Vector2(1, 1) }
  };
  const finalMaterial = new THREE.ShaderMaterial({
    uniforms: finalUniforms,
    vertexShader: FINAL_VERTEX,
    fragmentShader: FINAL_FRAGMENT,
    depthTest: false,
    depthWrite: false
  });

  let bloomEnabled = true;
  let activeLevels = BLOOM_LEVELS;
  renderer.autoClear = false;

  function draw(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCamera);
  }

  function setSize(width, height) {
    sceneTarget.setSize(width, height);
    let levelWidth = width;
    let levelHeight = height;
    levels.forEach((target, index) => {
      const divisor = index === 0 ? 4 : 2;
      levelWidth = Math.max(2, Math.ceil(levelWidth / divisor));
      levelHeight = Math.max(2, Math.ceil(levelHeight / divisor));
      target.setSize(levelWidth, levelHeight);
    });
    finalUniforms.uResolution.value.set(width, height);
  }

  function render() {
    if (perf) perf.begin('scene');
    renderer.setRenderTarget(sceneTarget);
    renderer.clear();
    renderer.render(scene, camera);
    if (perf) perf.end();

    if (bloomEnabled) {
      if (perf) perf.begin('bloom');
      downMaterial.uniforms.uPrefilter.value = 1;
      downMaterial.uniforms.tSource.value = sceneTarget.texture;
      downMaterial.uniforms.uTexel.value.set(1 / sceneTarget.width, 1 / sceneTarget.height);
      draw(downMaterial, levels[0]);
      downMaterial.uniforms.uPrefilter.value = 0;
      for (let index = 1; index < activeLevels; index++) {
        downMaterial.uniforms.tSource.value = levels[index - 1].texture;
        downMaterial.uniforms.uTexel.value.set(1 / levels[index - 1].width, 1 / levels[index - 1].height);
        draw(downMaterial, levels[index]);
      }
      for (let index = activeLevels - 1; index > 0; index--) {
        upMaterial.uniforms.tSource.value = levels[index].texture;
        upMaterial.uniforms.uTexel.value.set(1 / levels[index].width, 1 / levels[index].height);
        draw(upMaterial, levels[index - 1]);
      }
      if (perf) perf.end();
    }

    if (perf) perf.begin('final');
    finalUniforms.uBloom.value = bloomEnabled ? strength : 0;
    draw(finalMaterial, null);
    if (perf) perf.end();
  }

  async function compile() {
    const programs = [
      [downMaterial, new THREE.Scene()],
      [upMaterial, new THREE.Scene()],
      [finalMaterial, new THREE.Scene()]
    ];
    programs.forEach(([material, holder]) => {
      const mesh = new THREE.Mesh(quad.geometry, material);
      mesh.frustumCulled = false;
      holder.add(mesh);
    });
    await Promise.all(programs.map(([, holder]) => renderer.compileAsync(holder, quadCamera)));
  }

  return {
    compile,
    setSize,
    render,
    sceneTarget,
    setBloomLevels(count) {
      activeLevels = Math.max(2, Math.min(BLOOM_LEVELS, count));
    },
    setBloomEnabled(value) {
      bloomEnabled = value;
    },
    setStrength(value) {
      strength = value;
    }
  };
}
