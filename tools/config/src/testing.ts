const READINESS_WAIT_MS = 10_000;

export const FUNCTIONAL_TESTS = {
  tags: [{name: '@timing', description: 'Wall-clock budgets run alone, with one worker.'}],
  tagsFilter: ['!@timing'],
  expect: {poll: {timeout: READINESS_WAIT_MS}}
};
