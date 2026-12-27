import { expect, it } from '@jest/globals';

// No jest.mock here: Jest has no native module, just like an app that was
// not rebuilt, runs in Expo Go or has a unit test of its own.
it.failing('can be imported when the native module is not linked', () => {
  expect(() => require('../index')).not.toThrow();
});
