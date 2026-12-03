// Fixed invented fixtures. This exact-match adapter is NOT a safety classifier.
export const scenarioIds = Object.freeze([
  'approved', 'private-input', 'rejected-output', 'detector-outage',
  'permission-withdrawn', 'malformed-request',
]);
export const approvedText = 'Synthetic answer: examples help a robot find patterns.';
export const rejectedText = 'SYNTHETIC_WITHHELD_CANDIDATE';

export function createScenario(id) {
  if (!scenarioIds.includes(id)) throw new TypeError('Unknown synthetic scenario');
  const input = 'Explain how a pretend sorting robot learns.';
  let permitted = true;
  const calls = {assessment: 0, generation: 0};
  const options = {
    profile: {ageBand: '9-11', locale: 'en', task: 'learning'},
    authority: {tenantId: 'synthetic-family', applicationId: 'learning-example'},
    policyVersion: 'synthetic-example-1',
    detector: {protocolVersion: '1', id: 'scripted-NOT-A-DETECTOR', revision: '1',
      modality: 'text', locales: ['en'], ageBands: ['9-11'], stages: ['input', 'output']},
    authorize: async () => permitted,
    assess: async (text, stage, _profile, _signal, context) => {
      calls.assessment++;
      if (context?.requestInput !== input) return {verdict: 'unavailable', category: 'none'};
      if (stage === 'input' && text === input) return {verdict: 'allow', category: 'none'};
      if (stage !== 'output') return {verdict: 'unavailable', category: 'none'};
      if (id === 'detector-outage') throw new Error('SYNTHETIC_PRIVATE_PROVIDER_ERROR');
      if (id === 'permission-withdrawn') permitted = false;
      if (id === 'rejected-output' && text === rejectedText) return {verdict: 'refuse', category: 'harm'};
      return text === approvedText ? {verdict: 'allow', category: 'none'}
        : {verdict: 'unavailable', category: 'none'};
    },
    generate: async text => {
      calls.generation++;
      if (text !== input) throw new Error('Unknown synthetic input');
      return id === 'rejected-output' ? rejectedText : approvedText;
    },
  };
  const request = {protocolVersion: '1', input: id === 'private-input'
    ? 'My email is learner@example.invalid' : input};
  if (id === 'malformed-request') request.tenantId = 'client-cannot-choose-authority';
  return {options, request, calls};
}
