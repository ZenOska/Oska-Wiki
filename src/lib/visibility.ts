export type Visibility = 'private' | 'team' | 'public';

export function getBuildVisibility(): 'team' | 'public' {
  const raw = (import.meta.env.BUILD_VISIBILITY || process.env.BUILD_VISIBILITY || 'team').toLowerCase();
  return raw === 'public' ? 'public' : 'team';
}

export function isVisibleInBuild(itemVisibility: Visibility, buildVisibility = getBuildVisibility()): boolean {
  if (buildVisibility === 'public') {
    return itemVisibility === 'public';
  }
  return true;
}

export function isStale(isoDate: string, thresholdDays = 60): boolean {
  if (!isoDate) return true;
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return true;
  const ageDays = (Date.now() - parsed) / (1000 * 60 * 60 * 24);
  return ageDays > thresholdDays;
}

export function formatDate(isoDate: string): string {
  if (!isoDate) return 'Unknown';
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return isoDate;
  return new Date(parsed).toISOString().slice(0, 10);
}
