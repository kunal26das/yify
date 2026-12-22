import type {LinkProps} from './links';

export type {LinkProps};

export function linkProps(url: string, options: {external?: boolean; onOpen?: () => void} = {}): LinkProps {
  return options.onOpen === undefined ? {href: url} : {href: url, onPress: options.onOpen};
}
