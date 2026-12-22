import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import type {PersonCredit, PersonDetails} from '@/core/domain/person';
import type {TitleSummary} from '@/core/domain/title';
import {
  bornLine,
  creditDepartments,
  creditMeta,
  defaultDepartment,
  departmentOfJob,
  departmentsPresent,
  diedLine,
  filmography,
  filmographyItems,
  knownForLine,
  personShareMessage,
  routePersonKey,
} from './personModel';

const KEANU = JSON.parse(readFileSync(new URL('../../server/fixtures/v2/person.6384.json', import.meta.url), 'utf8')).person as PersonDetails;

function summary(id: number, name: string, year: number | null, type: 'movie' | 'tv' = 'movie'): TitleSummary {
  return {key: `${type}:${id}`, type, id, slug: name.toLowerCase(), title: name, originalTitle: name, year, releaseDate: null, overview: '', posterPath: null, backdropPath: null, rating: null, voteCount: 0, genreIds: [], originalLanguage: 'en'};
}

function credit(title: TitleSummary, character: string | null, jobs: string[] = []): PersonCredit {
  return {title, character, jobs, episodeCount: null};
}

test('jobs map to Directing, Writing, Production or Crew; a character or no job at all means Acting', () => {
  assert.equal(departmentOfJob('Director'), 'directing');
  assert.equal(departmentOfJob('Screenplay'), 'writing');
  assert.equal(departmentOfJob('Comic Book'), 'writing');
  assert.equal(departmentOfJob('Executive Producer'), 'production');
  assert.equal(departmentOfJob('Casting'), 'production');
  assert.equal(departmentOfJob('Thanks'), 'crew');
  const film = summary(1, 'A', 2020);
  assert.deepEqual([...creditDepartments(credit(film, 'Neo'))], ['acting']);
  assert.deepEqual([...creditDepartments(credit(film, null))], ['acting']);
  assert.deepEqual([...creditDepartments(credit(film, null, ['Director', 'Writer']))].sort(), ['directing', 'writing']);
  assert.deepEqual([...creditDepartments(credit(film, 'Himself', ['Producer']))].sort(), ['acting', 'production']);
});

test('segments list only the departments present, in a fixed order, and default to the known-for department', () => {
  const available = departmentsPresent(KEANU.credits);
  assert.deepEqual(available, ['acting', 'directing', 'writing', 'production', 'crew']);
  assert.equal(defaultDepartment(KEANU, available), 'acting');
  assert.equal(defaultDepartment({knownForDepartment: 'Directing'}, ['acting', 'directing']), 'directing');
  assert.equal(defaultDepartment({knownForDepartment: 'Directing'}, ['acting']), 'acting');
  assert.equal(defaultDepartment({knownForDepartment: 'Sound'}, ['acting', 'crew']), 'crew');
  assert.equal(defaultDepartment({knownForDepartment: null}, []), null);
});

test('the filmography groups by year, newest first, with undated credits under Upcoming at the top', () => {
  const credits = [
    credit(summary(1, 'Old', 1999), 'Neo'),
    credit(summary(2, 'Soon', null), 'Lead'),
    credit(summary(3, 'New', 2023), 'John'),
    credit(summary(4, 'Also new', 2023, 'tv'), null),
    credit(summary(5, 'Directed', 2013), null, ['Director']),
  ];
  const groups = filmography(credits, 'acting');
  assert.deepEqual(groups.map((group) => [group.label, group.credits.map((row) => row.title.title)]), [
    ['Upcoming', ['Soon']],
    ['2023', ['New', 'Also new']],
    ['1999', ['Old']],
  ]);
  assert.deepEqual(groups[1].credits.map((row) => row.meta), ['2023 · as John', '2023']);
  assert.equal(groups[1].credits[1].label, 'Also new, 2023, TV show');
  assert.deepEqual(filmography(credits, 'directing').map((group) => group.label), ['2013']);
  assert.deepEqual(filmographyItems(groups).map((item) => item.kind), ['group', 'credit', 'group', 'credit', 'credit', 'group', 'credit']);
});

test('crew meta names only the jobs in the chosen department', () => {
  const both = credit(summary(9, 'Both', 2021), null, ['Director', 'Writer', 'Producer']);
  assert.equal(creditMeta(both, 'directing'), '2021 · Director');
  assert.equal(creditMeta(both, 'writing'), '2021 · Writer');
  assert.equal(creditMeta(both, 'production'), '2021 · Producer');
  assert.equal(creditMeta(credit(summary(10, 'Undated', null), 'Neo'), 'acting'), 'as Neo');
});

test('the fixture person keeps the 200 merged credits and puts the newest year first', () => {
  const acting = filmography(KEANU.credits, 'acting');
  const count = acting.reduce((total, group) => total + group.credits.length, 0);
  assert.equal(count, 195);
  const years = acting.filter((group) => group.key !== 'upcoming').map((group) => Number(group.key));
  assert.deepEqual(years, [...years].sort((a, b) => b - a));
});

test('header lines: known for, born with place, died; route ids accept 1 to 10 digits and an optional slug', () => {
  assert.equal(knownForLine('Acting'), 'Known for Acting');
  assert.equal(knownForLine(null), null);
  assert.equal(bornLine('1964-09-02', 'Beirut, Lebanon'), 'Born 2 Sep 1964 in Beirut, Lebanon');
  assert.equal(bornLine(null, 'Beirut, Lebanon'), 'Born in Beirut, Lebanon');
  assert.equal(bornLine('1964-09-02', null), 'Born 2 Sep 1964');
  assert.equal(bornLine(null, '  '), null);
  assert.equal(diedLine('2016-01-10'), 'Died 10 Jan 2016');
  assert.equal(diedLine(null), null);
  assert.equal(personShareMessage('Keanu Reeves'), `Keanu Reeves on ${APP_NAME}`);
  assert.equal(routePersonKey('6384-keanu-reeves'), 'person:6384');
  assert.equal(routePersonKey(['6384']), 'person:6384');
  assert.equal(routePersonKey('1234567890'), 'person:1234567890');
  assert.equal(routePersonKey('12345678901'), null);
  assert.equal(routePersonKey('9999999999'), null);
  assert.equal(routePersonKey('0'), null);
  assert.equal(routePersonKey('keanu'), null);
  assert.equal(routePersonKey(undefined), null);
});
