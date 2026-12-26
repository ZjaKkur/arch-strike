// Detección no intrusiva de capacidades WebGL/GPU (singleton cacheado, seguro en Node headless)
let cachedInfo = null;

export function classifyHardwareCapabilities({
  webglVersion = 0,
  maxTextureSize = 2048,
  maxVertexUniformVectors = 128,
  maxSamples = 0,
  maxAnisotropy = 1,
  halfFloatColorBuffer = false,
  floatColorBuffer = false,
  vendor = '',
  renderer = '',
  unmaskedVendor = '',
  unmaskedRenderer = '',
  navStr = '',
} = {}) {
  const gpuStr = `${unmaskedRenderer} ${renderer} ${unmaskedVendor}`.trim();
  const isSoftwareRenderer = /swiftshader|llvmpipe|softpipe|lavapipe|software rasterizer|microsoft basic render/i.test(gpuStr);
  const isLlvmpipe = /llvmpipe|softpipe/i.test(gpuStr);
  const isLegacyGpu = /hd graphics 3000|hd graphics 2000|sandy bridge|ivy bridge|gma /i.test(gpuStr)
    || webglVersion < 2
    || maxTextureSize < 4096;
  const isDiscreteGpu = !isSoftwareRenderer && /nvidia|quadro|geforce|rtx|gtx|radeon rx|radeon pro|arc a/i.test(gpuStr);

  const isWindows = /win32|win64|windows/i.test(navStr);
  const isLinux = /linux/i.test(navStr) && !/android/i.test(navStr);
  const isApplePlatform = /macintosh|mac os x|iphone|ipad|ipod/i.test(navStr);
  const isWebKitMaskedGpu = /apple gpu/i.test(gpuStr) && (isLinux || !isApplePlatform);
  const isIntegratedOnWindows = isWindows
    && (/intel\(r\)\s*(hd|uhd|iris)|amd radeon\(tm\) graphics/i.test(gpuStr) || isSoftwareRenderer);

  let recommendedPreset = 'balanced';
  if (webglVersion < 2 || isLlvmpipe) recommendedPreset = 'ultra_low';
  else if (isSoftwareRenderer || isLegacyGpu || isWebKitMaskedGpu) recommendedPreset = 'performance';
  else if (isDiscreteGpu) recommendedPreset = 'high';

  const displayGpu = (unmaskedRenderer || renderer || 'GPU WebGL').replace(/ANGLE \((.*)\)/i, '$1').slice(0, 72);
  const summaryLabel = isWebKitMaskedGpu
    ? `${webglVersion === 2 ? 'WebGL2' : 'WebGL1'} • GPU enmascarada (WebKit2GTK Linux → Rendimiento)`
    : `${webglVersion === 2 ? 'WebGL2' : 'WebGL1'} • ${displayGpu}`;

  return {
    available: webglVersion > 0,
    webglVersion,
    maxTextureSize,
    maxVertexUniformVectors,
    maxSamples,
    maxAnisotropy,
    halfFloatColorBuffer,
    floatColorBuffer,
    vendor,
    renderer,
    unmaskedVendor,
    unmaskedRenderer,
    isSoftwareRenderer,
    isLegacyGpu,
    isWindows,
    isLinux,
    isWebKitMaskedGpu,
    isIntegratedOnWindows,
    isDiscreteGpu,
    recommendedPreset,
    summaryLabel,
  };
}

function fallbackHeadlessInfo() {
  return {
    available: false,
    webglVersion: 0,
    maxTextureSize: 2048,
    maxVertexUniformVectors: 128,
    maxSamples: 0,
    maxAnisotropy: 1,
    halfFloatColorBuffer: false,
    floatColorBuffer: false,
    vendor: 'unknown',
    renderer: 'headless',
    unmaskedVendor: '',
    unmaskedRenderer: '',
    isSoftwareRenderer: false,
    isLegacyGpu: true,
    isWindows: false,
    isLinux: false,
    isWebKitMaskedGpu: false,
    isIntegratedOnWindows: false,
    isDiscreteGpu: false,
    recommendedPreset: 'performance',
    summaryLabel: 'Headless / Sin WebGL',
  };
}

export function probeHardware(forceRefresh = false) {
  if (cachedInfo && !forceRefresh) return cachedInfo;
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    cachedInfo = fallbackHeadlessInfo();
    return cachedInfo;
  }

  let canvas = null;
  let gl = null;
  let webglVersion = 0;

  try {
    canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'default' });
    if (gl) {
      webglVersion = 2;
    } else {
      gl = canvas.getContext('webgl', { antialias: false })
        || canvas.getContext('experimental-webgl', { antialias: false });
      if (gl) webglVersion = 1;
    }
  } catch (_e) {
    gl = null;
  }

  if (!gl) {
    cachedInfo = fallbackHeadlessInfo();
    return cachedInfo;
  }

  try {
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048;
    const maxVertexUniformVectors = Number(gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS)) || 128;
    const maxSamples = webglVersion === 2 ? (Number(gl.getParameter(gl.MAX_SAMPLES)) || 0) : 0;

    const extAniso = gl.getExtension('EXT_texture_filter_anisotropic')
      || gl.getExtension('MOZ_EXT_texture_filter_anisotropic')
      || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    const maxAnisotropy = extAniso
      ? Math.max(1, Number(gl.getParameter(extAniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) || 1)
      : 1;

    const halfFloatColorBuffer = webglVersion === 2
      ? Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
      : Boolean(gl.getExtension('EXT_color_buffer_half_float'));
    const floatColorBuffer = Boolean(gl.getExtension('EXT_color_buffer_float'));

    const vendor = String(gl.getParameter(gl.VENDOR) || '');
    const renderer = String(gl.getParameter(gl.RENDERER) || '');
    let unmaskedVendor = '';
    let unmaskedRenderer = '';
    const dbgInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbgInfo) {
      unmaskedVendor = String(gl.getParameter(dbgInfo.UNMASKED_VENDOR_WEBGL) || '');
      unmaskedRenderer = String(gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) || '');
    }

    const navStr = `${navigator.userAgent || ''} ${navigator.platform || ''}`;
    cachedInfo = classifyHardwareCapabilities({
      webglVersion,
      maxTextureSize,
      maxVertexUniformVectors,
      maxSamples,
      maxAnisotropy,
      halfFloatColorBuffer,
      floatColorBuffer,
      vendor,
      renderer,
      unmaskedVendor,
      unmaskedRenderer,
      navStr,
    });
  } finally {
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch (_e) { /* ignore */ }
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  return cachedInfo;
}
