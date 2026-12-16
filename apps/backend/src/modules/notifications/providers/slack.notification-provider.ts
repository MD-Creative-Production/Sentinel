import axios, { AxiosError, AxiosResponse } from 'axios';
import { Logger } from '@nestjs/common';
import {
  INotificationProvider,
  NotificationPayload,
  NotificationResult,
} from '../interfaces/notification-provider.interface';

/**
 * Slack Block Kit payload types (minimal subset used by this provider).
 */
interface SlackTextObject {
  type: 'plain_text' | 'mrkdwn';
  text: string;
  emoji?: boolean;
}

interface SlackBlock {
  type: string;
  [key: string]: unknown;
}

interface SlackWebhookPayload {
  text: string;
  blocks: SlackBlock[];
}

const SEVERITY_EMOJI: Record<string, string> = {
  critical: '🚨',
  error: '❌',
  high: '❌',
  warning: '⚠️',
  warn: '⚠️',
  medium: '⚠️',
  info: 'ℹ️',
  low: 'ℹ️',
  debug: '🐛',
};

const DEFAULT_MAX_ATTEMPTS = 4;
const DEFAULT_BASE_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 8000;
const DEFAULT_TIMEOUT_MS = 10000;

export interface SlackNotificationProviderOptions {
  webhookUrl: string;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  channel?: string;
  username?: string;
}

export class SlackNotificationProvider implements INotificationProvider {
  readonly providerName = 'slack';

  private readonly logger = new Logger(SlackNotificationProvider.name);
  private readonly webhookUrl: string;
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly timeoutMs: number;
  private readonly channel?: string;
  private readonly username?: string;

