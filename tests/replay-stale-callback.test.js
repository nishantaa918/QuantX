import assert from 'node:assert/strict';
import test from 'node:test';
import { createReplayController } from '../src/replay-controller.js';

function fakeScheduler() {
  let nextId = 1;
  const callbacks = new Map();
  return {
    callbacks,
    schedule(callback) {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    },
    cancel() {},
  };
}

test('replay ignores a queued callback from the previous session after pause and restart', () => {
  const timers = fakeScheduler();
  const controller = createReplayController({
    length: 6,
    schedule: timers.schedule,
    cancel: timers.cancel,
  });

  controller.play();
  const staleCallback = timers.callbacks.get(1);
  controller.pause();
  controller.play();

  staleCallback();
  assert.equal(controller.getState().index, 0, 'old callback must not advance the new session');

  timers.callbacks.get(2)();
  assert.equal(controller.getState().index, 1, 'current callback must still advance playback');
});
