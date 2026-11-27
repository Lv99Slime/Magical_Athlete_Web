import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PAPER } from "./paperTheme";
import {
  CONFETTI_COLOURS,
  CONFETTI_MS,
  confettiPiece,
  confettiPose,
} from "./pawnMotion";
import { TILE_HEIGHT } from "./trackLayout3d";

const PIECES = 40;
const BURST_SCALE = 1.5;
const COLOURS = [
  PAPER.pink,
  PAPER.blue,
  PAPER.yellow,
  PAPER.green,
  PAPER.white,
].slice(0, CONFETTI_COLOURS);

export interface ConfettiTrigger {
  id: number;
  x: number;
  z: number;
}

/**
 * One burst of paper scraps over a spot on the page. Kept mounted permanently
 * with pre-initialised matrices so crossing the finish line never flashes
 * unscaled planes on Frame 0.
 */
export function PaperConfetti({ effect }: { effect?: ConfettiTrigger }) {
  const group = useRef<THREE.Group>(null);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const started = useRef<number | undefined>(undefined);
  const pieces = useRef<ReturnType<typeof confettiPiece>[]>([]);
  const scrap = useMemo(() => new THREE.Object3D(), []);
  useLayoutEffect(() => {
    const instances = mesh.current;
    const holder = group.current;
    if (!instances || !holder) return;
    if (!effect) {
      instances.visible = false;
      started.current = undefined;
      return;
    }
    holder.position.set(effect.x, TILE_HEIGHT, effect.z);
    const nextPieces = Array.from({ length: PIECES }, (_, index) =>
      confettiPiece(index, effect.id),
    );
    pieces.current = nextPieces;
    const colour = new THREE.Color();
    nextPieces.forEach((piece, index) => {
      instances.setColorAt(index, colour.set(COLOURS[piece.colour]));
      const pose = confettiPose(piece, 0);
      scrap.position.set(pose.x, pose.y, pose.z);
      scrap.rotation.set(pose.rotationX, 0, pose.rotationZ);
      scrap.scale.setScalar(piece.size * pose.scale);
      scrap.updateMatrix();
      instances.setMatrixAt(index, scrap.matrix);
    });
    if (instances.instanceColor) instances.instanceColor.needsUpdate = true;
    instances.instanceMatrix.needsUpdate = true;
    started.current = performance.now();
    instances.visible = true;
  }, [effect?.id, effect?.x, effect?.z, scrap]);
  useFrame(() => {
    const instances = mesh.current;
    if (!instances || !instances.visible || started.current === undefined)
      return;
    const elapsed = performance.now() - started.current;
    if (elapsed >= CONFETTI_MS) {
      instances.visible = false;
      return;
    }
    pieces.current.forEach((piece, index) => {
      const pose = confettiPose(piece, elapsed);
      scrap.position.set(pose.x, pose.y, pose.z);
      scrap.rotation.set(pose.rotationX, 0, pose.rotationZ);
      scrap.scale.setScalar(piece.size * pose.scale);
      scrap.updateMatrix();
      instances.setMatrixAt(index, scrap.matrix);
    });
    instances.instanceMatrix.needsUpdate = true;
  });
  return (
    <group ref={group} position={[0, TILE_HEIGHT, 0]} scale={BURST_SCALE}>
      <instancedMesh
        ref={mesh}
        visible={false}
        args={[undefined, undefined, PIECES]}
        frustumCulled={false}
      >
        <planeGeometry args={[1, 1]} />
        <meshStandardMaterial roughness={1} side={THREE.DoubleSide} />
      </instancedMesh>
    </group>
  );
}
