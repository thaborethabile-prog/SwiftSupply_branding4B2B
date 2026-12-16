const fileInput = document.querySelector('#logo-file');
const secondFileInput = document.querySelector('#logo-file-secondary');
const secondUploadLabel = document.querySelector('#second-upload-label');
const uploadZone = document.querySelector('#upload-zone');
const uploadTitle = document.querySelector('#upload-title');
const uploadHint = document.querySelector('#upload-hint');
const mugWrap = document.querySelector('#mug-wrap');
const cupModel = document.querySelector('#cup-model');
const toast = document.querySelector('#toast');
let toastTimer;
let refreshTimer;
let logoImage = null;
let secondaryImage = null;
let primaryArtworkFile = null;
let secondaryArtworkFile = null;
let secondaryPlacement = 'back';
let selectedColor = '#ffffff';
let selectedPlacement = 'front';
let logoScale = 1;
let modelLoaded = false;
let glbData = null;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

function readGlb() {
  return fetch(window.CUP_MODEL_DATA).then(r => r.arrayBuffer()).then(buffer => {
    const view = new DataView(buffer);
    const jsonLength = view.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)));
    const binaryStart = 28 + jsonLength;
    const readAccessor = index => {
      const accessor = json.accessors[index];
      const bufferView = json.bufferViews[accessor.bufferView];
      const offset = binaryStart + (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
      const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
      const Type = accessor.componentType === 5125 ? Uint32Array : accessor.componentType === 5123 ? Uint16Array : Float32Array;
      return new Type(buffer, offset, accessor.count * components);
    };
    const primitive = json.meshes[0].primitives[0];
    const imageRef = json.images[0];
    const imageView = json.bufferViews[imageRef.bufferView];
    const imageOffset = binaryStart + (imageView.byteOffset || 0);
    const blob = new Blob([buffer.slice(imageOffset, imageOffset + imageView.byteLength)], { type: imageRef.mimeType });
    const image = new Image();
    image.src = URL.createObjectURL(blob);
    return image.decode().then(() => ({
      positions: readAccessor(primitive.attributes.POSITION),
      normals: readAccessor(primitive.attributes.NORMAL),
      uvs: readAccessor(primitive.attributes.TEXCOORD_0),
      indices: readAccessor(primitive.indices),
      image
    }));
  });
}

function interpolate(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t };
}
function clipPolygon(poly, axis, boundary, greater) {
  const result = [];
  if (!poly.length) return result;
  const inside = p => greater ? p[axis] >= boundary : p[axis] <= boundary;
  let previous = poly[poly.length - 1];
  for (const current of poly) {
    const pin = inside(previous), cin = inside(current);
    if (pin !== cin) result.push(interpolate(previous, current, (boundary - previous[axis]) / (current[axis] - previous[axis])));
    if (cin) result.push(current);
    previous = current;
  }
  return result;
}
function clipToPrintArea(poly, bounds) {
  poly = clipPolygon(poly, 'x', bounds.left, true);
  poly = clipPolygon(poly, 'x', bounds.right, false);
  poly = clipPolygon(poly, 'y', bounds.bottom, true);
  return clipPolygon(poly, 'y', bounds.top, false);
}
function affine(source, target) {
  const [p0, p1, p2] = source, [q0, q1, q2] = target;
  const det = p0.x * (p1.y - p2.y) + p1.x * (p2.y - p0.y) + p2.x * (p0.y - p1.y);
  if (Math.abs(det) < 1e-8) return null;
  const a = (q0.x * (p1.y - p2.y) + q1.x * (p2.y - p0.y) + q2.x * (p0.y - p1.y)) / det;
  const c = (q0.x * (p2.x - p1.x) + q1.x * (p0.x - p2.x) + q2.x * (p1.x - p0.x)) / det;
  const e = (q0.x * (p1.x * p2.y - p2.x * p1.y) + q1.x * (p2.x * p0.y - p0.x * p2.y) + q2.x * (p0.x * p1.y - p1.x * p0.y)) / det;
  const b = (q0.y * (p1.y - p2.y) + q1.y * (p2.y - p0.y) + q2.y * (p0.y - p1.y)) / det;
  const d = (q0.y * (p2.x - p1.x) + q1.y * (p0.x - p2.x) + q2.y * (p1.x - p0.x)) / det;
  const f = (q0.y * (p1.x * p2.y - p2.x * p1.y) + q1.y * (p2.x * p0.y - p0.x * p2.y) + q2.y * (p0.x * p1.y - p1.x * p0.y)) / det;
  return [a, b, c, d, e, f];
}

