import { escapeHtml } from './html.js';
import { localImageName, imageRootForPath } from './image-paths.js?v=2';
import { sealAnnotationMarkup } from './seal-markup.js?v=2';

function cachedDriveThumbnail(url, location = window.location, size = 'w480', scope = 'images') {
  let id = '';
  try {
    const parsed = new URL(url);
    id = parsed.hostname === 'drive.google.com' ? parsed.searchParams.get('id') || '' : parsed.pathname.match(/\/d\/([^/=]+)/)?.[1] || '';
  } catch {}
  if (!/^[\w-]+$/.test(id)) return '';
  if (location.hostname.endsWith('github.io')) {
    return size === 'original' ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}` : '';
  }
  return `/api/drive-thumbnail?id=${encodeURIComponent(id)}&size=${size}&scope=${scope}`;
}

export function createImageRenderer({ location = window.location, state } = {}) {
  const regionMarkup = (regions = []) => regions.map((region) => {
    const { x, y, width, height } = region || {};
    if (![x, y, width, height].every((value) => Number.isFinite(Number(value))) || !String(region?.name || '').trim()) return '';
    return `<span class="image-region" style="left:${Number(x) * 100}%;top:${Number(y) * 100}%;width:${Number(width) * 100}%;height:${Number(height) * 100}%"><span>${escapeHtml(region.name)}</span></span>`;
  }).join('');
  return function imageMarkup(value = '', legacySeals = [], context = {}) {
    const nodes = Array.isArray(value) ? value : [value];
    const parts = location.pathname.split('/').filter(Boolean);
    const owner = location.hostname.split('.')[0]; const repository = parts[0];
    const images = nodes.map((node, imageIndex) => {
      if (node && typeof node === 'object' && node.deleted === true) return '';
      const file = typeof node === 'object' && node !== null ? node.src : node;
      const seals = typeof node === 'object' && node !== null ? node.seals : imageIndex === 0 ? legacySeals : [];
      const fileName = String(file || '').trim(); if (!fileName) return '';
      const alt = String(node && typeof node === 'object' ? node.name || context.title || fileName : context.title || fileName);
      let source; let fallback = ''; let cachedSource = '';
      if (/^https?:\/\//i.test(fileName)) {
        const driveUrl = new URL(fileName);
        if (driveUrl.hostname === 'drive.google.com' || driveUrl.hostname.endsWith('googleusercontent.com')) {
          if (!/\.(?:svg|png|jpe?g|gif|webp)$/i.test(alt) && !context.title) return '';
          const driveFileId = driveUrl.hostname === 'drive.google.com'
            ? driveUrl.searchParams.get('id')
            : driveUrl.pathname.match(/\/d\/([^/=]+)/)?.[1];
          if (driveFileId && (driveUrl.pathname === '/thumbnail' || driveUrl.hostname.endsWith('googleusercontent.com'))) {
            fallback = fileName;
            const cacheScope = context.path?.startsWith('data/documents/') ? 'documents' : 'images';
            const cacheSize = context.thumbnail ? 'w480' : 'original';
            source = context.thumbnail
              ? cachedDriveThumbnail(fileName, location, cacheSize, cacheScope) || `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveFileId)}=w480`
              : cachedDriveThumbnail(fileName, location, cacheSize, cacheScope)
                || (location.hostname.endsWith('github.io') ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveFileId)}` : fileName);
          } else source = fileName;
          if (context.thumbnail && !fallback) fallback = fileName;
        } else if (context.direct && !context.path?.startsWith('data/books/')) {
          source = fileName;
        } else {
        fallback = fileName; const localName = localImageName(fileName, context.path?.startsWith('data/documents/'));
        if (!/\.(?:svg|png|jpe?g|gif|webp)$/i.test(localName)) return '';
        if (context.path?.startsWith('data/documents/') && !location.hostname.endsWith('github.io')) {
          cachedSource = `/api/document-image?url=${encodeURIComponent(fileName)}`;
        }
        const imagePath = `${imageRootForPath(context.path)}/img/${localName}`;
        const encoded = imagePath.split('/').map((part) => encodeURIComponent(part)).join('/');
        source = location.hostname.endsWith('github.io') ? `https://raw.githubusercontent.com/${owner}/${repository}/main/${encoded}` : `../${encoded}`;
        }
      } else {
        const fileParts = fileName.split('/');
        if (fileName.includes('\\') || fileParts.some((part) => !part || part === '.' || part === '..') || !/\.(?:svg|png|jpe?g|gif|webp)$/i.test(fileName)) return '';
        const imagePath = `${imageRootForPath(context.path)}/${fileName}`;
        const encoded = imagePath.split('/').map((part) => encodeURIComponent(part)).join('/');
        source = location.hostname.endsWith('github.io') ? `https://raw.githubusercontent.com/${owner}/${repository}/main/${encoded}` : `../${encoded}`;
      }
      const annotations = context.sealScreen ? '' : sealAnnotationMarkup(seals, escapeHtml, state?.personRecords);
      const sourceRegions = node && typeof node === 'object' ? node.regions : context.regions;
      const regions = context.showRegions === false ? '' : regionMarkup(sourceRegions);
      const fullSource = cachedSource || (context.path?.startsWith('data/books/') ? source : context.thumbnail
        ? cachedDriveThumbnail(fileName, location, 'original', context.path?.startsWith('data/documents/') ? 'documents' : 'images') || fallback || source
        : fallback || source);
      if (cachedSource) {
        source = cachedSource;
      }
      const finalFallbackAttribute = fallback ? ` data-fallback-src="${escapeHtml(fallback)}"` : '';
      const descriptionText = node && typeof node === 'object' ? node.description : context.description;
      const descriptionAttribute = descriptionText ? ` data-image-description="${escapeHtml(descriptionText)}"` : '';
      const focus = (node && typeof node === 'object' ? node.cropFocus : context.focus)
        || sourceRegions?.[0];
      const focusAttributes = focus && [focus.x, focus.y, focus.width, focus.height].every((value) => Number.isFinite(Number(value)))
        ? ` data-focus-x="${Number(focus.x)}" data-focus-y="${Number(focus.y)}" data-focus-width="${Number(focus.width)}" data-focus-height="${Number(focus.height)}"`
        : '';
      const image = `<img src="${escapeHtml(source)}" alt="${escapeHtml(alt)}" loading="${context.direct || context.eager ? 'eager' : 'lazy'}" referrerpolicy="no-referrer"${finalFallbackAttribute}${focusAttributes}>`;
      const edit = context.path && context.index !== null && context.index !== undefined ? ` data-document-path="${escapeHtml(context.path)}" data-entry-index="${context.index}" data-image-index="${context.imageIndex ?? imageIndex}"` : '';
      const link = `<a class="image-link" href="${escapeHtml(fullSource)}" aria-label="Open image" data-image-src="${escapeHtml(fullSource)}" data-image-fallback="${escapeHtml(fallback)}"${descriptionAttribute}${edit}>${image}</a>`;
      const content = context.crop ? `<span class="seal-crop is-loading" data-seal-x="${context.crop.x}" data-seal-y="${context.crop.y}" data-seal-size="${context.crop.size}" data-seal-width="${context.crop.width ?? 0}" data-seal-widening-rotation="${context.crop.wideningRotation || 0}" data-seal-rotation="${context.crop.rotation || 0}">${link}</span>` : annotations || regions ? `<span class="annotated-image">${link}${annotations}${regions}</span>` : link;
      const canDelete = state?.active === 'documents' && state.canEditDocuments && context.path?.startsWith('data/documents/') && context.index != null;
      const deleteButton = canDelete ? `<button class="document-image-delete" type="button" data-delete-image-path="${escapeHtml(context.path)}" data-entry-index="${context.index}" data-image-index="${imageIndex}" aria-label="Remove image" title="Remove image"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg></button><span class="document-image-status" role="status" aria-live="polite"></span>` : '';
      return context.direct ? `<span class="title-image">${content}</span>` : `<figure class="entry-image">${canDelete ? `<span class="entry-image-content">${content}${deleteButton}</span>` : content}</figure>`;
    }).filter(Boolean).join('');
    return images ? context.direct ? images : `<div class="entry-images">${images}</div>` : '';
  };
}

