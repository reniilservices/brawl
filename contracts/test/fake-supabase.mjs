// Minimal in-memory stand-in for the parts of supabase-js the Brawl server uses.
export const DB = { tables: {}, rpcs: [], users: {} };
const T = n => (DB.tables[n] ||= []);
let seq = 1;
const get = (row, col) => { const m = col.match(/^(\w+)->>(\w+)$/); return m ? row[m[1]]?.[m[2]] : row[col]; };

class Q {
  constructor(t) { this.t = t; this.f = []; this.op = 'select'; this.lim = null; this.one = false; this.ret = false; }
  select() { if (this.op !== 'select') this.ret = true; return this; }
  eq(c, v) { this.f.push(r => String(get(r, c)) === String(v)); return this; }
  lte(c, v) { this.f.push(r => Number(get(r, c)) <= Number(v)); return this; }
  in(c, vs) { this.f.push(r => vs.includes(get(r, c))); return this; }
  not(c, op, v) { if (op === 'is' && v === null) this.f.push(r => get(r, c) != null); else this.f.push(r => String(get(r, c)) !== String(v)); return this; }
  limit(n) { this.lim = n; return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; this.maybe = true; return this; }
  order() { return this; }
  insert(v) { this.op = 'insert'; this.val = v; return this; }
  update(v) { this.op = 'update'; this.val = v; return this; }
  upsert(v, o) { this.op = 'upsert'; this.val = v; this.opt = o; return this; }
  then(res, rej) { try { res(this.run()); } catch (e) { rej(e); } }
  run() {
    const rows = T(this.t), pick = () => rows.filter(r => this.f.every(f => f(r)));
    let data;
    if (this.op === 'insert') {
      const list = (Array.isArray(this.val) ? this.val : [this.val]).map(v => ({ id: v.id ?? `id${seq++}`, created_at: new Date().toISOString(), ...(this.t === 'tour_entries' ? { status: 'entered', group_no: null, points: null, place: null, payout: 0 } : {}), ...(this.t === 'versus_entries' ? { status: 'open' } : {}), ...v }));
      for (const r of list) if (this.t === 'tour_entries' && r.paid?.tx && rows.some(x => x.paid?.tx === r.paid.tx)) return { data: null, error: { message: 'duplicate key value violates unique constraint "tour_entries_paid_tx"' } };
      rows.push(...list); data = Array.isArray(this.val) ? list : list[0];
    } else if (this.op === 'update') { data = pick(); data.forEach(r => Object.assign(r, this.val)); }
    else if (this.op === 'upsert') { const v = this.val; if (!rows.some(r => r.id === v.id)) rows.push({ chain: {}, ...v }); data = [v]; }
    else { data = pick(); if (this.lim) data = data.slice(0, this.lim); }
    if (this.one) { data = Array.isArray(data) ? data[0] : data; if (!data) return this.maybe ? { data: null, error: null } : { data: null, error: { message: 'no rows' } }; }
    return { data, error: null };
  }
}
export function createClient() {
  return {
    from: t => new Q(t),
    rpc: async (name, args) => { DB.rpcs.push([name, args]); const o = DB.rpcOut || {}; return { data: name in o ? o[name] : name === 'bal_ensure' ? { pls: 0, brawl: 0 } : true, error: null }; },
    auth: { getUser: async tok => ({ data: { user: DB.users[tok] || null } }) }
  };
}
