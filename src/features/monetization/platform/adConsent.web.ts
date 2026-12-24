import type {AdConsentAdapter, AdConsentResult} from '../ads/types';

const NONE: AdConsentResult = {consent: 'unknown', privacyOptionsRequired: false, outcome: 'denied'};

export const adConsent: AdConsentAdapter = {
  supported: false,
  gather: () => Promise.resolve(NONE),
  showPrivacyOptions: () => Promise.resolve(NONE),
};
