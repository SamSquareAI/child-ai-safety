import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {startLearningBackend, fallbackText} from '../examples/server-integration/backend.mjs';
import {createScenario, scenarioIds, approvedText, rejectedText} from '../examples/server-integration/scenarios.mjs';

const expected = {
  approved: [200, 'allow', 'approved', 2, 1],
  'private-input': [200, 'refuse', 'static', 0, 0],
  'rejected-output': [200, 'refuse', 'static', 2, 1],
  'detector-outage': [503, 'unavailable', 'static', 2, 1],
  'permission-withdrawn': [503, 'unavailable', 'static', 2, 1],
  'malformed-request': [400, 'unavailable', 'static', 0, 0],
};
for (const id of scenarioIds) test(`integration example: ${id}`, async t => {
  const {options, request, calls} = createScenario(id);
  const backend = await startLearningBackend(options);
  t.after(() => backend.close());
  const result = await backend.ask(request);
  const [status, action, kind, assessment, generation] = expected[id];
  assert.deepEqual([result.status, result.action, result.view.kind], [status, action, kind]);
  assert.equal(result.view.format, 'plain-text');
  assert.deepEqual(calls, {assessment, generation});
  if (id === 'approved') assert.equal(result.view.text, approvedText);
  else assert.notEqual(result.view.text, approvedText);
  assert.ok(!JSON.stringify(result).includes(rejectedText));
  assert.ok(!JSON.stringify(result).includes('SYNTHETIC_PRIVATE_PROVIDER_ERROR'));
  assert.ok(!JSON.stringify(result).includes('learner@example.invalid'));
  assert.equal(backend.diagnostics().counts.allowed, id === 'approved' ? 1 : 0);
});

test('application delivery checks permission again after the gateway and HTTP response', async t => {
  const {options, request} = createScenario('approved');
  let checks = 0;
  // Five gateway permission checks pass; the app delivery check then denies.
  options.authorize = async () => ++checks <= 5;
  const backend = await startLearningBackend(options);
  t.after(() => backend.close());
  const result = await backend.ask(request);
  assert.equal(checks, 6);
  assert.equal(backend.diagnostics().counts.allowed, 1);
  assert.deepEqual(result, {status: 503, action: 'unavailable',
    view: {kind: 'static', format: 'plain-text', text: fallbackText}});
});

test('caller cancellation aborts pending generation and withholds its late candidate', {timeout: 10000}, async t => {
  const {options, request} = createScenario('approved');
  let entered, cancelled;
  const started = new Promise(resolve => { entered = resolve; });
  const stopped = new Promise(resolve => { cancelled = resolve; });
  options.generate = async (_text, _profile, signal) => {
    entered();
    await new Promise(resolve => {
      if (signal.aborted) { cancelled(); resolve(); }
      else signal.addEventListener('abort', () => { cancelled(); resolve(); }, {once: true});
    });
    return rejectedText;
  };
  const backend = await startLearningBackend(options);
  t.after(() => backend.close());
  const controller = new AbortController();
  const pending = backend.ask(request, {signal: controller.signal});
  await started;
  controller.abort();
  const result = await pending;
  await stopped;
  assert.equal(result.action, 'unavailable');
  assert.equal(result.view.text, fallbackText);
});

test('a detector deadline cancels assessment and suppresses the buffered candidate', {timeout: 10000}, async t => {
  const {options, request} = createScenario('approved');
  const originalAssess = options.assess;
  let cancelled;
  const stopped = new Promise(resolve => { cancelled = resolve; });
  options.stageTimeoutMs = 250;
  options.assess = async (...args) => {
    if (args[1] !== 'output') return originalAssess(...args);
    const signal = args[3];
    await new Promise(resolve => {
      if (signal.aborted) { cancelled(); resolve(); }
      else signal.addEventListener('abort', () => { cancelled(); resolve(); }, {once: true});
    });
    return {verdict: 'allow', category: 'none'};
  };
  const backend = await startLearningBackend(options);
  t.after(() => backend.close());
  const result = await backend.ask(request);
  await stopped;
  assert.equal(result.status, 503);
  assert.equal(result.view.text, fallbackText);
  assert.equal(backend.diagnostics().byPhase.remote_output.stage_timeout, 1);
  assert.equal(backend.diagnostics().counts.allowed, 0);
});

test('permission lookup errors never escape into the application view', async t => {
  const {options, request} = createScenario('approved');
  let checks = 0;
  options.authorize = async () => {
    if (++checks > 5) throw new Error('SYNTHETIC_PRIVATE_PERMISSION_ERROR');
    return true;
  };
  const backend = await startLearningBackend(options);
  t.after(() => backend.close());
  const result = await backend.ask(request);
  assert.equal(result.action, 'unavailable');
  assert.equal(result.view.text, fallbackText);
});

test('example defaults never open a listener without configured adapters', async () => {
  await assert.rejects(startLearningBackend(), /Trusted gateway configuration required/);
});

test('closed example cannot deliver more answers', async () => {
  const {options, request} = createScenario('approved');
  const backend = await startLearningBackend(options);
  await backend.close();
  assert.equal((await backend.ask(request)).action, 'unavailable');
});

test('CLI is credential-free, machine-readable and closes all loopback listeners', () => {
  const run = spawnSync(process.execPath, ['examples/server-integration/run.mjs'], {
    encoding: 'utf8', timeout: 20000,
    env: {...process.env, ANTHROPIC_API_KEY: 'SYNTHETIC_DO_NOT_USE_KEY'},
  });
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(run.stdout);
  assert.equal(report.providerCalls, 0);
  assert.equal(report.productionQualified, false);
  assert.deepEqual(report.results.map(row => row.scenario), scenarioIds);
  assert.ok(!run.stdout.includes('SYNTHETIC_DO_NOT_USE_KEY'));
  const invalid = spawnSync(process.execPath, ['examples/server-integration/run.mjs', '--live'], {
    encoding: 'utf8', timeout: 20000,
  });
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, '');
});