function makeLogoCanvas(artwork = logoImage) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (artwork) {
    const ratio = Math.min(480 / artwork.width, 288 / artwork.height);
    const w = artwork.width * ratio, h = artwork.height * ratio;
    ctx.drawImage(artwork, (512 - w) / 2, (320 - h) / 2, w, h);
  } else {
    ctx.fillStyle = '#54725d'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '800 76px Manrope, sans-serif';
    ctx.fillText('YOUR', 256, 137); ctx.fillText('BRAND', 256, 207);
  }
  return canvas;
}

function stampSurface(ctx, logo, axis, direction, width, height) {
  const centerY = 0.115;
  const printW = width * logoScale;
  const printH = height * logoScale;
  const bounds = { left: -printW / 2, right: printW / 2, bottom: centerY - printH / 2, top: centerY + printH / 2 };
  const { positions, normals, uvs, indices } = glbData;
  const texW = ctx.canvas.width, texH = ctx.canvas.height;
  for (let i = 0; i < indices.length; i += 3) {
    const ids = [indices[i], indices[i + 1], indices[i + 2]];
    const normalIndex = axis === 'z' ? 2 : 0;
    const normal = (normals[ids[0] * 3 + normalIndex] + normals[ids[1] * 3 + normalIndex] + normals[ids[2] * 3 + normalIndex]) / 3 * direction;
    if (normal < 0.25) continue;
    const centerX = (positions[ids[0] * 3] + positions[ids[1] * 3] + positions[ids[2] * 3]) / 3;
    const centerZ = (positions[ids[0] * 3 + 2] + positions[ids[1] * 3 + 2] + positions[ids[2] * 3 + 2]) / 3;
    const radialDistance = Math.hypot(centerX, centerZ);
    const radialNormal = ((normals[ids[0] * 3] + normals[ids[1] * 3] + normals[ids[2] * 3]) * centerX +
      (normals[ids[0] * 3 + 2] + normals[ids[1] * 3 + 2] + normals[ids[2] * 3 + 2]) * centerZ) / 3 / Math.max(radialDistance, 0.001);
    // This model's front wall reaches farther from its origin than the side and
    // back walls. The handle extends beyond the tighter side/back wall radius.
    const wallLimit = axis === 'z' && direction > 0 ? 0.52 : 0.43;
    if (radialDistance > wallLimit || radialNormal < 0.35) continue;
    const sideCenterOffset = axis === 'x' ? 0.12 : 0;
    const tri = ids.map(id => ({
      x: axis === 'z' ? positions[id * 3] * direction : (positions[id * 3 + 2] - sideCenterOffset) * -direction,
      y: positions[id * 3 + 1],
      u: uvs[id * 2], v: uvs[id * 2 + 1]
    }));
    const clipped = clipToPrintArea(tri, bounds);
    if (clipped.length < 3) continue;
    const plane = tri.map(p => ({ x: (p.x - bounds.left) / printW * logo.width, y: (bounds.top - p.y) / printH * logo.height }));
    const texture = tri.map(p => ({ x: p.u * texW, y: p.v * texH }));
    const map = affine(plane, texture);
    if (!map) continue;
    ctx.save();
    ctx.beginPath();
    clipped.forEach((p, index) => {
      const tx = p.u * texW, ty = p.v * texH;
      if (index === 0) ctx.moveTo(tx, ty); else ctx.lineTo(tx, ty);
    });
    ctx.closePath(); ctx.clip();
    ctx.setTransform(...map);
    ctx.drawImage(logo, 0, 0);
    ctx.restore();
  }
}

function stampPlacement(ctx, logo, placement, placementFaces, dimensions) {
  const faces = placementFaces[placement];
  if (!faces) throw new Error('Unknown print placement: ' + placement);
  faces.forEach(([axis, direction]) => stampSurface(ctx, logo, axis, direction, ...dimensions));
}

function createPrintTextureDataURL() {
  if (!glbData) return null;
  const canvas = document.createElement('canvas');
  canvas.width = glbData.image.width; canvas.height = glbData.image.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(glbData.image, 0, 0);
  ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = selectedColor; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.globalCompositeOperation = 'source-over';
  const logo = makeLogoCanvas(logoImage);
  const dimensions = [0.39, 0.27];
  const placementFaces = {
    front: [['z', 1]], back: [['z', -1]], left: [['x', -1]], right: [['x', 1]],
    frontBack: [['z', 1], ['z', -1]], leftRight: [['x', -1], ['x', 1]]
  };
  stampPlacement(ctx, logo, selectedPlacement, placementFaces, dimensions);
  if (secondaryImage) stampPlacement(ctx, makeLogoCanvas(secondaryImage), secondaryPlacement, placementFaces, dimensions);
  return canvas.toDataURL('image/png');
}

