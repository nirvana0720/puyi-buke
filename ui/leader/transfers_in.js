// 職責：「今天調來的學員」（日夜補）這一區的畫面——點名頁（rollcall.js）與班長看板（render.js）共用
// 資料來源：get_today_rollcall / get_class_view 回傳的 transfers_in（兩支 RPC 的子查詢相同）
// 2026-12-02 從 rollcall.js 搬出來；包在 IIFE 內，避免全域 const 名稱跟其他 script 衝突

(function () {
  'use strict';

  // 遲到類徽章（樣式與 rollcall.js 的 _markBadge 相同；這區只會用到 L/LL/A）
  const TRANSFER_LATE_BADGE = {
    L:  { label: '遲到',        cls: 'warn'   },
    LL: { label: '靜坐遲到',    cls: 'warn'   },
    A:  { label: '晚到(≥60分)', cls: 'danger' },
  };

  const TRANSFER_STATUS_MAP = {
    '已登記': { label: '還沒到', cls: 'warn'   },
    '已出席': { label: '已到',   cls: 'pass'   },
    '未到':   { label: '未到',   cls: 'danger' },
  };

  function _lateBadge(mark) {
    const info = TRANSFER_LATE_BADGE[mark];
    return info ? `<span class="buke-badge ${info.cls}">${info.label}</span>` : '';
  }

  // 「已到」的到場時間（固定用台北時間顯示，例：19:05）
  function _formatArrivalTime(attendedAt) {
    if (!attendedAt) return '';
    return new Date(attendedAt).toLocaleTimeString('zh-TW', {
      timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
  }

  // 今天從別班調來本班的學員；後端已排序（還沒到的在前），沒有資料就回空字串（整區不顯示）
  function renderTransfersIn(records) {
    if (!Array.isArray(records) || !records.length) return '';
    const rows = records.map(r => {
      const info = TRANSFER_STATUS_MAP[r.status] || { label: r.status || '—', cls: '' };
      const time = r.status === '已出席' ? _formatArrivalTime(r.attended_at) : '';
      const late = _lateBadge(r.late_mark);
      return `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;
                  padding:10px 12px;border-top:1px solid var(--warn-line);font-size:18px">
        <div>
          <span style="font-weight:500">${r.member_name}${r.dharma_name ? `（${r.dharma_name}）` : ''}</span>
          <span style="color:var(--warn-tx);margin-left:6px">${r.from_class_name || ''}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;background:var(--surface);
                    padding:4px;border-radius:var(--r-pill)">
          <span class="buke-badge ${info.cls}" style="font-size:16px">${info.label}${time ? ` ${time}` : ''}</span>
          ${late}
        </div>
      </div>`;
    }).join('');
    return `
    <div style="background:var(--warn-bg);border:2px solid var(--warn-bar);border-radius:var(--r-md);
                overflow:hidden;margin-bottom:16px">
      <div style="padding:10px 12px;font-size:20px;font-weight:500;color:var(--warn-tx)">
        今天調來的學員（${records.length} 位）
      </div>
      ${rows}
    </div>`;
  }

  if (typeof window !== 'undefined') window.TransfersIn = { renderTransfersIn };
  if (typeof module !== 'undefined') module.exports = { renderTransfersIn };
})();
