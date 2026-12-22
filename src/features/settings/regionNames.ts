import type {Region, RegionCode} from '@/core/domain/providers';

export function regionName(regions: readonly Region[], code: RegionCode): string {
  return regions.find((region) => region.code === code)?.name ?? code;
}

export function servicesCount(count: number): string {
  return count === 1 ? '1 service' : `${count} services`;
}

export function sortRegions(regions: readonly Region[]): Region[] {
  return [...regions].sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

export function filterRegions(regions: readonly Region[], query: string): Region[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle.length === 0) return [...regions];
  return regions.filter((region) => region.name.toLocaleLowerCase().includes(needle) || region.code.toLocaleLowerCase() === needle);
}
