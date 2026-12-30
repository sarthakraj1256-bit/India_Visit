import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';

interface ArmillaryAstrolabeProps {
  variant?: 'hero' | 'section';
  isSoftwareGl: boolean;
  prefersReducedMotion: boolean;
  isMobileViewport: boolean;
}

interface AstrolabeAssemblyProps {
  variant: 'hero' | 'section';
  prefersReducedMotion: boolean;
  tickCount: number;
}

function AstrolabeAssembly({
  variant,
  prefersReducedMotion,
  tickCount,
}: AstrolabeAssemblyProps) {
  const rootRef = useRef<THREE.Group>(null);
  const innerRingRef = useRef<THREE.Mesh>(null);
  const outerEclipticRef = useRef<THREE.Mesh>(null);
  const coreRef = useRef<THREE.Group>(null);
  const ticksRef = useRef<THREE.InstancedMesh>(null);

  // Reusable scratch objects (zero per-frame allocations)
  const dummyObj = useMemo(() => new THREE.Object3D(), []);
  const targetRot = useMemo(() => ({ x: 0.16, y: -0.25 }), []);

  // Multi-material PBR palette with distinct roughness/metalness contrast
  const materials = useMemo(() => {
    const isHero = variant === 'hero';
    return {
      brushedGold: new THREE.MeshStandardMaterial({
        color: isHero ? '#D8B46C' : '#C2994F',
        metalness: 0.92,
        roughness: 0.22,
      }),
      antiqueBronze: new THREE.MeshStandardMaterial({
        color: isHero ? '#9D7741' : '#7D5C31',
        metalness: 0.78,
        roughness: 0.42,
      }),
      burgundyLacquer: new THREE.MeshStandardMaterial({
        color: '#5C1728',
        metalness: 0.15,
        roughness: 0.56,
      }),
      terracottaBead: new THREE.MeshStandardMaterial({
        color: '#B65339',
        metalness: 0.06,
        roughness: 0.72,
      }),
    };
  }, [variant]);

  // Procedural lathe geometry for pedestal plinth & lotus finial
  const pedestalGeometry = useMemo(() => {
    const points = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.68, 0),
      new THREE.Vector2(0.64, 0.06),
      new THREE.Vector2(0.46, 0.12),
      new THREE.Vector2(0.32, 0.22),
      new THREE.Vector2(0.14, 0.36),
      new THREE.Vector2(0.12, 0.52),
      new THREE.Vector2(0.001, 0.52),
    ];
    return new THREE.LatheGeometry(points, 36);
  }, []);

  const tickGeometry = useMemo(() => new THREE.BoxGeometry(0.018, 0.09, 0.022), []);

  // Dispose manually created materials & geometries on unmount
  useEffect(() => {
    return () => {
      Object.values(materials).forEach((m) => m.dispose());
      pedestalGeometry.dispose();
      tickGeometry.dispose();
    };
  }, [materials, pedestalGeometry, tickGeometry]);

  // Populate degree tick instances around the outer meridian ring
  useEffect(() => {
    if (!ticksRef.current) return;
    const radius = 1.48;
    for (let i = 0; i < tickCount; i += 1) {
      const angle = (i / tickCount) * Math.PI * 2;
      const isMajor = i % (tickCount / 4) === 0;
      dummyObj.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      dummyObj.rotation.set(0, 0, angle - Math.PI / 2);
      dummyObj.scale.set(isMajor ? 1.5 : 0.85, isMajor ? 1.55 : 0.85, isMajor ? 1.4 : 0.9);
      dummyObj.updateMatrix();
      ticksRef.current.setMatrixAt(i, dummyObj.matrix);
    }
    ticksRef.current.instanceMatrix.needsUpdate = true;
    ticksRef.current.computeBoundingSphere();
  }, [tickCount, dummyObj]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    if (!rootRef.current) return;

    // Gentle pointer parallax response
    targetRot.y = state.pointer.x * 0.28 - 0.18;
    targetRot.x = -state.pointer.y * 0.18 + 0.14;

    rootRef.current.rotation.y = THREE.MathUtils.damp(
      rootRef.current.rotation.y,
      targetRot.y + (prefersReducedMotion ? 0 : Math.sin(state.clock.elapsedTime * 0.28) * 0.16),
      2.6,
      dt
    );
    rootRef.current.rotation.x = THREE.MathUtils.damp(
      rootRef.current.rotation.x,
      targetRot.x,
      2.6,
      dt
    );

    if (!prefersReducedMotion) {
      if (outerEclipticRef.current) {
        outerEclipticRef.current.rotation.z += dt * 0.09;
      }
      if (innerRingRef.current) {
        innerRingRef.current.rotation.x += dt * 0.07;
        innerRingRef.current.rotation.y -= dt * 0.11;
      }
      if (coreRef.current) {
        coreRef.current.rotation.y += dt * 0.22;
      }
    }
  });

  // Cardinal node coordinates (North, East, South, West destinations)
  const cardinalNodes: Array<[number, number, number]> = [
    [0, 1.58, 0],
    [1.58, 0, 0],
    [0, -1.58, 0],
    [-1.58, 0, 0],
  ];

  return (
    <group position={[0, 0.08, 0]}>
      {/* Grounded turned-brass pedestal */}
      <mesh
        geometry={pedestalGeometry}
        material={materials.antiqueBronze}
        position={[0, -2.06, 0]}
        castShadow
        receiveShadow
      />
      {/* Pedestal trim collar */}
      <mesh
        material={materials.brushedGold}
        position={[0, -1.55, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <torusGeometry args={[0.16, 0.025, 16, 36]} />
      </mesh>

      {/* Main rotating armillary group */}
      <group ref={rootRef}>
        {/* 1. Primary outer meridian ring */}
        <mesh material={materials.brushedGold} castShadow>
          <torusGeometry args={[1.58, 0.048, 20, 72]} />
        </mesh>

        {/* 2. Secondary recessed bronze bezel */}
        <mesh material={materials.antiqueBronze}>
          <torusGeometry args={[1.49, 0.022, 16, 64]} />
        </mesh>

        {/* 3. Degree ticks instanced mesh */}
        <instancedMesh
          ref={ticksRef}
          args={[tickGeometry, materials.brushedGold, tickCount]}
          frustumCulled={false}
        />

        {/* 4. Inclined equatorial band */}
        <mesh
          ref={outerEclipticRef}
          material={materials.brushedGold}
          rotation={[Math.PI * 0.36, Math.PI * 0.14, 0]}
          castShadow
        >
          <torusGeometry args={[1.26, 0.036, 18, 64]} />
        </mesh>

        {/* 5. Deep burgundy lacquered declination ring */}
        <mesh
          ref={innerRingRef}
          material={materials.burgundyLacquer}
          rotation={[Math.PI * 0.18, -Math.PI * 0.25, Math.PI * 0.1]}
          castShadow
        >
          <torusGeometry args={[0.96, 0.044, 18, 56]} />
        </mesh>

        {/* 6. Polar axis rod */}
        <mesh material={materials.antiqueBronze} rotation={[0, 0, Math.PI * 0.13]}>
          <cylinderGeometry args={[0.022, 0.022, 3.24, 16]} />
        </mesh>

        {/* 7. Central celestial lotus core */}
        <group ref={coreRef}>
          <mesh material={materials.terracottaBead} castShadow>
            <octahedronGeometry args={[0.26, 0]} />
          </mesh>
          <mesh material={materials.brushedGold} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.38, 0.018, 12, 36]} />
          </mesh>
          <mesh material={materials.brushedGold} position={[0, 0.32, 0]}>
            <coneGeometry args={[0.07, 0.2, 8]} />
          </mesh>
          <mesh
            material={materials.brushedGold}
            position={[0, -0.32, 0]}
            rotation={[Math.PI, 0, 0]}
          >
            <coneGeometry args={[0.07, 0.2, 8]} />
          </mesh>
        </group>

        {/* 8. Four cardinal destination finials */}
        {cardinalNodes.map((pos, idx) => (
          <mesh
            key={idx}
            position={pos}
            material={idx === 0 ? materials.terracottaBead : materials.brushedGold}
          >
            <sphereGeometry args={[idx === 0 ? 0.088 : 0.068, 16, 16]} />
          </mesh>
        ))}

        {/* 9. Tiny north crest ring */}
        <mesh material={materials.brushedGold} position={[0, 1.72, 0]}>
          <torusGeometry args={[0.11, 0.02, 12, 28]} />
        </mesh>
      </group>
    </group>
  );
}

