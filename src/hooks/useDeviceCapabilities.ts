import { useEffect, useState } from 'react';

export interface DeviceCapabilities {
  supportsWebGL: boolean;
  isSoftwareGl: boolean;
  prefersReducedMotion: boolean;
  isMobileViewport: boolean;
}

function detectWebGL(): { supportsWebGL: boolean; isSoftwareGl: boolean } {
  if (typeof document === 'undefined') {
    return { supportsWebGL: false, isSoftwareGl: true };
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) {
      return { supportsWebGL: false, isSoftwareGl: true };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supportsWebGL: true, isSoftwareGl };
  } catch {
    return { supportsWebGL: false, isSoftwareGl: true };
  }
}

export function useDeviceCapabilities(): DeviceCapabilities {
  const [capabilities, setCapabilities] = useState<DeviceCapabilities>(() => {
    const { supportsWebGL, isSoftwareGl } = detectWebGL();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isMobileViewport =
      typeof window !== 'undefined' && window.innerWidth < 768;
    return { supportsWebGL, isSoftwareGl, prefersReducedMotion, isMobileViewport };
  });

  useEffect(() => {
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleMotionChange = (e: MediaQueryListEvent) => {
      setCapabilities((prev) => ({ ...prev, prefersReducedMotion: e.matches }));
    };

    const handleResize = () => {
      const mobile = window.innerWidth < 768;
      setCapabilities((prev) =>
        prev.isMobileViewport === mobile ? prev : { ...prev, isMobileViewport: mobile }
      );
    };

    motionQuery.addEventListener('change', handleMotionChange);
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      motionQuery.removeEventListener('change', handleMotionChange);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return capabilities;
}
