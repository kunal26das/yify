import {useLocalSearchParams} from 'expo-router';
import type {JSX, ReactNode} from 'react';
import {useState} from 'react';
import type {ListRenderItem} from 'react-native';
import {FlatList, ScrollView, StyleSheet, View} from 'react-native';
import {personDocumentTitle} from '@/core/config/seo';
import type {PersonKey} from '@/core/domain/keys';
import type {PersonDetails} from '@/core/domain/person';
import {personHref, shareUrl} from '@/core/navigation/hrefs';
import {shareLink} from '@/core/platform/share';
import {contentId, track} from '@/core/platform/telemetry/events';
import {Artwork} from '@/core/ui/components/Artwork';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {IconButton} from '@/core/ui/components/IconButton';
import {Rail, railGutter} from '@/core/ui/components/Rail';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {SegmentedButton} from '@/core/ui/components/SegmentedButton';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {Heading, Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {ExpandableText} from '@/features/title/public/ExpandableText';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import {CreditRow} from '../components/CreditRow';
import {usePerson} from '../hooks/usePerson';
import type {Department, FilmographyItem} from '../personModel';
import {
  BIOGRAPHY_LINES,
  biographyLimit,
  bornLine,
  defaultDepartment,
  DEPARTMENT_LABELS,
  departmentsPresent,
  diedLine,
  filmography,
  filmographyItems,
  knownForLine,
  PERSON_COPY,
  personShareMessage,
  routePersonKey,
  SCROLLING_SEGMENTS_FROM,
} from '../personModel';
import {BAR_HIDDEN_WHEN_EXPANDED} from '../platform/personPlatform';

const PROFILE_WIDTH: Readonly<Record<WindowClass, number>> = {compact: 120, medium: 120, expanded: 200};
const SEGMENT_MIN_WIDTH = 128;
const SKELETON_ROWS = 6;
const INITIAL_ROWS = 24;

function StatePage({title, children}: {title: string; children: ReactNode}) {
  return (
    <ScreenScaffold title={title} width="reading" topBar={<TopAppBar variant="small" title={title} back/>}>
      {children}
    </ScreenScaffold>
  );
}

function PersonNotFound() {
  return (
    <StatePage title={PERSON_COPY.notFound}>
      <EmptyState icon="person" title={PERSON_COPY.notFound} primary={{label: PERSON_COPY.goHome, href: '/'}}/>
    </StatePage>
  );
}

function PersonSkeleton({windowClass}: {windowClass: WindowClass}) {
  const theme = useTheme();
  return (
    <View aria-busy style={[{gap: theme.space.lg, paddingTop: theme.space.sm}, railGutter(theme.layout.gutter[windowClass])]}>
      <VisuallyHidden>{PERSON_COPY.loading}</VisuallyHidden>
      <View style={[styles.row, {gap: theme.space.lg}]}>
        <Skeleton shape="rect" width={PROFILE_WIDTH[windowClass]} aspectRatio={2 / 3}/>
        <View style={[styles.grow, {gap: theme.space.sm}]}>
          <Skeleton shape="text" width="80%" height={28}/>
          <Skeleton shape="text" width="60%" height={16}/>
          <Skeleton shape="text" width="70%" height={16}/>
        </View>
      </View>
      <Skeleton shape="text" width="100%" lines={4}/>
      {Array.from({length: SKELETON_ROWS}, (_, index) => (
        <View key={index} style={[styles.row, {gap: theme.space.lg}]}>
          <Skeleton shape="rect" width={40} aspectRatio={2 / 3} radius="small"/>
          <View style={[styles.grow, {gap: theme.space.xs}]}>
            <Skeleton shape="text" width="60%" height={18}/>
            <Skeleton shape="text" width="40%" height={14}/>
          </View>
        </View>
      ))}
    </View>
  );
}

function Departments({available, value, onChange}: {available: readonly Department[]; value: Department; onChange: (department: Department) => void}) {
  if (available.length < 2) return null;
  const control = (
    <SegmentedButton
      value={value}
      options={available.map((department) => ({value: department, label: DEPARTMENT_LABELS[department]}))}
      onChange={onChange}
      accessibilityLabel={PERSON_COPY.departments}
    />
  );
  if (available.length < SCROLLING_SEGMENTS_FROM) return control;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={{minWidth: available.length * SEGMENT_MIN_WIDTH}}>{control}</View>
    </ScrollView>
  );
}

function PersonHeader({person, windowClass, onShare}: {person: PersonDetails; windowClass: WindowClass; onShare: (() => void) | null}) {
  const theme = useTheme();
  const lines = [knownForLine(person.knownForDepartment), bornLine(person.birthday, person.placeOfBirth), diedLine(person.deathday)];
  return (
    <View style={[styles.row, {gap: theme.space.lg}]}>
      <Artwork kind="profile" path={person.profilePath} size="w185" width={PROFILE_WIDTH[windowClass]} alt={person.name} fallbackLabel={person.name} priority="high"/>
      <View style={[styles.grow, {gap: theme.space.xs}]}>
        <View style={[styles.row, {gap: theme.space.sm}]}>
          <View style={styles.grow}>
            <Heading level={1} variant={windowClass === 'expanded' ? 'headlineLarge' : 'headlineMedium'}>{person.name}</Heading>
          </View>
          {onShare === null ? null : <IconButton icon="share" label={PERSON_COPY.share} variant="outlined" onPress={onShare}/>}
        </View>
        {lines.map((line) => (line === null ? null : <Text key={line} variant="bodyMedium" color="onSurfaceVariant">{line}</Text>))}
      </View>
    </View>
  );
}

