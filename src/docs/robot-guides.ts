// Build-guide generators of the other robots (robot arm, drone). Each robot module registers its generator here
// so the Build guide selector can show it.
import type { ControllerId } from '../robots/common.ts';
import type { ReactNode } from 'react';

type Gen = ((ctrl: ControllerId, lang: string, opt: Record<string, any>) => string) & {
  options?: (opt: Record<string, any>, set: (k: string, v: any) => void) => ReactNode;
};
export const robotGuides: Partial<Record<'arm' | 'drone', Gen>> = {};
export const registerRobotGuide = (kind: 'arm' | 'drone', g: Gen) => { robotGuides[kind] = g; };
