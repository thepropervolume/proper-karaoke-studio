import './style.css';
type Entry = { time: string; operation: string; source: string; level: 'info' | 'success' | 'error' };
declare global { interface Window { activityLog: { read(): Promise<Entry[]> } } }
const search = document.querySelector<HTMLInputElement>('#search')!;
const source = document.querySelector<HTMLSelectElement>('#source')!;
const level = document.querySelector<HTMLSelectElement>('#level')!;
const count = document.querySelector('#count')!;
const body = document.querySelector('tbody')!;
const copy = document.querySelector<HTMLButtonElement>('#copy')!;
const labels = { info: 'Info', success: 'Completed', error: 'Failed' };
document.documentElement.dataset.theme = location.hash.slice(1);
let entries: Entry[] = [];
let previous: string;
function render() {
  const rows = entries.filter(item => (!source.value || source.value === item.source)
    && (!level.value || level.value === item.level)
    && item.operation.toLowerCase().includes(search.value.trim().toLowerCase()));
  count.textContent = rows.length + (rows.length === 1 ? ' entry' : ' entries');
  document.querySelector('p')!.hidden = rows.length > 0;
  copy.disabled = !rows.length;
  body.replaceChildren(...rows.map(item => {
    const row = document.createElement('tr');
    row.className = item.level;
    for (const text of [new Date(item.time).toLocaleString(), item.source, item.operation, labels[item.level]]) {
      row.insertCell().textContent = text;
    }
    return row;
  }));
}
for (const input of [search, level, source]) input.oninput = render;
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(body.innerText);
    count.textContent = 'Copied';
  } catch { count.textContent = 'Copy unavailable'; }
};
async function refresh() {
  try {
    const data = await window.activityLog.read();
    const revision = JSON.stringify(data);
    if (revision !== previous) { previous = revision; entries = data.reverse(); render(); }
  } catch { count.textContent = 'Log unavailable'; }
}
void refresh();
setInterval(() => { if (!document.hidden) void refresh(); }, 1500);
