export type AccessStatus = 401 | 403 | 503;

export class AccessError extends Error {
  readonly status: AccessStatus;

  constructor(status: AccessStatus) {
    super(status === 401 ? 'unauthorized' : status === 403 ? 'subscription_required' : 'verification_unavailable');
    this.name = 'AccessError';
    this.status = status;
  }
}
