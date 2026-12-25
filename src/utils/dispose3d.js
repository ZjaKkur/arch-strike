// Utilidades seguras para liberar geometrías y materiales Three.js sin destruir recursos/texturas cacheados
export function isSharedResource(res) {
  return Boolean(res?.userData?.sharedAsset);
}

export function disposeObject3D(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (isSharedResource(obj)) return;
    if (obj.geometry && !isSharedResource(obj.geometry)) {
      obj.geometry.dispose();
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
