import { sealAnnotationMarkup } from '../rendering/seal-markup.js?v=2';
import { escapeHtml } from '../rendering/html.js';
import { positionSealCrop } from './seal-annotations.js';

const SEAL_TYPES = new Set(['contrepalle', 'swans', 'helm', 'full', 'woman']);

export function setupImageLightbox({ state, repository, rerender, markSaved = () => {} }) {
  const $ = (selector) => document.querySelector(selector);
  const lightbox = $('#image-lightbox');
  const image = $('#image-lightbox-image');
  const stage = $('#image-lightbox-stage');
  const annotations = $('#image-lightbox-annotations');
  const description = $('#image-lightbox-description');
  const descriptionText = $('#image-lightbox-description-text');
  const descriptionClose = $('#image-lightbox-description-close');
  const regionOverlay = $('#image-lightbox-region-overlay');
  const regionBox = regionOverlay?.querySelector('.image-lightbox-region-box');
  const preview = $('#image-lightbox-seal-preview');
  const previewCrop = preview?.querySelector('.seal-crop');
  const previewImage = preview?.querySelector('img');
  const previewName = preview?.querySelector('.image-lightbox-seal-preview-name');
  const regionButton = $('#image-lightbox-add-region');
  const removeRegionButton = $('#image-lightbox-remove-region');
  const collectionNavigation = $('#image-lightbox-collection-navigation');
  const collectionPrevious = $('#image-lightbox-collection-previous');
  const collectionNext = $('#image-lightbox-collection-next');
  const collectionPosition = $('#image-lightbox-collection-position');
  const previousImage = $('#image-lightbox-previous');
  const nextImage = $('#image-lightbox-next');
  const closeButton = $('#image-lightbox-close');
  const cropButton = $('#image-lightbox-crop');
  const transcriptionButton = $('#image-lightbox-transcription');
  const transcriptionPanel = $('#image-lightbox-transcription-text');
  const transcriptionInput = $('#image-lightbox-transcription-input');
  const cropStatus = $('#image-lightbox-crop-status');
  if (!lightbox || !image || !stage || !annotations || !closeButton) return;

  const editable = !location.hostname.endsWith('github.io');
  const saveStatus = $('#image-lightbox-save-status');
  const removeConfirmation = document.createElement('dialog');
  removeConfirmation.className = 'image-remove-confirmation';
  removeConfirmation.setAttribute('aria-labelledby', 'image-remove-confirmation-title');
  removeConfirmation.innerHTML = '<form method="dialog"><p id="image-remove-confirmation-title">Remove this image from the document?</p><div><button value="cancel">Cancel</button><button value="confirm">Remove image</button></div></form>';
  document.body.append(removeConfirmation);
  const confirmImageRemoval = () => {
    if (typeof removeConfirmation.showModal !== 'function') return Promise.resolve(window.confirm('Remove this image from the document?'));
    return new Promise((resolve) => {
      removeConfirmation.addEventListener('close', () => resolve(removeConfirmation.returnValue === 'confirm'), { once: true });
      removeConfirmation.showModal();
    });
  };
  let cropSources = [];
  let cropFilename = 'image-crop.png';
  let cropGeneration = 0;
  let transcriptionModeActive = false;
  let transcriptionLanguage = '';
  let transcriptionZoom = 1;
  let transcriptionFocus = { x: 0.5, y: 0.5 };
  const transcriptionMinimumZoom = () => {
    const region = currentRegions().find((item) => item?.name === 'text');
    const regionWidth = Number(region?.width);
    if (!region || !Number.isFinite(regionWidth) || regionWidth <= 0 || !image.naturalWidth || !image.naturalHeight || !stage.clientWidth || !stage.clientHeight) return 1;
    const fittedWidth = image.naturalWidth * Math.min(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight);
    return Math.max(1, stage.clientWidth / (regionWidth * fittedWidth));
  };
  const applyTranscriptionZoom = () => {
    const width = stage.clientWidth, height = stage.clientHeight;
    if (!width || !height || !image.naturalWidth || !image.naturalHeight) return;
    const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const fittedWidth = image.naturalWidth * scale, fittedHeight = image.naturalHeight * scale;
    const left = (width - fittedWidth) / 2, top = (height - fittedHeight) / 2;
    const region = currentRegions().find((item) => item?.name === 'text');
    const regionX = Number(region?.x), regionY = Number(region?.y);
    const regionWidth = Number(region?.width), regionHeight = Number(region?.height);
    const regionLeft = left + regionX * fittedWidth, regionTop = top + regionY * fittedHeight;
    const regionRight = regionLeft + regionWidth * fittedWidth, regionBottom = regionTop + regionHeight * fittedHeight;
    const minX = regionWidth * fittedWidth * transcriptionZoom >= width
      ? width - regionRight * transcriptionZoom
      : width - (left + fittedWidth) * transcriptionZoom;
    const maxX = regionWidth * fittedWidth * transcriptionZoom >= width
      ? -regionLeft * transcriptionZoom
      : -left * transcriptionZoom;
    const minY = regionHeight * fittedHeight * transcriptionZoom >= height
      ? height - regionBottom * transcriptionZoom
      : height - (top + fittedHeight) * transcriptionZoom;
    const maxY = regionHeight * fittedHeight * transcriptionZoom >= height
      ? -regionTop * transcriptionZoom
      : -top * transcriptionZoom;
    const progressX = Number.isFinite(regionWidth) && regionWidth > 0 ? Math.max(0, Math.min(1, (transcriptionFocus.x - regionX) / regionWidth)) : transcriptionFocus.x;
    const progressY = Number.isFinite(regionHeight) && regionHeight > 0 ? Math.max(0, Math.min(1, (transcriptionFocus.y - regionY) / regionHeight)) : transcriptionFocus.y;
    const x = fittedWidth * transcriptionZoom <= width ? 0 : maxX - progressX * (maxX - minX);
    const y = fittedHeight * transcriptionZoom <= height ? 0 : maxY - progressY * (maxY - minY);
    image.style.transformOrigin = '0 0';
    image.style.transform = `translate(${x}px, ${y}px) scale(${transcriptionZoom})`;
    if (transcriptionInput) {
      const region = currentRegions().find((item) => item?.name === 'text');
      if (region && transcriptionModeActive) {
        const regionTop = top + Number(region.y) * fittedHeight;
        const regionHeight = Number(region.height) * fittedHeight * transcriptionZoom;
        transcriptionInput.style.top = `${y + regionTop * transcriptionZoom}px`;
        transcriptionInput.style.height = `${regionHeight}px`;
        const lineCount = Math.max(1, transcriptionInput.value.split('\n').length);
        const availableHeight = Math.max(1, regionHeight - 16);
        const fitFontSize = availableHeight / (lineCount * 1.5);
        transcriptionInput.style.fontSize = `${Math.max(1, Math.min(16 * transcriptionZoom, fitFontSize))}px`;
      }
    }
  };
  const setTranscriptionFocusFromPointer = (event) => {
    if (!image.naturalWidth || !image.naturalHeight) return;
    const rect = stage.getBoundingClientRect();
    const scale = Math.min(rect.width / image.naturalWidth, rect.height / image.naturalHeight);
    const fittedWidth = image.naturalWidth * scale, fittedHeight = image.naturalHeight * scale;
    const left = rect.left + (rect.width - fittedWidth) / 2;
    const top = rect.top + (rect.height - fittedHeight) / 2;
    const region = currentRegions().find((item) => item?.name === 'text');
    const regionX = Math.max(0, Math.min(1, Number(region?.x) || 0));
    const regionY = Math.max(0, Math.min(1, Number(region?.y) || 0));
    const regionRight = Math.max(regionX, Math.min(1, regionX + (Number(region?.width) || 0)));
    const regionBottom = Math.max(regionY, Math.min(1, regionY + (Number(region?.height) || 0)));
    transcriptionFocus = {
      x: Math.max(regionX, Math.min(regionRight, Math.max(0, Math.min(1, (event.clientX - left) / fittedWidth)))),
      y: Math.max(regionY, Math.min(regionBottom, Math.max(0, Math.min(1, (event.clientY - top) / fittedHeight)))),
    };
  };
  const setTranscriptionFocusFromTextPointer = (event) => {
    const region = currentRegions().find((item) => item?.name === 'text');
    const rect = transcriptionPanel?.getBoundingClientRect();
    if (!region || !rect?.width || !rect?.height) return;
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const regionX = Math.max(0, Math.min(1, Number(region.x) || 0));
    const regionY = Math.max(0, Math.min(1, Number(region.y) || 0));
    const regionWidth = Math.max(0, Math.min(1 - regionX, Number(region.width) || 0));
    const regionHeight = Math.max(0, Math.min(1 - regionY, Number(region.height) || 0));
    transcriptionFocus = {
      x: Math.max(0, Math.min(1, regionX + x * regionWidth)),
      y: Math.max(0, Math.min(1, regionY + y * regionHeight)),
    };
  };
  const syncTranscriptionTextToImageFocus = () => {
    if (!transcriptionInput) return;
    const region = currentRegions().find((item) => item?.name === 'text');
    const regionWidth = Number(region?.width), regionHeight = Number(region?.height);
    if (!(regionWidth > 0) || !(regionHeight > 0)) return;
    const x = Math.max(0, Math.min(1, (transcriptionFocus.x - Number(region.x)) / regionWidth));
    const y = Math.max(0, Math.min(1, (transcriptionFocus.y - Number(region.y)) / regionHeight));
    transcriptionInput.scrollLeft = x * Math.max(0, transcriptionInput.scrollWidth - transcriptionInput.clientWidth);
    transcriptionInput.scrollTop = y * Math.max(0, transcriptionInput.scrollHeight - transcriptionInput.clientHeight);
  };
  const setTranscriptionMode = (active) => {
    transcriptionModeActive = active;
    if (!active) {
      transcriptionZoom = 1;
      transcriptionFocus = { x: 0.5, y: 0.5 };
      image.style.transform = '';
      image.style.transformOrigin = '';
    }
    annotations.hidden = active;
    if (regionOverlay) regionOverlay.hidden = active;
    if (transcriptionPanel) transcriptionPanel.hidden = !active;
    lightbox.classList.toggle('is-transcription-mode', active);
    if (active && preview) preview.hidden = true;
    else updatePreview();
  };
  const stopCrop = () => {
    cropGeneration += 1;
    lightbox.classList.remove('is-cropping');
    if (cropStatus) cropStatus.textContent = '';
  };
  let context = null;
  let collectionLinks = null;
  let documentLinks = null;
  let visibleRegions = [];
  let selectedIndex = null;
  let selectedRegionIndex = null;
  let drag = null;
  let handleDrag = null;
  let rotationDrag = null;
  let regionDrag = null;
  let regionMode = false;
  let ignoreFocusClick = false;
  let magnifierPoint = null;
  let magnifierDismissed = false;
  let ignoreSealClick = false;
  let sealView = { x: 0, y: 0, scale: 1 };
  let sealViewTimer = null;
  let sealResizeTimer = null;
  const MAGNIFIER_SIZE = 0.12;
  const MAGNIFIER_SIZE_STEP = 0.01;
  let magnifierSize = MAGNIFIER_SIZE;
  let saveQueue = Promise.resolve();
  const driveFileId = (value) => {
    try {
      const url = new URL(String(value || ''), location.href);
      if (url.hostname === 'drive.google.com') return url.searchParams.get('id') || '';
      if (url.hostname.endsWith('googleusercontent.com')) return url.pathname.match(/\/d\/([^/=]+)/)?.[1] || '';
    } catch {}
    return '';
  };
  const currentSeals = () => context?.node?.seals || [];
  const currentRegions = () => context?.node?.regions || context?.entry?.regions || visibleRegions;
  const isSealImage = () => context?.entry?.label === 'seal';
  const magnifierMaximumSize = () => {
    const imageHeight = annotations.clientHeight;
    const previewHeight = previewCrop && (previewCrop.clientHeight || parseFloat(getComputedStyle(previewCrop).height));
    return imageHeight && previewHeight ? Math.max(0.03, Math.min(0.5, previewHeight / imageHeight)) : MAGNIFIER_SIZE;
  };
  const setStatus = (message, error = false) => { if (saveStatus) { saveStatus.textContent = message; saveStatus.classList.toggle('error', error); } };
  const updateDescriptionLayout = () => {
    if (!description || !stage) return;
    stage.style.height = description.hidden ? '' : `calc(100% - ${description.offsetHeight + 16}px)`;
  };
  const point = (event) => {
    const rect = stage.getBoundingClientRect();
    const x = (event.clientX - rect.left - stage.clientWidth / 2 - sealView.x) / sealView.scale + stage.clientWidth / 2;
    const y = (event.clientY - rect.top - stage.clientHeight / 2 - sealView.y) / sealView.scale + stage.clientHeight / 2;
    return { x: Math.max(0, Math.min(1, (x - annotations.offsetLeft) / annotations.offsetWidth)), y: Math.max(0, Math.min(1, (y - annotations.offsetTop) / annotations.offsetHeight)) };
  };
  const updateSealView = () => {
    const selected = selectedIndex === null ? null : currentSeals()[selectedIndex];
    lightbox.classList.toggle('is-seal-focused', Boolean(selected));
    const width = stage.clientWidth, height = stage.clientHeight;
    sealView = { x: 0, y: 0, scale: 1 };
    if (selected && width && height && annotations.clientHeight) {
      const [x, y] = String(selected.position || '').split(',').map(Number);
      const diameter = annotations.clientHeight * (Number(selected.size) || 0.08);
      const scale = Math.max(1, Math.min(8, Math.min(width, height) / Math.max(diameter * 3, 1)));
      sealView = { x: (width / 2 - annotations.offsetLeft - x * annotations.clientWidth) * scale, y: (height / 2 - annotations.offsetTop - y * annotations.clientHeight) * scale, scale };
    }
    image.style.transformOrigin = 'center';
    image.style.transform = `translate(${sealView.x}px, ${sealView.y}px) scale(${sealView.scale})`;
    annotations.style.transformOrigin = `${width / 2 - annotations.offsetLeft}px ${height / 2 - annotations.offsetTop}px`;
    annotations.style.transform = `translate(${sealView.x}px, ${sealView.y}px) scale(${sealView.scale})`;
    updatePreview();
  };
  const scheduleSealView = () => {
    clearTimeout(sealViewTimer);
    if (drag) return;
    if (selectedIndex === null) { updateSealView(); return; }
    sealViewTimer = setTimeout(updateSealView, 1000);
  };
  const updateGeometry = () => {
    if (!image.naturalWidth || !image.naturalHeight) return;
    const scale = Math.min(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight);
    const width = image.naturalWidth * scale; const height = image.naturalHeight * scale;
    annotations.style.left = `${(stage.clientWidth - width) / 2}px`; annotations.style.top = `${(stage.clientHeight - height) / 2}px`;
    annotations.style.width = `${width}px`; annotations.style.height = `${height}px`;
    if (regionOverlay) {
      Object.assign(regionOverlay.style, { left: annotations.style.left, top: annotations.style.top, width: `${width}px`, height: `${height}px` });
    }
    annotations.querySelectorAll('.seal-marker').forEach((marker) => {
      marker.style.setProperty('--seal-diameter', `${height * Number(marker.dataset.size)}px`);
      marker.style.setProperty('--seal-width', Number(marker.dataset.width) || 0);
      marker.style.setProperty('--seal-widening-rotation', `${Number(marker.dataset.wideningRotation) || 0}deg`);
      marker.style.setProperty('--seal-rotation', `${Number(marker.dataset.rotation) || 0}deg`);

    });
  };
  const updatePreview = () => {
    if (!preview || !previewCrop || !previewImage) return;
    if (!lightbox.open || transcriptionModeActive || !image.complete || !image.naturalWidth || !image.naturalHeight) {
      preview.hidden = true;
      return;
    }
    const seal = selectedIndex === null ? null : currentSeals()[selectedIndex];
    const coords = seal ? String(seal.position || '').split(',').map(Number) : magnifierPoint ? [magnifierPoint.x, magnifierPoint.y] : [];
    const [x, y] = coords; const size = seal ? Number(seal.size) : magnifierSize;
    if (!coords.length || ![x, y, size].every(Number.isFinite) || size <= 0 || (!seal && magnifierDismissed)) { preview.hidden = true; return; }
    if (!seal && magnifierSize >= magnifierMaximumSize() - 0.0001) { preview.hidden = true; return; }
    const source = image.currentSrc;
    if (previewImage.src !== source) previewImage.src = source;
    if (!previewImage.complete || !previewImage.naturalWidth || !previewImage.naturalHeight || previewImage.currentSrc !== source) {
      preview.hidden = true;
      return;
    }
    preview.hidden = false; preview.classList.toggle('is-seal-preview', Boolean(seal)); preview.classList.toggle('is-magnifier', !seal);
    if (previewName) { previewName.hidden = !seal; previewName.value = seal?.person || ''; }
    if (seal) { const angle = (90 + (Number(seal.rotation) || 0) - (Number(seal.wideningRotation) || 0)) * Math.PI / 180; const radius = previewCrop.offsetWidth / 2 * (1 + (Number(seal.width) || 0)); preview.style.setProperty('--seal-handle-x', `${Math.sin(angle) * radius}px`); preview.style.setProperty('--seal-handle-y', `${-Math.cos(angle) * radius}px`); }
    if (seal) { const b = lightbox.getBoundingClientRect(); const s = stage.getBoundingClientRect(); const imageX = annotations.offsetLeft + x * annotations.clientWidth; const imageY = annotations.offsetTop + y * annotations.clientHeight; const px = s.left + stage.clientWidth / 2 + (imageX - stage.clientWidth / 2) * sealView.scale + sealView.x; const py = s.top + stage.clientHeight / 2 + (imageY - stage.clientHeight / 2) * sealView.scale + sealView.y; preview.style.left = `${px - b.left}px`; preview.style.top = `${py - b.top}px`; }
    positionSealCrop(previewImage, previewCrop, x, y, size, Number(seal?.width) || 0, Number(seal?.wideningRotation) || 0, Number(seal?.rotation) || 0);
  };
  if (previewImage) {
    previewImage.referrerPolicy = 'no-referrer';
    previewImage.addEventListener('load', updatePreview);
  }
  const updateControls = () => {
    const selected = selectedIndex === null ? null : currentSeals()[selectedIndex];
    const addSeal = $('#image-lightbox-add-seal');
    if (addSeal) addSeal.hidden = !context?.path?.startsWith('data/documents/');
    const controls = $('#image-lightbox-seal-selected-controls'); const remove = $('#image-lightbox-remove-seal');
    if (controls) controls.hidden = !selected; if (remove) remove.hidden = !selected;
    const removeImage = $('#image-lightbox-remove-image'); if (removeImage) removeImage.hidden = Boolean(context?.entryImage);
    document.querySelectorAll('input[name="image-lightbox-seal-type"]').forEach((input) => { input.disabled = !selected; input.checked = Boolean(selected && (SEAL_TYPES.has(selected.type) ? selected.type : 'unknown') === input.value); });
    if (collectionNavigation) collectionNavigation.hidden = !collectionLinks || collectionLinks.links.length < 2;
    if (collectionPosition) collectionPosition.textContent = collectionLinks ? `${collectionLinks.index + 1} / ${collectionLinks.links.length}` : '';
    if (previousImage) previousImage.hidden = !documentLinks || documentLinks.index === 0;
    if (nextImage) nextImage.hidden = !documentLinks || documentLinks.index === documentLinks.links.length - 1;
    if (cropButton) cropButton.hidden = !context?.path?.startsWith('data/documents/') || !currentRegions().some((region) => region?.name === 'text');
    if (transcriptionButton) transcriptionButton.hidden = !context?.path?.startsWith('data/documents/') || !currentRegions().some((region) => region?.name === 'text');
  };
  const updateFocusOverlay = () => {
    regionOverlay?.classList.toggle('is-visible', regionMode);
    regionOverlay?.classList.toggle('is-editing', regionMode);
    if (!regionMode) regionOverlay?.classList.remove('has-pointer');
    regionButton?.setAttribute('aria-pressed', String(regionMode));
  };
  const render = () => {
    let index = 0;
    const seals = sealAnnotationMarkup(currentSeals(), escapeHtml, state.personRecords)
      .replace(/class="seal-marker"/g, (match) => `${match} data-seal-index="${index}"${index++ === selectedIndex ? ' data-selected="true"' : ''}`);
    const regions = currentRegions().map((region, regionIndex) => {
      const x = Number(region.x), y = Number(region.y), width = Number(region.width), height = Number(region.height);
      if (!region.name || ![x, y, width, height].every(Number.isFinite)) return '';
      return `<span class="image-region image-lightbox-region${regionIndex === selectedRegionIndex ? ' selected' : ''}" data-region-index="${regionIndex}" style="left:${x * 100}%;top:${y * 100}%;width:${width * 100}%;height:${height * 100}%"><span>${escapeHtml(region.name)}</span></span>`;
    }).join('');
    annotations.innerHTML = seals + regions;
    annotations.querySelectorAll('.seal-marker').forEach((marker) => marker.classList.toggle('selected', Number(marker.dataset.sealIndex) === selectedIndex));
    if (removeRegionButton) removeRegionButton.hidden = !context || selectedRegionIndex === null || !currentRegions()[selectedRegionIndex];
    updateGeometry(); scheduleSealView(); updateFocusOverlay(); updatePreview(); updateControls();
  };
  const save = () => {
    if (!context) { setStatus('Image annotations cannot be saved here.', true); return Promise.resolve(false); }
    const operation = saveQueue.then(async () => {
      const document = state.documents.get(context.path); const entry = document?.entries?.[Number(context.entryIndex)];
      if (entry) (Array.isArray(entry.img) ? entry.img : [entry.img]).forEach((item) => { if (item && typeof item === 'object' && Array.isArray(item.seals) && !item.seals.length) delete item.seals; });
      try { setStatus('Saving…'); const result = await repository.saveDocument(context.path, document); markSaved(context.path, result.version); setStatus(''); return true; }
      catch (error) {
        console.error(`Failed to save image annotations in ${context.path}`, error);
        setStatus(error?.message || String(error), true);
        return false;
      }
    }); saveQueue = operation.catch(() => {}); return operation;
  };
  const close = async () => { if (context && !await save()) return; lightbox.close(); await rerender?.(); };
  const startDrag = (event, index, target) => { const seal = currentSeals()[index]; if (!seal) return; clearTimeout(sealViewTimer); lightbox.classList.add('is-seal-dragging'); const [x, y] = String(seal.position || '').split(',').map(Number); magnifierPoint = { x, y }; magnifierDismissed = false; selectedIndex = index; const p = point(event); drag = { index, pointerId: event.pointerId, offsetX: x - p.x, offsetY: y - p.y, suppressClick: target !== preview }; if (target !== preview) ignoreSealClick = true; render(); (target === preview ? preview : annotations).setPointerCapture?.(event.pointerId); event.preventDefault(); };
  const startHandleDrag = (event, index, target) => {
    if (!currentSeals()[index]) return;
    clearTimeout(sealViewTimer);
    lightbox.classList.add('is-seal-dragging');
    handleDrag = { index, pointerId: event.pointerId };
    target.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };
  const startRotationDrag = (event, index, target, captureTarget = target) => {
    const seal = currentSeals()[index];
    if (!seal) return;
    clearTimeout(sealViewTimer);
    lightbox.classList.add('is-seal-dragging');
    const rect = target.getBoundingClientRect();
    rotationDrag = { index, pointerId: event.pointerId, centerX: rect.left + rect.width / 2, centerY: rect.top + rect.height / 2, startAngle: Math.atan2(event.clientY - (rect.top + rect.height / 2), event.clientX - (rect.left + rect.width / 2)) * 180 / Math.PI, startRotation: Number(seal.rotation) || 0 };
    selectedIndex = index;
    captureTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };
  const updateRotationDrag = (event) => {
    if (!rotationDrag || event.pointerId !== rotationDrag.pointerId) return;
    const seal = currentSeals()[rotationDrag.index];
    const marker = annotations.querySelector(`.seal-marker[data-seal-index="${rotationDrag.index}"]`);
    if (!seal || !marker) return;
    const angle = Math.atan2(event.clientY - rotationDrag.centerY, event.clientX - rotationDrag.centerX) * 180 / Math.PI;
    seal.rotation = Number((rotationDrag.startRotation + angle - rotationDrag.startAngle).toFixed(1));
    marker.dataset.rotation = String(seal.rotation);
    updatePreview();
    event.preventDefault();
  };
  const endRotationDrag = async (event) => {
    if (!rotationDrag || event.pointerId !== rotationDrag.pointerId) return;
    rotationDrag = null;
    lightbox.classList.remove('is-seal-dragging');
    scheduleSealView();
    await save();
  };
  const updateHandleDrag = (event) => {
    if (!handleDrag || event.pointerId !== handleDrag.pointerId) return;
    const seal = currentSeals()[handleDrag.index];
    const marker = annotations.querySelector(`.seal-marker[data-seal-index="${handleDrag.index}"]`);
    if (!seal || !marker) return;
    const rect = previewCrop.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2), dy = event.clientY - (rect.top + rect.height / 2);
    const radius = Math.max(1, rect.width / 2);
    seal.width = Number(Math.max(0, Math.min(1, Math.hypot(dx, dy) / radius - 1)).toFixed(3));
    seal.wideningRotation = Number((Number(seal.rotation || 0) + 90 - Math.atan2(dx, -dy) * 180 / Math.PI).toFixed(1));
    marker.dataset.width = String(seal.width);
    marker.dataset.wideningRotation = String(seal.wideningRotation);
    updatePreview();
    event.preventDefault();
  };
  const endHandleDrag = async (event) => {
    if (!handleDrag || event.pointerId !== handleDrag.pointerId) return;
    handleDrag = null;
    lightbox.classList.remove('is-seal-dragging');
    scheduleSealView();
    await save();
  };
  const endSealDrag = (event) => { if (!drag) return; const suppressClick = drag.suppressClick; drag = null; if (event?.type === 'pointerup' && suppressClick) ignoreSealClick = true; lightbox.classList.remove('is-seal-dragging'); scheduleSealView(); };
  const moveDrag = (event) => { if (!drag || event.pointerId !== drag.pointerId) return; const seal = currentSeals()[drag.index]; if (!seal) return; const p = point(event); seal.position = `${Math.max(0, Math.min(1, p.x + drag.offsetX)).toFixed(4)},${Math.max(0, Math.min(1, p.y + drag.offsetY)).toFixed(4)}`; render(); };
  const regionPoint = (event) => {
    const rect = regionOverlay.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) };
  };
  const drawRegion = (start, end) => {
    const minimum = 0.015;
    let x = Math.min(start.x, end.x), y = Math.min(start.y, end.y);
    let width = Math.abs(end.x - start.x), height = Math.abs(end.y - start.y);
    if (width < minimum) { width = minimum; x = Math.max(0, Math.min(1 - minimum, (start.x + end.x) / 2 - minimum / 2)); }
    if (height < minimum) { height = minimum; y = Math.max(0, Math.min(1 - minimum, (start.y + end.y) / 2 - minimum / 2)); }
    const box = regionBox;
    if (box) Object.assign(box.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` });
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)), width: Number(width.toFixed(4)), height: Number(height.toFixed(4)) };
  };
  if ($('#image-lightbox-editor')) $('#image-lightbox-editor').hidden = !editable;
  const openImageLink = (link) => {
    stopCrop();
    magnifierPoint = null;
    magnifierDismissed = false;
    setTranscriptionMode(false);
    if (transcriptionButton) { transcriptionButton.textContent = 'Transcription'; transcriptionButton.disabled = false; }
    const path = link.dataset.documentPath; const entryIndex = Number(link.dataset.entryIndex); const imageIndex = Number(link.dataset.imageIndex); const entry = path ? state.documents.get(path)?.entries?.[entryIndex] : null;
    transcriptionLanguage = entry?.german?.trim() ? 'german' : entry?.latin?.trim() ? 'latin' : 'german';
    if (transcriptionInput) transcriptionInput.value = entry?.[transcriptionLanguage] || '';
    const documentTitle = path ? state.documents.get(path)?.title : '';
    const filenameBase = [documentTitle, entry?.title, path?.split('/').pop()?.replace(/\.json$/i, '')]
      .map((value) => String(value || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '').slice(0, 150))
      .find(Boolean) || 'image';
    cropFilename = `${filenameBase}-text.png`;
    let node = entry && (Array.isArray(entry.img) ? entry.img[imageIndex] : entry.img);
    visibleRegions = node && typeof node === 'object' ? node.regions || [] : entry?.regions || [];
    if (node && typeof node !== 'object' && entry) { node = { src: node }; if (Array.isArray(entry.img)) entry.img[imageIndex] = node; else entry.img = node; }
    context = editable && entry && !node && entry.url
      ? { path, entry, entryIndex, imageIndex, entryImage: true }
      : editable && entry && node && typeof node === 'object' ? { path, node, entry, entryIndex, imageIndex } : null;
    if (context?.node && !Array.isArray(context.node.seals)) context.node.seals = [];
    selectedIndex = null; selectedRegionIndex = null; regionMode = false; lightbox.classList.toggle('is-editable', Boolean(context)); render();
    const item = entry && Array.isArray(entry.img) ? entry.img[imageIndex] : null;
    const directSource = collectionLinks?.entry === entry ? (typeof item === 'string' ? item : item?.src) : '';
    const sources = [...new Set([directSource, link.dataset.imageSrc, link.dataset.imageFallback, link.querySelector('img')?.currentSrc].filter(Boolean))];
    const cropSource = link.dataset.imageSrc || sources[0] || '';
    const cropDriveId = driveFileId(cropSource) || driveFileId(link.dataset.imageFallback);
    if (cropDriveId) {
      const driveSource = location.hostname.endsWith('github.io')
        ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(cropDriveId)}`
        : `/api/drive-thumbnail?id=${encodeURIComponent(cropDriveId)}&size=original&scope=${path?.startsWith('data/documents/') ? 'documents' : 'images'}`;
      cropSources = [driveSource, cropSource].filter((source, index, list) => source && list.indexOf(source) === index);
    } else if (path?.startsWith('data/documents/') && /^https?:\/\//i.test(cropSource) && !location.hostname.endsWith('github.io')) {
      const cachedSource = `/api/document-image?url=${encodeURIComponent(cropSource)}`;
      cropSources = [cachedSource, cropSource];
    } else cropSources = cropSource ? [cropSource] : [];
    let sourceIndex = 0;
    image.onerror = () => { sourceIndex += 1; if (sourceIndex < sources.length) image.src = sources[sourceIndex]; };
    image.onload = () => { updateGeometry(); scheduleSealView(); updatePreview(); if (transcriptionZoom > 1) applyTranscriptionZoom(); };
    image.referrerPolicy = 'no-referrer';
    image.alt = link.querySelector('img')?.alt || (typeof item === 'object' ? item?.name : '') || '';
    const imageDescription = (typeof item === 'object' && item?.description) || link.dataset.imageDescription || '';
    if (descriptionText) descriptionText.textContent = imageDescription;
    if (description) { description.hidden = !imageDescription; requestAnimationFrame(updateDescriptionLayout); }
    if (typeof lightbox.showModal === 'function') {
      if (!lightbox.open) lightbox.showModal();
    } else {
      lightbox.setAttribute('open', '');
    }
    image.src = sources[sourceIndex] || '';
    updateGeometry();
  };
  $('#content')?.addEventListener('click', (event) => {
    const coverButton = event.target?.closest?.('[data-open-collection-cover]');
    if (coverButton) {
      event.preventDefault();
      const entryIndex = Number(coverButton.dataset.openCollectionCover);
      const entry = state.documents.get(state.manifest.images)?.entries?.[entryIndex];
      const links = [...coverButton.parentElement.querySelectorAll('.model-collection-cover-images .image-link')];
      if (!entry || !links.length) return;
      const currentCover = entry.coverImage;
      const currentDriveId = driveFileId(currentCover);
      const matchingLink = links.findIndex((link) => {
        const source = link.dataset.imageSrc;
        return currentDriveId ? driveFileId(source) === currentDriveId : source === currentCover;
      });
      const index = matchingLink >= 0 ? matchingLink : 0;
      documentLinks = null;
      collectionLinks = { entry, entryIndex, links, index };
      openImageLink(links[index]);
      return;
    }
    const link = event.target?.closest?.('.image-link'); if (!link) return; event.preventDefault();
    collectionLinks = null;
    const gallery = link.dataset.documentPath?.startsWith('data/documents/') && link.closest('.entry-images');
    const links = gallery ? [...gallery.querySelectorAll('.image-link')] : [];
    documentLinks = links.length > 1 ? { links, index: links.indexOf(link) } : null;
    openImageLink(link);
  });
  const moveDocumentImage = async (step) => {
    if (!documentLinks) return;
    const nextIndex = documentLinks.index + step;
    if (nextIndex < 0 || nextIndex >= documentLinks.links.length) return;
    if (previousImage) previousImage.disabled = true;
    if (nextImage) nextImage.disabled = true;
    try {
      if (context && !await save()) return;
      documentLinks.index = nextIndex;
      openImageLink(documentLinks.links[nextIndex]);
    } finally {
      if (previousImage) previousImage.disabled = false;
      if (nextImage) nextImage.disabled = false;
    }
  };
  previousImage?.addEventListener('click', () => moveDocumentImage(-1));
  nextImage?.addEventListener('click', () => moveDocumentImage(1));
  const moveCollectionCover = async (step) => {
    if (!collectionLinks) return;
    const nextIndex = (collectionLinks.index + step + collectionLinks.links.length) % collectionLinks.links.length;
    const link = collectionLinks.links[nextIndex];
    const source = link.dataset.imageSrc;
    if (!source) return;
    if (context && !await save()) return;
    const previousIndex = collectionLinks.index;
    const previousCover = collectionLinks.entry.coverImage;
    collectionLinks.index = nextIndex;
    collectionLinks.entry.coverImage = source;
    if (editable) try {
      setStatus('Saving cover…');
      const result = await repository.saveDocument(state.manifest.images, state.documents.get(state.manifest.images));
      markSaved(state.manifest.images, result.version);
      setStatus('');
    } catch (error) {
      collectionLinks.index = previousIndex;
      if (previousCover === undefined) delete collectionLinks.entry.coverImage;
      else collectionLinks.entry.coverImage = previousCover;
      console.error('Failed to save collection cover image', error);
      setStatus(error?.message || String(error), true);
      return;
    }
    openImageLink(link);
  };
  collectionPrevious?.addEventListener('click', () => moveCollectionCover(-1));
  collectionNext?.addEventListener('click', () => moveCollectionCover(1));
  window.addEventListener('resize', () => { updateDescriptionLayout(); updateGeometry(); scheduleSealView(); updatePreview(); if (transcriptionModeActive) applyTranscriptionZoom(); }, { passive: true });
  regionButton?.addEventListener('click', () => { regionMode = !regionMode; regionDrag = null; if (regionBox) regionBox.removeAttribute('style'); ignoreFocusClick = false; selectedIndex = null; updateFocusOverlay(); });
  removeRegionButton?.addEventListener('click', async () => {
    const regions = currentRegions();
    if (selectedRegionIndex === null || !regions[selectedRegionIndex]) return;
    regions.splice(selectedRegionIndex, 1);
    selectedRegionIndex = null;
    render();
    await save();
  });
  cropButton?.addEventListener('click', async () => {
    const region = currentRegions().find((item) => item?.name === 'text');
    if (!region || !image.naturalWidth || !cropSources.length) return;
    const generation = ++cropGeneration;
    cropButton.disabled = true; cropStatus.textContent = 'Cropping text region…';
    const selection = { x: Number(region.x), y: Number(region.y), width: Number(region.width), height: Number(region.height) };
    let bitmap;
    try {
      if (!Object.values(selection).every(Number.isFinite) || selection.width <= 0 || selection.height <= 0) throw new Error('The text region has invalid coordinates.');
      let loadError;
      for (const source of cropSources) {
        try {
          const response = await fetch(source, { referrerPolicy: 'no-referrer' });
          if (!response.ok) throw new Error(`Image request failed (${response.status}).`);
          bitmap = await createImageBitmap(await response.blob());
          break;
        } catch (error) { loadError = error; }
      }
      if (!bitmap) throw loadError || new Error('Could not load the original image.');
      if (generation !== cropGeneration) return;
      const x = Math.floor(selection.x * bitmap.width), y = Math.floor(selection.y * bitmap.height);
      const right = Math.min(bitmap.width, Math.ceil((selection.x + selection.width) * bitmap.width));
      const bottom = Math.min(bitmap.height, Math.ceil((selection.y + selection.height) * bitmap.height));
      const canvas = document.createElement('canvas'); canvas.width = right - x; canvas.height = bottom - y;
      const drawing = canvas.getContext('2d');
      if (!drawing || !canvas.width || !canvas.height) throw new Error('Could not create the crop.');
      drawing.drawImage(bitmap, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (generation !== cropGeneration) return;
      if (!blob) throw new Error('Could not create the crop image.');
      const url = URL.createObjectURL(blob); const link = document.createElement('a');
      link.href = url; link.download = cropFilename; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      cropStatus.textContent = '';
    } catch (error) {
      if (generation !== cropGeneration) return;
      console.error('Could not crop the original image', error);
      cropStatus.textContent = 'Could not access the original image for cropping.';
    } finally { bitmap?.close(); cropButton.disabled = false; }
  });
  transcriptionButton?.addEventListener('click', async () => {
    if (transcriptionModeActive) {
      if (context?.entry && transcriptionInput) {
        context.entry[transcriptionLanguage] = transcriptionInput.value;
        if (!await save()) return;
      }
      setTranscriptionMode(false);
      transcriptionButton.textContent = 'Transcription';
      return;
    }
    const region = currentRegions().find((item) => item?.name === 'text');
    if (!region) return;
    transcriptionZoom = transcriptionMinimumZoom();
    transcriptionFocus = { x: Number(region.x) + Number(region.width) / 2, y: Number(region.y) + Number(region.height) / 2 };
    setTranscriptionMode(true);
    applyTranscriptionZoom();
    transcriptionButton.textContent = 'Full image';
  });
  stage.addEventListener('wheel', (event) => {
    if (!lightbox.classList.contains('is-transcription-mode')) return;
    event.preventDefault();
    setTranscriptionFocusFromPointer(event);
    const minimumZoom = transcriptionMinimumZoom();
    transcriptionZoom = Math.max(minimumZoom, Math.min(Math.max(8, minimumZoom), transcriptionZoom * (event.deltaY < 0 ? 1.2 : 1 / 1.2)));
    applyTranscriptionZoom();
    syncTranscriptionTextToImageFocus();
  }, { passive: false });
  stage.addEventListener('pointermove', (event) => {
    if (!lightbox.classList.contains('is-transcription-mode') || transcriptionZoom <= 1) return;
    setTranscriptionFocusFromPointer(event);
    applyTranscriptionZoom();
    syncTranscriptionTextToImageFocus();
  });
  transcriptionInput?.addEventListener('input', () => {
    if (context?.entry && transcriptionLanguage) context.entry[transcriptionLanguage] = transcriptionInput.value;
    if (transcriptionModeActive) applyTranscriptionZoom();
  });
  transcriptionInput?.addEventListener('change', () => { if (context?.entry) save(); });
  transcriptionInput?.addEventListener('wheel', (event) => {
    if (!transcriptionModeActive) return;
    event.preventDefault();
    setTranscriptionFocusFromTextPointer(event);
    const minimumZoom = transcriptionMinimumZoom();
    transcriptionZoom = Math.max(minimumZoom, Math.min(Math.max(8, minimumZoom), transcriptionZoom * (event.deltaY < 0 ? 1.2 : 1 / 1.2)));
    applyTranscriptionZoom();
    syncTranscriptionTextToImageFocus();
  }, { passive: false });
  transcriptionPanel?.addEventListener('pointermove', (event) => {
    if (!transcriptionModeActive) return;
    setTranscriptionFocusFromTextPointer(event);
    applyTranscriptionZoom();
    syncTranscriptionTextToImageFocus();
  });
  closeButton.addEventListener('click', close);
  previewName?.addEventListener('input', () => { const seal = selectedIndex === null ? null : currentSeals()[selectedIndex]; if (seal) seal.person = previewName.value; });
  document.querySelectorAll('input[name="image-lightbox-seal-type"]').forEach((input) => input.addEventListener('change', () => { const seal = selectedIndex === null ? null : currentSeals()[selectedIndex]; if (seal && input.checked) { if (input.value === 'unknown') delete seal.type; else seal.type = input.value; } }));
  annotations.addEventListener('pointerdown', (event) => { const rotationHandle = event.target.closest('.seal-marker-rotation-handle'); if (context && rotationHandle) { startRotationDrag(event, Number(rotationHandle.closest('.seal-marker').dataset.sealIndex), rotationHandle.closest('.seal-marker')); return; } const handle = event.target.closest('.seal-marker-adjustment-handle'); if (context && handle) { startHandleDrag(event, Number(handle.closest('.seal-marker').dataset.sealIndex), handle); return; } const marker = event.target.closest('.seal-marker'); if (context && marker) startDrag(event, Number(marker.dataset.sealIndex), marker); }); annotations.addEventListener('pointermove', (event) => { updateHandleDrag(event); updateRotationDrag(event); moveDrag(event); }); annotations.addEventListener('pointerup', (event) => { endHandleDrag(event); endRotationDrag(event); endSealDrag(); }); annotations.addEventListener('pointercancel', (event) => { endHandleDrag(event); endRotationDrag(event); endSealDrag(); });
  regionOverlay?.addEventListener('pointerdown', (event) => {
    if (!regionMode || !regionOverlay.clientWidth || !regionOverlay.clientHeight) return;
    if (regionDrag?.waiting) { regionDrag.pointerId = event.pointerId; regionDrag.waiting = false; regionDrag.secondClick = true; }
    else { const p = regionPoint(event); regionDrag = { pointerId: event.pointerId, start: p, moved: false }; }
    regionOverlay.classList.remove('has-pointer');
  });
  regionOverlay?.addEventListener('pointermove', (event) => {
    if (!regionMode || regionDrag) return;
    const rect = regionOverlay.getBoundingClientRect();
    regionOverlay.style.setProperty('--pointer-x', `${event.clientX - rect.left}px`);
    regionOverlay.style.setProperty('--pointer-y', `${event.clientY - rect.top}px`);
    regionOverlay.classList.add('has-pointer');
  });
  regionOverlay?.addEventListener('pointerleave', () => regionOverlay.classList.remove('has-pointer'));
  window.addEventListener('pointermove', (event) => {
    if (!regionDrag || (!regionDrag.waiting && regionDrag.pointerId !== event.pointerId)) return;
    const current = regionPoint(event);
    if (Math.abs(current.x - regionDrag.start.x) + Math.abs(current.y - regionDrag.start.y) > 0.005) regionDrag.moved = true;
    if (regionMode) drawRegion(regionDrag.start, current);
  });
  window.addEventListener('pointerup', async (event) => {
    if (!regionDrag || event.pointerId !== regionDrag.pointerId) return;
    if (!regionMode) { regionDrag = null; return; }
    if (!regionDrag.moved && !regionDrag.secondClick) { regionDrag.waiting = true; return; }
    const region = drawRegion(regionDrag.start, regionPoint(event));
    regionDrag = null;
    const owner = context?.node || context?.entry;
    if (owner) {
      const name = isSealImage() ? 'text' : window.prompt('Name this image region:');
      if (name?.trim()) {
        if (!Array.isArray(owner.regions)) owner.regions = [];
        owner.regions.push({ ...region, name: isSealImage() ? 'text' : name.trim() });
        render(); await save();
      }
    }
    regionMode = false;
    regionDrag = null; ignoreFocusClick = true; updateFocusOverlay();
  });
  window.addEventListener('pointercancel', () => { regionDrag = null; });
  regionOverlay?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (ignoreFocusClick) { ignoreFocusClick = false; return; }
    if (regionMode) event.preventDefault();
  });
  preview?.addEventListener('pointerdown', (event) => { if (!context || selectedIndex === null || !preview.classList.contains('is-seal-preview')) return; if (event.target.closest('.seal-marker-rotation-handle')) startRotationDrag(event, selectedIndex, previewCrop, event.target); else if (event.target.closest('.seal-marker-adjustment-handle')) startHandleDrag(event, selectedIndex, event.target); else if (event.target.closest('.seal-crop')) { const rect = previewCrop.getBoundingClientRect(); const distance = Math.hypot(event.clientX - (rect.left + rect.width / 2), event.clientY - (rect.top + rect.height / 2)); if (distance >= rect.width / 2 - 8) startRotationDrag(event, selectedIndex, previewCrop); else startDrag(event, selectedIndex, preview); } }); preview?.addEventListener('pointermove', (event) => { updateHandleDrag(event); updateRotationDrag(event); moveDrag(event); }); preview?.addEventListener('pointerup', (event) => { endHandleDrag(event); endRotationDrag(event); endSealDrag(event); }); preview?.addEventListener('pointercancel', (event) => { endHandleDrag(event); endRotationDrag(event); endSealDrag(event); });
  stage.addEventListener('click', async (event) => {
    if (!context || lightbox.classList.contains('is-cropping')) return;
    if (ignoreSealClick) { ignoreSealClick = false; event.preventDefault(); event.stopPropagation(); return; }
    const marker = event.target.closest?.('.seal-marker'); if (marker) { const seal = currentSeals()[Number(marker.dataset.sealIndex)]; if (seal) { const [x, y] = String(seal.position || '').split(',').map(Number); magnifierPoint = { x, y }; } magnifierDismissed = false; selectedIndex = Number(marker.dataset.sealIndex); render(); return; } const old = selectedIndex; selectedIndex = null; const rect = annotations.getBoundingClientRect(); if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) { magnifierPoint = point(event); const box = lightbox.getBoundingClientRect(); if (preview) { preview.style.left = `${event.clientX - box.left}px`; preview.style.top = `${event.clientY - box.top}px`; } } else magnifierPoint = null; magnifierDismissed = true; render(); if (old !== null) await save();
  });
  annotations.addEventListener('click', async (event) => {
    const marker = event.target.closest('.image-region');
    if (!context || !marker) return;
    event.stopPropagation();
    const owner = context.node || context.entry;
    const regions = owner?.regions || [];
    const region = regions[Number(marker.dataset.regionIndex)];
    if (!region) return;
    selectedRegionIndex = Number(marker.dataset.regionIndex);
    render();
    if (region.name === 'text') return;
    const name = window.prompt('Rename image region (leave empty to keep the current name):', region.name);
    if (name === null || !name.trim()) return;
    region.name = name.trim();
    render();
    await save();
  });
  stage.addEventListener('pointermove', (event) => { if (regionDrag || selectedIndex !== null || lightbox.classList.contains('is-cropping')) return; const rect = annotations.getBoundingClientRect(); if (!rect.width || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) { magnifierPoint = null; magnifierDismissed = false; updatePreview(); return; } magnifierPoint = point(event); magnifierDismissed = false; updatePreview(); const box = lightbox.getBoundingClientRect(); if (preview) { preview.style.left = `${event.clientX - box.left}px`; preview.style.top = `${event.clientY - box.top}px`; } });
  stage.addEventListener('pointerleave', () => { if (selectedIndex === null) { magnifierPoint = null; updatePreview(); } });
  lightbox.addEventListener('wheel', (event) => {
    if (description?.contains(event.target)) return;
    event.preventDefault();
    if (selectedIndex === null && magnifierPoint) {
      magnifierDismissed = false;
      magnifierSize = Math.max(0.03, Math.min(magnifierMaximumSize(), magnifierSize + (event.deltaY < 0 ? -MAGNIFIER_SIZE_STEP : MAGNIFIER_SIZE_STEP)));
      updatePreview();
      return;
    }
    if (!context) return;
    const marker = event.target.closest('.seal-marker');
    const index = marker ? Number(marker.dataset.sealIndex) : selectedIndex;
    const seal = index === null ? null : currentSeals()[index];
    if (seal && index === selectedIndex) {
      seal.size = Math.max(0.01, Math.min(0.5, Number(seal.size) + (event.deltaY < 0 ? 0.0005 : -0.0005)));
      lightbox.classList.add('is-seal-resizing');
      clearTimeout(sealResizeTimer);
      sealResizeTimer = setTimeout(() => lightbox.classList.remove('is-seal-resizing'), 400);
      render();
    }
  }, { passive: false });
  $('#image-lightbox-add-seal')?.addEventListener('click', () => { if (!context) return; const person = window.prompt('Person shown by this seal:'); if (!person?.trim()) return; currentSeals().push({ person: person.trim(), position: '0.5,0.5', size: 0.08, width: 0, wideningRotation: 0, rotation: 0, type: 'full' }); selectedIndex = currentSeals().length - 1; render(); });
  $('#image-lightbox-remove-seal')?.addEventListener('click', () => { if (selectedIndex !== null) { currentSeals().splice(selectedIndex, 1); selectedIndex = null; render(); } });
  $('#image-lightbox-remove-image')?.addEventListener('click', async () => {
    if (!context || !await confirmImageRemoval()) return;
    const document = state.documents.get(context.path); const entry = document?.entries?.[Number(context.entryIndex)];
    if (!entry) return;
    if (Array.isArray(entry.img)) {
      const item = entry.img[Number(context.imageIndex)];
      if (item && typeof item === 'object') item.deleted = true; else entry.img[Number(context.imageIndex)] = { src: item, deleted: true };
    } else if (entry.img && typeof entry.img === 'object') entry.img.deleted = true;
    else entry.img = { src: entry.img, deleted: true };
    if (await save()) { lightbox.close(); await rerender?.(); }
  });
  descriptionClose?.addEventListener('click', () => { if (description) { description.hidden = true; updateDescriptionLayout(); } });
  lightbox.addEventListener('click', (event) => { if (!context && event.target === lightbox) close(); });
  lightbox.addEventListener('cancel', (event) => { event.preventDefault(); if (lightbox.classList.contains('is-cropping')) stopCrop(); else close(); });
  lightbox.addEventListener('close', () => { clearTimeout(sealViewTimer); stopCrop(); cropSources = []; setTranscriptionMode(false); if (transcriptionButton) { transcriptionButton.textContent = 'Transcription'; transcriptionButton.disabled = false; transcriptionButton.hidden = true; } image.removeAttribute('src'); annotations.replaceChildren(); if (descriptionText) descriptionText.textContent = ''; if (description) description.hidden = true; stage.style.height = ''; if (preview) preview.hidden = true; context = null; collectionLinks = null; documentLinks = null; if (previousImage) previousImage.hidden = true; if (nextImage) nextImage.hidden = true; if (collectionNavigation) collectionNavigation.hidden = true; visibleRegions = []; selectedIndex = null; selectedRegionIndex = null; drag = null; regionDrag = null; regionMode = false; regionOverlay?.classList.remove('is-visible', 'is-editing', 'has-pointer'); magnifierPoint = null; magnifierDismissed = false; lightbox.classList.remove('is-editable'); setStatus(''); });
}
