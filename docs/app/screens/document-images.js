export function recordHasImages(doc) {
  return (doc?.entries || []).some((entry) => {
    const images = Array.isArray(entry.img) ? entry.img : [entry.img];
    return images.some((image) => {
      if (image && typeof image === 'object' && image.deleted === true) return false;
      return typeof image === 'string' ? Boolean(image.trim()) : Boolean(typeof image?.src === 'string' && image.src.trim());
    });
  });
}
