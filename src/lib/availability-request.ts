export type AvailabilityItem = { serviceId?: string; packageId?: string };

export function buildAvailabilityRequestUrl(date: string, items: AvailabilityItem[]) {
  const params = new URLSearchParams({ date, items: JSON.stringify(items) });
  return `/api/availability?${params.toString()}`;
}
