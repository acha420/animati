const root = document.querySelector('.studio');
const saveUrl = root.dataset.saveUrl;
const projectId = root.dataset.projectId;
const initialData = JSON.parse(document.getElementById('project-data').textContent);
const csrf = document.cookie.split('; ').find(row => row.startsWith('csrftoken='))?.split('=')[1] || '';

const backgroundCanvas = document.getElementById('backgroundCanvas');
const drawingCanvas = document.getElementById('drawingCanvas');
const onionCanvas = document.getElementById('onionCanvas');
const overlayCanvas = document.getElementById('overlayCanvas');
const canvasShell = document.querySelector('.canvas-shell');
const backgroundCtx = backgroundCanvas.getContext('2d');
const ctx = drawingCanvas.getContext('2d', { willReadFrequently: true });
const onionCtx = onionCanvas.getContext('2d');
const overlayCtx = overlayCanvas.getContext('2d');
const framesEl = document.getElementById('frames');
const layersEl = document.getElementById('layers');
const ANIMATIV_MAGIC = 'ANIMATIV_PROJECT';
const ANIMATIV_VERSION = 1;

let state = normaliseProject(initialData);
let tool = 'brush';
let drawing = false;
let start = null;
let last = null;
let playTimer = null;
let history = [];
let future = [];
let autosaveTimer = null;
let lassoPath = [];
let selection = null;
let selectionClipboard = null;
let selectionMove = null;

function normaliseProject(data) {
  const project = structuredClone(data || {});
  project.width ||= 1280;
  project.height ||= 720;
  project.fps ||= 12;
  project.currentFrame ||= 0;
  project.currentLayer ||= 0;
  project.background ||= { type: 'none', data: '', fit: 'cover' };
  project.background.fit ||= 'cover';
  project.layers = project.layers?.length ? project.layers : [{ id: 'layer-1', name: 'Sketch', visible: true, locked: false, opacity: 1, blend: 'source-over' }];
  project.frames = project.frames?.length ? project.frames : [{ duration: 1, layers: { [project.layers[0].id]: '' } }];
  project.frames.forEach(frame => {
    frame.duration ||= 1;
    frame.layers ||= {};
    project.layers.forEach(layer => frame.layers[layer.id] ??= '');
  });
  return project;
}

function setCanvasSize() {
  [backgroundCanvas, drawingCanvas, onionCanvas, overlayCanvas].forEach(canvas => {
    canvas.width = state.width;
    canvas.height = state.height;
  });
  applyZoom();
}

function applyZoom() {
  const scale = Number(document.getElementById('zoom').value) / 100;
  const width = `${state.width * scale}px`;
  const height = `${state.height * scale}px`;
  [backgroundCanvas, drawingCanvas, onionCanvas, overlayCanvas].forEach(canvas => {
    canvas.style.width = width;
    canvas.style.height = height;
  });
  canvasShell.style.minWidth = `${state.width * scale + 90}px`;
}

function activeFrame() {
  return state.frames[state.currentFrame];
}

function activeLayer() {
  return state.layers[state.currentLayer];
}

function getLayerData(frameIndex = state.currentFrame, layerId = activeLayer().id) {
  return state.frames[frameIndex]?.layers[layerId] || '';
}

function setLayerData(dataUrl) {
  activeFrame().layers[activeLayer().id] = dataUrl;
}

