export function getManilaNow(): Date {
  const now = new Date();
  return new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
}

export function toIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getManilaDateIso(offsetDays = 0): string {
  const manila = getManilaNow();
  manila.setDate(manila.getDate() + offsetDays);
  return toIsoDate(manila);
}
