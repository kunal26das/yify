import {openUrl} from '@/core/platform/openUrl';

export interface ManageLink {
  href?: string;
  onPress?: () => void;
}

export function manageLink(url: string): ManageLink {
  return {
    onPress: () => {
      void openUrl(url, {external: true});
    },
  };
}
