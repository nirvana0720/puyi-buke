// 職責：點名視圖（角色＝點名）——只看整班「當天」出缺勤標記，唯讀，無補課/調課操作
// 資料取用：get_today_rollcall RPC；渲染獨立於 board.js/render.js（那兩支是學長/班長整期統計用）

'use strict';

const ROLLCALL_MARK_MAP = {
  V:  { label: '出席',           cls: 'pass'   },
  L:  { label: '遲到',           cls: 'warn'   },
  LL: { label: '靜坐遲到',       cls: 'warn'   },
  A:  { label: '晚到(≥60分)',    cls: 'danger' },
  O:  { label: '請假/缺席',      cls: 'danger' },
  M:  { label: '補課',           cls: 'makeup' },
  ML: { label: '靜坐補課',       cls: 'makeup' },
  D:  { label: '日補',           cls: 'makeup' },
  N:  { label: '夜補',           cls: 'makeup' },
  E:  { label: '早退',           cls: 'warn'   },
  W:  { label: '公假',           cls: 'danger' },
  X:  { label: '中輟',           cls: 'danger' },
  S1: { label: '特殊1',          cls: 'danger' },
  S2: { label: '特殊2',          cls: 'danger' },
  S3: { label: '特殊3',          cls: 'danger' },
};

async function fetchTodayRollcallViaRpc(sb, memberDbId) {
  const { data, error } = await sb.rpc('get_today_rollcall', { p_member_db_id: memberDbId });
  if (error) throw new Error(`get_today_rollcall 失敗：${error.message}`);
  return data;
}

function _markBadge(mark) {
  if (!mark) return `<span class="buke-badge" style="background:var(--line);color:var(--muted)">—</span>`;
  const info = ROLLCALL_MARK_MAP[mark] || { label: mark, cls: '' };
  return `<span class="buke-badge ${info.cls}">${info.label}</span>`;
}

// 全班補課完成清單（後端已依「補課完成日期最新在前」排序好，這裡照原順序列出全部，不截斷）
function _renderMakeupCompletions(records) {
  if (!records || !records.length) return '';
  const rows = records.map(r => {
    const label = ROLLCALL_MARK_MAP[r.mark]?.label || r.mark || '補課';
    const sd = (r.session_date || '').slice(5);
    const cd = (r.completed_date || '').slice(5) || '—';
    return `
      <div style="display:grid;grid-template-columns:1fr 1fr 80px 70px;gap:8px;padding:10px 12px;
                  border-top:1px solid var(--line);align-items:center;font-size:18px">
        <div style="font-weight:500">${r.member_name}</div>
        <div style="color:var(--muted)">${sd}</div>
        <div style="color:var(--header)">${cd}</div>
        <div><span class="buke-badge makeup" style="font-size:15px">${label}</span></div>
      </div>`;
  }).join('');
  return `
    <div class="buke-section" style="margin:0 0 4px">補課完成名單</div>
    <p style="font-size:15px;color:var(--muted);margin:0 0 8px">依最新完成日期排序，方便對照紙本紀錄補登。</p>
    <div style="border:1px solid var(--line);border-radius:var(--r-md);overflow:hidden;margin-bottom:20px">
      <div style="display:grid;grid-template-columns:1fr 1fr 80px 70px;gap:8px;padding:8px 12px;
                  background:var(--surface-alt);font-size:14px;color:var(--muted)">
        <div>學員</div><div>缺課日</div><div>完成日</div><div>標記</div>
      </div>
      ${rows}
    </div>`;
}

