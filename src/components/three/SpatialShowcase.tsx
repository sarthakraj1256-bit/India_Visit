import { lazy, Suspense } from 'react';
import { ErrorBoundary } from '@/src/components/ui/ErrorBoundary';
import { SpatialFallback } from '@/src/components/three/SpatialFallback';
import { useDeviceCapabilities } from '@/src/hooks/useDeviceCapabilities';

const LazyArmillaryAstrolabe = lazy(
  () => import('@/src/components/three/ArmillaryAstrolabe')
);

interface SpatialShowcaseProps {
  variant?: 'hero' | 'section';
  className?: string;
}

export function SpatialShowcase({
  variant = 'hero',
  className = '',
}: SpatialShowcaseProps) {
  const { supportsWebGL, isSoftwareGl, prefersReducedMotion, isMobileViewport } =
    useDeviceCapabilities();

  return (
    <div className={`relative w-full h-full ${className}`}>
      {!supportsWebGL ? (
        <SpatialFallback variant={variant} />
      ) : (
        <ErrorBoundary fallback={<SpatialFallback variant={variant} />}>
          <Suspense fallback={<SpatialFallback variant={variant} />}>
            <LazyArmillaryAstrolabe
              variant={variant}
              isSoftwareGl={isSoftwareGl}
              prefersReducedMotion={prefersReducedMotion}
              isMobileViewport={isMobileViewport}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}
