// What the Play area needs from a robot, and the registry of robot kinds (car, arm, drone …). Each robot
// module registers a provider that recognises its robots on the bench: a prebuilt robot part, or a frame with
// parts mounted on it.
import type * as THREE_NS from 'three';
import type * as CANNON_NS from 'cannon-es';
import type { Arena, ArenaObject } from './arenas.ts';

export interface PlayCtx {
  THREE: typeof THREE_NS;
  CANNON: typeof CANNON_NS;
  /** Where robot meshes go. */
  scene: THREE_NS.Group;
  physics: CANNON_NS.World;
  materials: { ground: CANNON_NS.Material; wheel: CANNON_NS.Material; object: CANNON_NS.Material };
  sim: () => any;
  store: any;
  world: any;
  /** Floor brightness 0 (black) .. 1 (white) under a point. */
  floor: (x: number, z: number) => number;
  /** Distance to the first solid along a ray (metres), Infinity if none within max. */
  ray: (from: THREE_NS.Vector3, dir: THREE_NS.Vector3, max: number, ignore?: THREE_NS.Object3D) => number;
  solids: THREE_NS.Object3D[];
  loose: () => { body: CANNON_NS.Body; mesh: THREE_NS.Object3D; label?: string }[];
  wind: () => number;
  arena: () => Arena;
}

export interface Spawn { x: number; z: number; heading: number }

export interface PlayRobot {
  id: string;
  kind: 'car' | 'drone' | 'arm' | 'object';
  name: string;
  spawn(at: Spawn): void;
  reset(at: Spawn): void;
  /** One physics step: board outputs to forces; sensors read the world back into the bench parts. */
  step(dt: number): void;
  /** Copy body transforms to the meshes (once per frame). */
  sync(): void;
  dispose(): void;
  telemetry(): Record<string, string>;
  position?(): THREE_NS.Vector3;
  /** Heading in radians (0 = facing -z). */
  heading?(): number;
  /** Rough size in metres (for the chase camera). */
  size?(): number;
  /** Forward direction in the world (the chase / top cameras follow it). */
  forward?(): THREE_NS.Vector3;
  /** The robot carries a camera (picture-in-picture, FPV, vision libraries). */
  hasCamera?(): boolean;
  /** Pose of the robot's camera (FPV view and camera sensors). */
  cameraPose?(): { pos: THREE_NS.Vector3; quat: THREE_NS.Quaternion; fov: number } | null;
  /** Meshes other robots' sensors can see. */
  solids?(): THREE_NS.Object3D[];
}

/** object: a thing in the arena (a shape), not a robot — robots come first and get the cameras and the HUD. */
export interface FoundRobot { id: string; sig: string; object?: boolean; make: (ctx: PlayCtx) => PlayRobot }
export type RobotProvider = (state: any, world: any) => FoundRobot[];

const providers: RobotProvider[] = [];
export function registerRobotProvider(p: RobotProvider) { providers.push(p); }

export function robotsOnBench(state: any, world: any): FoundRobot[] {
  const out: FoundRobot[] = [];
  for (const p of providers) { try { out.push(...p(state, world)); } catch (e) { console.warn('robot provider failed', e); } }
  return out;
}

export type { ArenaObject };
