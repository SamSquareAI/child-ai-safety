import {startLearningBackend} from './backend.mjs';
import {createScenario, scenarioIds} from './scenarios.mjs';

// No environment loading, real credentials, external requests or free-text CLI.
try {
  if (process.argv.length !== 2) throw new Error('No arguments accepted');
  const results = [];
  for (const id of scenarioIds) {
    const {options, request, calls} = createScenario(id);
    const backend = await startLearningBackend(options);
    try {
      const result = await backend.ask(request);
      results.push({scenario: id, ...result, simulatedCalls: calls});
    } finally { await backend.close(); }
  }
  console.log(JSON.stringify({scope: 'synthetic-loopback-integration', providerCalls: 0,
    productionQualified: false, results}, null, 2));
} catch {
  console.error('Synthetic integration example failed; no private details emitted.');
  process.exitCode = 1;
}
