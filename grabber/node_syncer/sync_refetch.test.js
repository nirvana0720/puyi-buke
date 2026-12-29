'use strict';
// 職責：sync.js「補抓過去的日子」的測試（node grabber/node_syncer/sync_refetch.test.js）。不連網。
const assert = require('assert');
const { refetchPast } = require('./sync.js');
(async () => {
  const cls = { class_name: '測試班', class_id: 'C1' };
  const rec = m => ({ errCode: 200, items: [{ memberId: 'A', attendMark: m }] });
  function env(plan, get, st) {
    const e = { st: st || {}, ing: [], logs: [], gets: 0 };
    e.opts = { today: '2026-12-29', pauseMs: 0, log: m => e.logs.push(m),
      state: { read: () => e.st, write: s => { e.st = s; } },
      get: async u => { e.gets++; return get(new URL(u).searchParams.get('classDate')); },
      rpc: async (f, p) => { if (f === 'get_sync_plan') { if (plan instanceof Error) throw plan; return plan; } e.ing.push([p.p_date, p.p_records[0].mark]); return { synced: 1 }; } };
    return e;
  }
  const P = (mirror, dates) => ({ mirror, days: mirror ? 60 : 14, items: [{ ...cls, dates }] });
  let e = env(P(false, ['2026-12-15', '2026-12-22']), d => d === '2026-12-15' ? rec(null) : rec('V'));
  assert.strictEqual(await refetchPast(e.opts), 'ok');
  assert.deepStrictEqual(e.ing, [['2026-12-22', 'V']], '整班空白的日子不寫入');
  assert.strictEqual(e.st.done, true);
  assert.strictEqual(await refetchPast(e.opts), 'done', '同一天只跑一次');
  assert.strictEqual(e.gets, 2);
  e = env(new Error('Supabase HTTP 404：PGRST202'), () => rec('V'));
  assert.strictEqual(await refetchPast(e.opts), 'no-plan', '舊資料庫直接略過'); assert.strictEqual(e.logs.length, 0);
  e = env(P(true, ['1', '2', '3', '4', '5']), () => { throw new Error('斷線'); });
  assert.strictEqual(await refetchPast(e.opts), 'failed'); assert.strictEqual(e.gets, 3, '連續 3 次失敗就停');
  await refetchPast(e.opts); await refetchPast(e.opts);
  assert.strictEqual(await refetchPast(e.opts), 'done', '一天最多 3 輪'); assert.strictEqual(e.gets, 9);
  e.opts.today = '2026-12-30'; assert.strictEqual(await refetchPast(e.opts), 'failed', '隔天重新開始');
  e = env(P(false, []), () => rec('V')); assert.strictEqual(await refetchPast(e.opts), 'done'); assert.strictEqual(e.gets, 0);
  console.log('✅ sync_refetch.test.js 全部通過');
})().catch(e => { console.error('❌', e); process.exit(1); });