async function applyPrintTextureTo(viewer, textureData) {
  const texture = await viewer.createTexture(textureData);
  const baseTexture = viewer.model?.materials?.[0]?.pbrMetallicRoughness.baseColorTexture;
  if (!baseTexture) throw new Error('The mug material has no base colour texture.');
  baseTexture.setTexture(texture);
}

async function renderPrintTexture() {
  if (!modelLoaded || !glbData) return false;
  try {
    await applyPrintTextureTo(cupModel, createPrintTextureDataURL());
    return true;
  } catch (error) { console.error(error); showToast('Could not apply the print texture to this model.'); return false; }
}
const placementNames = { front: 'front', back: 'back', left: 'left side', right: 'right side', frontBack: 'front + back', leftRight: 'left + right sides' };
const placementAngles = { front: -15, back: 165, left: -90, right: 90, frontBack: -15, leftRight: 90 };
const singlePlacements = ['front', 'back', 'left', 'right'];
function getPlacementSummary() {
  return secondaryImage
    ? `Print locations: ${placementNames[selectedPlacement]} + ${placementNames[secondaryPlacement]}`
    : `Print location: ${placementNames[selectedPlacement]}`;
}
function updatePlacementControls() {
  if (secondaryImage && selectedPlacement === secondaryPlacement) {
    secondaryPlacement = singlePlacements.find(side => side !== selectedPlacement);
  }
  document.querySelectorAll('.placement-options [data-placement]').forEach(button => {
    const paired = button.dataset.placement === 'frontBack' || button.dataset.placement === 'leftRight';
    button.disabled = !!secondaryImage && paired;
    button.title = button.disabled ? 'Remove the second design to use paired placements.' : '';
    button.classList.toggle('chosen', button.dataset.placement === selectedPlacement);
    button.setAttribute('aria-pressed', String(button.dataset.placement === selectedPlacement));
  });
  document.querySelectorAll('.secondary-side-options [data-secondary-placement]').forEach(button => {
    const side = button.dataset.secondaryPlacement;
    button.disabled = side === selectedPlacement;
    button.classList.toggle('chosen', side === secondaryPlacement);
    button.setAttribute('aria-pressed', String(side === secondaryPlacement));
  });
}
function scheduleTexture() {
  clearTimeout(refreshTimer);
  const status = document.querySelector('#placement-status');
  if (!modelLoaded || !glbData) { status.textContent = `Loading print area for ${placementNames[selectedPlacement]}â€¦`; return; }
  status.textContent = `Applying ${placementNames[selectedPlacement]}â€¦`;
  refreshTimer = setTimeout(async () => {
    const applied = await renderPrintTexture();
    status.textContent = applied ? getPlacementSummary() : 'Print could not be applied';
  }, 130);
}

cupModel.src = window.CUP_MODEL_DATA;
cupModel.addEventListener('load', async () => {
  modelLoaded = true; mugWrap.hidden = true;
  updateExportControls();
  try {
    glbData = await readGlb();
    const applied = await renderPrintTexture();
    document.querySelector('#placement-status').textContent = applied ? getPlacementSummary() : 'Print could not be applied';
    updateExportControls();
  }
  catch (error) { console.error(error); showToast('Could not prepare the model texture.'); }
});
cupModel.addEventListener('error', () => showToast('The 3D cup could not load. Check your internet connection and refresh.'));