  constructor(options: SlackNotificationProviderOptions | string) {
    const opts: SlackNotificationProviderOptions =
      typeof options === 'string' ? { webhookUrl: options } : options;

    if (!opts || !opts.webhookUrl || typeof opts.webhookUrl !== 'string') {
      throw new Error('SlackNotificationProvider requires a webhook URL');
    }

    const trimmedUrl = opts.webhookUrl.trim();
    if (!this.isValidWebhookUrl(trimmedUrl)) {
      throw new Error(
        `SlackNotificationProvider received an invalid webhook URL: "${opts.webhookUrl}"`,
      );
    }

    this.webhookUrl = trimmedUrl;
    this.maxAttempts = Math.max(1, opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
    this.baseDelayMs = Math.max(0, opts.baseDelayMs ?? DEFAULT_BASE_DELAY_MS);
    this.maxDelayMs = Math.max(this.baseDelayMs, opts.maxDelayMs ?? DEFAULT_MAX_DELAY_MS);
    this.timeoutMs = Math.max(1000, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    this.channel = opts.channel;
    this.username = opts.username;
  }

  private isValidWebhookUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return false;
      }
      return parsed.hostname.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Formats a NotificationPayload into a Slack Block Kit payload.
   */
  formatPayload(payload: NotificationPayload): SlackWebhookPayload {
    const severity = (payload.severity ?? 'info').toString().toLowerCase();
    const emoji = SEVERITY_EMOJI[severity] ?? 'ℹ️';
    const title = payload.title || 'Notification';
    const message = payload.message ?? '';

    const blocks: SlackBlock[] = [];

    blocks.push({
      type: 'header',
      text: {
        type: 'plain_text',
        text: `${emoji} ${title}`.slice(0, 150),
        emoji: true,
      } as SlackTextObject,
    });

    if (message) {
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: message,
        } as SlackTextObject,
      });
    }

    const metadata = payload.metadata ?? payload.data ?? {};
    const entries = Object.entries(metadata).filter(
      ([, value]) => value !== undefined && value !== null && value !== '',
    );

    if (entries.length > 0) {
      const fields = entries.slice(0, 10).map(([key, value]) => ({
        type: 'mrkdwn' as const,
        text: `*${key}*\n${this.stringifyValue(value)}`,
      }));

      blocks.push({
        type: 'section',
        fields,
      });
    }

    const contextElements: SlackTextObject[] = [];
    if (payload.timestamp) {
      const ts =
        payload.timestamp instanceof Date
          ? payload.timestamp.toISOString()
          : String(payload.timestamp);
      contextElements.push({ type: 'mrkdwn', text: `🕒 ${ts}` });
    }
    if (payload.source) {
      contextElements.push({ type: 'mrkdwn', text: `📡 ${payload.source}` });
    }
    if (payload.id) {
      contextElements.push({ type: 'mrkdwn', text: `🆔 ${payload.id}` });
    }

    if (contextElements.length > 0) {
      blocks.push({
        type: 'context',
        elements: contextElements,
      });
    }

    return {
      text: `${emoji} ${title}${message ? `: ${message}` : ''}`,
      blocks,
    };
  }

  private stringifyValue(value: unknown): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  async send(payload: NotificationPayload): Promise<NotificationResult> {
    const body = this.formatPayload(payload);
    const requestBody: Record<string, unknown> = { ...body };
    if (this.channel) requestBody.channel = this.channel;
    if (this.username) requestBody.username = this.username;

    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        this.logger.debug(
          `Sending Slack notification (attempt ${attempt}/${this.maxAttempts})`,
        );

        const response: AxiosResponse = await axios.post(this.webhookUrl, requestBody, {
          timeout: this.timeoutMs,
          headers: { 'Content-Type': 'application/json' },
          validateStatus: () => true,
        });

        if (response.status >= 200 && response.status < 300) {
          this.logger.log(
            `Slack notification delivered on attempt ${attempt} (status ${response.status})`,
          );
          return {
            success: true,
            provider: this.providerName,
            attempts: attempt,
            statusCode: response.status,
          };
        }

        const error = this.buildHttpError(response);

        if (!this.isRetryableStatus(response.status)) {
          this.logger.error(
            `Slack notification failed with non-retryable status ${response.status}: ${error.message}`,
          );
          throw error;
        }

        lastError = error;
        this.logger.warn(
          `Slack notification attempt ${attempt} failed with status ${response.status}: ${error.message}`,
        );

        if (attempt < this.maxAttempts) {
          const retryAfterMs = this.parseRetryAfter(response.headers?.['retry-after']);
          const delay = retryAfterMs ?? this.computeBackoff(attempt);
          this.logger.warn(`Retrying Slack notification in ${delay}ms`);
          await this.sleep(delay);
        }
      } catch (err) {
        if (err instanceof Error && !this.isAxiosError(err)) {
          // Non-retryable error thrown above (e.g. 4xx) or unexpected error.
          if (!this.isRetryableError(err)) {
            throw err;
          }
        }

        const axiosErr = err as AxiosError;
        lastError = this.normalizeError(axiosErr);

        if (!this.isRetryableError(axiosErr)) {
          this.logger.error(
            `Slack notification failed with non-retryable error: ${lastError.message}`,
          );
          throw lastError;
        }

        this.logger.warn(
          `Slack notification attempt ${attempt} failed: ${lastError.message}`,
        );

        if (attempt < this.maxAttempts) {
          const delay = this.computeBackoff(attempt);
          this.logger.warn(`Retrying Slack notification in ${delay}ms`);
          await this.sleep(delay);
        }
      }
    }

    const finalError = new Error(
      `Failed to deliver Slack notification after ${this.maxAttempts} attempts: ${
        lastError?.message ?? 'unknown error'
      }`,
    );
    this.logger.error(finalError.message);
    throw finalError;
  }

  private buildHttpError(response: AxiosResponse): Error {
    const data = response.data;
    let detail = '';
    if (typeof data === 'string') {
      detail = data;
    } else if (data && typeof data === 'object') {
      const d = data as Record<string, unknown>;
      detail = (d.error as string) || (d.message as string) || JSON.stringify(d);
    }
    return new Error(
      `Slack webhook responded with status ${response.status}${
        detail ? `: ${detail}` : ''
      }`,
    );
  }

  private isRetryableStatus(status: number): boolean {
    if (status === 429) return true;
    if (status >= 500 && status < 600) return true;
    return false;
  }

  private isAxiosError(err: unknown): err is AxiosError {
    return axios.isAxiosError(err);
  }

  private isRetryableError(err: unknown): boolean {
    if (axios.isAxiosError(err)) {
      // Network errors (no response) are retryable.
      if (!err.response) return true;
      return this.isRetryableStatus(err.response.status);
    }
    // Unknown errors are treated as non-retryable to avoid infinite loops.
    return false;
  }

  private normalizeError(err: AxiosError): Error {
    if (err.response) {
      return this.buildHttpError(err.response);
    }
    return new Error(err.message || 'Unknown network error');
  }

  private computeBackoff(attempt: number): number {
    const delay = this.baseDelayMs * Math.pow(2, attempt - 1);
    return Math.min(delay, this.maxDelayMs);
  }

  private parseRetryAfter(header: unknown): number | undefined {
    if (header === undefined || header === null) return undefined;
    const value = Array.isArray(header) ? header[0] : header;
    const asString = String(value).trim();
    if (!asString) return undefined;

    const seconds = Number(asString);
    if (!Number.isNaN(seconds) && Number.isFinite(seconds)) {
      return Math.min(Math.max(0, seconds * 1000), this.maxDelayMs);
    }

    const dateMs = Date.parse(asString);
    if (!Number.isNaN(dateMs)) {
      const delta = dateMs - Date.now();
      return Math.min(Math.max(0, delta), this.maxDelayMs);
    }

    return undefined;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Probes the webhook URL. Slack webhooks reject GET requests with 400/405,
   * which indicates the endpoint is reachable.
   */
  async isHealthy(): Promise<boolean> {
    try {
      const response = await axios.get(this.webhookUrl, {
        timeout: this.timeoutMs,
        validateStatus: () => true,
      });

      if (response.status === 400 || response.status === 405) {
        return true;
      }
      if (response.status >= 200 && response.status < 300) {
        return true;
      }
      return false;
    } catch (err) {
      this.logger.warn(
        `Slack health check failed: ${(err as Error)?.message ?? 'unknown error'}`,
      );
      return false;
    }
  }
}