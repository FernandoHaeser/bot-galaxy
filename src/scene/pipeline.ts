import * as THREE from 'three';
import type { Shaders } from './shaders';

const BLOOM_LEVELS = 6;

function renderTarget(type: THREE.TextureDataType, filter: THREE.MinificationTextureFilter & THREE.MagnificationTextureFilter = THREE.LinearFilter) {
  return new THREE.WebGLRenderTarget(2, 2, {
    type,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: false,
    generateMipmaps: false
  });
}

export interface PipelineOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  time: THREE.IUniform;
  strength: number;
  threshold: number;
  shaders: Shaders;
}

export function createPipeline({ renderer, scene, camera, time, strength, threshold, shaders }: PipelineOptions) {
  const { BLOOM_DOWN_FRAGMENT, BLOOM_UP_FRAGMENT, FINAL_VERTEX, FINAL_FRAGMENT, BLOOM_VERTEX } = shaders;
  const sceneTarget = renderTarget(THREE.HalfFloatType);
  const levels = Array.from({ length: BLOOM_LEVELS }, () => renderTarget(THREE.HalfFloatType));
  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  quadScene.add(quad);

  const downUniforms = {
    tSource: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2() },
    uThreshold: { value: threshold },
    uPrefilter: { value: 0 }
  };
  const upUniforms = {
    tSource: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2() },
    uWeight: { value: 1 }
  };
  const downMaterial = new THREE.ShaderMaterial({
    uniforms: downUniforms,
    vertexShader: BLOOM_VERTEX,
    fragmentShader: BLOOM_DOWN_FRAGMENT,
    depthTest: false,
    depthWrite: false
  });
  const upMaterial = new THREE.ShaderMaterial({
    uniforms: upUniforms,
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

  function draw(material: THREE.Material<THREE.MaterialEventMap>|THREE.Material<THREE.MaterialEventMap>[], target: THREE.WebGLRenderTarget<THREE.Texture<unknown,THREE.TextureEventMap>>|null) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCamera);
  }

  function setSize(width: number, height: number) {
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
    renderer.setRenderTarget(sceneTarget);
    renderer.clear();
    renderer.render(scene, camera);

    if (bloomEnabled) {
      downUniforms.uPrefilter.value = 1;
      downUniforms.tSource.value = sceneTarget.texture;
      downUniforms.uTexel.value.set(1 / sceneTarget.width, 1 / sceneTarget.height);
      draw(downMaterial, levels[0]);
      downUniforms.uPrefilter.value = 0;
      for (let index = 1; index < activeLevels; index++) {
        downUniforms.tSource.value = levels[index - 1].texture;
        downUniforms.uTexel.value.set(1 / levels[index - 1].width, 1 / levels[index - 1].height);
        draw(downMaterial, levels[index]);
      }
      for (let index = activeLevels - 1; index > 0; index--) {
        upUniforms.tSource.value = levels[index].texture;
        upUniforms.uTexel.value.set(1 / levels[index].width, 1 / levels[index].height);
        draw(upMaterial, levels[index - 1]);
      }
    }

    finalUniforms.uBloom.value = bloomEnabled ? strength : 0;
    draw(finalMaterial, null);
  }

  async function compile() {
    const programs: Array<[THREE.ShaderMaterial, THREE.Scene]> = [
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
    setBloomLevels(count: number) {
      activeLevels = Math.max(2, Math.min(BLOOM_LEVELS, count));
    },
    setBloomEnabled(value: boolean) {
      bloomEnabled = value;
    },
    setStrength(value: number) {
      strength = value;
    },
    dispose() {
      sceneTarget.dispose();
      levels.forEach((target) => target.dispose());
      quad.geometry.dispose();
      downMaterial.dispose();
      upMaterial.dispose();
      finalMaterial.dispose();
    }
  };
}
