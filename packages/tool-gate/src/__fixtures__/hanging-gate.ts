/**
 * Test fixture: an allowed gate whose config leaves the event loop alive.
 *
 * A real config can load a prover or RPC client that keeps a socket or timer
 * open. The CLI must still exit after writing its decision.
 */
/* eslint-disable functional/functional-parameters -- fixture callbacks take no policy inputs */
/* eslint-disable functional/no-expression-statements -- the interval is the open handle under test */
setInterval(() => undefined, 1_000);
/* eslint-enable functional/no-expression-statements */

export default {
  matches: (): boolean => true,
  evaluateSwapToolCall: () =>
    Promise.resolve({ allow: true as const, skipped: true as const }),
};
/* eslint-enable functional/functional-parameters */
