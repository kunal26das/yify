export type SubscriberAccessStatus = 401 | 403 | 503;

export class SubscriberAccessError extends Error {
  readonly status: SubscriberAccessStatus;

  constructor(status: SubscriberAccessStatus) {
    super(status === 401 ? 'Authentication is required' : status === 403 ? 'An active subscription is required' : 'Subscriber verification is unavailable');
    this.status = status;
    this.name = 'SubscriberAccessError';
  }
}