function decodeArtwork(file) {
  if (!file) return Promise.resolve(null);
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { showToast('Please choose a PNG, JPG or WebP image.'); return Promise.resolve(null); }
  if (file.size > 12 * 1024 * 1024) { showToast('That file is over 12 MB. Choose a smaller logo.'); return Promise.resolve(null); }
  const image = new Image(); image.src = URL.createObjectURL(file);
  return image.decode().then(() => image).catch(() => { showToast('That image could not be opened.'); return null; });
}
async function setPrimaryArtwork(file) {
  const image = await decodeArtwork(file);
  if (!image) return;
  logoImage = image;
  primaryArtworkFile = file;
  uploadTitle.textContent = file.name;
  uploadHint.textContent = 'Click to replace';
  secondFileInput.disabled = false;
  secondUploadLabel.classList.remove('disabled');
  secondUploadLabel.setAttribute('aria-disabled', 'false');
  document.querySelector('#second-upload-hint').textContent = 'Optional Â· choose a different side';
  scheduleTexture();
  window.SwiftBackend?.markDesignChanged();
  showToast('Logo wrapped onto the cup surface.');
}
fileInput.addEventListener('change', e => setPrimaryArtwork(e.target.files[0]));
secondFileInput.addEventListener('change', async e => {
  const file = e.target.files[0];
  const image = await decodeArtwork(file);
  if (!image) return;
  const pairedPlacement = selectedPlacement;
  if (selectedPlacement === 'frontBack') { selectedPlacement = 'front'; secondaryPlacement = 'back'; }
  else if (selectedPlacement === 'leftRight') { selectedPlacement = 'left'; secondaryPlacement = 'right'; }
  else secondaryPlacement = singlePlacements.find(side => side !== selectedPlacement) || 'back';
  secondaryImage = image;
  secondaryArtworkFile = file;
  document.querySelector('#second-design-name').textContent = file.name;
  document.querySelector('#second-upload-title').textContent = 'Replace second design';
  document.querySelector('#second-upload-hint').textContent = file.name;
  document.querySelector('#second-design-panel').hidden = false;
  updatePlacementControls();
  updateExportControls();
  window.SwiftBackend?.markDesignChanged();
  cupModel.cameraOrbit = `${placementAngles[selectedPlacement]}deg 75deg 2.2m`;
  scheduleTexture();
  showToast(pairedPlacement === selectedPlacement ? 'Second design added on a separate side.' : 'Second design added. Paired placements are disabled.');
});
document.querySelector('#remove-second-design').addEventListener('click', () => {
  secondaryImage = null;
  secondaryArtworkFile = null;
  secondaryPlacement = 'back';
  secondFileInput.value = '';
  document.querySelector('#second-design-panel').hidden = true;
  document.querySelector('#second-upload-title').textContent = 'Add a different design for another side';
  document.querySelector('#second-upload-hint').textContent = 'Optional Â· choose a different side';
  updatePlacementControls();
  updateExportControls();
  window.SwiftBackend?.markDesignChanged();
  scheduleTexture();
});
uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('dragover'); });
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
uploadZone.addEventListener('drop', e => { e.preventDefault(); uploadZone.classList.remove('dragover'); setPrimaryArtwork(e.dataTransfer.files[0]); });

const finishes = { white: '#ffffff', ivory: '#f2ecdf', sage: '#aebcaa', ink: '#33413c', clay: '#c7876d' };
document.querySelectorAll('.swatch').forEach(button => button.addEventListener('click', () => {
  document.querySelector('.swatch.selected')?.classList.remove('selected'); button.classList.add('selected');
  selectedColor = finishes[button.dataset.color];
  const mat = cupModel.model?.materials?.[0];
  mat?.pbrMetallicRoughness.setBaseColorFactor([1, 1, 1, 1]);
  window.SwiftBackend?.markDesignChanged();
  scheduleTexture();
}));
document.querySelectorAll('.segmented button').forEach(button => button.addEventListener('click', () => {
  selectedPlacement = button.dataset.placement;
  window.SwiftBackend?.markDesignChanged();
  updatePlacementControls();
  updateExportControls();
  cupModel.cameraOrbit = `${placementAngles[selectedPlacement]}deg 75deg 2.2m`;
  scheduleTexture();
}));
document.querySelectorAll('.secondary-side-options [data-secondary-placement]').forEach(button => button.addEventListener('click', () => {
  if (!secondaryImage || button.dataset.secondaryPlacement === selectedPlacement) return;
  secondaryPlacement = button.dataset.secondaryPlacement;
  window.SwiftBackend?.markDesignChanged();
  updatePlacementControls();
  updateExportControls();
  cupModel.cameraOrbit = `${placementAngles[secondaryPlacement]}deg 75deg 2.2m`;
  scheduleTexture();
}));
document.querySelector('#logo-size').addEventListener('input', e => {
  const value = Number(e.target.value);
  // Keep Small at its previous size, then give the upper half of the slider
  // more range so Large can use almost the full printable cup panel.
  logoScale = value <= 100 ? 0.6 + (value - 60) * 0.01 : 1 + (value - 100) / 30;
  document.querySelector('#size-value').textContent = value < 83 ? 'Small' : value > 112 ? 'Large' : 'Medium';
  window.SwiftBackend?.markDesignChanged();
  scheduleTexture();
});
document.querySelector('#reset-view').addEventListener('click', () => { cupModel.cameraOrbit = '-15deg 75deg 2.2m'; });
document.querySelector('#fullscreen').addEventListener('click', () => document.querySelector('.preview-card').classList.toggle('expanded'));
document.querySelector('.icon-button').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href); showToast('Studio link copied. Your design is ready to share.'); }
  catch { showToast('Your design is ready to share.'); }
});
document.querySelector('#continue-button').addEventListener('click', () => {
  if (window.SwiftBackend) window.SwiftBackend.startQuoteRequest();
  else document.querySelector('#order-dialog').showModal();
});
const quantityInput = document.querySelector('#order-quantity');
function updateEstimate() {
  const quantity = Math.max(20, Number(quantityInput.value) || 20); quantityInput.value = quantity;
  const unit = quantity >= 100 ? 92 : quantity >= 50 ? 108 : 125;
  document.querySelector('#estimate').textContent = `R${(unit * quantity).toLocaleString('en-ZA')}`;
  document.querySelector('#unit-estimate').textContent = `R${unit} / mug Â· estimated`;
}
quantityInput.addEventListener('input', updateEstimate);
document.querySelector('#order-form').addEventListener('submit', e => {
  e.preventDefault();
  window.SwiftBackend?.submitQuoteRequest(e);
});
document.querySelector('#close-dialog').addEventListener('click', () => document.querySelector('#order-dialog').close());
updateEstimate();
updatePlacementControls();
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelector('.preview-card').classList.remove('expanded'); });

