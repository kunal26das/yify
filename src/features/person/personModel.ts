import {APP_NAME} from '@/core/config/app';
import type {MediaType, PersonKey} from '@/core/domain/keys';
import {MAX_TMDB_ID, personKey} from '@/core/domain/keys';
import type {PersonCredit, PersonDetails} from '@/core/domain/person';
import type {TitleSummary} from '@/core/domain/title';

export type Department = 'acting' | 'directing' | 'writing' | 'production' | 'crew';

export interface FilmographyCredit {
  title: TitleSummary;
  meta: string;
  label: string;
}

export interface FilmographyGroup {
  key: string;
  label: string;
  credits: FilmographyCredit[];
}

export type FilmographyItem =
  | {kind: 'group'; key: string; label: string}
  | {kind: 'credit'; key: string; credit: FilmographyCredit};

export const PERSON_COPY = {
  fallbackName: 'Person',
  share: 'Share',
  biography: 'Biography',
  noBiography: 'No biography available.',
  knownFor: 'Known for',
  filmography: 'Filmography',
  departments: 'Department',
  upcoming: 'Upcoming',
  notFound: 'Person not found',
  error: "Couldn't load this person",
  goHome: 'Go to Home',
  loading: 'Loading person',
  linkCopied: 'Link copied',
  offlineTitle: "You're offline",
  offlineBody: 'Connect to the internet to browse. Your library is available offline.',
  openLibrary: 'Open Library',
} as const;

export const DEPARTMENTS: readonly Department[] = ['acting', 'directing', 'writing', 'production', 'crew'];

export const DEPARTMENT_LABELS: Readonly<Record<Department, string>> = {
  acting: 'Acting',
  directing: 'Directing',
  writing: 'Writing',
  production: 'Production',
  crew: 'Crew',
};

export const TYPE_LABELS: Readonly<Record<MediaType, string>> = {movie: 'Movie', tv: 'TV show'};
export const BIOGRAPHY_LINES = 5;
export const SCROLLING_SEGMENTS_FROM = 4;

const ROUTE_ID = /^(\d{1,10})(?:-[a-z0-9-]*)?$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

const DIRECTING_JOBS: ReadonlySet<string> = new Set([
  'Director', 'Co-Director', 'Series Director', 'Assistant Director', 'First Assistant Director', 'Second Assistant Director',
  'Third Assistant Director', 'Second Unit Director', 'Action Director', 'Script Supervisor', 'Stage Director',
]);

const WRITING_JOBS: ReadonlySet<string> = new Set([
  'Writer', 'Screenplay', 'Story', 'Novel', 'Author', 'Characters', 'Teleplay', 'Comic Book', 'Original Story', 'Original Concept',
  'Book', 'Creator', 'Story Editor', 'Executive Story Editor', 'Staff Writer', 'Head Writer', 'Co-Writer', 'Adaptation', 'Dialogue',
  'Idea', 'Screenstory', 'Graphic Novel', 'Short Story', 'Theatre Play', 'Musical', 'Opera', 'Original Film Writer',
  'Original Series Creator', 'Lyricist', 'Story Consultant', 'Scenario Writer', 'Script Consultant', 'Story Supervisor', 'Poem',
]);

const PRODUCTION_JOBS: ReadonlySet<string> = new Set([
  'Casting', 'Casting Director', 'Production Manager', 'Unit Production Manager', 'Production Supervisor', 'Production Coordinator',
]);

const KNOWN_FOR: Readonly<Record<string, Department>> = {
  Acting: 'acting',
  Directing: 'directing',
  Writing: 'writing',
  Creator: 'writing',
  Production: 'production',
};

function formatDate(value: string | null): string | null {
  const match = value === null ? null : ISO_DATE.exec(value);
  if (match === null) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return `${Number(match[3])} ${MONTHS[month - 1]} ${match[1]}`;
}

function present(value: string | null | undefined): value is string {
  return value !== null && value !== undefined && value.trim() !== '';
}

export function routePersonKey(raw: string | string[] | undefined): PersonKey | null {
  const match = ROUTE_ID.exec((Array.isArray(raw) ? raw[0] : raw) ?? '');
  const id = match ? Number(match[1]) : 0;
  return id > 0 && id <= MAX_TMDB_ID ? personKey(id) : null;
}