// 「已到」的到場時間（固定用台北時間顯示，例：19:05）
function _formatArrivalTime(attendedAt) {
  if (!attendedAt) return '';
  return new Date(attendedAt).toLocaleTimeString('zh-TW', {
    timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
}

const TRANSFER_STATUS_MAP = {
  '已登記': { label: '還沒到', cls: 'warn'   },
  '已出席': { label: '已到',   cls: 'pass'   },
  '未到':   { label: '未到',   cls: 'danger' },
};
const TRANSFER_LATE_MARKS = new Set(['L', 'LL', 'A']);

// 今天從別班調來本班的學員（日夜補）；後端已排序（還沒到的在前），沒有資料就整區不顯示
function _renderTransfersIn(records) {
  if (!records || !records.length) return '';
  const rows = records.map(r => {
    const info = TRANSFER_STATUS_MAP[r.status] || { label: r.status || '—', cls: '' };
    const time = r.status === '已出席' ? _formatArrivalTime(r.attended_at) : '';
    const late = TRANSFER_LATE_MARKS.has(r.late_mark) ? _markBadge(r.late_mark) : '';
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

const ATTENDED_MARKS = new Set(['V', 'L', 'LL', 'A', 'M', 'ML', 'D', 'N', 'E']);

function renderRollcall(container, data) {
  if (!container) return;

  const groups = new Map();
  for (const m of (data.members || [])) {
    const gid = m.group_id || '（未分組）';
    if (!groups.has(gid)) groups.set(gid, []);
    groups.get(gid).push(m);
  }

  const members = data.members || [];
  const attendedCount = members.filter(m => ATTENDED_MARKS.has(m.mark)).length;
  const absentCount = members.length - attendedCount;
  const summaryHtml = members.length
    ? `<div class="buke-msg" style="background:var(--surface-alt);color:var(--header);font-size:16px;margin-bottom:12px">
         目前報到 ${attendedCount} 人，未到 ${absentCount} 人
       </div>`
    : '';

  const noticeHtml = (!data.has_session || !data.is_held)
    ? `<div class="buke-msg" style="background:var(--warn-bg);color:var(--warn-tx)">
         ⚠️ 今天尚無課堂資料，以下仍列出全班名單。
       </div>`
    : '';

  // 同步時間提醒：只在「上課日」（今天有課堂且有實際上課）顯示
  // 若現場電腦排程時間有調整，這裡的時間要一併修改（見 grabber/node_syncer/README.txt）
  const syncNoteHtml = (data.has_session && data.is_held)
    ? `<div class="buke-msg" style="background:var(--surface-alt);color:var(--muted);font-size:15px;line-height:1.7;margin-bottom:12px">
         ⏱ 提醒：此頁的出席資料不是即時更新。<br>
         系統會在上課日的固定時間，自動從刷卡系統同步一次：<br>
         早班 9:20、9:25、9:30、10:00、10:10、11:00；<br>
         晚班 19:20、19:25、19:30、20:00、20:10、21:00。<br>
         剛刷卡的學員，須等下一次同步後才會顯示「出席」，請稍候再重新整理。
       </div>`
    : '';

  const groupsHtml = [...groups.entries()].map(([gid, members]) => `
    <div class="buke-section" style="margin-bottom:8px">${gid}</div>
    <div class="buke-grid" style="margin-bottom:16px">
      ${members.map(m => `
        <div class="buke-card">
          <div class="row">
            <div>
              <span class="name">${m.name}</span>
              <span class="meta">${m.dharma_name || ''}　${m.group_id || ''}${m.group_num ? '-' + m.group_num : ''}</span>
            </div>
            ${_markBadge(m.mark)}
          </div>
        </div>`).join('')}
    </div>`).join('');

  container.innerHTML = `
    <div class="buke-progress-note" style="margin-bottom:12px">
      <span class="lead">${data.class_name || ''}</span>
      <span class="sub">${data.session_date || ''} 點名表</span>
    </div>
    ${summaryHtml}
    ${syncNoteHtml}
    ${_renderTransfersIn(data.transfers_in)}
    ${noticeHtml}
    ${_renderMakeupCompletions(data.makeup_completions)}
    ${groupsHtml || '<p class="buke-empty">此班目前無在學學員。</p>'}
  `;
}

window.RollcallLogic  = { fetchTodayRollcallViaRpc };
window.RollcallRender = { renderRollcall };
