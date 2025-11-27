/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// tslint:disable:organize-imports
// tslint:disable:ban-malformed-import-paths
// tslint:disable:no-new-decorators

import {LitElement, css, html} from 'lit';
import {customElement, property} from 'lit/decorators.js';
import {Analyser} from './analyser';

import * as THREE from 'three';
import {EXRLoader} from 'three/addons/loaders/EXRLoader.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {FXAAShader} from 'three/addons/shaders/FXAAShader.js';
import {fs as backdropFS, vs as backdropVS} from './backdrop-shader';
import {vs as sphereVS} from './sphere-shader';

/**
 * 3D live audio visual.
 */
@customElement('gdm-live-audio-visuals-3d')
export class GdmLiveAudioVisuals3D extends LitElement {
  private inputAnalyser!: Analyser;
  private outputAnalyser!: Analyser;
  private waveformAnalyser!: Analyser;
  private camera!: THREE.PerspectiveCamera;
  private backdrop!: THREE.Mesh;
  private composer!: EffectComposer;
  private sphere!: THREE.Mesh;
  private waveformLine!: THREE.Line;
  private waveformTexture!: THREE.DataTexture;
  private prevTime = 0;
  private rotation = new THREE.Vector3(0, 0, 0);

  @property({type: String}) sphereColor = '#000010';
  @property({type: String}) glowColor = '#4dafff';

  private _outputNode!: AudioNode;

  @property()
  set outputNode(node: AudioNode) {
    this._outputNode = node;
    this.outputAnalyser = new Analyser(this._outputNode);
    // Use a larger FFT size for the waveform to get smoother lines
    this.waveformAnalyser = new Analyser(this._outputNode, 2048);
  }

  get outputNode() {
    return this._outputNode;
  }

  private _inputNode!: AudioNode;

  @property()
  set inputNode(node: AudioNode) {
    this._inputNode = node;
    this.inputAnalyser = new Analyser(this._inputNode);
  }

  get inputNode() {
    return this._inputNode;
  }

  private canvas!: HTMLCanvasElement;

  static styles = css`
    canvas {
      width: 100% !important;
      height: 100% !important;
      position: absolute;
      inset: 0;
      image-rendering: pixelated;
    }
  `;

  connectedCallback() {
    super.connectedCallback();
  }

