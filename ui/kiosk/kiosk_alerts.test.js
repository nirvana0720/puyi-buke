// 職責：未到場提醒「連補兩堂」規則的測試。執行：node ui/kiosk/kiosk_alerts.test.js
'use strict';
const assert = require('assert');
const { withoutCameToday } = require('./kiosk_alerts.js');
const T = '2026-12-29', r = (n, d, c = '測試班') => ({ member_name: n, class_name: c, planned_date: d });
const log = [{ ...r('甲'), makeup_id: 1 }, { ...r('丁') }];   // 丁是培訓補課，沒有 makeup_id
const out = withoutCameToday([r('甲', T), r('甲', '2026-12-28'), r('乙', T), r('甲', T, '別班'), r('丁', T)], log, T);
assert.deepStrictEqual(out.map(x => x.member_name + x.planned_date + x.class_name),
  ['甲2026-12-28測試班', '乙2026-12-29測試班', '甲2026-12-29別班', '丁2026-12-29測試班']);
assert.deepStrictEqual(withoutCameToday(undefined, undefined, T), []);
console.log('✅ kiosk_alerts.test.js 全部通過');