export function departmentOfJob(job: string): Exclude<Department, 'acting'> {
  if (DIRECTING_JOBS.has(job)) return 'directing';
  if (WRITING_JOBS.has(job)) return 'writing';
  if (PRODUCTION_JOBS.has(job) || job.endsWith('Producer')) return 'production';
  return 'crew';
}

export function isActingCredit(credit: PersonCredit): boolean {
  return credit.character !== null || credit.jobs.length === 0;
}

export function creditDepartments(credit: PersonCredit): Set<Department> {
  const departments = new Set<Department>(credit.jobs.map(departmentOfJob));
  if (isActingCredit(credit)) departments.add('acting');
  return departments;
}

export function departmentsPresent(credits: readonly PersonCredit[]): Department[] {
  const found = new Set<Department>();
  for (const credit of credits) {
    for (const department of creditDepartments(credit)) found.add(department);
  }
  return DEPARTMENTS.filter((department) => found.has(department));
}

export function defaultDepartment(person: Pick<PersonDetails, 'knownForDepartment'>, available: readonly Department[]): Department | null {
  const preferred = person.knownForDepartment === null ? undefined : KNOWN_FOR[person.knownForDepartment] ?? 'crew';
  if (preferred !== undefined && available.includes(preferred)) return preferred;
  return available[0] ?? null;
}

export function creditMeta(credit: PersonCredit, department: Department): string {
  const year = credit.title.year === null ? null : String(credit.title.year);
  if (department === 'acting') {
    const role = credit.character === null || credit.character.trim() === '' ? null : `as ${credit.character}`;
    return [year, role].filter(present).join(' · ');
  }
  const jobs = credit.jobs.filter((job) => departmentOfJob(job) === department).join(', ');
  return [year, jobs].filter(present).join(' · ');
}

export function creditLabel(title: TitleSummary, meta: string): string {
  return [title.title, meta, TYPE_LABELS[title.type]].filter(present).join(', ');
}

export function filmography(credits: readonly PersonCredit[], department: Department): FilmographyGroup[] {
  const upcoming: FilmographyCredit[] = [];
  const byYear = new Map<number, FilmographyCredit[]>();
  for (const credit of credits) {
    if (!creditDepartments(credit).has(department)) continue;
    const meta = creditMeta(credit, department);
    const row: FilmographyCredit = {title: credit.title, meta, label: creditLabel(credit.title, meta)};
    const year = credit.title.year;
    if (year === null) {
      upcoming.push(row);
      continue;
    }
    const list = byYear.get(year) ?? [];
    list.push(row);
    byYear.set(year, list);
  }
  const groups: FilmographyGroup[] = upcoming.length > 0 ? [{key: 'upcoming', label: PERSON_COPY.upcoming, credits: upcoming}] : [];
  for (const year of [...byYear.keys()].sort((a, b) => b - a)) {
    groups.push({key: String(year), label: String(year), credits: byYear.get(year) ?? []});
  }
  return groups;
}

export function filmographyItems(groups: readonly FilmographyGroup[]): FilmographyItem[] {
  return groups.flatMap((group) => [
    {kind: 'group' as const, key: `group:${group.key}`, label: group.label},
    ...group.credits.map((credit, index) => ({kind: 'credit' as const, key: `${group.key}:${credit.title.key}:${index}`, credit})),
  ]);
}

export function knownForLine(department: string | null): string | null {
  return department === null || department.trim() === '' ? null : `Known for ${department}`;
}

export function bornLine(birthday: string | null, place: string | null): string | null {
  const date = formatDate(birthday);
  const where = present(place) ? place.trim() : null;
  if (date === null && where === null) return null;
  if (date === null) return `Born in ${where}`;
  return where === null ? `Born ${date}` : `Born ${date} in ${where}`;
}

export function diedLine(deathday: string | null): string | null {
  const date = formatDate(deathday);
  return date === null ? null : `Died ${date}`;
}

export function personShareMessage(name: string): string {
  return `${name} on ${APP_NAME}`;
}

export function biographyLimit(windowClass: 'compact' | 'medium' | 'expanded' | null): number {
  const perLine = windowClass === 'expanded' ? 90 : windowClass === 'medium' ? 70 : 40;
  return perLine * BIOGRAPHY_LINES;
}
