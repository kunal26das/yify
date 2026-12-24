import type {ShelfState} from '@/features/home/shelfSelection';

export interface CaseShelf {
  key: string;
  limit: number;
  movies: number[];
  status: ShelfState['status'];
  page: number;
  hasMore: boolean;
}

export interface SelectionStep {
  hero: number[];
  shelves: CaseShelf[];
}

export interface SelectionCase {
  name: string;
  steps: SelectionStep[];
}

function ids(from: number, to: number): number[] {
  return Array.from({length: to - from + 1}, (_, index) => from + index);
}

function shelf(key: string, limit: number, movies: number[], status: ShelfState['status'] = 'loaded', page = 1, hasMore = false): CaseShelf {
  return {key, limit, movies, status, page, hasMore};
}

export const SELECTION_CASES: readonly SelectionCase[] = [
  {
    name: 'every shelf skips the hero titles and the titles shown above it',
    steps: [{
      hero: [1, 2],
      shelves: [shelf('just-added', 3, ids(1, 6)), shelf('top-10', 3, ids(3, 9)), shelf('uhd', 4, [9, 4, 10, 11, 12, 13])],
    }],
  },
  {
    name: 'a thin shelf asks for its next page and shows loading until it fills',
    steps: [
      {hero: [], shelves: [shelf('loved', 20, ids(1, 20)), shelf('genre-action', 20, [...ids(1, 20), 31, 32, 33], 'loaded', 1, true)]},
      {hero: [], shelves: [shelf('loved', 20, ids(1, 20)), shelf('genre-action', 20, [...ids(1, 20), 31, 32, 33], 'loading', 1, true)]},
      {hero: [], shelves: [shelf('loved', 20, ids(1, 20)), shelf('genre-action', 20, [...ids(1, 20), ...ids(31, 45)], 'loaded', 2, true)]},
    ],
  },
  {
    name: 'a thin shelf stops asking after five pages or when the catalog runs out',
    steps: [
      {hero: [], shelves: [shelf('top-rated', 20, ids(1, 20)), shelf('genre-war', 20, [...ids(1, 20), 41, 42], 'loaded', 5, true)]},
      {hero: [], shelves: [shelf('top-rated', 20, ids(1, 20)), shelf('genre-war', 20, [...ids(1, 20), 41, 42], 'loaded', 2, false)]},
    ],
  },
  {
    name: 'a shelf left with nothing new is empty',
    steps: [{hero: [7, 8], shelves: [shelf('uhd', 20, [7, 8, 9]), shelf('genre-drama', 20, [7, 9, 8])]}],
  },
  {
    name: 'shelves below an unsettled shelf wait, and errors settle like loads',
    steps: [
      {hero: [], shelves: [shelf('just-added', 20, [], 'loading', 0, true), shelf('top-10', 10, ids(1, 10)), shelf('uhd', 20, [], 'idle', 0, true)]},
      {hero: [], shelves: [shelf('just-added', 20, [], 'error', 0, true), shelf('top-10', 10, ids(1, 10)), shelf('uhd', 20, [], 'idle', 0, true)]},
      {hero: [], shelves: [shelf('just-added', 20, ids(1, 25)), shelf('top-10', 10, ids(1, 10)), shelf('uhd', 20, ids(20, 40))]},
    ],
  },
  {
    name: 'several thin shelves ask in shelf order and a shelf without movies on page zero asks for nothing',
    steps: [{
      hero: ids(1, 10),
      shelves: [
        shelf('just-added', 20, ids(1, 12), 'loaded', 1, true),
        shelf('top-10', 10, ids(5, 14), 'loaded', 1, true),
        shelf('genre-action', 20, [], 'loaded', 0, true),
        shelf('genre-adventure', 20, ids(1, 16), 'loaded', 3, true),
      ],
    }],
  },
  {
    name: 'a full Home de-duplicates the hero, the first shelves and the genre rails together',
    steps: [{
      hero: [101, 102, 103, 104, 105, 106, 107, 108, 109, 110],
      shelves: [
        shelf('just-added', 20, [101, 102, ...ids(201, 230)]),
        shelf('top-10', 10, [201, 202, ...ids(301, 315)]),
        shelf('uhd', 20, [301, 203, ...ids(401, 425)]),
        shelf('top-rated', 20, [110, ...ids(401, 405), ...ids(501, 530)]),
        shelf('loved', 20, [...ids(501, 503), ...ids(601, 640)]),
        shelf('genre-action', 20, [...ids(201, 215), ...ids(601, 610), ...ids(701, 750)], 'loaded', 1, true),
        shelf('genre-adventure', 20, [...ids(701, 718), ...ids(801, 803)], 'loaded', 1, true),
        shelf('genre-animation', 20, [], 'idle', 0, true),
      ],
    }],
  },
];
