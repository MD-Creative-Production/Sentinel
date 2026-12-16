# Notifications Module

Standardises alert delivery across notification channels behind a single
provider interface. Adding a new channel (Slack, email, PagerDuty…) never
requires touching existing alert logic.

## Architecture

```
NotificationsService
       │
       ├── DiscordNotificationProvider   (implements INotificationProvider)
       ├── SlackNotificationProvider     (implements INotificationProvider)
       └── TelegramNotificationProvider  (implements INotificationProvider)
```

## Interface

```typescript
interface INotificationProvider {
  readonly providerName: string;
  sendAlert(payload: NotificationPayload): Promise<void>;
  isHealthy(): Promise<boolean>;
}
```

## Adding a new provider

1. Create `providers/my-channel.notification-provider.ts`.
2. Implement `INotificationProvider`.
3. Instantiate it inside the `NOTIFICATION_PROVIDERS` factory in
   `notifications.module.ts`.

That's it — `NotificationsService` will automatically pick it up.

## Slack integration

The Slack provider lives in `src/modules/notifications/slack/` and delivers
alerts through Slack incoming webhooks.

### Alert formatting

Alerts are rendered as Slack **Block Kit** messages:

- A header block with the alert severity and title.
- A section block containing the alert message/description.
- A context block with metadata (source, environment, timestamp) and a link
  back to the alert when one is available.

Long messages are truncated to stay within Slack's block size limits, and
special characters are escaped so user-supplied content cannot break the
message structure.

### Retry and backoff

Delivery failures (network errors, HTTP 429, and 5xx responses) are retried
with exponential backoff and jitter. `Retry-After` headers returned by Slack
are honoured when present. 4xx responses other than 429 are treated as
permanent failures and are not retried. Once retries are exhausted the error
is surfaced to `NotificationsService` so it can be logged or handled by the
caller.

### Multiple webhooks

Multiple Slack destinations can be configured by supplying a comma-separated
list of webhook URLs in `SLACK_WEBHOOK_URL`. Each webhook is delivered to
independently, so a failure on one destination does not prevent delivery to
the others. Optional per-webhook labels can be provided via
`SLACK_WEBHOOK_NAMES` (same order as the URLs) to identify the destination in
logs and health checks.

## Environment variables

| Variable              | Required for |
| --------------------- | ------------ |
| `DISCORD_WEBHOOK_URL` | Discord      |
| `SLACK_WEBHOOK_URL`   | Slack        |
| `SLACK_WEBHOOK_NAMES` | Slack (optional, labels for multiple webhooks) |
| `TELEGRAM_BOT_TOKEN`  | Telegram     |
| `TELEGRAM_CHAT_ID`    | Telegram     |

Providers are only registered when the relevant env vars are present.

## Closes

GitHub issue #74 — Create Notification Provider Abstraction
GitHub issue #131 — Implement Slack Notifications