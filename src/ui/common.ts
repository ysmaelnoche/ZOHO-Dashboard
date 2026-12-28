export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error('Missing dashboard element ' + id);
  return node as T;
}

export const escape = (value: string | number) => String(value).replace(/[&<>"']/g, character => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] ?? character
));
const clock = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});
export const when = (value: number | null) => value === null ? 'No deadline recorded' : clock.format(value) + ' PHT';

/** Two letters for the round badge in front of a name. */
export function initials(name: string) {
  const words = name.split(/\s+/).map(word => word.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  return words.slice(0, 2).map(word => Array.from(word)[0].toUpperCase()).join('');
}

export function table(label: string, columns: string[], rows: string[][], badges = false) {
  return '<div class="table-scroll" tabindex="0" role="region" aria-label="' + escape(label) + '"><table><thead><tr>' +
    columns.map(column => '<th scope="col">' + escape(column) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(row => '<tr><th scope="row"' + (badges ? ' data-initials="' + escape(initials(row[0])) + '"' : '') + '>' + escape(row[0]) + '</th>' +
      row.slice(1).map(value => '<td' + (value === '0' ? ' class="zero"' : '') + '>' + escape(value) + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
}
