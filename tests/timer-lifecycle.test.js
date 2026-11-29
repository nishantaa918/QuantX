import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulationController } from '../src/simulation-engine.js';
import { createReplayController } from '../src/replay-controller.js';

// Deterministic fake scheduler: records scheduled callbacks and cancellations.
function fakeTimers() {
  let nextId = 1;
  const active = new Map();
  const log = { scheduled: 0, cancelled: 0, delays: [] };
  return {
    log,
    active,
    schedule(callback, delay) {
      const id = nextId++;
      active.set(id, callback);
      log.scheduled += 1;
      log.delays.push(delay);
      return id;
    },
    cancel(id) {
      if (active.delete(id)) log.cancelled += 1;
    },
    tick() {
      for (const callback of [...active.values()]) callback();
    },
  };
}

function fakeSimulationEngine() {
  let count = 0;
  return {
    advance() { count += 1; return { step: count }; },
    reset() { count = 0; return { step: 0 }; },
    getState() { return { step: count }; },
    setStrategy(strategy) { return { step: count, strategy }; },
  };
}

test('simulation start schedules exactly one timer at the configured interval', () => {
  const timers = fakeTimers();
  const controller = createSimulationController({ engine: fakeSimulationEngine(), intervalMs: 250, schedule: timers.schedule, cancel: timers.cancel });
  assert.equal(controller.start(), true);
  assert.equal(timers.log.scheduled, 1);
  assert.equal(timers.log.delays[0], 250);
  assert.equal(controller.getState().running, true);
});

test('simulation repeated start does not schedule a second timer', () => {
  const timers = fakeTimers();
  const controller = createSimulationController({ engine: fakeSimulationEngine(), schedule: timers.schedule, cancel: timers.cancel });
  controller.start();
  assert.equal(controller.start(), true);
  controller.resume();
  assert.equal(timers.log.scheduled, 1);
  assert.equal(timers.active.size, 1);
});

test('simulation tick advances the engine and reports updates while running', () => {
  const timers = fakeTimers();
  const updates = [];
  const controller = createSimulationController({ engine: fakeSimulationEngine(), onUpdate: (s) => updates.push(s), schedule: timers.schedule, cancel: timers.cancel });
  controller.start();
  timers.tick();
  timers.tick();
  assert.deepEqual(updates, [{ step: 1 }, { step: 2 }]);
});

test('simulation pause cancels the timer exactly once and stops updates', () => {
  const timers = fakeTimers();
  const updates = [];
  const controller = createSimulationController({ engine: fakeSimulationEngine(), onUpdate: (s) => updates.push(s), schedule: timers.schedule, cancel: timers.cancel });
  controller.start();
  controller.pause();
  controller.pause();
  timers.tick();
  assert.equal(timers.log.cancelled, 1);
  assert.equal(timers.active.size, 0);
  assert.equal(controller.getState().running, false);
  assert.deepEqual(updates, []);
});

test('simulation restart after pause schedules a fresh timer', () => {
  const timers = fakeTimers();
  const controller = createSimulationController({ engine: fakeSimulationEngine(), schedule: timers.schedule, cancel: timers.cancel });
  controller.start();
  controller.pause();
  controller.start();
  assert.equal(timers.log.scheduled, 2);
  assert.equal(timers.active.size, 1);
});

test('simulation dispose cancels the timer, blocks restart, and reports disposed', () => {
  const timers = fakeTimers();
  const controller = createSimulationController({ engine: fakeSimulationEngine(), schedule: timers.schedule, cancel: timers.cancel });
  controller.start();
  const state = controller.dispose();
  assert.equal(state.disposed, true);
  assert.equal(state.running, false);
  assert.equal(timers.active.size, 0);
  assert.equal(controller.start(), false);
  assert.equal(timers.log.scheduled, 1);
});

test('simulation dispose is idempotent and leaves no live timers', () => {
  const timers = fakeTimers();
  const controller = createSimulationController({ engine: fakeSimulationEngine(), schedule: timers.schedule, cancel: timers.cancel });
  controller.start();
  controller.dispose();
  controller.dispose();
  assert.equal(timers.active.size, 0);
  assert.equal(timers.log.cancelled, 1);
});

