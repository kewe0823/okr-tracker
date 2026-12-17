const STATUSES = ['Not Started', 'On Track', 'At Risk', 'Off Track', 'Completed'];
const STATUS_CLASS = { 'Not Started': 's-ns', 'On Track': 's-ok', 'At Risk': 's-risk', 'Off Track': 's-off', 'Completed': 's-done' };

let state = { users: [], objectives: [], keyResults: [] };
let view = 'okrs';
const filters = { period: '', owner: '' };

const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- data ----------
// mode 'server': talk to server.js (data shared, stored on the PC)
// mode 'local' : standalone on this device (data in localStorage), e.g. installed on a phone
const LOCAL_KEY = 'okr.data.v1';
let mode = 'local';
let localApi = null;

function initLocal() {
  let db;
  try { db = OkrCore.normalizeDb(JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null') || OkrCore.emptyDb()); }
  catch { db = OkrCore.emptyDb(); }
  const store = { db, save() { localStorage.setItem(LOCAL_KEY, JSON.stringify(this.db)); } };
  localApi = OkrCore.createApi(store);
  // Ask the browser not to evict our data under storage pressure.
  navigator.storage?.persist?.().catch(() => {});
}

async function detectMode() {
  try {
    const res = await fetch('api/data', { cache: 'no-store' });
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) return 'server';
  } catch { /* offline or no server */ }
  return 'local';
}

async function api(method, url, body) {
  if (mode === 'local') {
    try {
      const [, data] = localApi.handle(method, url, body || {});
      return data == null ? null : JSON.parse(JSON.stringify(data));
    } catch (e) {
      throw new Error(e.message);
    }
  }
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(data?.error || res.statusText);
  return data;
}

async function refresh() {
  state = await api('GET', 'api/data');
  render();
}

const userName = id => state.users.find(u => u.id === id)?.name || '—';
const krsOf = oid => state.keyResults.filter(k => k.objectiveId === oid);
const fmtNum = n => Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 });
const fmtDate = iso => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function progress(kr) {
  const span = kr.targetValue - kr.startValue;
  if (!span) return kr.currentValue >= kr.targetValue ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round(((kr.currentValue - kr.startValue) / span) * 100)));
}
function objProgress(oid) {
  const krs = krsOf(oid);
  return krs.length ? Math.round(krs.reduce((s, k) => s + progress(k), 0) / krs.length) : 0;
}

function periodSuggestions() {
  const now = new Date();
  let q = Math.floor(now.getMonth() / 3) + 1, y = now.getFullYear();
  const list = [];
  for (let i = 0; i < 5; i++) {
    list.push(`Q${q} ${y}`);
    if (++q > 4) { q = 1; y++; }
  }
  list.push(`FY ${now.getFullYear()}`, `FY ${now.getFullYear() + 1}`);
  return [...new Set([...state.objectives.map(o => o.period).filter(Boolean), ...list])];
}

const userOptions = (emptyLabel = '— Unassigned —') =>
  [{ value: '', label: emptyLabel }, ...state.users.map(u => ({ value: u.id, label: u.name }))];

// ---------- rendering ----------
function render() {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === view));
  $('#filters').hidden = view !== 'okrs';
  renderFilters();
  $('#main').innerHTML = view === 'okrs' ? okrsHtml() : teamHtml();
}

