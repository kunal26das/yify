import type {ExternalLinkOptions, ExternalLinkProps} from './externalLink';

export type {ExternalLinkOptions, ExternalLinkProps};

export function externalLinkProps(url: string, options: ExternalLinkOptions = {}): ExternalLinkProps {
  return {href: url, onPress: options.onOpen};
}
