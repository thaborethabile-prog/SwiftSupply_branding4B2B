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

async function renderPrintTexture() {
  if (!modelLoaded || !glbData) return false;
  try {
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
    const texture = await cupModel.createTexture(canvas.toDataURL('image/png'));
    const material = cupModel.model?.materials?.[0];
    const baseTexture = material?.pbrMetallicRoughness.baseColorTexture;
    if (!baseTexture) throw new Error('The mug material has no base colour texture.');
    baseTexture.setTexture(texture);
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
  if (!modelLoaded || !glbData) { status.textContent = `Loading print area for ${placementNames[selectedPlacement]}…`; return; }
  status.textContent = `Applying ${placementNames[selectedPlacement]}…`;
  refreshTimer = setTimeout(async () => {
    const applied = await renderPrintTexture();
    status.textContent = applied ? getPlacementSummary() : 'Print could not be applied';
  }, 130);
}

cupModel.src = window.CUP_MODEL_DATA;
cupModel.addEventListener('load', async () => {
  modelLoaded = true; mugWrap.hidden = true;
  try {
    glbData = await readGlb();
    const applied = await renderPrintTexture();
    document.querySelector('#placement-status').textContent = applied ? getPlacementSummary() : 'Print could not be applied';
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
  uploadTitle.textContent = file.name;
  uploadHint.textContent = 'Click to replace';
  secondFileInput.disabled = false;
  secondUploadLabel.classList.remove('disabled');
  secondUploadLabel.setAttribute('aria-disabled', 'false');
  document.querySelector('#second-upload-hint').textContent = 'Optional · choose a different side';
  scheduleTexture();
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
  document.querySelector('#second-design-name').textContent = file.name;
  document.querySelector('#second-upload-title').textContent = 'Replace second design';
  document.querySelector('#second-upload-hint').textContent = file.name;
  document.querySelector('#second-design-panel').hidden = false;
  updatePlacementControls();
  cupModel.cameraOrbit = `${placementAngles[selectedPlacement]}deg 75deg 2.2m`;
  scheduleTexture();
  showToast(pairedPlacement === selectedPlacement ? 'Second design added on a separate side.' : 'Second design added. Paired placements are disabled.');
});
document.querySelector('#remove-second-design').addEventListener('click', () => {
  secondaryImage = null;
  secondaryPlacement = 'back';
  secondFileInput.value = '';
  document.querySelector('#second-design-panel').hidden = true;
  document.querySelector('#second-upload-title').textContent = 'Add a different design for another side';
  document.querySelector('#second-upload-hint').textContent = 'Optional · choose a different side';
  updatePlacementControls();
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
  scheduleTexture();
}));
document.querySelectorAll('.segmented button').forEach(button => button.addEventListener('click', () => {
  selectedPlacement = button.dataset.placement;
  updatePlacementControls();
  cupModel.cameraOrbit = `${placementAngles[selectedPlacement]}deg 75deg 2.2m`;
  scheduleTexture();
}));
document.querySelectorAll('.secondary-side-options [data-secondary-placement]').forEach(button => button.addEventListener('click', () => {
  if (!secondaryImage || button.dataset.secondaryPlacement === selectedPlacement) return;
  secondaryPlacement = button.dataset.secondaryPlacement;
  updatePlacementControls();
  cupModel.cameraOrbit = `${placementAngles[secondaryPlacement]}deg 75deg 2.2m`;
  scheduleTexture();
}));
document.querySelector('#logo-size').addEventListener('input', e => {
  const value = Number(e.target.value);
  // Keep Small at its previous size, then give the upper half of the slider
  // more range so Large can use almost the full printable cup panel.
  logoScale = value <= 100 ? 0.6 + (value - 60) * 0.01 : 1 + (value - 100) / 30;
  document.querySelector('#size-value').textContent = value < 83 ? 'Small' : value > 112 ? 'Large' : 'Medium';
  scheduleTexture();
});
document.querySelector('#reset-view').addEventListener('click', () => { cupModel.cameraOrbit = '-15deg 75deg 2.2m'; });
document.querySelector('#fullscreen').addEventListener('click', () => document.querySelector('.preview-card').classList.toggle('expanded'));
document.querySelector('.icon-button').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href); showToast('Studio link copied. Your design is ready to share.'); }
  catch { showToast('Your design is ready to share.'); }
});
document.querySelector('#continue-button').addEventListener('click', () => document.querySelector('#order-dialog').showModal());
const quantityInput = document.querySelector('#order-quantity');
function updateEstimate() {
  const quantity = Math.max(20, Number(quantityInput.value) || 20); quantityInput.value = quantity;
  const unit = quantity >= 100 ? 92 : quantity >= 50 ? 108 : 125;
  document.querySelector('#estimate').textContent = `R${(unit * quantity).toLocaleString('en-ZA')}`;
  document.querySelector('#unit-estimate').textContent = `R${unit} / mug · estimated`;
}
quantityInput.addEventListener('input', updateEstimate);
document.querySelector('#order-form').addEventListener('submit', e => { e.preventDefault(); document.querySelector('#order-dialog').close(); showToast('Thanks — your bulk quote request is ready.'); });
document.querySelector('#close-dialog').addEventListener('click', () => document.querySelector('#order-dialog').close());
updateEstimate();
updatePlacementControls();
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelector('.preview-card').classList.remove('expanded'); });