function loadImage(dataUrl) {
  return new Promise(resolve => {
    if (!dataUrl) return resolve(null);
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

async function renderComposite(targetCtx, frameIndex = state.currentFrame, onion = false) {
  targetCtx.clearRect(0, 0, state.width, state.height);
  targetCtx.save();
  for (const layer of state.layers) {
    if (!layer.visible) continue;
    const image = await loadImage(getLayerData(frameIndex, layer.id));
    if (!image) continue;
    targetCtx.globalAlpha = onion ? .22 : layer.opacity;
    targetCtx.globalCompositeOperation = layer.blend || 'source-over';
    targetCtx.drawImage(image, 0, 0);
  }
  targetCtx.restore();
}

async function renderFrameWithBackground(targetCtx, frameIndex = state.currentFrame) {
  targetCtx.clearRect(0, 0, state.width, state.height);
  await renderBackground(targetCtx);
  await renderComposite(targetCtx, frameIndex);
}

async function renderBackground(targetCtx) {
  targetCtx.fillStyle = '#ffffff';
  targetCtx.fillRect(0, 0, state.width, state.height);
  if (!state.background || state.background.type !== 'image' || !state.background.data) return;
  const image = await loadImage(state.background.data);
  if (!image) return;
  const rect = backgroundDrawRect(image, state.background.fit);
  targetCtx.save();
  targetCtx.globalAlpha = 1;
  targetCtx.globalCompositeOperation = 'source-over';
  targetCtx.drawImage(image, rect.x, rect.y, rect.width, rect.height);
  targetCtx.restore();
}

function backgroundDrawRect(image, fit = 'cover') {
  if (fit === 'stretch') return { x: 0, y: 0, width: state.width, height: state.height };
  if (fit === 'center') {
    return {
      x: (state.width - image.width) / 2,
      y: (state.height - image.height) / 2,
      width: image.width,
      height: image.height,
    };
  }
  const scale = fit === 'contain'
    ? Math.min(state.width / image.width, state.height / image.height)
    : Math.max(state.width / image.width, state.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return { x: (state.width - width) / 2, y: (state.height - height) / 2, width, height };
}

async function renderCurrent({ showOnion = !playTimer } = {}) {
  backgroundCtx.clearRect(0, 0, state.width, state.height);
  await renderBackground(backgroundCtx);
  await renderComposite(ctx, state.currentFrame);
  onionCtx.clearRect(0, 0, state.width, state.height);
  if (showOnion && document.getElementById('onion').checked) {
    if (state.currentFrame > 0) {
      onionCtx.globalCompositeOperation = 'source-over';
      onionCtx.filter = 'sepia(1) saturate(3) hue-rotate(310deg)';
      await renderComposite(onionCtx, state.currentFrame - 1, true);
    }
    onionCtx.filter = 'none';
    onionCtx.globalCompositeOperation = 'source-over';
  }
  drawGrid();
  updateUI();
}

function drawGrid() {
  overlayCtx.clearRect(0, 0, state.width, state.height);
  if (document.getElementById('grid').checked) {
    overlayCtx.strokeStyle = 'rgba(15,139,141,.16)';
    overlayCtx.lineWidth = 1;
    for (let x = 0; x <= state.width; x += 80) {
      overlayCtx.beginPath();
      overlayCtx.moveTo(x, 0);
      overlayCtx.lineTo(x, state.height);
      overlayCtx.stroke();
    }
    for (let y = 0; y <= state.height; y += 80) {
      overlayCtx.beginPath();
      overlayCtx.moveTo(0, y);
      overlayCtx.lineTo(state.width, y);
      overlayCtx.stroke();
    }
  }
  drawSelectionOutline();
}

function updateUI() {
  document.getElementById('frameReadout').textContent = `Frame ${state.currentFrame + 1} / ${state.frames.length}`;
  document.getElementById('fps').value = state.fps;
  updateBackgroundUI();
  renderLayerList();
  renderTimeline();
}

function updateBackgroundUI() {
  const fit = document.getElementById('backgroundFit');
  const status = document.getElementById('backgroundStatus');
  if (!fit || !status) return;
  fit.value = state.background?.fit || 'cover';
  status.textContent = state.background?.type === 'image' ? 'Background loaded' : 'No background';
}

function renderLayerList() {
  layersEl.innerHTML = '';
  state.layers.forEach((layer, index) => {
    const row = document.createElement('div');
    row.className = `layer ${index === state.currentLayer ? 'active' : ''}`;
    row.innerHTML = `
      <input type="text" value="${escapeHtml(layer.name)}" aria-label="Layer name">
      <button title="Toggle visibility">${layer.visible ? '◉' : '○'}</button>
      <button title="Lock layer">${layer.locked ? '🔒' : '◇'}</button>
    `;
    row.addEventListener('click', event => {
      if (event.target.tagName !== 'BUTTON' && event.target.tagName !== 'INPUT') state.currentLayer = index;
      renderCurrent();
    });
    row.querySelector('input').addEventListener('change', event => {
      layer.name = event.target.value || layer.name;
      scheduleSave();
    });
    row.querySelectorAll('button')[0].addEventListener('click', () => {
      layer.visible = !layer.visible;
      renderCurrent();
      scheduleSave();
    });
    row.querySelectorAll('button')[1].addEventListener('click', () => {
      layer.locked = !layer.locked;
      renderLayerList();
      scheduleSave();
    });
    layersEl.appendChild(row);
  });
}

function renderTimeline() {
  framesEl.innerHTML = '';
  state.frames.forEach((frame, index) => {
    const cell = document.createElement('button');
    cell.className = `frame ${index === state.currentFrame ? 'active' : ''}`;
    const mini = document.createElement('canvas');
    mini.width = 160;
    mini.height = 90;
    cell.appendChild(mini);
    const label = document.createElement('span');
    label.textContent = index + 1;
    cell.appendChild(label);
    cell.addEventListener('click', () => {
      commitCanvas();
      state.currentFrame = index;
      renderCurrent();
    });
    framesEl.appendChild(cell);
    renderThumbnail(mini.getContext('2d'), index);
  });
}

async function renderThumbnail(miniCtx, index) {
  const temp = document.createElement('canvas');
  temp.width = state.width;
  temp.height = state.height;
  await renderFrameWithBackground(temp.getContext('2d'), index);
  miniCtx.fillStyle = '#fff';
  miniCtx.fillRect(0, 0, 160, 90);
  miniCtx.drawImage(temp, 0, 0, 160, 90);
}

function pointFromEvent(event) {
  const rect = drawingCanvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (drawingCanvas.width / rect.width),
    y: (event.clientY - rect.top) * (drawingCanvas.height / rect.height),
  };
}

function pushHistory() {
  history.push(JSON.stringify(state));
  if (history.length > 60) history.shift();
  future = [];
}

function commitCanvas() {
  setLayerData(drawingCanvas.toDataURL('image/png'));
}

function beginDraw(event) {
  if (activeLayer().locked) return;
  if (tool !== 'lasso') pushHistory();
  drawing = true;
  start = pointFromEvent(event);
  last = start;
  if (tool === 'lasso') {
    if (selection && pointInSelection(start)) {
      beginSelectionMove(start);
      return;
    }
    lassoPath = [start];
    selection = null;
    selectionMove = null;
    drawGrid();
    drawLassoPath(lassoPath);
    return;
  }
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = document.getElementById('color').value;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = Number(document.getElementById('size').value);
  ctx.globalAlpha = Number(document.getElementById('opacity').value) / 100;
  if (tool === 'eraser') ctx.globalCompositeOperation = 'destination-out';
  if (tool === 'fill') {
    floodFill(Math.round(start.x), Math.round(start.y), hexToRgb(ctx.strokeStyle), ctx.globalAlpha);
    finishDraw();
  }
}

function moveDraw(event) {
  if (!drawing || activeLayer().locked) return;
  const point = pointFromEvent(event);
  if (tool === 'brush' || tool === 'eraser') {
    const smooth = Number(document.getElementById('smoothing').value) / 100;
    const x = last.x + (point.x - last.x) * (1 - smooth);
    const y = last.y + (point.y - last.y) * (1 - smooth);
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(x, y);
    ctx.stroke();
    last = { x, y };
  } else if (['line', 'rect', 'ellipse'].includes(tool)) {
    last = point;
    drawGrid();
    drawShape(point, overlayCtx);
  } else if (tool === 'lasso') {
    if (selectionMove) {
      updateSelectionMove(point);
      return;
    }
    last = point;
    lassoPath.push(point);
    drawGrid();
    drawLassoPath(lassoPath);
  } else if (tool === 'select') {
    canvasShell.scrollLeft -= point.x - last.x;
    canvasShell.scrollTop -= point.y - last.y;
  }
}

function drawShape(point, targetCtx) {
  targetCtx.save();
  targetCtx.strokeStyle = document.getElementById('color').value;
  targetCtx.lineWidth = Number(document.getElementById('size').value);
  targetCtx.globalAlpha = Number(document.getElementById('opacity').value) / 100;
  targetCtx.setLineDash(targetCtx === overlayCtx ? [10, 6] : []);
  targetCtx.beginPath();
  if (tool === 'line') {
    targetCtx.moveTo(start.x, start.y);
    targetCtx.lineTo(point.x, point.y);
  }
  if (tool === 'rect') targetCtx.rect(start.x, start.y, point.x - start.x, point.y - start.y);
  if (tool === 'ellipse') targetCtx.ellipse((start.x + point.x) / 2, (start.y + point.y) / 2, Math.abs(point.x - start.x) / 2, Math.abs(point.y - start.y) / 2, 0, 0, Math.PI * 2);
  targetCtx.stroke();
  targetCtx.restore();
}

function finishDraw(event) {
  if (!drawing) return;
  drawing = false;
  const point = event ? pointFromEvent(event) : last;
  if (['line', 'rect', 'ellipse'].includes(tool)) {
    drawShape(point, ctx);
    overlayCtx.clearRect(0, 0, state.width, state.height);
    drawGrid();
  }
  if (tool === 'lasso') {
    if (selectionMove) {
      finishSelectionMove(point);
      return;
    }
    if (point) lassoPath.push(point);
    createSelectionFromLasso();
    drawGrid();
    return;
  }
  ctx.restore();
  commitCanvas();
  scheduleSave();
  renderTimeline();
}

function drawLassoPath(path) {
  if (path.length < 2) return;
  overlayCtx.save();
  overlayCtx.strokeStyle = '#0f8b8d';
  overlayCtx.lineWidth = 2;
  overlayCtx.setLineDash([8, 5]);
  overlayCtx.beginPath();
  overlayCtx.moveTo(path[0].x, path[0].y);
  path.slice(1).forEach(point => overlayCtx.lineTo(point.x, point.y));
  overlayCtx.stroke();
  overlayCtx.restore();
}

function createSelectionFromLasso() {
  if (lassoPath.length < 3) {
    selection = null;
    return;
  }
  const bounds = lassoBounds(lassoPath);
  if (bounds.width < 2 || bounds.height < 2) {
    selection = null;
    return;
  }

  const selectedCanvas = document.createElement('canvas');
  selectedCanvas.width = bounds.width;
  selectedCanvas.height = bounds.height;
  const selectedCtx = selectedCanvas.getContext('2d');
  selectedCtx.putImageData(ctx.getImageData(bounds.x, bounds.y, bounds.width, bounds.height), 0, 0);
  selectedCtx.globalCompositeOperation = 'destination-in';
  selectedCtx.beginPath();
  selectedCtx.moveTo(lassoPath[0].x - bounds.x, lassoPath[0].y - bounds.y);
  lassoPath.slice(1).forEach(point => selectedCtx.lineTo(point.x - bounds.x, point.y - bounds.y));
  selectedCtx.closePath();
  selectedCtx.fill();
  selectedCtx.globalCompositeOperation = 'source-over';
  selection = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, canvas: selectedCanvas, path: [...lassoPath] };
  document.getElementById('saveStatus').textContent = 'Lasso selected - use Copy or Ctrl+C';
}

function lassoBounds(path) {
  const xs = path.map(point => point.x);
  const ys = path.map(point => point.y);
  const x = Math.max(0, Math.floor(Math.min(...xs)));
  const y = Math.max(0, Math.floor(Math.min(...ys)));
  const right = Math.min(state.width, Math.ceil(Math.max(...xs)));
  const bottom = Math.min(state.height, Math.ceil(Math.max(...ys)));
  return { x, y, width: right - x, height: bottom - y };
}

function drawSelectionOutline() {
  if (!selection?.path?.length) return;
  overlayCtx.save();
  overlayCtx.strokeStyle = '#f59e0b';
  overlayCtx.lineWidth = 2;
  overlayCtx.setLineDash([6, 4]);
  overlayCtx.beginPath();
  overlayCtx.moveTo(selection.path[0].x, selection.path[0].y);
  selection.path.slice(1).forEach(point => overlayCtx.lineTo(point.x, point.y));
  overlayCtx.closePath();
  overlayCtx.stroke();
  overlayCtx.restore();
}

function pointInSelection(point) {
  if (!selection) return false;
  if (point.x < selection.x || point.y < selection.y || point.x > selection.x + selection.width || point.y > selection.y + selection.height) return false;
  return pointInPolygon(point, selection.path);
}

function pointInPolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects = ((yi > point.y) !== (yj > point.y)) && (point.x < ((xj - xi) * (point.y - yi)) / (yj - yi || 1) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

function beginSelectionMove(point) {
  pushHistory();
  selectionMove = {
    start: point,
    originX: selection.x,
    originY: selection.y,
  };
  eraseSelectionFromLayer(selection);
  drawSelectionMovePreview(selection.x, selection.y);
  document.getElementById('saveStatus').textContent = 'Moving lasso selection';
}

function updateSelectionMove(point) {
  const x = clamp(selectionMove.originX + point.x - selectionMove.start.x, 0, state.width - selection.width);
  const y = clamp(selectionMove.originY + point.y - selectionMove.start.y, 0, state.height - selection.height);
  drawSelectionMovePreview(x, y);
}

function finishSelectionMove(point) {
  const x = clamp(selectionMove.originX + point.x - selectionMove.start.x, 0, state.width - selection.width);
  const y = clamp(selectionMove.originY + point.y - selectionMove.start.y, 0, state.height - selection.height);
  ctx.drawImage(selection.canvas, x, y);
  const dx = x - selection.x;
  const dy = y - selection.y;
  selection = {
    ...selection,
    x,
    y,
    path: selection.path.map(pathPoint => ({ x: pathPoint.x + dx, y: pathPoint.y + dy })),
  };
  selectionMove = null;
  overlayCtx.clearRect(0, 0, state.width, state.height);
  commitCanvas();
  drawGrid();
  scheduleSave();
  renderTimeline();
  document.getElementById('saveStatus').textContent = 'Selection moved';
}

function eraseSelectionFromLayer(selected) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.moveTo(selected.path[0].x, selected.path[0].y);
  selected.path.slice(1).forEach(point => ctx.lineTo(point.x, point.y));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSelectionMovePreview(x, y) {
  drawGrid();
  overlayCtx.save();
  overlayCtx.globalAlpha = .86;
  overlayCtx.drawImage(selection.canvas, x, y);
  overlayCtx.strokeStyle = '#f59e0b';
  overlayCtx.lineWidth = 2;
  overlayCtx.setLineDash([6, 4]);
  overlayCtx.strokeRect(x, y, selection.width, selection.height);
  overlayCtx.restore();
}

function clamp(value, min, max) {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function copySelection() {
  if (!selection) {
    document.getElementById('saveStatus').textContent = 'Draw a lasso selection first';
    return;
  }
  const copied = document.createElement('canvas');
  copied.width = selection.width;
  copied.height = selection.height;
  copied.getContext('2d').drawImage(selection.canvas, 0, 0);
  selectionClipboard = { canvas: copied, width: copied.width, height: copied.height };
  document.getElementById('saveStatus').textContent = 'Selection copied';
}

function pasteSelection() {
  if (!selectionClipboard) {
    document.getElementById('saveStatus').textContent = 'Nothing copied yet';
    return;
  }
  pushHistory();
  const x = Math.max(0, Math.min(state.width - selectionClipboard.width, (selection?.x ?? state.width / 2) + 24));
  const y = Math.max(0, Math.min(state.height - selectionClipboard.height, (selection?.y ?? state.height / 2) + 24));
  ctx.drawImage(selectionClipboard.canvas, x, y);
  commitCanvas();
  selection = {
    x,
    y,
    width: selectionClipboard.width,
    height: selectionClipboard.height,
    canvas: selectionClipboard.canvas,
    path: [
      { x, y },
      { x: x + selectionClipboard.width, y },
      { x: x + selectionClipboard.width, y: y + selectionClipboard.height },
      { x, y: y + selectionClipboard.height },
    ],
  };
  drawGrid();
  scheduleSave();
  renderTimeline();
}

function floodFill(x, y, rgb, alpha) {
  const image = ctx.getImageData(0, 0, state.width, state.height);
  const data = image.data;
  const target = pixelAt(data, x, y);
  const fill = [rgb.r, rgb.g, rgb.b, Math.round(alpha * 255)];
  if (colorsMatch(target, fill)) return;
  const stack = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop();
    if (cx < 0 || cy < 0 || cx >= state.width || cy >= state.height) continue;
    const current = pixelAt(data, cx, cy);
    if (!colorsMatch(current, target)) continue;
    setPixel(data, cx, cy, fill);
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  ctx.putImageData(image, 0, 0);
}

function pixelAt(data, x, y) {
  const index = (y * state.width + x) * 4;
  return [data[index], data[index + 1], data[index + 2], data[index + 3]];
}

function setPixel(data, x, y, color) {
  const index = (y * state.width + x) * 4;
  data[index] = color[0];
  data[index + 1] = color[1];
  data[index + 2] = color[2];
  data[index + 3] = color[3];
}

function colorsMatch(a, b) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) + Math.abs(a[3] - b[3]) < 18;
}

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  return { r: parseInt(value.slice(0, 2), 16), g: parseInt(value.slice(2, 4), 16), b: parseInt(value.slice(4, 6), 16) };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
}

function scheduleSave() {
  document.getElementById('saveStatus').textContent = 'Unsaved changes';
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(saveProject, 1200);
}

async function saveProject() {
  commitCanvas();
  state.fps = Number(document.getElementById('fps').value);
  const thumbnail = await makeFrameImage(state.currentFrame, .28);
  document.getElementById('saveStatus').textContent = 'Saving...';
  const response = await fetch(saveUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf },
    body: JSON.stringify({
      title: document.getElementById('projectTitle').value,
      fps: state.fps,
      width: state.width,
      height: state.height,
      project_data: state,
      thumbnail,
    }),
  });
  document.getElementById('saveStatus').textContent = response.ok ? 'Saved' : 'Save failed';
}