test('simulation callback that fires after dispose is a no-op', () => {
  const timers = fakeTimers();
  const updates = [];
  const controller = createSimulationController({ engine: fakeSimulationEngine(), onUpdate: (s) => updates.push(s), schedule: timers.schedule, cancel: timers.cancel });
  controller.start();
  const staleCallback = [...timers.active.values()][0];
  controller.dispose();
  staleCallback();
  assert.deepEqual(updates, []);
});

test('replay play schedules one timer, repeated play does not duplicate it', () => {
  const timers = fakeTimers();
  const controller = createReplayController({ length: 5, intervalMs: 300, schedule: timers.schedule, cancel: timers.cancel });
  assert.equal(controller.play(), true);
  assert.equal(controller.play(), true);
  assert.equal(timers.log.scheduled, 1);
  assert.equal(timers.log.delays[0], 300);
  assert.equal(controller.getState().playing, true);
});

test('replay pause cancels the timer and stops advancing', () => {
  const timers = fakeTimers();
  const steps = [];
  const controller = createReplayController({ length: 5, onStep: (i) => steps.push(i), schedule: timers.schedule, cancel: timers.cancel });
  controller.play();
  timers.tick();
  controller.pause();
  controller.pause();
  timers.tick();
  assert.equal(timers.log.cancelled, 1);
  assert.equal(timers.active.size, 0);
  assert.equal(controller.getState().playing, false);
  assert.deepEqual(steps, [0, 1]);
});

test('replay play auto-pauses and cancels its timer at the final frame', () => {
  const timers = fakeTimers();
  const controller = createReplayController({ length: 3, schedule: timers.schedule, cancel: timers.cancel });
  controller.play();
  timers.tick();
  timers.tick();
  assert.equal(controller.getState().index, 2);
  assert.equal(controller.getState().playing, false);
  assert.equal(timers.active.size, 0);
});

test('replay dispose cancels timer, blocks play and seek, and reports unavailable', () => {
  const timers = fakeTimers();
  const controller = createReplayController({ length: 5, schedule: timers.schedule, cancel: timers.cancel });
  controller.play();
  const state = controller.dispose();
  assert.equal(state.playing, false);
  assert.equal(state.available, false);
  assert.equal(timers.active.size, 0);
  assert.equal(controller.play(), false);
  assert.equal(controller.seek(2), false);
  assert.equal(timers.log.scheduled, 1);
});

test('replay dispose is idempotent and cancels only the single live timer', () => {
  const timers = fakeTimers();
  const controller = createReplayController({ length: 5, schedule: timers.schedule, cancel: timers.cancel });
  controller.play();
  controller.dispose();
  controller.dispose();
  assert.equal(timers.log.cancelled, 1);
  assert.equal(timers.active.size, 0);
});


test('replay restart after pause resets to the first playable frame', () => {
  const timers = fakeTimers();
  const controller = createReplayController({ length: 5, firstPlayableIndex: 1, schedule: timers.schedule, cancel: timers.cancel });
  controller.play();
  timers.tick();
  controller.pause();
  assert.equal(controller.getState().index, 2);
  assert.equal(controller.restart(), true);
  assert.equal(controller.getState().index, 1);
  assert.equal(controller.getState().playing, false);
  controller.play();
  assert.equal(timers.log.scheduled, 2);
  assert.equal(timers.active.size, 1);
});

test('replay callback queued before dispose is a no-op', () => {
  const timers = fakeTimers();
  const steps = [];
  const controller = createReplayController({ length: 5, onStep: (i) => steps.push(i), schedule: timers.schedule, cancel: timers.cancel });
  controller.play();
  const staleCallback = [...timers.active.values()][0];
  const before = controller.getState().index;
  controller.dispose();
  staleCallback();
  assert.equal(controller.getState().index, before);
  assert.deepEqual(steps, [0]);
});