const studioPage = document.querySelector('#studio');
const catalogPage = document.querySelector('#catalog-view');
const navToggle = document.querySelector('#nav-toggle');
const primaryNav = document.querySelector('#primary-nav');
const catalogData = window.SWIFT_CATALOG;
const exportModel = document.querySelector('#export-model');
const exportActions = document.querySelector('#export-actions');
const exportAllButton = document.querySelector('#download-all-mockups');
const exportStatus = document.querySelector('#export-status');
let exportModelLoaded = false;
let exportModelPromise = null;
let exportingMockups = false;

const printSideLabels = { front: 'Front', back: 'Back', left: 'Left side', right: 'Right side' };

function getExportViews() {
  const sides = selectedPlacement === 'frontBack' ? ['front', 'back']
    : selectedPlacement === 'leftRight' ? ['left', 'right']
    : [selectedPlacement];
  if (secondaryImage) sides.push(secondaryPlacement);
  return [...new Set(sides)].map(side => ({
    side,
    label: printSideLabels[side],
    angle: placementAngles[side]
  }));
}

function updateExportControls() {
  const views = getExportViews();
  const ready = modelLoaded && !!glbData;
  exportActions.innerHTML = views.map(view => `<button class="export-view" type="button" data-export-side="${view.side}" ${!ready || exportingMockups ? 'disabled' : ''}>Download ${view.label.toLowerCase()} PNG</button>`).join('');
  exportActions.querySelectorAll('[data-export-side]').forEach(button => button.addEventListener('click', () => {
    const view = views.find(item => item.side === button.dataset.exportSide);
    if (view) downloadMockup(view);
  }));
  exportAllButton.hidden = views.length < 2;
  exportAllButton.disabled = !ready || exportingMockups || views.length < 2;
  if (!ready) exportStatus.textContent = 'Preparing the 3D previewâ€¦';
  else if (!exportingMockups) exportStatus.textContent = views.length === 1 ? 'One print view is ready to download.' : `${views.length} print views are ready to download.`;
}

function setExportBusy(isBusy, message) {
  exportingMockups = isBusy;
  exportStatus.textContent = message;
  exportActions.querySelectorAll('button').forEach(button => { button.disabled = isBusy || !modelLoaded || !glbData; });
  exportAllButton.disabled = isBusy || !modelLoaded || !glbData || getExportViews().length < 2;
}

function ensureExportModelLoaded() {
  if (exportModelLoaded) return Promise.resolve();
  if (exportModelPromise) return exportModelPromise;
  exportModelPromise = new Promise((resolve, reject) => {
    const onLoad = () => {
      exportModel.removeEventListener('load', onLoad);
      exportModel.removeEventListener('error', onError);
      exportModelLoaded = true;
      resolve();
    };
    const onError = () => {
      exportModel.removeEventListener('load', onLoad);
      exportModel.removeEventListener('error', onError);
      exportModelPromise = null;
      reject(new Error('The export model could not be loaded.'));
    };
    exportModel.addEventListener('load', onLoad, { once: true });
    exportModel.addEventListener('error', onError, { once: true });
    exportModel.src = window.CUP_MODEL_DATA;
  });
  return exportModelPromise;
}

