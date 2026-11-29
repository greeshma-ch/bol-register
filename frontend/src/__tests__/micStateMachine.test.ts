import { describe, it, expect } from 'vitest';
import { canTransition, transition } from '../state/micStateMachine';

describe('Mic State Machine', () => {
  it('idle -> consent is valid', () => {
    expect(canTransition('idle', 'consent')).toBe(true);
  });

  it('idle -> listening is valid', () => {
    expect(canTransition('idle', 'listening')).toBe(true);
  });

  it('idle -> speaking is invalid', () => {
    expect(canTransition('idle', 'speaking')).toBe(false);
  });

  it('consent -> listening is valid (yes)', () => {
    expect(canTransition('consent', 'listening')).toBe(true);
  });

  it('consent -> idle is valid (no)', () => {
    expect(canTransition('consent', 'idle')).toBe(true);
  });

  it('listening -> thinking is valid', () => {
    expect(canTransition('listening', 'thinking')).toBe(true);
  });

  it('thinking -> speaking is valid', () => {
    expect(canTransition('thinking', 'speaking')).toBe(true);
  });

  it('thinking -> confirm is valid', () => {
    expect(canTransition('thinking', 'confirm')).toBe(true);
  });

  it('thinking -> followup is valid', () => {
    expect(canTransition('thinking', 'followup')).toBe(true);
  });

  it('speaking -> confirm is valid', () => {
    expect(canTransition('speaking', 'confirm')).toBe(true);
  });

  it('confirm -> idle is valid (save)', () => {
    expect(canTransition('confirm', 'idle')).toBe(true);
  });

  it('error -> idle is valid (recovery)', () => {
    expect(canTransition('error', 'idle')).toBe(true);
  });

  it('transition returns target on valid', () => {
    expect(transition('idle', 'consent')).toBe('consent');
  });

  it('transition returns current on invalid', () => {
    expect(transition('idle', 'speaking')).toBe('idle');
  });

  it('all states can reach error', () => {
    const errorStates: Array<'consent' | 'listening' | 'thinking' | 'speaking' | 'followup' | 'confirm'> =
      ['consent', 'listening', 'thinking', 'speaking', 'followup', 'confirm'];
    for (const state of errorStates) {
      expect(canTransition(state, 'error')).toBe(true);
    }
  });
});
