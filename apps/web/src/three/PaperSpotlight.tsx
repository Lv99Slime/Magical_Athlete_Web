import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Cutout } from "./PaperScenery";
import { PAPER } from "./paperTheme";
import { spotlightPose } from "./stageMotion";
import { TILE_HEIGHT } from "./trackLayout3d";

const POINTS = 12;
const OUTER_RADIUS = 1.0;
const INNER_RADIUS = 0.62;
const ABOVE_TILE = 0.004;
const HIDDEN_SCALE = 0.001;

function burstShape(): THREE.Shape {
  const shape = new THREE.Shape();
  for (let corner = 0; corner < POINTS * 2; corner++) {
    const radius = corner % 2 === 0 ? OUTER_RADIUS : INNER_RADIUS;
    const angle = (corner / (POINTS * 2)) * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (corner === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

export interface SpotlightTrigger {
  id: number;
  x: number;
  z: number;
}

/**
 * A paper starburst that pops out of the page under a pawn whose power goes
 * off. Kept mounted permanently so triggering a power never compiles shaders or
 * flashes at full scale on its first frame.
 */
export function PaperSpotlight({ effect }: { effect?: SpotlightTrigger }) {
  const burst = useRef<THREE.Group>(null);
  const started = useRef<number | undefined>(undefined);
  const shape = useMemo(burstShape, []);
  useLayoutEffect(() => {
    const group = burst.current;
    if (!group) return;
    if (!effect) {
      group.visible = false;
      started.current = undefined;
      return;
    }
    group.position.set(effect.x, TILE_HEIGHT + ABOVE_TILE, effect.z);
    group.scale.setScalar(HIDDEN_SCALE);
    group.rotation.y = 0;
    group.visible = true;
    started.current = performance.now();
  }, [effect?.id, effect?.x, effect?.z]);
  useFrame(() => {
    const group = burst.current;
    if (!group || !group.visible || started.current === undefined) return;
    const pose = spotlightPose(performance.now() - started.current);
    if (pose.done) {
      group.visible = false;
      return;
    }
    group.scale.setScalar(Math.max(HIDDEN_SCALE, pose.scale));
    group.rotation.y = pose.turn;
  });
  return (
    <group
      ref={burst}
      visible={false}
      scale={HIDDEN_SCALE}
      position={[0, TILE_HEIGHT + ABOVE_TILE, 0]}
    >
      <group rotation={[-Math.PI / 2, 0, 0]}>
        <Cutout
          shape={shape}
          colour={PAPER.yellow}
          position={[0, 0, 0]}
          castShadow={false}
        />
      </group>
    </group>
  );
}
