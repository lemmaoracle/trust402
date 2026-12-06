## Purpose

Defines the fire-and-forget KeeperHub notification sent when a spend limit blocks role proof generation.

## Requirements

### Requirement: notifyKeeperHub function

The system SHALL provide
`notifyKeeperHub(webhookUrl, agentId, spendLimit, attempted, apiKey?)` in
`@trust402/protocol`, returning `Promise<void>`.

When `webhookUrl` is missing or empty, the function SHALL resolve immediately
without making a request. Otherwise it SHALL POST the event payload as JSON with
`Content-Type: application/json` and, when `apiKey` is supplied, an
`Authorization: Bearer <apiKey>` header.

Network errors, rejected fetches, and non-2xx responses SHALL be swallowed; the
function SHALL NOT throw to its caller.

#### Scenario: Successful notification

- **WHEN** a non-empty webhook URL and valid arguments are supplied
- **THEN** the function POSTs the JSON payload and resolves

#### Scenario: Webhook URL not configured

- **WHEN** `webhookUrl` is `undefined` or an empty string
- **THEN** the function resolves without any HTTP request

#### Scenario: Optional bearer key

- **WHEN** `apiKey` is supplied
- **THEN** the request includes `Authorization: Bearer <apiKey>`

#### Scenario: Request fails

- **WHEN** the POST rejects or the server returns 4xx/5xx
- **THEN** the function resolves silently and the original proof error is still
  propagated by the caller

### Requirement: Event payload structure

The JSON payload SHALL contain:

- `event: "spend_limit_exceeded"`;
- `agentId: string`;
- `spendLimit: number`;
- `attempted: number`;
- `timestamp: number` from `Date.now()`.

#### Scenario: Payload shape

- **WHEN** a spend-limit event is sent
- **THEN** the JSON object has exactly the event, agent ID, spend limit,
  attempted amount, and timestamp fields

#### Scenario: Content type

- **WHEN** the POST request is sent
- **THEN** `Content-Type` is `application/json`