async function makeFrameImage(index, scale = 1) {
  const temp = document.createElement('canvas');
  temp.width = state.width;
  temp.height = state.height;
  await renderFrameWithBackground(temp.getContext('2d'), index);
  if (scale === 1) return temp.toDataURL('image/png');
  const small = document.createElement('canvas');
  small.width = state.width * scale;
  small.height = state.height * scale;
  small.getContext('2d').drawImage(temp, 0, 0, small.width, small.height);
  return small.toDataURL('image/png');
}

async function play() {
  if (playTimer) {
    clearInterval(playTimer);
    playTimer = null;
    document.querySelector('[data-action="play"]').textContent = '▶';
    renderCurrent();
    return;
  }
  commitCanvas();
  onionCtx.clearRect(0, 0, state.width, state.height);
  document.querySelector('[data-action="play"]').textContent = '■';
  playTimer = setInterval(() => {
    state.currentFrame = (state.currentFrame + 1) % state.frames.length;
    renderCurrent({ showOnion: false });
  }, 1000 / state.fps);
}

function addFrame(copyCurrent = false) {
  commitCanvas();
  pushHistory();
  const source = copyCurrent ? structuredClone(activeFrame()) : { duration: 1, layers: {} };
  state.layers.forEach(layer => source.layers[layer.id] ??= '');
  state.frames.splice(state.currentFrame + 1, 0, source);
  state.currentFrame += 1;
  renderCurrent();
  scheduleSave();
}

