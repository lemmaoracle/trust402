export { wrapFetchWithProof } from "./wrap-fetch-with-proof.js";
export type {
  WrapFetchWithProofOptions,
  WrapFetchWithProofPayOptions,
  WrapFetchWithProofConfig,
} from "./wrap-fetch-with-proof.js";
export { proveRoleFromArtifact } from "./prove-role-from-artifact.js";
export type { ProveRoleFromArtifactOptions } from "./prove-role-from-artifact.js";
export type { IdentityArtifact, ProveRoleResult, CommitOutput, ProveOutput, SpendLimitExceededEvent, KeeperHubEvent } from "./types.js";
export type { PaymentGate } from "@trust402/roles";
export { notifyKeeperHub } from "./keeperhub.js";
export { payFetch } from "./pay-fetch.js";
export type {
  Eip1193Provider,
  FetchLike,
  PayFetchOptions,
  Signer,
} from "./pay-fetch.js";
export type {
  Eip712Domain,
  ExactEvmAuthorization,
  PaymentPayload,
  PaymentRequirements,
  X402Network,
} from "./pay-types.js";
export { nodeSigner } from "./node-signer.js";
export type { NodeSignerOptions } from "./node-signer.js";
export {
  BASE_SEPOLIA_CHAIN_ID,
  UNICHAIN_SEPOLIA_CHAIN_ID,
  encodeSwapIntent,
  hashSwapIntent,
  hashSwapIntentFields,
  hashesEqual,
  randomIntentSalt,
  normalizeSwapIntent,
  swapIntentHash,
  swapTradeId,
} from "./swap-intent.js";
export type { SwapIntent, SwapIntentInput } from "./swap-intent.js";
export {
  createInMemoryLedger,
  cumulativeGuard,
  gateSwapIntent,
  swapIntentId,
  unixSecondsNow,
  utcDayWindow,
  wrapSignerWithProof,
  wrapSignerWithProofWithLedger,
} from "./wrap-signer-with-proof.js";
export type { SwapGateError } from "./wrap-signer-with-proof.js";
export {
  createSwapToolGate,
  isSwapToolName,
  swapToolRequestFromArgs,
} from "./swap-tool-gate.js";
export type {
  SwapToolCall,
  SwapToolGate,
  SwapToolGateBudget,
  SwapToolGateCode,
  SwapToolGateDecision,
  SwapToolGateDefaults,
  SwapToolGateOptions,
  SwapToolQuote,
  SwapToolRequest,
} from "./swap-tool-gate.js";
export {
  approvedIntentGuard,
  composeReplayGuards,
  createInMemoryApprovalLedger,
  latestSwapToolApproval,
} from "./tool-approval.js";
export type {
  ApprovedIntentGuardOptions,
  SwapToolApproval,
  SwapToolApprovalLedger,
} from "./tool-approval.js";
export type {
  GateableSigner,
  SwapGateErrorCode,
  SwapGateVerify,
  SwapGateVerifyResult,
  LedgerStore,
  SwapGateCommitment,
  SwapGateReplayGuard,
  SwapGateUSDConfirm,
  SwapIntentResolver,
  SwapIntentSignerBridge,
  WrapSignerWithProofOptions,
} from "./wrap-signer-with-proof.js";
