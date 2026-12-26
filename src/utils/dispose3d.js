// Utilidades seguras para liberar geometrías, materiales y esqueletos Three.js sin destruir recursos/texturas cacheados
export function isSharedResource(res) {
  return Boolean(res?.userData?.sharedAsset);
}

export function disposeObject3D(root) {
  if (!root) return;
  const disposedSkeletons = new Set();
  root.traverse((obj) => {
    if (isSharedResource(obj)) return;
    if (obj.geometry && !isSharedResource(obj.geometry)) {
      obj.geometry.dispose();
    }
    if (obj.isInstancedMesh && typeof obj.dispose === 'function') {
      obj.dispose();
    }
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          if (m && !isSharedResource(m) && typeof m.dispose === 'function') m.dispose();
        }
      } else if (!isSharedResource(obj.material) && typeof obj.material.dispose === 'function') {
        obj.material.dispose();
      }
    }
    if (
      obj.isSkinnedMesh &&
      obj.skeleton &&
      !isSharedResource(obj.skeleton) &&
      !disposedSkeletons.has(obj.skeleton) &&
      typeof obj.skeleton.dispose === 'function'
    ) {
      disposedSkeletons.add(obj.skeleton);
      obj.skeleton.dispose();
    }
  });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