  private init() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x100c14);

    // Initialize Waveform Data Texture
    const dataSize = 2048;
    const data = new Uint8Array(dataSize).fill(128);
    this.waveformTexture = new THREE.DataTexture(
      data,
      dataSize,
      1,
      THREE.LuminanceFormat
    );
    this.waveformTexture.wrapS = THREE.RepeatWrapping;
    this.waveformTexture.wrapT = THREE.RepeatWrapping;
    this.waveformTexture.magFilter = THREE.LinearFilter;
    this.waveformTexture.minFilter = THREE.LinearFilter;
    this.waveformTexture.needsUpdate = true;

    const backdrop = new THREE.Mesh(
      new THREE.IcosahedronGeometry(10, 5),
      new THREE.RawShaderMaterial({
        uniforms: {
          resolution: {value: new THREE.Vector2(1, 1)},
          rand: {value: 0},
        },
        vertexShader: backdropVS,
        fragmentShader: backdropFS,
        glslVersion: THREE.GLSL3,
      }),
    );
    backdrop.material.side = THREE.BackSide;
    scene.add(backdrop);
    this.backdrop = backdrop;

    const camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / window.innerHeight,
      0.1,
      1000,
    );
    camera.position.set(2, -2, 5);
    this.camera = camera;

    const renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !true,
    });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio / 1);

    const geometry = new THREE.IcosahedronGeometry(1, 40); // Increased subdivision for smoother waveform

    new EXRLoader().load('piz_compressed.exr', (texture: THREE.Texture) => {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      const exrCubeRenderTarget = pmremGenerator.fromEquirectangular(texture);
      sphereMaterial.envMap = exrCubeRenderTarget.texture;
      sphere.visible = true;
    });

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();

    const sphereMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.sphereColor),
      metalness: 0.5,
      roughness: 0.1,
      emissive: new THREE.Color(this.sphereColor),
      emissiveIntensity: 1.5,
    });

    sphereMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.time = {value: 0};
      shader.uniforms.inputData = {value: new THREE.Vector4()};
      shader.uniforms.outputData = {value: new THREE.Vector4()};
      shader.uniforms.uGlowColor = {value: new THREE.Color(this.glowColor)};
      shader.uniforms.uWaveform = {value: this.waveformTexture};

      sphereMaterial.userData.shader = shader;

      shader.vertexShader = sphereVS;

      // Inject uniform
      shader.fragmentShader = 'uniform vec3 uGlowColor;\n' + shader.fragmentShader;

      // Use replace to inject code into the existing fragment shader.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        
        // Calculate view direction and normal in view space
        vec3 viewDir = normalize(vViewPosition);
        vec3 viewNormal = normalize(vNormal);
        
        // Fresnel Effect: Higher value at glancing angles (edges)
        // Using power of 2.0 to control the sharpness of the rim
        float fresnel = pow(1.0 - max(0.0, dot(viewDir, viewNormal)), 2.0);
        
        // Distance Effect: Calculate distance from camera
        float dist = length(vViewPosition);
        
        // Create a factor that increases as distance decreases (closer = brighter)
        float distFactor = 3.0 / (dist + 0.5); 
        
        // Add the glow to the total emissive radiance using the uniform color
        totalEmissiveRadiance += uGlowColor * fresnel * distFactor * 2.0;
        `,
      );
    };

    const sphere = new THREE.Mesh(geometry, sphereMaterial);
    scene.add(sphere);
    sphere.visible = false;

    this.sphere = sphere;

    // --- Waveform Ring Setup ---
    const segments = 256;
    const lineGeometry = new THREE.BufferGeometry();
    const linePositions = new Float32Array((segments + 1) * 3); // +1 to close the loop
    lineGeometry.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    
    const lineMaterial = new THREE.LineBasicMaterial({
        color: new THREE.Color(this.glowColor),
        transparent: true,
        opacity: 0.8,
    });
    
    this.waveformLine = new THREE.Line(lineGeometry, lineMaterial);
    scene.add(this.waveformLine);
    // ---------------------------

    const renderPass = new RenderPass(scene, camera);

    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      5,
      0.5,
      0,
    );

    const fxaaPass = new ShaderPass(FXAAShader);

    const composer = new EffectComposer(renderer);
    composer.addPass(renderPass);
    // composer.addPass(fxaaPass);
    composer.addPass(bloomPass);

    this.composer = composer;

    function onWindowResize() {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      const dPR = renderer.getPixelRatio();
      const w = window.innerWidth;
      const h = window.innerHeight;
      backdrop.material.uniforms.resolution.value.set(w * dPR, h * dPR);
      renderer.setSize(w, h);
      composer.setSize(w, h);
      fxaaPass.material.uniforms['resolution'].value.set(
        1 / (w * dPR),
        1 / (h * dPR),
      );
    }

    window.addEventListener('resize', onWindowResize);
    onWindowResize();

    this.animation();
  }

  private animation() {
    requestAnimationFrame(() => this.animation());

    this.inputAnalyser.update();
    this.outputAnalyser.update();

    // Update colors if they changed
    if (this.sphere) {
        const mat = this.sphere.material as THREE.MeshStandardMaterial;
        mat.color.set(this.sphereColor);
        mat.emissive.set(this.sphereColor);
        
        if (mat.userData.shader) {
             mat.userData.shader.uniforms.uGlowColor.value.set(this.glowColor);
        }
    }

    if (this.waveformLine) {
        (this.waveformLine.material as THREE.LineBasicMaterial).color.set(this.glowColor);
    }


    if (this.waveformAnalyser) {
        this.waveformAnalyser.update();
        
        // Update texture data
        const waveform = this.waveformAnalyser.waveform;
        this.waveformTexture.image.data.set(waveform);
        this.waveformTexture.needsUpdate = true;

        const positions = this.waveformLine.geometry.attributes.position.array as Float32Array;
        const segments = positions.length / 3 - 1;
        const radius = 2.0; // Base radius of the ring

        // Map waveform data to the circle
        for (let i = 0; i <= segments; i++) {
            // Get index in waveform array (circularly)
            const waveIndex = Math.floor(i / segments * waveform.length) % waveform.length;
            
            // Normalize 0-255 to -1 to 1
            const val = (waveform[waveIndex] / 128.0) - 1.0;
            
            // Amplify the effect
            const r = radius + val * 0.5;

            const angle = (i / segments) * Math.PI * 2;
            
            positions[i * 3] = Math.cos(angle) * r;
            positions[i * 3 + 1] = Math.sin(angle) * r;
            positions[i * 3 + 2] = 0; // Keep it flat in XY plane (or adjust for Z)
        }
        this.waveformLine.geometry.attributes.position.needsUpdate = true;
        
        // Slowly rotate the ring for visual flair
        this.waveformLine.rotation.z += 0.002;
    }

    const t = performance.now();
    const dt = (t - this.prevTime) / (1000 / 60);
    this.prevTime = t;
    const backdropMaterial = this.backdrop.material as THREE.RawShaderMaterial;
    const sphereMaterial = this.sphere.material as THREE.MeshStandardMaterial;

    backdropMaterial.uniforms.rand.value = Math.random() * 10000;

    if (sphereMaterial.userData.shader) {
      // Gentle pulse on base scale
      this.sphere.scale.setScalar(
        1 + (0.05 * this.outputAnalyser.data[1]) / 255,
      );

      const f = 0.001;
      this.rotation.x += (dt * f * 0.5 * this.outputAnalyser.data[1]) / 255;
      this.rotation.z += (dt * f * 0.5 * this.inputAnalyser.data[1]) / 255;
      this.rotation.y += (dt * f * 0.25 * this.inputAnalyser.data[2]) / 255;
      this.rotation.y += (dt * f * 0.25 * this.outputAnalyser.data[2]) / 255;

      const euler = new THREE.Euler(
        this.rotation.x,
        this.rotation.y,
        this.rotation.z,
      );
      const quaternion = new THREE.Quaternion().setFromEuler(euler);
      const vector = new THREE.Vector3(0, 0, 5);
      vector.applyQuaternion(quaternion);
      this.camera.position.copy(vector);
      this.camera.lookAt(this.sphere.position);

      sphereMaterial.userData.shader.uniforms.time.value +=
        (dt * 0.1 * this.outputAnalyser.data[0]) / 255;
      sphereMaterial.userData.shader.uniforms.inputData.value.set(
        (1 * this.inputAnalyser.data[0]) / 255,
        (0.1 * this.inputAnalyser.data[1]) / 255,
        (10 * this.inputAnalyser.data[2]) / 255,
        0,
      );
      sphereMaterial.userData.shader.uniforms.outputData.value.set(
        (2 * this.outputAnalyser.data[0]) / 255,
        (0.1 * this.outputAnalyser.data[1]) / 255,
        (10 * this.outputAnalyser.data[2]) / 255,
        0,
      );
    }

    this.composer.render();
  }

  protected firstUpdated() {
    this.canvas = (this as any).renderRoot.querySelector('canvas') as HTMLCanvasElement;
    this.init();
  }

  protected render() {
    return html`<canvas></canvas>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'gdm-live-audio-visuals-3d': GdmLiveAudioVisuals3D;
  }
}