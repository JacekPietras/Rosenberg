export function hasProposedLabelFilter(labels) {
  return labels.some((label) => /^proposed:\s*\S/i.test(label));
}

export function meetsConfidenceThreshold(doc, selectedLabels, threshold) {
  if (!hasProposedLabelFilter(selectedLabels)) return true;
  const confidence = doc?.confidence;
  return typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence >= threshold / 100;
}

export function confidencePercentage(doc) {
  const confidence = doc?.confidence;
  return typeof confidence === 'number' && Number.isFinite(confidence) && confidence >= 0 && confidence <= 1
    ? Math.round(confidence * 100) : null;
}
