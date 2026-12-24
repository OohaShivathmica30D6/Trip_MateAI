import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DESTINATION_THEMES, resolveDestinationTheme } from './destinationTheme';

describe('destination theme resolver', () => {
  it('assigns distinct palettes for different destination regions', () => {
    const goa = resolveDestinationTheme('Goa');
    const japan = resolveDestinationTheme('Tokyo, Kyoto & Osaka');
    const paris = resolveDestinationTheme('Paris to Rome');
    const delhi = resolveDestinationTheme('New Delhi');
    const manali = resolveDestinationTheme('Manali Alpine Ridge');
    const jaipur = resolveDestinationTheme('Jaipur, Rajasthan');
    const bali = resolveDestinationTheme('Bali');

    assert.equal(goa.id, 'goa');
    assert.equal(japan.id, 'japan');
    assert.equal(paris.id, 'europe');
    assert.equal(delhi.id, 'heritage_india');
    assert.equal(manali.id, 'mountains');
    assert.equal(jaipur.id, 'desert');
    assert.equal(bali.id, 'tropical');

    const accents = new Set([goa.accent, japan.accent, paris.accent, delhi.accent, manali.accent, jaipur.accent, bali.accent]);
    assert.equal(accents.size, 7);
  });

  it('falls back gracefully for empty or unknown destinations', () => {
    assert.equal(resolveDestinationTheme('').id, DESTINATION_THEMES.default.id);
    assert.equal(resolveDestinationTheme('Unknown Town').id, DESTINATION_THEMES.default.id);
  });
});
