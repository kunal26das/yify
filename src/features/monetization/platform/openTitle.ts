import {adsController} from '../ads/adsRuntime';
import type {OpenTitle} from '../public/types';

export const openTitle: OpenTitle = (navigate, input) => {
  adsController().openTitle(navigate, input);
};
