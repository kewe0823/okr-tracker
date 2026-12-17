// Shared OKR data logic. Used by server.js (Node) and by the browser
// when running standalone on a phone (data kept in localStorage).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OkrCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STATUSES = ['Not Started', 'On Track', 'At Risk', 'Off Track', 'Completed'];
  const NUMERIC = new Set(['startValue', 'targetValue', 'currentValue']);
  const COLLECTIONS = {
    users: {
      fields: ['name', 'email', 'role'],
      required: ['name'],
      defaults: { email: '', role: '' },
    },
    objectives: {
      fields: ['title', 'description', 'ownerId', 'period'],
      required: ['title'],
      defaults: { description: '', ownerId: '', period: '' },
    },
    keyResults: {
      fields: ['objectiveId', 'title', 'ownerId', 'startValue', 'targetValue', 'currentValue', 'unit', 'status', 'dueDate'],
      required: ['title', 'objectiveId'],
      defaults: { ownerId: '', startValue: 0, targetValue: 100, currentValue: 0, unit: '%', status: 'Not Started', dueDate: '' },
    },
  };

  class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }

  // crypto.randomUUID is only available in secure contexts (https/localhost).
  const uid = () =>
    (globalThis.crypto && globalThis.crypto.randomUUID && globalThis.crypto.randomUUID()) ||
    Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);

  const emptyDb = () => ({ users: [], objectives: [], keyResults: [] });

  // Validates and fills in a whole database object (used on load and import).
  function normalizeDb(data) {
    if (!data || typeof data !== 'object') throw new HttpError(400, 'Invalid data file');
    const out = emptyDb();
    for (const name of Object.keys(COLLECTIONS)) {
      const list = data[name] ?? [];
      if (!Array.isArray(list)) throw new HttpError(400, `"${name}" must be a list`);
      out[name] = list.filter(x => x && typeof x === 'object' && x.id).map(x => ({ ...COLLECTIONS[name].defaults, ...x }));
    }
    for (const k of out.keyResults) if (!Array.isArray(k.updates)) k.updates = [];
    return out;
  }

  // store: { db, save() }
  function createApi(store) {
    function sanitize(name, body, existing = {}) {
      const db = store.db;
      const spec = COLLECTIONS[name];
      const out = {};
      for (const f of spec.fields) {
        if (body[f] === undefined) continue;
        let v = body[f];
        if (NUMERIC.has(f)) {
          v = v === '' || v === null ? 0 : Number(v);
          if (!Number.isFinite(v)) throw new HttpError(400, `${f} must be a number`);
        } else {
          v = v == null ? '' : String(v).trim();
        }
        out[f] = v;
      }
      const merged = { ...spec.defaults, ...existing, ...out };
      for (const f of spec.required) {
        if (!merged[f]) throw new HttpError(400, `${f} is required`);
      }
      if (merged.ownerId && !db.users.some(u => u.id === merged.ownerId)) {
        throw new HttpError(400, 'Owner not found');
      }
      if (name === 'keyResults') {
        if (!db.objectives.some(o => o.id === merged.objectiveId)) throw new HttpError(400, 'Objective not found');
        if (!STATUSES.includes(merged.status)) throw new HttpError(400, 'Invalid status');
      }
      return out;
    }

    function find(name, id) {
      const item = store.db[name].find(x => x.id === id);
      if (!item) throw new HttpError(404, 'Not found');
      return item;
    }

    // Returns [httpStatus, data]. Throws HttpError on bad input.
    // path: e.g. "api/keyResults/123/updates" (leading slash optional)
    function handle(method, path, body = {}) {
      const db = store.db;
      const [, coll, id, sub] = path.split('?')[0].split('/').filter(Boolean);

      if (method === 'GET' && coll === 'data' && !id) return [200, db];

      if (method === 'POST' && coll === 'import' && !id) {
        store.db = normalizeDb(body);
        store.save();
        return [200, store.db];
      }

      if (!COLLECTIONS[coll]) throw new HttpError(404, 'Unknown resource');

      if (method === 'GET' && !id) return [200, db[coll]];

      if (method === 'POST' && !id) {
        const item = {
          id: uid(),
          ...COLLECTIONS[coll].defaults,
          ...sanitize(coll, body),
          createdAt: new Date().toISOString(),
        };
        if (coll === 'keyResults') item.updates = [];
        db[coll].push(item);
        store.save();
        return [201, item];
      }

      if (method === 'PUT' && id && !sub) {
        const item = find(coll, id);
        Object.assign(item, sanitize(coll, body, item), { updatedAt: new Date().toISOString() });
        store.save();
        return [200, item];
      }

      if (method === 'DELETE' && id && !sub) {
        find(coll, id);
        db[coll] = db[coll].filter(x => x.id !== id);
        if (coll === 'objectives') {
          db.keyResults = db.keyResults.filter(k => k.objectiveId !== id);
        }
        if (coll === 'users') {
          for (const o of db.objectives) if (o.ownerId === id) o.ownerId = '';
          for (const k of db.keyResults) if (k.ownerId === id) k.ownerId = '';
        }
        store.save();
        return [204, null];
      }

      // Status update with history: POST api/keyResults/:id/updates
      if (method === 'POST' && coll === 'keyResults' && id && sub === 'updates') {
        const kr = find('keyResults', id);
        const status = body.status || kr.status;
        if (!STATUSES.includes(status)) throw new HttpError(400, 'Invalid status');
        let currentValue = kr.currentValue;
        if (body.currentValue !== undefined && body.currentValue !== '') {
          currentValue = Number(body.currentValue);
          if (!Number.isFinite(currentValue)) throw new HttpError(400, 'currentValue must be a number');
        }
        const author = db.users.find(u => u.id === body.authorId);
        const update = {
          id: uid(),
          createdAt: new Date().toISOString(),
          status,
          previousStatus: kr.status,
          currentValue,
          previousValue: kr.currentValue,
          note: String(body.note || '').trim(),
          authorId: author ? author.id : '',
          authorName: author ? author.name : '',
        };
        kr.updates.push(update);
        kr.status = status;
        kr.currentValue = currentValue;
        kr.updatedAt = update.createdAt;
        store.save();
        return [201, kr];
      }

      throw new HttpError(405, 'Method not allowed');
    }

    return { handle };
  }

  return { STATUSES, HttpError, emptyDb, normalizeDb, createApi };
});