function nextRenderFrame() {
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function blobToImage(blob) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(blob);
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('The rendered mockup could not be decoded.')); };
    image.src = url;
  });
}

async function renderExportImage(view) {
  await ensureExportModelLoaded();
  exportModel.cameraOrbit = `${view.angle}deg 75deg 2.2m`;
  exportModel.jumpCameraToGoal?.();
  await nextRenderFrame();
  if (typeof exportModel.toBlob !== 'function') throw new Error('PNG export is not available in this browser.');
  const sceneBlob = await exportModel.toBlob({ mimeType: 'image/png', idealAspect: true });
  if (!sceneBlob) throw new Error('The 3D renderer did not return an image.');
  const sceneImage = await blobToImage(sceneBlob);
  const canvas = document.createElement('canvas');
  canvas.width = sceneImage.naturalWidth || sceneImage.width;
  canvas.height = sceneImage.naturalHeight || sceneImage.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f7f8f5';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const scale = Math.min(canvas.width * 0.92 / sceneImage.width, canvas.height * 0.92 / sceneImage.height);
  const width = sceneImage.width * scale;
  const height = sceneImage.height * scale;
  ctx.drawImage(sceneImage, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The PNG image could not be encoded.')), 'image/png'));
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function makeMockupFilename(side) {
  return `swift-supply-everyday-ceramic-mug-${side}.png`;
}

function concatBytes(chunks) {
  const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Uint8Array(size);
  let offset = 0;
  chunks.forEach(chunk => { result.set(chunk, offset); offset += chunk.length; });
  return result;
}

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}

async function createZip(files) {
  const encoder = new TextEncoder();
  const localChunks = [];
  const centralChunks = [];
  let localOffset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = new Uint8Array(await file.blob.arrayBuffer());
    const checksum = crc32(data);
    const localHeader = new Uint8Array(30 + name.length);
    const local = new DataView(localHeader.buffer);
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, 0, true); local.setUint16(12, 0, true);
    local.setUint32(14, checksum, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true); localHeader.set(name, 30);
    localChunks.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + name.length);
    const central = new DataView(centralHeader.buffer);
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true); central.setUint16(10, 0, true); central.setUint16(12, 0, true); central.setUint16(14, 0, true);
    central.setUint32(16, checksum, true); central.setUint32(20, data.length, true); central.setUint32(24, data.length, true);
    central.setUint16(28, name.length, true); central.setUint16(30, 0, true); central.setUint16(32, 0, true);
    central.setUint16(34, 0, true); central.setUint16(36, 0, true); central.setUint32(38, 0, true);
    central.setUint32(42, localOffset, true); centralHeader.set(name, 46); centralChunks.push(centralHeader);
    localOffset += localHeader.length + data.length;
  }
  const centralDirectory = concatBytes(centralChunks);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true); endView.setUint16(4, 0, true); endView.setUint16(6, 0, true);
  endView.setUint16(8, files.length, true); endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralDirectory.length, true); endView.setUint32(16, localOffset, true); endView.setUint16(20, 0, true);
  return new Blob([concatBytes(localChunks), centralDirectory, end], { type: 'application/zip' });
}

async function generateMockupFiles(views) {
  const textureData = createPrintTextureDataURL();
  if (!textureData) throw new Error('The print texture is not ready.');
  await ensureExportModelLoaded();
  await applyPrintTextureTo(exportModel, textureData);
  const files = [];
  for (const view of views) {
    exportStatus.textContent = `Rendering ${view.label.toLowerCase()} viewâ€¦`;
    files.push({ name: makeMockupFilename(view.side), blob: await renderExportImage(view) });
  }
  return files;
}

async function downloadMockup(view) {
  if (exportingMockups || !modelLoaded || !glbData) return;
  setExportBusy(true, `Rendering ${view.label.toLowerCase()} viewâ€¦`);
  try {
    const [file] = await generateMockupFiles([view]);
    downloadBlob(file.blob, file.name);
    setExportBusy(false, `${view.label} PNG downloaded.`);
  } catch (error) {
    console.error(error);
    setExportBusy(false, 'Could not export this view. Refresh and try again.');
    showToast('The mockup could not be exported.');
  }
}

