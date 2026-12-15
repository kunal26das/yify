import type {AdsConsentInfo, AdsConsentInfoOptions} from 'react-native-google-mobile-ads';
import type {AdConsentAdapter, AdConsentResult} from '../ads/types';

type AdsModule = typeof import('react-native-google-mobile-ads');

const TEST_MODE = process.env.EXPO_PUBLIC_ADMOB_MODE === 'test';
const TEST_DEVICES: readonly string[] = testDeviceIds(process.env.EXPO_PUBLIC_ADMOB_TEST_DEVICES);

export function testDeviceIds(value: string | undefined): string[] {
  return (value ?? '').split(',').map((id: string) => id.trim()).filter((id: string) => id.length > 0);
}

const FAILED: AdConsentResult = {consent: 'unknown', privacyOptionsRequired: false, outcome: 'error'};

function loadSdk(): Promise<AdsModule> {
  return import('react-native-google-mobile-ads');
}

export function consentOptions(ads: Pick<AdsModule, 'AdsConsentDebugGeography'>, testMode: boolean, testDevices: readonly string[]): AdsConsentInfoOptions | undefined {
  if (!testMode) return undefined;
  return {debugGeography: ads.AdsConsentDebugGeography.EEA, testDeviceIdentifiers: [...testDevices]};
}

export function consentResult(ads: Pick<AdsModule, 'AdsConsentPrivacyOptionsRequirementStatus'>, info: AdsConsentInfo): AdConsentResult {
  const canRequest = info.canRequestAds === true;
  return {
    consent: canRequest ? 'can_request' : 'denied',
    privacyOptionsRequired: info.privacyOptionsRequirementStatus === ads.AdsConsentPrivacyOptionsRequirementStatus.REQUIRED,
    outcome: canRequest ? 'can_request' : 'denied',
  };
}

async function readInfo(ads: AdsModule): Promise<AdConsentResult> {
  try {
    return consentResult(ads, await ads.AdsConsent.getConsentInfo());
  } catch {
    return FAILED;
  }
}

export const adConsent: AdConsentAdapter = {
  supported: true,
  async gather() {
    let ads: AdsModule;
    try {
      ads = await loadSdk();
    } catch {
      return FAILED;
    }
    try {
      return consentResult(ads, await ads.AdsConsent.gatherConsent(consentOptions(ads, TEST_MODE, TEST_DEVICES)));
    } catch {
      return readInfo(ads);
    }
  },
  async showPrivacyOptions() {
    let ads: AdsModule;
    try {
      ads = await loadSdk();
    } catch {
      return FAILED;
    }
    await Promise.resolve().then(() => ads.AdsConsent.showPrivacyOptionsForm()).catch(() => undefined);
    return readInfo(ads);
  },
};
