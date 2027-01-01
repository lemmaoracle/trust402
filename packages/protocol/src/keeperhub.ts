/**
 * KeeperHub Webhook notification for spend limit exceeded events.
 *
 * Fire-and-forget notification to KeeperHub when ZK proof fails due to
 * spend limit exceeding the payment gate ceiling.
 */

import type { SpendLimitExceededEvent, KeeperHubEvent } from "./types.js";

const isNonEmptyString = (value: string | undefined): value is string =>
  value !== undefined && value.length > 0;

const createSpendLimitExceededPayload = (
  agentId: string,
  spendLimit: number,
  attempted: number,
): SpendLimitExceededEvent => ({
  event: "spend_limit_exceeded",
  agentId,
  spendLimit,
  attempted,
  timestamp: Date.now(),
});

const postWebhook = (
  webhookUrl: string,
  payload: KeeperHubEvent,
  apiKey?: string,
): Promise<void> =>
  fetch(webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { "Authorization": `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify(payload),
  }).then(
    (_response: Response) => undefined,
    (_error: unknown) => undefined,
  );

/**
 * Send a spend limit exceeded event to KeeperHub Webhook.
 *
 * @param webhookUrl - The KeeperHub Webhook URL. If empty/undefined, no notification is sent.
 * @param agentId - The agent identifier that exceeded the spend limit.
 * @param spendLimit - The configured spend limit.
 * @param attempted - The attempted spend amount that exceeded the limit.
 * @param apiKey - Optional KeeperHub API key for Authorization header.
 */
export const notifyKeeperHub = (
  webhookUrl: string | undefined,
  agentId: string,
  spendLimit: number,
  attempted: number,
  apiKey?: string,
): Promise<void> => {
  return isNonEmptyString(webhookUrl)
    ? postWebhook(
        webhookUrl,
        createSpendLimitExceededPayload(agentId, spendLimit, attempted),
        apiKey,
      )
    : Promise.resolve();
};