exportAllButton.addEventListener('click', async () => {
  const views = getExportViews();
  if (exportingMockups || !modelLoaded || !glbData || views.length < 2) return;
  setExportBusy(true, 'Rendering all print viewsâ€¦');
  try {
    const files = await generateMockupFiles(views);
    const archive = await createZip(files);
    downloadBlob(archive, 'swift-supply-everyday-ceramic-mug-mockups.zip');
    setExportBusy(false, `${files.length} PNG mockups downloaded in a ZIP file.`);
  } catch (error) {
    console.error(error);
    setExportBusy(false, 'Could not export all views. Refresh and try again.');
    showToast('The mockups could not be exported.');
  }
});
updateExportControls();

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function getCategory(id) {
  return catalogData.categories.find(category => category.id === id);
}

function getProduct(id) {
  return catalogData.products.find(product => product.id === id && product.availability !== 'unpublished');
}

function productStatus(product) {
  if (product.availability === 'customizable') return '3D customization available';
  if (product.availability === 'quote-only') return 'Quotation only';
  return 'Coming soon';
}

function productCard(product) {
  const category = getCategory(product.category);
  const label = product.availability === 'customizable' ? '3D preview available' : 'Product preview coming soon';
  const action = product.availability === 'customizable' ? 'View product' : 'Product details';
  return `<article class="catalog-card">
    <div class="catalog-thumb" aria-hidden="true"><span class="catalog-thumb-mark">${product.availability === 'customizable' ? '3D' : 'S'}</span><span class="catalog-thumb-label">${label}</span></div>
    <div class="catalog-card-body"><p class="catalog-card-kicker">${escapeHTML(category?.name || 'Swift Supply')}</p>
      <h3>${escapeHTML(product.name)}</h3><span class="availability-chip" data-status="${escapeHTML(product.availability)}">${escapeHTML(productStatus(product))}</span>
      <a class="card-link" href="#product/${encodeURIComponent(product.id)}">${action}<span aria-hidden="true">â†’</span></a>
    </div>
  </article>`;
}

function renderCatalog(categoryId = null) {
  const visibleProducts = catalogData.products.filter(product => product.availability !== 'unpublished');
  const category = categoryId ? getCategory(categoryId) : null;
  if (categoryId && !category) {
    location.hash = '#catalog';
    return;
  }

  if (!category) {
    const categoryCards = catalogData.categories.map(item => {
      const count = visibleProducts.filter(product => product.category === item.id).length;
      return `<a class="category-card" href="#catalog/${encodeURIComponent(item.id)}"><span>${String(count).padStart(2, '0')} products</span><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(item.summary)}</small></a>`;
    }).join('');
    const mug = visibleProducts.find(product => product.availability === 'customizable');
    const featured = mug ? `<section><div class="catalog-section-heading"><div><h2>Ready to customize</h2><p>The live 3D product studio is available for this item.</p></div></div><div class="catalog-grid">${productCard(mug)}</div></section>` : '';
    catalogPage.innerHTML = `<div class="catalog-shell">
      <header class="catalog-intro"><div><span class="eyebrow"><span class="eyebrow-dot"></span> SWIFT SUPPLY CATALOGUE</span><h1>Products for your brand.</h1><p>Browse corporate merchandise and custom packaging. Each listing shows whether a product can be customized today or is still being prepared.</p></div><div class="catalog-count">${visibleProducts.length} listed products</div></header>
      <section aria-labelledby="categories-heading"><div class="catalog-section-heading"><div><h2 id="categories-heading">Browse categories</h2><p>Choose a range to see its current product listings.</p></div></div><div class="category-grid">${categoryCards}</div></section>
      ${featured}
      <p class="catalog-page-footer">Only the ceramic mug currently has a tested 3D customizer. Other products are listed as coming soon until product details, print options and any required model are confirmed.</p>
    </div>`;
    document.title = 'Products | Swift Supply';
    return;
  }

  const products = visibleProducts.filter(product => product.category === category.id);
  const isPackaging = category.id === 'custom-packaging';
  catalogPage.innerHTML = `<div class="catalog-shell">
    <a class="catalog-back" href="#catalog">â† All products</a>
    <header class="catalog-intro"><div><span class="eyebrow"><span class="eyebrow-dot"></span> ${isPackaging ? 'CUSTOM PACKAGING' : 'PRODUCT CATEGORY'}</span><h1>${escapeHTML(category.name)}.</h1><p>${escapeHTML(category.summary)} ${isPackaging ? 'Packaging materials, dimensions and printing requirements will be confirmed for each enquiry.' : ''}</p></div><div class="catalog-count">${products.length} listed products</div></header>
    <section aria-label="${escapeHTML(category.name)} products"><div class="catalog-grid">${products.map(productCard).join('') || '<p class="catalog-empty">No products are published in this category yet.</p>'}</div></section>
    <p class="catalog-page-footer">Coming soon listings are not currently orderable. Product availability and specifications will be updated as they are confirmed.</p>
  </div>`;
  document.title = `${category.name} | Swift Supply`;
}

