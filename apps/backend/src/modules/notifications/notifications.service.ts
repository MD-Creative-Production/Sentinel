import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  INotificationProvider,
  NotificationPayload,
} from './interfaces/notification-provider.interface';

export interface NotificationDeliveryResult {
  provider: string;
  success: boolean;
  error?: string;
}

/**
 * Orchestrates alert dispatching across all registered notification providers.
 * Consumers depend only on this service — they never reference a concrete
 * provider directly, making new channels transparent to callers.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject('NOTIFICATION_PROVIDERS')
    private readonly providers: INotificationProvider[],
  ) {}

  /**
   * Send the payload to every registered provider.
   * Individual provider failures are logged but do not abort delivery
   * to the remaining providers.
   */
  async sendAlert(payload: NotificationPayload): Promise<void> {
    await this.sendAlertWithResults(payload);
  }

  /**
   * Send the payload to every registered provider and return per-provider
   * delivery results so callers can react to individual failures (e.g. Slack).
   * A failing provider never prevents the remaining providers from receiving
   * the alert.
   */
  async sendAlertWithResults(
    payload: NotificationPayload,
  ): Promise<NotificationDeliveryResult[]> {
    if (this.providers.length === 0) {
      this.logger.warn('No notification providers configured — alert not sent');
      return [];
    }

    const results = await Promise.allSettled(
      this.providers.map(provider => provider.sendAlert(payload)),
    );

    return results.map((result, index) => {
      const name = this.providers[index].providerName;
      if (result.status === 'rejected') {
        const message =
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason);
        this.logger.error(`Provider "${name}" failed: ${message}`);
        return { provider: name, success: false, error: message };
      }
      return { provider: name, success: true };
    });
  }
=======

  /**
   * Returns the health status of every registered provider.
   */
  async getProvidersHealth(): Promise<Record<string, boolean>> {
    const entries = await Promise.all(
      this.providers.map(async provider => [
        provider.providerName,
        await provider.isHealthy().catch(() => false),
      ]),
    );
    return Object.fromEntries(entries);
  }

  /** Returns the names of all registered providers. */
  getProviderNames(): string[] {
    return this.providers.map(p => p.providerName);
  }
}
