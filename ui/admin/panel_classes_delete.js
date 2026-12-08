// 職責：班別設定面板的「刪除班別」功能＋「已結業班別」收合清單
// 依賴：window.AdminData（admin.js）的 compareClassSchedule
// 規則（星星 2026-12-08 決定）：
//   ‧ 只有「準備中」「已結業」的班可刪；進行中的班要先「結業封存」才會出現刪除鈕（多一道關卡）。
//   ‧ 刪除前先列出這班底下有多少資料，並要求輸入完整班名才能按刪除。
//   ‧ 起因：有精舍綁定 zenclass 真代碼時誤按合併，兩班混在一起，後台卻沒有刪除功能，只能貼 SQL。

'use strict';

(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** 查某班底下各種資料的筆數（只讀） */
  async function countClassData(sb, classRef) {
    const head = { count: 'exact', head: true };
    const q = [
      sb.from('members').select('id', head).eq('class_ref', classRef),
      sb.from('sessions').select('id', head).eq('class_ref', classRef),
      sb.from('makeups').select('id,members!member_ref!inner(class_ref)', head)
        .eq('members.class_ref', classRef),
      sb.from('makeups').select('id,members!member_ref!inner(class_ref)', head)
        .eq('members.class_ref', classRef).eq('status', '已完成'),
      sb.from('transfers').select('id,members!member_ref!inner(class_ref)', head)
        .eq('members.class_ref', classRef),
      sb.from('assignments').select('id', head).eq('class_ref', classRef).neq('role', '學員'),
    ];
    const r = await Promise.all(q);
    const bad = r.find(x => x.error);
    if (bad) throw new Error(`查詢資料筆數失敗：${bad.error.message}`);
    const [members, sessions, makeups, makeupsDone, transfers, roles] = r.map(x => x.count || 0);
    return { members, sessions, makeups, makeupsDone, transfers, roles };
  }

  /** 真正刪除：先清「出缺勤手動編輯紀錄」（它對學員／堂次沒有設定連帶刪除，會擋住），再刪班別。
   *  學員、堂次、出缺勤、補課登記、日夜補、角色指派、補課設定由資料庫連帶刪除。 */
  async function deleteClass(sb, classRef) {
    const [{ data: mem, error: e1 }, { data: ses, error: e2 }] = await Promise.all([
      sb.from('members').select('id').eq('class_ref', classRef),
      sb.from('sessions').select('id').eq('class_ref', classRef),
    ]);
    if (e1 || e2) throw new Error(`讀取學員／堂次失敗：${(e1 || e2).message}`);
    const memIds = (mem || []).map(r => r.id);
    const sesIds = (ses || []).map(r => r.id);

    // 分批刪，避免網址過長
    const CHUNK = 200;
    for (const [col, ids] of [['member_ref', memIds], ['session_ref', sesIds]]) {
      for (let i = 0; i < ids.length; i += CHUNK) {
        const { error } = await sb.from('attendance_edit_log').delete().in(col, ids.slice(i, i + CHUNK));
        if (error) throw new Error(`清除出缺勤編輯紀錄失敗：${error.message}`);
      }
    }

    const { error } = await sb.from('classes').delete().eq('id', classRef);
    if (error) throw new Error(`刪除班別失敗：${error.message}`);
  }

  /** 在 area 內渲染刪除確認表單 */
  async function renderDeleteForm(sb, area, cls, onRefresh) {
    if (area.innerHTML) { area.innerHTML = ''; return; }
    area.innerHTML = '<p class="buke-empty" style="font-size:13px">查詢這班的資料中…</p>';
    let c;
    try {
      c = await countClassData(sb, cls.id);
    } catch (e) {
      area.innerHTML = `<div class="buke-msg err">❌ ${esc(e.message)}</div>`;
      return;
    }

    const lost = c.makeupsDone + c.transfers + c.roles > 0;
    area.innerHTML = `
      <div style="padding:12px;border-radius:var(--r-md);border:1px solid var(--danger-tx);background:var(--danger-bg)">
        <p style="font-size:15px;font-weight:bold;color:var(--danger-tx);margin-bottom:6px">
          ⚠ 刪除「${esc(cls.class_name)}」（${esc(cls.status)}），刪除後無法復原</p>
        <p style="font-size:14px;margin-bottom:6px">以下資料會一起刪除：</p>
        <ul style="font-size:14px;margin:0 0 8px 20px;line-height:1.7">
          <li>學員 ${c.members} 位、堂次 ${c.sessions} 堂，以及這些學員的每堂出缺勤</li>
          <li>補課登記 ${c.makeups} 筆（其中已完成 ${c.makeupsDone} 筆）</li>
          <li>日夜補登記 ${c.transfers} 筆</li>
          <li>學長／班長／點名指派 ${c.roles} 筆，以及這班的補課規定設定</li>
        </ul>
        ${lost ? `<p style="font-size:14px;color:var(--danger-tx);margin-bottom:8px">
          這班有在本系統完成的補課、日夜補或角色指派。這些重新匯入官方 Excel 也拿不回來，請確定真的不需要了。</p>` : ''}
        <label style="font-size:14px">請輸入完整班名「${esc(cls.class_name)}」確認：
          <input class="buke-input del-name" style="margin-top:4px;width:100%" autocomplete="off">
        </label>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="buke-btn btn-del-yes" style="font-size:14px;background:var(--danger-tx)" disabled>永久刪除</button>
          <button class="buke-btn buke-btn-ghost btn-del-no" style="font-size:14px">取消</button>
        </div>
        <div class="del-msg" style="font-size:14px;margin-top:8px"></div>
      </div>`;

    const input = area.querySelector('.del-name');
    const yes   = area.querySelector('.btn-del-yes');
    const msg   = area.querySelector('.del-msg');
    input.addEventListener('input', () => { yes.disabled = input.value.trim() !== cls.class_name.trim(); });
    area.querySelector('.btn-del-no').addEventListener('click', () => { area.innerHTML = ''; });
    yes.addEventListener('click', async () => {
      if (input.value.trim() !== cls.class_name.trim()) return;
      yes.disabled = true;
      msg.textContent = '刪除中…';
      try {
        await deleteClass(sb, cls.id);
        msg.textContent = '✅ 已刪除。';
        onRefresh();
      } catch (e) {
        msg.textContent = `❌ ${e.message}`;
        yes.disabled = false;
      }
    });
  }

  /** 已結業班別的精簡卡片（只有刪除功能） */
  function buildClosedCard(sb, cls, onRefresh) {
    const card = document.createElement('div');
    card.className = 'buke-card';
    card.style.marginBottom = '8px';
    const isManual = (cls.class_id || '').startsWith('MANUAL-');
    card.innerHTML = `
      <div class="row">
        <div>
          <span class="name">${esc(cls.class_name)}</span>
          <span class="meta">${esc(cls.day_of_week || '')}　${esc(cls.day_night || '')}　共 ${cls.total_sessions} 堂
            ${isManual ? '　（未綁定 zenclass）' : ''}</span>
        </div>
        <span class="buke-badge">${esc(cls.status)}</span>
      </div>
      <div style="margin-top:8px">
        <button class="buke-btn buke-btn-ghost btn-delete-class" style="font-size:14px;color:var(--danger-tx)">🗑 刪除班別</button>
      </div>
      <div class="delete-area" style="margin-top:10px"></div>`;
    const area = card.querySelector('.delete-area');
    card.querySelector('.btn-delete-class').addEventListener('click', () => renderDeleteForm(sb, area, cls, onRefresh));
    return card;
  }

  /** 已結業班別收合區塊（預設收起） */
  function buildClosedSection(sb, classes, onRefresh) {
    const closed = classes.filter(c => c.status === '已結業')
      .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
    const wrap = document.createElement('div');
    if (!closed.length) return wrap;
    wrap.style.marginTop = '20px';
    wrap.innerHTML = `
      <details>
        <summary style="cursor:pointer;font-size:15px;color:var(--muted)">已結業班別（共 ${closed.length} 班，點開可查看或刪除）</summary>
        <div class="closed-list" style="margin-top:10px"></div>
      </details>`;
    const list = wrap.querySelector('.closed-list');
    for (const cls of closed) list.appendChild(buildClosedCard(sb, cls, onRefresh));
    return wrap;
  }

  window.ClassDelete = { renderDeleteForm, buildClosedSection };
})();