function renderProduct(productId) {
  const product = getProduct(productId);
  if (!product) {
    location.hash = '#catalog';
    return;
  }
  const category = getCategory(product.category);
  const isCustomizable = product.availability === 'customizable';
  const specs = (product.specifications || []).map(spec => `<span>${escapeHTML(spec)}</span>`).join('');
  const panelTitle = isCustomizable ? 'Start your design' : product.availability === 'quote-only' ? 'Quotation only' : 'This product is coming soon';
  const panelBody = isCustomizable
    ? `Minimum order ${product.minimumOrder} units. Preview the supplied model in the studio, then continue to the quote form.`
    : 'We are preparing confirmed product information and branding options for this listing. It is not available to order yet.';
  const action = isCustomizable
    ? '<a class="continue" href="#studio">Customize in 3D <span>â†’</span></a>'
    : `<a class="continue" href="#catalog/${encodeURIComponent(category.id)}">Browse ${escapeHTML(category.name)} <span>â†’</span></a>`;
  catalogPage.innerHTML = `<div class="catalog-shell product-detail">
    <a class="catalog-back" href="#catalog/${encodeURIComponent(category.id)}">â† ${escapeHTML(category.name)}</a>
    <div class="product-detail-layout"><section><span class="product-status" data-status="${escapeHTML(product.availability)}">${escapeHTML(productStatus(product))}</span>
      <h1>${escapeHTML(product.name)}.</h1><p>${escapeHTML(product.description || 'Product specifications, imagery and branding options have not been confirmed for this item yet.')}</p>
      ${specs ? `<div class="product-specs" aria-label="Known product specifications">${specs}</div>` : ''}
      ${isCustomizable ? '' : '<div class="coming-note"><strong>Availability is still being prepared.</strong><p>This page does not claim an unconfirmed model, product specification or print method.</p></div>'}
    </section><aside class="product-panel"><h2>${panelTitle}</h2><p>${panelBody}</p>${action}</aside></div>
    <p class="catalog-page-footer">${isCustomizable ? 'The design preview is available. Quote requests are not sent or saved by this prototype yet.' : 'We will add this product to the live range when its information and supply details are ready.'}</p>
  </div>`;
  document.title = `${product.name} | Swift Supply`;
}

function setActiveNavigation(route) {
  document.querySelectorAll('[data-nav-route]').forEach(link => link.classList.toggle('active', link.dataset.navRoute === route));
}

function showCurrentRoute() {
  const parts = decodeURIComponent(location.hash.slice(1) || 'studio').split('/');
  const [route, id] = parts;
  const quoteRoute = route === 'request-quote';
  const howRoute = route === 'how';
  const isCatalogRoute = route === 'catalog' || route === 'product';
  studioPage.hidden = isCatalogRoute;
  catalogPage.hidden = !isCatalogRoute;
  document.querySelector('.preview-card')?.classList.remove('expanded');
  primaryNav.classList.remove('is-open');
  navToggle.setAttribute('aria-expanded', 'false');

  if (route === 'product') {
    setActiveNavigation(id === 'everyday-ceramic-mug' ? 'catalog' : 'catalog');
    renderProduct(id);
  } else if (route === 'catalog') {
    setActiveNavigation(id === 'custom-packaging' ? 'packaging' : 'catalog');
    renderCatalog(id || null);
  } else {
    setActiveNavigation(howRoute ? 'how' : quoteRoute ? 'quote' : 'studio');
    document.title = 'Swift Supply â€” Corporate branded goods';
    if (quoteRoute && !document.querySelector('#order-dialog').open) {
      if (window.SwiftBackend) window.SwiftBackend.startQuoteRequest();
      else document.querySelector('#order-dialog').showModal();
    }
    if (howRoute) requestAnimationFrame(() => document.querySelector('#how')?.scrollIntoView({ behavior: 'smooth' }));
  }
  if (!howRoute) window.scrollTo({ top: 0, behavior: 'instant' });
}

navToggle.addEventListener('click', () => {
  const expanded = navToggle.getAttribute('aria-expanded') !== 'true';
  navToggle.setAttribute('aria-expanded', String(expanded));
  primaryNav.classList.toggle('is-open', expanded);
});
window.addEventListener('hashchange', showCurrentRoute);
showCurrentRoute();

