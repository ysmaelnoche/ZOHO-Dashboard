const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const manilaDay = (time: number) => {
  const parts: Record<string, string> = {};
  for (const { type, value } of dayFormat.formatToParts(time)) parts[type] = value;
  return parts.year + '-' + parts.month + '-' + parts.day;
};
