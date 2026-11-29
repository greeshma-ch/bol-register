import { MicState } from '../types';

/** Valid transitions for the mic state machine */
const TRANSITIONS: Record<MicState, MicState[]> = {
  idle: ['consent', 'listening', 'thinking'], // consent on first tap, or direct listening in sample mode
  consent: ['listening', 'idle', 'error'], // yes -> listening, no -> idle
  listening: ['thinking', 'error', 'idle'],
  thinking: ['speaking', 'followup', 'confirm', 'error', 'idle'],
  speaking: ['followup', 'confirm', 'idle', 'error'],
  followup: ['listening', 'idle', 'error'],
  confirm: ['idle', 'listening', 'error'], // save -> idle, change -> listening
  error: ['idle', 'listening'],
};

export function canTransition(from: MicState, to: MicState): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function transition(current: MicState, target: MicState): MicState {
  if (canTransition(current, target)) {
    return target;
  }
  console.warn(`Invalid mic state transition: ${current} -> ${target}`);
  return current;
}
