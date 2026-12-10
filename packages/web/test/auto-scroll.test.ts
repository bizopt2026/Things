import { describe, expect, it } from 'vitest';
import { autoScrollStep } from '../src/ui/gestures';

// List from y=0 to y=600 (where the drop tray starts); bands are 64px deep.
describe('autoScrollStep', () => {
  it('does nothing in the middle of the list', () => {
    expect(autoScrollStep(300, 0, 600)).toBe(0);
    expect(autoScrollStep(64, 0, 600)).toBe(0);
    expect(autoScrollStep(536, 0, 600)).toBe(0);
  });
  it('scrolls down near the tray, faster the closer the finger gets', () => {
    const slow = autoScrollStep(550, 0, 600), fast = autoScrollStep(595, 0, 600);
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow);
    expect(fast).toBeLessThanOrEqual(16);
  });
  it('scrolls up near the top', () => {
    expect(autoScrollStep(10, 0, 600)).toBeLessThan(0);
    expect(autoScrollStep(10, 0, 600)).toBeLessThan(autoScrollStep(50, 0, 600));
  });
  it('stops once the finger is over the tray', () => {
    expect(autoScrollStep(620, 0, 600)).toBe(0);
  });
});