function renderFilters() {
  const periods = [...new Set(state.objectives.map(o => o.period).filter(Boolean))].sort();
  if (filters.period && !periods.includes(filters.period)) filters.period = '';
  if (filters.owner && !state.users.some(u => u.id === filters.owner)) filters.owner = '';
  $('#filterPeriod').innerHTML = `<option value="">All periods</option>` +
    periods.map(p => `<option ${p === filters.period ? 'selected' : ''}>${esc(p)}</option>`).join('');
  $('#filterOwner').innerHTML = `<option value="">Everyone</option>` +
    state.users.map(u => `<option value="${esc(u.id)}" ${u.id === filters.owner ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
}

function okrsHtml() {
  const objs = state.objectives.filter(o =>
    (!filters.period || o.period === filters.period) &&
    (!filters.owner || o.ownerId === filters.owner || krsOf(o.id).some(k => k.ownerId === filters.owner)));
  const krs = objs.flatMap(o => krsOf(o.id));

  let html = '';
  if (!state.users.length) {
    html += `<div class="hint">💡 Tip: add people in the <b>Team</b> tab so you can assign owners to objectives and key results.</div>`;
  }

  if (!state.objectives.length) {
    return html + `<div class="empty"><h3>No objectives yet</h3><p>Start by creating your first objective, then add measurable key results to it.</p>
      <button class="btn primary" data-action="new-objective">+ New Objective</button></div>`;
  }

  const avg = krs.length ? Math.round(krs.reduce((s, k) => s + progress(k), 0) / krs.length) : 0;
  html += `<div class="stats">
    <div class="stat"><div class="value">${objs.length}</div><div class="label">Objectives</div></div>
    <div class="stat"><div class="value">${krs.length}</div><div class="label">Key Results</div></div>
    <div class="stat"><div class="value">${avg}%</div><div class="label">Avg Progress</div></div>
    ${STATUSES.map(s => `<div class="stat ${STATUS_CLASS[s]}"><div class="value">${krs.filter(k => k.status === s).length}</div><div class="label">${s}</div></div>`).join('')}
  </div>`;

  if (!objs.length) return html + `<div class="empty"><h3>No objectives match these filters</h3></div>`;
  return html + objs.map(objectiveHtml).join('');
}

function objectiveHtml(o) {
  const krs = krsOf(o.id);
  const pct = objProgress(o.id);
  return `<section class="card">
    <div class="card-head">
      <div class="info">
        <h2>${esc(o.title)}</h2>
        ${o.description ? `<p class="desc">${esc(o.description)}</p>` : ''}
        <div class="meta">
          ${o.period ? `<span class="badge">${esc(o.period)}</span>` : ''}
          <span>Owner: <b>${esc(userName(o.ownerId))}</b></span>
          <span>${krs.length} key result${krs.length === 1 ? '' : 's'}</span>
        </div>
      </div>
      <div class="obj-progress">
        <div class="pct">${pct}%</div>
        <div class="bar"><span style="width:${pct}%"></span></div>
      </div>
      <div class="head-actions">
        <button class="link" data-action="edit-objective" data-id="${o.id}">Edit</button>
        <button class="link danger" data-action="delete-objective" data-id="${o.id}">Delete</button>
      </div>
    </div>
    ${krs.length ? `<table>
      <thead><tr>
        <th style="width:24%">Key Result</th><th>Owner</th><th style="width:16%">Progress</th>
        <th>Status</th><th style="width:26%">Latest Update</th><th>Due</th><th></th>
      </tr></thead>
      <tbody>${krs.map(krRowHtml).join('')}</tbody>
    </table>` : `<p class="muted" style="padding:0 20px">No key results yet.</p>`}
    <div class="card-foot"><button class="btn small" data-action="new-kr" data-id="${o.id}">+ Add Key Result</button></div>
  </section>`;
}

function krRowHtml(k) {
  const pct = progress(k);
  const last = k.updates?.[k.updates.length - 1];
  const overdue = k.dueDate && k.status !== 'Completed' && k.dueDate < new Date().toISOString().slice(0, 10);
  return `<tr>
    <td class="cell-title"><div class="kr-title">${esc(k.title)}</div>
      <div class="small muted">${fmtNum(k.startValue)} → ${fmtNum(k.targetValue)} ${esc(k.unit)}</div></td>
    <td data-label="Owner">${esc(userName(k.ownerId))}</td>
    <td data-label="Progress"><div class="bar"><span style="width:${pct}%"></span></div>
      <div class="small">${fmtNum(k.currentValue)} / ${fmtNum(k.targetValue)} ${esc(k.unit)} · <b>${pct}%</b></div></td>
    <td data-label="Status"><select class="status-select ${STATUS_CLASS[k.status]}" data-action="quick-status" data-id="${k.id}" title="Change status">
      ${STATUSES.map(s => `<option ${s === k.status ? 'selected' : ''}>${s}</option>`).join('')}
    </select></td>
    <td data-label="Latest update">${last
      ? `<div><div class="update-note">${last.note ? esc(last.note) : `<span class="muted">Status set to ${esc(last.status)}</span>`}</div>
         <div class="small muted">${fmtDate(last.createdAt)}${last.authorName ? ' · ' + esc(last.authorName) : ''}</div></div>`
      : `<span class="muted small">No updates yet</span>`}</td>
    <td data-label="Due" class="small ${overdue ? '' : 'muted'}" style="${overdue ? 'color:var(--off);font-weight:600' : ''}">${k.dueDate ? esc(k.dueDate) : '—'}</td>
    <td class="actions">
      <button class="btn primary small" data-action="update-kr" data-id="${k.id}">Update</button>
      <button class="link" data-action="history" data-id="${k.id}">History (${k.updates?.length || 0})</button>
      <button class="link" data-action="edit-kr" data-id="${k.id}">Edit</button>
      <button class="link danger" data-action="delete-kr" data-id="${k.id}">Delete</button>
    </td>
  </tr>`;
}

function teamHtml() {
  const head = `<div class="toolbar team-bar"><b>Team members</b><span class="spacer"></span>
    <button class="btn primary" data-action="new-user">+ Add Person</button></div>`;
  if (!state.users.length) {
    return head + `<div class="empty"><h3>No team members yet</h3><p>Add people so you can assign them as owners of objectives and key results.</p>
      <button class="btn primary" data-action="new-user">+ Add Person</button></div>`;
  }
  return head + `<section class="card"><table>
    <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Objectives owned</th><th>Key results owned</th><th></th></tr></thead>
    <tbody>${state.users.map(u => `<tr>
      <td class="cell-title"><b>${esc(u.name)}</b></td>
      <td data-label="Email">${u.email ? `<a href="mailto:${esc(u.email)}">${esc(u.email)}</a>` : '<span class="muted">—</span>'}</td>
      <td data-label="Role">${esc(u.role) || '<span class="muted">—</span>'}</td>
      <td data-label="Objectives">${state.objectives.filter(o => o.ownerId === u.id).length}</td>
      <td data-label="Key results">${state.keyResults.filter(k => k.ownerId === u.id).length}</td>
      <td class="actions">
        <button class="link" data-action="edit-user" data-id="${u.id}">Edit</button>
        <button class="link danger" data-action="delete-user" data-id="${u.id}">Delete</button>
      </td></tr>`).join('')}</tbody>
  </table></section>`;
}

// ---------- modal forms ----------
function fieldHtml(f, values) {
  const v = values[f.name] ?? f.default ?? '';
  const req = f.required ? 'required' : '';
  let input;
  if (f.type === 'textarea') {
    input = `<textarea name="${f.name}" rows="3" ${req} placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
  } else if (f.type === 'select') {
    input = `<select name="${f.name}" ${req}>${f.options.map(o =>
      `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
  } else {
    input = `<input type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}" ${req}
      ${f.type === 'number' ? 'step="any"' : ''} ${f.list ? `list="dl-${f.name}"` : ''} placeholder="${esc(f.placeholder || '')}">`;
    if (f.list) input += `<datalist id="dl-${f.name}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
  }
  return `<label class="field ${f.half ? 'half' : ''}"><span>${esc(f.label)}${f.required ? ' *' : ''}</span>${input}</label>`;
}

function openForm({ title, fields, values = {}, submitLabel = 'Save', onSubmit, successMsg = 'Saved' }) {
  const dlg = $('#modal');
  dlg.innerHTML = `<form class="modal-body">
    <h2>${esc(title)}</h2>
    <div class="grid">${fields.map(f => fieldHtml(f, values)).join('')}</div>
    <p class="error" hidden></p>
    <div class="modal-actions">
      <button type="button" class="btn ghost" data-close>Cancel</button>
      <button type="submit" class="btn primary">${esc(submitLabel)}</button>
    </div>
  </form>`;
  const form = $('form', dlg);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('[type=submit]', form);
    btn.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(form)));
      dlg.close();
      await refresh();
      toast(successMsg);
    } catch (err) {
      const p = $('.error', form);
      p.textContent = err.message;
      p.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });
  $('[data-close]', form).onclick = () => dlg.close();
  dlg.showModal();
  $('input, textarea, select', form)?.focus();
}

function openObjectiveForm(o) {
  openForm({
    title: o ? 'Edit Objective' : 'New Objective',
    values: o || { period: periodSuggestions()[0] },
    fields: [
      { name: 'title', label: 'Objective', required: true, placeholder: 'e.g. Delight our customers with a faster product' },
      { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Why this matters (optional)' },
      { name: 'ownerId', label: 'Owner', type: 'select', options: userOptions(), half: true },
      { name: 'period', label: 'Period', list: periodSuggestions(), half: true, placeholder: 'e.g. Q1 2027' },
    ],
    onSubmit: data => o ? api('PUT', `api/objectives/${o.id}`, data) : api('POST', 'api/objectives', data),
  });
}

function openKrForm(objectiveId, k) {
  openForm({
    title: k ? 'Edit Key Result' : 'New Key Result',
    values: k || { objectiveId, startValue: 0, targetValue: 100, currentValue: 0, unit: '%', status: 'Not Started' },
    fields: [
      { name: 'objectiveId', label: 'Objective', type: 'select', required: true,
        options: state.objectives.map(o => ({ value: o.id, label: o.title })) },
      { name: 'title', label: 'Key Result', required: true, placeholder: 'e.g. Reduce page load time to under 2s' },
      { name: 'ownerId', label: 'Owner', type: 'select', options: userOptions(), half: true },
      { name: 'dueDate', label: 'Due date', type: 'date', half: true },
      { name: 'startValue', label: 'Start value', type: 'number', half: true },
      { name: 'targetValue', label: 'Target value', type: 'number', half: true },
      { name: 'currentValue', label: 'Current value', type: 'number', half: true },
      { name: 'unit', label: 'Unit', half: true, list: ['%', 'users', '$', 'tickets', 'ms', 'features', 'NPS'], placeholder: '%, $, users…' },
      { name: 'status', label: 'Status', type: 'select', options: STATUSES.map(s => ({ value: s, label: s })) },
    ],
    onSubmit: data => k ? api('PUT', `api/keyResults/${k.id}`, data) : api('POST', 'api/keyResults', data),
  });
}

function openUpdateForm(k) {
  openForm({
    title: `Update: ${k.title}`,
    submitLabel: 'Post Update',
    successMsg: 'Update posted',
    values: { status: k.status, currentValue: k.currentValue, authorId: localStorage.getItem('okr.lastAuthor') || '' },
    fields: [
      { name: 'status', label: 'Status', type: 'select', half: true, options: STATUSES.map(s => ({ value: s, label: s })) },
      { name: 'currentValue', label: `Current value (target ${fmtNum(k.targetValue)} ${k.unit})`, type: 'number', half: true },
      { name: 'authorId', label: 'Updated by', type: 'select', options: userOptions('— Select —') },
      { name: 'note', label: 'Status update / comments', type: 'textarea', placeholder: 'What progress was made? Any blockers or next steps?' },
    ],
    onSubmit: data => {
      localStorage.setItem('okr.lastAuthor', data.authorId);
      return api('POST', `api/keyResults/${k.id}/updates`, data);
    },
  });
}

function openHistory(k) {
  const dlg = $('#modal');
  const updates = [...(k.updates || [])].reverse();
  dlg.innerHTML = `<div class="modal-body">
    <h2>History: ${esc(k.title)}</h2>
    ${updates.length ? `<ul class="history">${updates.map(u => `<li>
      <div class="when">${fmtDate(u.createdAt)}${u.authorName ? ' · <b>' + esc(u.authorName) + '</b>' : ''}</div>
      <div>${u.previousStatus !== u.status
        ? `<span class="pill ${STATUS_CLASS[u.previousStatus] || 's-ns'}">${esc(u.previousStatus)}</span> → `
        : ''}<span class="pill ${STATUS_CLASS[u.status]}">${esc(u.status)}</span>
        ${u.previousValue !== u.currentValue ? `<span class="small muted"> · value ${fmtNum(u.previousValue)} → ${fmtNum(u.currentValue)} ${esc(k.unit)}</span>` : ''}</div>
      ${u.note ? `<div class="update-note" style="margin-top:4px">${esc(u.note)}</div>` : ''}
    </li>`).join('')}</ul>` : '<p class="muted">No updates yet.</p>'}
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>
  </div>`;
  $('[data-close]', dlg).onclick = () => dlg.close();
  dlg.showModal();
}

function openUserForm(u) {
  openForm({
    title: u ? 'Edit Person' : 'Add Person',
    values: u || {},
    fields: [
      { name: 'name', label: 'Name', required: true },
      { name: 'email', label: 'Email', type: 'email', half: true },
      { name: 'role', label: 'Role / Team', half: true, placeholder: 'e.g. Engineering Manager' },
    ],
    onSubmit: data => u ? api('PUT', `api/users/${u.id}`, data) : api('POST', 'api/users', data),
  });
}

async function remove(url, msg) {
  if (!confirm(msg)) return;
  try {
    await api('DELETE', url);
    await refresh();
    toast('Deleted');
  } catch (e) { alert(e.message); }
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}

// ---------- events ----------
document.addEventListener('click', e => {
  const tab = e.target.closest('.tab');
  if (tab) { view = tab.dataset.view; render(); return; }

  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'SELECT') return;
  const id = el.dataset.id;
  const obj = state.objectives.find(o => o.id === id);
  const kr = state.keyResults.find(k => k.id === id);
  const user = state.users.find(u => u.id === id);

  switch (el.dataset.action) {
    case 'new-objective': return openObjectiveForm();
    case 'edit-objective': return openObjectiveForm(obj);
    case 'delete-objective': return remove(`api/objectives/${id}`, `Delete objective "${obj.title}" and all its key results?`);
    case 'new-kr': return openKrForm(id);
    case 'edit-kr': return openKrForm(kr.objectiveId, kr);
    case 'delete-kr': return remove(`api/keyResults/${id}`, `Delete key result "${kr.title}"?`);
    case 'update-kr': return openUpdateForm(kr);
    case 'history': return openHistory(kr);
    case 'new-user': return openUserForm();
    case 'edit-user': return openUserForm(user);
    case 'delete-user': return remove(`api/users/${id}`, `Remove ${user.name}? Items they own will become unassigned.`);
  }
});

document.addEventListener('change', async e => {
  if (e.target.id === 'filterPeriod') { filters.period = e.target.value; render(); return; }
  if (e.target.id === 'filterOwner') { filters.owner = e.target.value; render(); return; }
  if (e.target.dataset.action === 'quick-status') {
    try {
      await api('POST', `api/keyResults/${e.target.dataset.id}/updates`, {
        status: e.target.value,
        authorId: localStorage.getItem('okr.lastAuthor') || '',
      });
      await refresh();
      toast(`Status changed to ${e.target.value}`);
    } catch (err) { alert(err.message); refresh(); }
  }
});

$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: `okr-export-${new Date().toISOString().slice(0, 10)}.json`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// Import a previously exported JSON file (replaces all current data).
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const n = (data.objectives?.length || 0) + ' objectives, ' + (data.keyResults?.length || 0) + ' key results';
    if (!confirm(`Import "${file.name}" (${n})?\n\nThis REPLACES all data currently ${mode === 'local' ? 'on this device' : 'on the server'}.`)) return;
    await api('POST', 'api/import', data);
    await refresh();
    toast('Data imported');
  } catch (err) { alert('Import failed: ' + err.message); }
};

// "Install app" button (Android Chrome / desktop Chrome & Edge).
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  $('#installBtn').hidden = false;
});
$('#installBtn').onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $('#installBtn').hidden = true;
};
window.addEventListener('appinstalled', () => { $('#installBtn').hidden = true; toast('App installed'); });

if ('serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker failed', err));
}

(async () => {
  mode = await detectMode();
  if (mode === 'local') initLocal();
  const badge = $('#modeBadge');
  badge.textContent = mode === 'local' ? '📱 Saved on this device' : '🖥️ Shared server';
  badge.title = mode === 'local'
    ? 'Your data is stored only in this browser/app on this device. Use Export regularly as a backup.'
    : 'Your data is stored on the PC running server.js.';
  await refresh();
})().catch(err => {
  $('#main').innerHTML = `<div class="empty"><h3>Something went wrong</h3><p>${esc(err.message)}</p></div>`;
});
