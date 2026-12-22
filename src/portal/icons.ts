const icon = (size: number, box: string, body: string, width = 1.9) => '<svg width="' + size + '" height="' + size +
  '" viewBox="0 0 ' + box + '" fill="none" stroke="currentColor" stroke-width="' + width +
  '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';

const phone = '<path d="M6 3.2l2.6.4 1.2 3.6-1.8 1.3a10 10 0 0 0 5.5 5.5l1.3-1.8 3.6 1.2.4 2.6c-.1 1.1-1 1.9-2.1 1.9A14.6 14.6 0 0 1 4.1 5.3c0-1.1.8-2 1.9-2.1z"/>';
const headset = '<path d="M5 15v-2a8 8 0 0 1 16 0v2"/><rect x="3.8" y="14" width="4" height="6.5" rx="1.6"/><rect x="18.2" y="14" width="4" height="6.5" rx="1.6"/><path d="M20.2 20.5c0 1.8-1.8 2.8-5 2.8"/>';

/** Hand-drawn line icons from the approved design. */
export const icons = {
  back: icon(22, '22 22', '<path d="M13.5 4.5L7 11l6.5 6.5"/>', 2),
  phone: icon(22, '22 22', phone),
  message: icon(20, '22 22', '<path d="M4 5.5h14v9H9.5L6 18v-3.5H4z"/>'),
  check: icon(20, '22 22', '<path d="M5 11.5l4 4 8-9"/>'),
  search: icon(20, '22 22', '<circle cx="9.5" cy="9.5" r="6"/><path d="M14 14l4.5 4.5"/>'),
  refresh: icon(20, '22 22', '<path d="M17.5 9A7 7 0 1 0 18 12.5M18 4.5V9h-4.5"/>'),
  clock: icon(24, '24 24', '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>'),
  info: icon(24, '24 24', '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.3"/>'),
  done: icon(40, '40 40', '<path d="M10 21l7 7 13-15"/>', 3.4),
  headset: icon(34, '26 26', headset, 1.7),
  today: icon(26, '26 26', '<path d="M3.5 19h19M7.5 19a5.5 5.5 0 0 1 11 0M13 6v2.4M6 10.2l1.6 1.4M20 10.2l-1.6 1.4"/>'),
  customers: icon(26, '26 26', '<circle cx="13" cy="9" r="4"/><path d="M5 21.5c1-4.3 4.2-6.8 8-6.8s7 2.5 8 6.8"/>'),
  help: icon(26, '26 26', headset),
  results: icon(26, '26 26', '<path d="M4 21.5h18M7 21.5v-6M13 21.5V7.5M19 21.5v-9.5"/>'),
  interested: icon(24, '24 24', '<circle cx="12" cy="12" r="9"/><path d="M8.2 13.6c.9 1.5 2.2 2.3 3.8 2.3s2.9-.8 3.8-2.3M9 9.5v.3M15 9.5v.3"/>'),
  later: icon(24, '24 24', '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4M9 14.5h2"/>'),
  noanswer: icon(24, '24 24', '<path d="M6.5 4.2l2.6.4 1.2 3.6-1.8 1.3a10 10 0 0 0 5.5 5.5l1.3-1.8 3.6 1.2.4 2.6c-.1 1.1-1 1.9-2.1 1.9A14.6 14.6 0 0 1 4.6 6.3c0-1.1.8-2 1.9-2.1z"/><path d="M15 3.5l5 5M20 3.5l-5 5"/>'),
  bought: icon(26, '26 24', '<circle cx="5.5" cy="16.5" r="3.5"/><circle cx="20.5" cy="16.5" r="3.5"/><path d="M5.5 16.5h6.5l3.5-6h3l2 6M15.5 10.5l-1.5-4h-3M9 10.5h4.5"/>', 1.8),
  no: icon(24, '24 24', '<circle cx="12" cy="12" r="9"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>'),
} as const;