function PersonPage({person}: {person: PersonDetails}) {
  const theme = useTheme();
  const windowClass = useWindowClass() ?? 'compact';
  const openMedia = useOpenMedia('person');
  const available = departmentsPresent(person.credits);
  const [chosen, setChosen] = useState<Department | null>(null);
  const department = chosen !== null && available.includes(chosen) ? chosen : defaultDepartment(person, available);
  const items = department === null ? [] : filmographyItems(filmography(person.credits, department));
  const gutter = railGutter(theme.layout.gutter[windowClass]);
  const barHidden = BAR_HIDDEN_WHEN_EXPANDED && windowClass === 'expanded';

  const share = async () => {
    const outcome = await shareLink({title: person.name, message: personShareMessage(person.name), url: shareUrl(personHref(person.key, person.slug))});
    if (outcome === 'shared') track({name: 'share', params: {method: 'system_sheet', content_type: 'person', item_id: contentId('person', person.id)}});
    if (outcome === 'copied') {
      track({name: 'share', params: {method: 'copy_link', content_type: 'person', item_id: contentId('person', person.id)}});
      showSnackbar({message: PERSON_COPY.linkCopied, duration: 'short'});
    }
  };

  const header = (
    <View style={{gap: theme.space.xl, paddingTop: theme.space.sm, paddingBottom: theme.space.sm}}>
      <View style={gutter}>
        <PersonHeader person={person} windowClass={windowClass} onShare={barHidden ? () => void share() : null}/>
      </View>
      <View style={[gutter, {gap: theme.space.sm}]}>
        <SectionHeader title={PERSON_COPY.biography}/>
        {person.biography.trim() === '' ? (
          <Text variant="bodyLarge" color="onSurfaceVariant">{PERSON_COPY.noBiography}</Text>
        ) : (
          <ExpandableText text={person.biography} lines={BIOGRAPHY_LINES} limit={biographyLimit(windowClass)}/>
        )}
      </View>
      <Rail
        title={PERSON_COPY.knownFor}
        items={person.knownFor.map((title) => ({kind: 'media' as const, media: {kind: 'title' as const, title}}))}
        status="ready"
        surface="person"
        onOpen={openMedia}
      />
      {department === null ? null : (
        <View style={[gutter, {gap: theme.space.md}]}>
          <SectionHeader title={PERSON_COPY.filmography}/>
          <Departments available={available} value={department} onChange={setChosen}/>
        </View>
      )}
    </View>
  );

  const renderItem: ListRenderItem<FilmographyItem> = ({item}) => (
    <View style={gutter}>
      {item.kind === 'group' ? (
        <View style={{paddingTop: theme.space.lg, paddingBottom: theme.space.xs}}>
          <Heading level={3} variant="titleMedium">{item.label}</Heading>
        </View>
      ) : (
        <CreditRow credit={item.credit} onOpen={openMedia}/>
      )}
    </View>
  );

  return (
    <ScreenScaffold
      title={person.name}
      documentTitle={personDocumentTitle(person.name)}
      width="reading"
      heading="screen"
      topBar={<TopAppBar variant="small" back actions={[{icon: 'share', label: PERSON_COPY.share, onPress: () => void share()}]}/>}
    >
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        ListHeaderComponent={header}
        initialNumToRender={INITIAL_ROWS}
        contentContainerStyle={{paddingBottom: theme.space.huge}}
      />
    </ScreenScaffold>
  );
}

function KnownPerson({personKey: key, initialData}: {personKey: PersonKey; initialData: PersonDetails | null}) {
  const windowClass = useWindowClass() ?? 'compact';
  const view = usePerson(key, initialData);
  if (view.status === 'not_found') return <PersonNotFound/>;
  if (view.status === 'error') {
    return (
      <StatePage title={PERSON_COPY.error}>
        <ErrorState size="page" title={PERSON_COPY.error} onRetry={view.retry}/>
      </StatePage>
    );
  }
  if (view.status === 'offline') {
    return (
      <StatePage title={PERSON_COPY.offlineTitle}>
        <EmptyState icon="cloud_off" title={PERSON_COPY.offlineTitle} body={PERSON_COPY.offlineBody} primary={{label: PERSON_COPY.openLibrary, href: '/library'}}/>
      </StatePage>
    );
  }
  if (view.person === null) {
    return (
      <ScreenScaffold title={PERSON_COPY.fallbackName} width="reading" topBar={<TopAppBar variant="small" back/>}>
        <PersonSkeleton windowClass={windowClass}/>
      </ScreenScaffold>
    );
  }
  return <PersonPage person={view.person}/>;
}

export function PersonRoute(props: {initialData?: PersonDetails | null}): JSX.Element {
  const params = useLocalSearchParams<{id?: string}>();
  const key = routePersonKey(params.id);
  if (key === null) return <PersonNotFound/>;
  return <KnownPerson key={key} personKey={key} initialData={props.initialData ?? null}/>;
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'flex-start'},
  grow: {flex: 1, minWidth: 0},
});
