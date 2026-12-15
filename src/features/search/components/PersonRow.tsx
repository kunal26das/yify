import type {PersonSummary} from '@/core/domain/person';
import {personHref} from '@/core/navigation/hrefs';
import {ListItem} from '@/core/ui/components/ListItem';
import {useImageHostMode} from '@/core/ui/imageHost';
import {imageUrl} from '@/core/ui/images';
import {personMeta} from '../searchState';

export interface PersonRowProps {
  person: PersonSummary;
  onOpen: (person: PersonSummary, href: string) => void;
}

export function PersonRow({person, onOpen}: PersonRowProps) {
  const mode = useImageHostMode();
  const href = personHref(person.key, person.slug);
  return (
    <ListItem
      headline={person.name}
      supporting={personMeta(person)}
      leading={{kind: 'avatar', name: person.name, photoUrl: imageUrl(person.profilePath, 'w185', mode)}}
      href={href}
      onPress={() => onOpen(person, href)}
    />
  );
}