export default function ArmillaryAstrolabe({
  variant = 'hero',
  isSoftwareGl,
  prefersReducedMotion,
  isMobileViewport,
}: ArmillaryAstrolabeProps) {
  const dpr: [number, number] = isSoftwareGl
    ? [1, 1]
    : isMobileViewport
      ? [1, 1.35]
      : [1, 1.75];

  const tickCount = isMobileViewport ? 16 : 24;

  return (
    <Canvas
      dpr={dpr}
      camera={{ position: [0, 0.25, 5.1], fov: 38 }}
      gl={{
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      }}
      shadows={!isSoftwareGl}
      aria-label="Interactive 3D brass celestial astrolabe inspired by Jaipur astronomical heritage"
      role="img"
      className="w-full h-full touch-pan-y"
    >
      {/* Warm/cool balanced studio lighting */}
      <hemisphereLight args={['#FFF4E0', '#3E1C22', 0.95]} />
      <directionalLight
        position={[4.5, 5.5, 4]}
        intensity={2.4}
        color="#FFE5BA"
        castShadow={!isSoftwareGl}
        shadow-mapSize={[512, 512]}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-4, 2, -3]} intensity={1.1} color="#D8C2B0" />
      <pointLight position={[0, 0.5, 2.5]} intensity={0.7} color="#E69E73" distance={8} />

      {/* Zero-dependency procedural studio reflections for metallic gold */}
      <Environment resolution={128} frames={1}>
        <Lightformer
          form="rect"
          intensity={2.2}
          color="#FFF1D6"
          position={[4, 4, 3]}
          scale={[6, 4, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={1.3}
          color="#DFC389"
          position={[-4, 2, 2]}
          scale={[4, 4, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="ring"
          intensity={0.9}
          color="#B65339"
          position={[0, -3, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={8}
        />
      </Environment>

      <AstrolabeAssembly
        variant={variant}
        prefersReducedMotion={prefersReducedMotion}
        tickCount={tickCount}
      />

      {!isSoftwareGl && (
        <ContactShadows
          position={[0, -2.07, 0]}
          opacity={variant === 'hero' ? 0.35 : 0.28}
          scale={4.8}
          blur={2.4}
          far={3.5}
          color="#2C0A12"
          frames={1}
        />
      )}
    </Canvas>
  );
}