function deleteFrame() {
  if (state.frames.length === 1) return;
  pushHistory();
  state.frames.splice(state.currentFrame, 1);
  state.currentFrame = Math.max(0, state.currentFrame - 1);
  renderCurrent();
  scheduleSave();
}

function addLayer() {
  pushHistory();
  const id = `layer-${Date.now()}`;
  state.layers.push({ id, name: `Layer ${state.layers.length + 1}`, visible: true, locked: false, opacity: 1, blend: 'source-over' });
  state.frames.forEach(frame => frame.layers[id] = '');
  state.currentLayer = state.layers.length - 1;
  renderCurrent();
  scheduleSave();
}

async function importImage(file) {
  if (!file) return;
  pushHistory();
  const image = await loadImage(URL.createObjectURL(file));
  ctx.drawImage(image, 0, 0, state.width, state.height);
  commitCanvas();
  renderCurrent();
  scheduleSave();
}

async function importBackground(file) {
  if (!file) return;
  pushHistory();
  const data = await readFileAsDataUrl(file);
  state.background = { type: 'image', data, fit: document.getElementById('backgroundFit').value || 'cover' };
  await renderCurrent();
  scheduleSave();
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read this file.'));
    reader.readAsDataURL(file);
  });
}

async function loadProjectFile(file) {
  if (!file) return;
  if (isVideoFile(file)) {
    await loadVideoFile(file);
    return;
  }
  try {
    const payload = JSON.parse(await file.text());
    const importedData = readAnimatiVPayload(payload);
    const importedTitle = payload.title || file.name.replace(/\.(animatiV|animati|json)$/i, '') || 'Loaded animation';
    validateProjectData(importedData);
    pushHistory();
    state = normaliseProject(importedData);
    state.currentFrame = Math.min(Math.max(0, state.currentFrame || 0), state.frames.length - 1);
    state.currentLayer = Math.min(Math.max(0, state.currentLayer || 0), state.layers.length - 1);
    document.getElementById('projectTitle').value = importedTitle;
    document.getElementById('fps').value = state.fps;
    setCanvasSize();
    await renderCurrent();
    document.getElementById('saveStatus').textContent = 'Loaded from device - save to keep online';
  } catch (error) {
    document.getElementById('saveStatus').textContent = 'Could not load project file';
    alert(`Could not load this project file: ${error.message}`);
  }
}

