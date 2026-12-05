"use client";

import { useMemo, useRef, useSyncExternalStore } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Vector2, type ShaderMaterial } from "three";
import { sandFragmentShader, sandVertexShader } from "./sandShader";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const STILL_FRAME_TIME = 9.2;

function subscribeToReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getReducedMotion() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getServerReducedMotion() {
  return false;
}

function SandPlane({ animated }: { animated: boolean }) {
  const materialRef = useRef<ShaderMaterial>(null);
  const elapsedRef = useRef(0);
  const uniforms = useMemo(
    () => ({
      uTime: { value: STILL_FRAME_TIME },
      uResolution: { value: new Vector2(1, 1) },
      uPixelRatio: { value: 1 },
    }),
    [],
  );

  useFrame((state, delta) => {
    const material = materialRef.current;
    if (!material) return;
    const dpr = state.viewport.dpr;
    material.uniforms.uResolution.value.set(
      state.size.width * dpr,
      state.size.height * dpr,
    );
    material.uniforms.uPixelRatio.value = dpr;
    if (animated) {
      elapsedRef.current += delta;
    }
    material.uniforms.uTime.value = animated
      ? elapsedRef.current
      : STILL_FRAME_TIME;
  });

  return (
    <mesh frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={sandVertexShader}
        fragmentShader={sandFragmentShader}
        uniforms={uniforms}
        depthTest={false}
        depthWrite={false}
      />
    </mesh>
  );
}

export default function SandLoop() {
  const reducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    getReducedMotion,
    getServerReducedMotion,
  );

  return (
    <div role="img" aria-label="Abstract sand animation" className="h-full w-full">
      <Canvas
        orthographic
        flat
        linear
        dpr={[1, 1.5]}
        frameloop={reducedMotion ? "demand" : "always"}
        gl={{
          antialias: false,
          alpha: false,
          powerPreference: "high-performance",
        }}
        fallback={<div className="h-full w-full bg-background" />}
      >
        <SandPlane animated={!reducedMotion} />
      </Canvas>
    </div>
  );
}
