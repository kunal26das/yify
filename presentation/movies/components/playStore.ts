import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import {Platform} from 'react-native';
import {Analytics} from '@/presentation/analytics/events';

const PACKAGE_NAME = Constants.expoConfig?.android?.package ?? 'io.github.kunal26das.yify';

const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${PACKAGE_NAME}`;

const PLAY_STORE_APP_URI = `market://details?id=${PACKAGE_NAME}`;

export async function openPlayStore(source: string): Promise<void> {
    Analytics.playStoreOpen(source);
    if (Platform.OS === 'android') {
        try {
            if (await Linking.canOpenURL(PLAY_STORE_APP_URI)) {
                await Linking.openURL(PLAY_STORE_APP_URI);
                return;
            }
        } catch {
        }
    }
    await Linking.openURL(PLAY_STORE_URL);
}