function readAnimatiVPayload(payload) {
  if (payload.magic === ANIMATIV_MAGIC) {
    if (payload.formatVersion > ANIMATIV_VERSION) {
      throw new Error('This AnimatiV file was made by a newer version of Animati Studio.');
    }
    return payload.project;
  }
  return payload.project_data || payload;
}

function isVideoFile(file) {
  return file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
}

async function loadVideoFile(file) {
  const status = document.getElementById('saveStatus');
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    status.textContent = 'Loading video...';
    await waitForVideoMetadata(video);
    const fps = Math.min(Math.max(Number(document.getElementById('fps').value) || state.fps || 12, 1), 30);
    const frameCount = Math.max(1, Math.min(Math.ceil(video.duration * fps), 240));
    const layerId = `video-layer-${Date.now()}`;
    const temp = document.createElement('canvas');
    temp.width = video.videoWidth || state.width;
    temp.height = video.videoHeight || state.height;
    const tempCtx = temp.getContext('2d');
    const frames = [];

    for (let index = 0; index < frameCount; index++) {
      const time = Math.min(index / fps, Math.max(video.duration - 0.001, 0));
      status.textContent = `Extracting video frame ${index + 1} / ${frameCount}`;
      await seekVideo(video, time);
      tempCtx.drawImage(video, 0, 0, temp.width, temp.height);
      frames.push({ duration: 1, layers: { [layerId]: temp.toDataURL('image/png') } });
    }

    pushHistory();
    state = normaliseProject({
      version: 1,
      width: temp.width,
      height: temp.height,
      fps,
      currentFrame: 0,
      currentLayer: 0,
      layers: [{ id: layerId, name: 'Imported video', visible: true, locked: false, opacity: 1, blend: 'source-over' }],
      frames,
      audio: [],
    });
    document.getElementById('projectTitle').value = file.name.replace(/\.[^.]+$/, '') || 'Imported video';
    document.getElementById('fps').value = fps;
    setCanvasSize();
    await renderCurrent();
    status.textContent = `Loaded ${frameCount} video frames - save to keep online`;
  } catch (error) {
    status.textContent = 'Could not load video file';
    alert(`Could not load this video: ${error.message}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function waitForVideoMetadata(video) {
  return new Promise((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('The browser could not read the video metadata.'));
  });
}

function seekVideo(video, time) {
  return new Promise((resolve, reject) => {
    video.onseeked = () => resolve();
    video.onerror = () => reject(new Error('The browser could not seek inside the video.'));
    video.currentTime = time;
  });
}

function validateProjectData(data) {
  if (!data || typeof data !== 'object') throw new Error('Missing project data.');
  if (!Array.isArray(data.layers) || data.layers.length === 0) throw new Error('Project has no layers.');
  if (!Array.isArray(data.frames) || data.frames.length === 0) throw new Error('Project has no frames.');
  if (!Number(data.width) || !Number(data.height)) throw new Error('Project canvas size is missing.');
}

async function exportVideo() {
  commitCanvas();
  state.fps = Number(document.getElementById('fps').value);
  const status = document.getElementById('saveStatus');
  const title = document.getElementById('projectTitle').value || 'animati';

  if (!window.MediaRecorder) {
    alert('This browser cannot export video with MediaRecorder.');
    return;
  }

  const mimeType = pickVideoMimeType();
  const extension = mimeType.includes('mp4') ? 'mp4' : 'webm';

  const videoCanvas = document.createElement('canvas');
  videoCanvas.width = state.width;
  videoCanvas.height = state.height;
  const videoCtx = videoCanvas.getContext('2d');
  const stream = videoCanvas.captureStream(state.fps);
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks = [];

  recorder.ondataavailable = event => {
    if (event.data.size) chunks.push(event.data);
  };

  const finished = new Promise(resolve => {
    recorder.onstop = () => resolve();
  });

  status.textContent = `Exporting ${extension.toUpperCase()} video...`;
  recorder.start();

  for (let index = 0; index < state.frames.length; index++) {
    status.textContent = `Rendering video frame ${index + 1} / ${state.frames.length}`;
    await renderFrameWithBackground(videoCtx, index);
    await waitFrameDuration(1000 / state.fps);
  }

  recorder.stop();
  await finished;

  const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'video/webm' });
  const url = URL.createObjectURL(blob);
  download(url, `${safeFilename(title)}.${extension}`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  status.textContent = extension === 'mp4' ? 'Saved MP4 video to device' : 'Saved WEBM video to device';
}

function pickVideoMimeType() {
  const options = [
    'video/mp4;codecs=h264',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return options.find(type => MediaRecorder.isTypeSupported(type)) || '';
}

function waitFrameDuration(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function downloadProjectFile() {
  commitCanvas();
  state.fps = Number(document.getElementById('fps').value);
  const title = document.getElementById('projectTitle').value || 'animati-project';
  const payload = {
    magic: ANIMATIV_MAGIC,
    format: 'AnimatiV',
    formatVersion: ANIMATIV_VERSION,
    app: 'Animati Studio',
    fileType: 'animatiV-project',
    exportedAt: new Date().toISOString(),
    projectId,
    title,
    width: state.width,
    height: state.height,
    fps: state.fps,
    project: state,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/x-animativ+json' });
  const url = URL.createObjectURL(blob);
  download(url, `${safeFilename(title)}.animatiV`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function download(url, filename) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
}

function safeFilename(value) {
  return value.trim().replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'animati-project';
}


function undo() {
  if (!history.length) return;
  future.push(JSON.stringify(state));
  state = JSON.parse(history.pop());
  setCanvasSize();
  renderCurrent();
}

function redo() {
  if (!future.length) return;
  history.push(JSON.stringify(state));
  state = JSON.parse(future.pop());
  setCanvasSize();
  renderCurrent();
}

function selectTool(nextTool) {
  tool = nextTool;
  document.querySelectorAll('.tool').forEach(item => item.classList.toggle('active', item.dataset.tool === nextTool));
}

function goToFrame(index) {
  commitCanvas();
  state.currentFrame = Math.min(Math.max(index, 0), state.frames.length - 1);
  renderCurrent();
}

function previousFrame() {
  goToFrame(state.currentFrame - 1);
}

function nextFrame() {
  goToFrame(state.currentFrame + 1);
}

function clearFrame() {
  pushHistory();
  ctx.clearRect(0, 0, state.width, state.height);
  commitCanvas();
  renderCurrent();
  scheduleSave();
}

function requestBackgroundLoad() {
  document.getElementById('backgroundImport').click();
}

function clearBackground() {
  pushHistory();
  state.background = { type: 'none', data: '', fit: document.getElementById('backgroundFit').value || 'cover' };
  renderCurrent();
  scheduleSave();
}

function requestProjectLoad() {
  document.getElementById('projectImport').click();
}

const editorActions = {
  save: saveProject,
  play,
  'prev-frame': previousFrame,
  'next-frame': nextFrame,
  'add-frame': () => addFrame(false),
  'duplicate-frame': () => addFrame(true),
  'delete-frame': deleteFrame,
  'add-layer': addLayer,
  'clear-frame': clearFrame,
  'load-background': requestBackgroundLoad,
  'clear-background': clearBackground,
  'copy-selection': copySelection,
  'paste-selection': pasteSelection,
  'load-project': requestProjectLoad,
  'export-video': exportVideo,
  'download-project': downloadProjectFile,
  undo,
  redo,
};

function handleEditorAction(event) {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action || !editorActions[action]) return;
  editorActions[action]();
}

function bindToolButtons() {
  document.querySelectorAll('.tool').forEach(button => {
    button.addEventListener('click', () => selectTool(button.dataset.tool));
  });
}

function bindEditorActions() {
  document.addEventListener('click', handleEditorAction);
}

function bindCanvasDrawing() {
  drawingCanvas.addEventListener('pointerdown', event => {
    drawingCanvas.setPointerCapture(event.pointerId);
    beginDraw(event);
  });
  drawingCanvas.addEventListener('pointermove', moveDraw);
  drawingCanvas.addEventListener('pointerup', finishDraw);
  drawingCanvas.addEventListener('pointercancel', finishDraw);
}

function bindInspectorControls() {
  document.getElementById('zoom').addEventListener('input', applyZoom);
  document.getElementById('onion').addEventListener('change', renderCurrent);
  document.getElementById('grid').addEventListener('change', drawGrid);
  document.getElementById('fps').addEventListener('change', event => {
    state.fps = Number(event.target.value);
    scheduleSave();
  });
  document.getElementById('projectTitle').addEventListener('input', scheduleSave);
  document.getElementById('imageImport').addEventListener('change', event => importImage(event.target.files[0]));
  document.getElementById('backgroundImport').addEventListener('change', event => {
    importBackground(event.target.files[0]);
    event.target.value = '';
  });
  document.getElementById('backgroundFit').addEventListener('change', event => {
    state.background ||= { type: 'none', data: '', fit: 'cover' };
    state.background.fit = event.target.value;
    renderCurrent();
    scheduleSave();
  });
  document.getElementById('projectImport').addEventListener('change', event => {
    loadProjectFile(event.target.files[0]);
    event.target.value = '';
  });
}

function handleKeyboardShortcuts(event) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    saveProject();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
    event.preventDefault();
    copySelection();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
    event.preventDefault();
    pasteSelection();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') undo();
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') redo();
  if (event.code === 'Space' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
    event.preventDefault();
    play();
  }
}

function bindKeyboardShortcuts() {
  document.addEventListener('keydown', handleKeyboardShortcuts);
}

function bootStudio() {
  bindToolButtons();
  bindEditorActions();
  bindCanvasDrawing();
  bindInspectorControls();
  bindKeyboardShortcuts();
  setCanvasSize();
  renderCurrent();
}

bootStudio();
window.addEventListener('beforeunload', commitCanvas);