export function imageDisplayTitle(entry, fallback = '') {
  const date = entry.date ?? entry.year;
  return [entry.title || fallback, date ? `[${date}]` : ''].filter(Boolean).join(' ');
}

export function imageCardMarkup(entry, { media, focus, zoomToFocus = true, controls = '', label = '', place = '', fallbackTitle = '', titleMarkup = (value) => escapeHtml(value) } = {}) {
  const title = imageDisplayTitle(entry, fallbackTitle);
  const titleName = entry.title || fallbackTitle;
  const date = entry.date ?? entry.year;
  const titleContent = `<span class="model-title-name">${titleMarkup(titleName)}</span>${date ? ` [${escapeHtml(date)}]` : ''}`;
  const isCollection = entry.type === 'link' && entry.url;
  // Entity links cannot be nested inside a collection link.
  const heading = isCollection && !/<a\b/i.test(titleContent)
    ? `<a class="model-collection-anchor" href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer">${titleContent}</a>`
    : titleContent;
  if (media === undefined) {
    if (isCollection) {
      const cover = entry.coverImage;
      if (zoomToFocus) focus ||= entry.focus || entry.regions?.[0];
      const focusAttributes = focus && [focus.x, focus.y, focus.width, focus.height].every((value) => Number.isFinite(Number(value)))
        ? ` data-focus-x="${Number(focus.x)}" data-focus-y="${Number(focus.y)}" data-focus-width="${Number(focus.width)}" data-focus-height="${Number(focus.height)}"`
        : '';
      if (cover) {
        const thumbnail = cachedDriveThumbnail(cover);
        const fallback = /^https?:\/\//i.test(cover) ? ` data-fallback-src="${escapeHtml(cover)}"` : '';
        media = `<a class="model-collection-preview-link" href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${escapeHtml(title)} collection"><img class="model-collection-preview" src="${escapeHtml(thumbnail || cover)}" alt="${escapeHtml(title)}" referrerpolicy="no-referrer"${thumbnail ? fallback : ''}${focusAttributes}></a>`;
      } else media = '';
    } else if (entry.id) {
      media = `<div class="model-frame"><iframe title="${escapeHtml(title)}" src="https://sketchfab.com/models/${encodeURIComponent(entry.id)}/embed?ui_theme=dark" allow="autoplay; fullscreen; xr-spatial-tracking" allowfullscreen loading="lazy"></iframe></div>`;
    } else if (entry.url) {
      media = createImageRenderer()(entry.url, [], { title, focus: zoomToFocus ? (focus || entry.focus) : undefined, regions: entry.regions, showRegions: false });
    } else {
      media = entry.preview ? `<img class="model-collection-preview" src="${escapeHtml(entry.preview)}" alt="${escapeHtml(title)}" referrerpolicy="no-referrer">` : '';
    }
  }
  const modelLink = entry.sketchfabUrl ? `<a class="model-3d-link model-3d-overlay" href="${escapeHtml(entry.sketchfabUrl)}" target="_blank" rel="noopener noreferrer">3D</a>` : '';
  const cardClass = isCollection ? 'model-collection-link' : entry.id ? '' : 'armorial-card';
  const visualClass = isCollection ? 'model-collection-visual' : 'image-record-visual';
  return `<article class="model-card ${cardClass}"><div class="model-info"><h2 class="model-title">${heading}</h2></div><div class="${visualClass}">${media}${place}${modelLink}${controls}${label}</div></article>`;
}
