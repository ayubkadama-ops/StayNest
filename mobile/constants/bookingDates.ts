export function formatBookingDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return value;
  }
  const monthLabel = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
  return `${day} ${monthLabel} ${year}`;
}

export function formatBookingAppointment(value: string): string {
  const time = /[T ](\d{2}:\d{2})/.exec(value)?.[1];
  return `${formatBookingDate(value)}${time && time !== '00:00' ? ` · ${time}` : ''}`;
}
