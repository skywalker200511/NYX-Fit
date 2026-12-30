import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import figureUrl from '../src/assets/anatomical_figure.glb?url';
import release from '../release.json';

const instructions = {
  android: 'Download the APK, open it, and follow Android’s installation prompts.',
  iphone: 'Open NYX in Safari, tap Share, then Add to Home Screen.',
  desktop: 'Open NYX in Chrome or Edge, then select the install icon in the address bar.'
};
document.querySelectorAll('[data-device]').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('[data-device]').forEach((tab) => tab.setAttribute('aria-selected', String(tab === button)));
    document.querySelector('#install-instructions').textContent = instructions[button.dataset.device];
    const action = document.querySelector('#download-action');
    const android = button.dataset.device === 'android';
    document.querySelector('.release-file').hidden = !android;
    action.href = android ? `./downloads/${release.apk}` : './app/?install=1';
    action.toggleAttribute('download', android);
    if (android) action.download = release.apk;
    action.textContent = android ? `Download APK ${release.version} ↓` : 'Open NYX ↗';
  });
});

const host = document.querySelector('#figure');
const reset = document.querySelector('#reset-view');
let targetRotation = -0.18;
let currentRotation = targetRotation;
let dragging = false;
let lastX = 0;
host.tabIndex = 0;
reset.addEventListener('click', () => { targetRotation = -0.18; });
host.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  dragging = true;
  lastX = event.clientX;
  host.setPointerCapture(event.pointerId);
});
host.addEventListener('pointermove', (event) => {
  if (!dragging) return;
  targetRotation += (event.clientX - lastX) * 0.012;
  lastX = event.clientX;
});
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((name) => host.addEventListener(name, () => { dragging = false; }));
host.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    targetRotation += event.key === 'ArrowLeft' ? -0.3 : 0.3;
  }
});

try {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 100);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  host.appendChild(renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xf0eaff, 0x403153, 0.42));
  const key = new THREE.DirectionalLight(0xf5efff, 2.0);
  key.position.set(-3, 4, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xa98aff, 1.35);
  rim.position.set(3, 2, -3);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xb1a5ff, 0.42);
  fill.position.set(3, 0, 3);
  scene.add(fill);
  const pivot = new THREE.Group();
  scene.add(pivot);
  let frame = 0;
  const draw = () => {
    if (!frame) frame = requestAnimationFrame(render);
  };
  const render = () => {
    frame = 0;
    currentRotation += (targetRotation - currentRotation) * 0.14;
    pivot.rotation.y = currentRotation;
    renderer.render(scene, camera);
    if (Math.abs(targetRotation - currentRotation) > 0.001) draw();
  };
  host.addEventListener('pointermove', draw);
  host.addEventListener('keydown', draw);
  reset.addEventListener('click', draw);
  new GLTFLoader().load(figureUrl, (gltf) => {
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const scale = 2.38 / Math.max(size.x, size.y, size.z);
    model.scale.setScalar(scale);
    model.position.copy(center).multiplyScalar(-scale);
    pivot.add(model);
    draw();
  }, undefined, () => { host.classList.add('figure-unavailable'); });
  const resize = () => {
    const width = host.clientWidth || 1;
    const height = host.clientHeight || 1;
    const aspect = width / height;
    camera.aspect = aspect;
    const distance = Math.max(5.12, 2.9 / aspect);
    camera.position.set(0, 0.03, distance);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    draw();
  };
  new ResizeObserver(resize).observe(host);
  resize();
  draw();
} catch (error) {
  host.classList.add('figure-unavailable');
  host.textContent = '3D preview is unavailable on this device.';
  host.removeAttribute('tabindex');
  reset.hidden = true;
}
