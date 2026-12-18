export function positionSealCrop(image, crop, x, y, size, sealWidth = 0, wideningRotation = 0, rotation = 0) {
  const cropSize = image.naturalHeight * Math.max(size, 0.035);
  const scale = crop.clientHeight / cropSize;
  const imageWidth = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  image.style.width = `${imageWidth}px`;
  image.style.height = `${height}px`;
  image.style.left = `${crop.clientWidth / 2 - x * imageWidth}px`;
  image.style.top = `${crop.clientHeight / 2 - y * height}px`;
  image.style.transformOrigin = `${x * imageWidth}px ${y * height}px`;
  image.style.transform = `rotate(${rotation}deg) rotate(${-wideningRotation}deg) scaleX(${1 + sealWidth}) rotate(${wideningRotation}deg)`;
}

export function setupSealAnnotations({ state = {}, position = positionSealCrop } = {}) {
  state.sealMarkerCleanup?.();
  state.sealMarkerCleanup = null;
  const annotatedImages = [...document.querySelectorAll('.annotated-image img')];
  const cropImages = [...document.querySelectorAll('.seal-crop img')];
  const focusedImages = [...document.querySelectorAll('img[data-focus-x]')].filter((image) => !image.closest('.seal-crop'));
  if (!annotatedImages.length && !cropImages.length && !focusedImages.length) return;
  const cropReveals = new Map();
  const revealsByCrop = new Map();
  const cropObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver((entries) => entries.forEach(({ target }) => revealsByCrop.get(target)?.()))
    : null;
  const update = () => {
    focusedImages.forEach((image) => {
      if (!image.naturalWidth || !image.naturalHeight) return;
      if (getComputedStyle(image).objectFit !== 'cover') return;
      const viewport = image.closest('.image-link, .model-collection-preview-link');
      if (!viewport) return;
      const box = viewport.getBoundingClientRect();
      const boxWidth = box.width, boxHeight = box.height;
      if (!boxWidth || !boxHeight) return;
      const focusWidth = Number(image.dataset.focusWidth), focusHeight = Number(image.dataset.focusHeight);
      if (!(focusWidth > 0) || !(focusHeight > 0)) return;
      const scale = Math.min(boxWidth / (focusWidth * image.naturalWidth), boxHeight / (focusHeight * image.naturalHeight));
      const renderedWidth = image.naturalWidth * scale, renderedHeight = image.naturalHeight * scale;
      const focusX = Number(image.dataset.focusX) + focusWidth / 2;
      const focusY = Number(image.dataset.focusY) + focusHeight / 2;
      viewport.style.position = 'relative';
      viewport.style.overflow = 'hidden';
      image.style.position = 'absolute';
      image.style.left = `${boxWidth / 2 - focusX * renderedWidth}px`;
      image.style.top = `${boxHeight / 2 - focusY * renderedHeight}px`;
      image.style.width = `${renderedWidth}px`;
      image.style.height = `${renderedHeight}px`;
      image.style.maxWidth = 'none';
      image.style.maxHeight = 'none';
      image.style.margin = '0';
      image.style.aspectRatio = 'auto';
      image.style.objectFit = 'initial';
      image.style.objectPosition = 'initial';
      image.style.transform = 'none';
    });
    annotatedImages.forEach((image) => {
      const height = image.clientHeight;
      image.closest('.annotated-image')?.querySelectorAll('.seal-marker').forEach((marker) => {
        marker.style.setProperty('--seal-diameter', `${height * Number(marker.dataset.size)}px`);
        marker.style.setProperty('--seal-width', Number(marker.dataset.width) || 0);
        marker.style.setProperty('--seal-widening-rotation', `${Number(marker.dataset.wideningRotation) || 0}deg`);
        marker.style.setProperty('--seal-rotation', `${Number(marker.dataset.rotation) || 0}deg`);
      });
    });
  };
  annotatedImages.forEach((image) => image.addEventListener('load', update));
  focusedImages.forEach((image) => image.addEventListener('load', update));
  cropImages.forEach((image) => {
    const crop = image.closest('.seal-crop');
    if (!crop) return;
    const values = ['sealX', 'sealY', 'sealSize', 'sealWidth', 'sealWideningRotation', 'sealRotation'].map((key) => Number(crop.dataset[key]));
    if (!values.every(Number.isFinite) || values[2] <= 0) return;
    const reveal = () => {
      if (!image.naturalWidth || !image.naturalHeight || !crop.clientWidth || !crop.clientHeight) return;
      position(image, crop, ...values);
      crop.classList.remove('is-loading');
    };
    cropReveals.set(image, reveal);
    revealsByCrop.set(crop, reveal);
    cropObserver?.observe(crop);
    image.addEventListener('load', reveal);
    if (image.complete) reveal();
  });
  const resize = () => {
    update();
    if (!cropObserver) cropReveals.forEach((reveal) => reveal());
  };
  window.addEventListener('resize', resize, { passive: true });
  state.sealMarkerCleanup = () => {
    annotatedImages.forEach((image) => image.removeEventListener('load', update));
    focusedImages.forEach((image) => image.removeEventListener('load', update));
    cropReveals.forEach((reveal, image) => image.removeEventListener('load', reveal));
    cropObserver?.disconnect();
    window.removeEventListener('resize', resize);
  };
  update();
}
