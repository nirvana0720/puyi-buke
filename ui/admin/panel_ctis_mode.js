// 職責：「以 CTIS 為準」開關卡片（後台「補課規定設定」頁最上面）
// 不負責：開啟後的效果——藏按鈕（ui/ctis_mode.js）、寫入規則與重抓清單（db/rpc_ctis_mode.sql、rpc_ingest.sql）。
// 資料：settings 全域列的 ctis_mirror（資料庫第 12 號）。2026-12-29 新增。
'use strict';
(function () {
  const HEAD = `<div style="font-size:18px;font-weight:500;margin-bottom:6px">以 CTIS 為準</div>
    <div style="font-size:15px;color:var(--muted);line-height:1.7;margin-bottom:12px">
      只給<strong>不用櫃台登記補課、調班</strong>的精舍使用。一般精舍請維持「關閉」。</div>`;
  const card = body => `<div class="buke-card" style="margin-bottom:16px">${HEAD}${body}</div>`;

  async function render(sb, el) {
    if (!el) return;
    el.innerHTML = '';
    const { data: row, error } = await sb.from('settings').select('id, ctis_mirror').is('class_ref', null).maybeSingle();
    if (error || !row) {
      el.innerHTML = card('<div style="font-size:15px;color:var(--warn-tx)">資料庫還沒執行第 12 號修正（<code>db/貼上用/12_以CTIS為準與自動補抓.sql</code>），執行後這裡才能設定。</div>');
      return;
    }
    const on = !!row.ctis_mirror;
    document.documentElement.classList.toggle('ctis-mirror', on);   // 左邊選單馬上跟著變，不用重新整理
    el.innerHTML = card(`
      <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap">
        <span style="font-size:17px">目前：<strong>${on ? '已打開' : '關閉'}</strong></span>
        <button type="button" class="buke-btn ${on ? '' : 'buke-btn-ghost'}" id="ctis-toggle">${on ? '關閉這個功能' : '打開這個功能'}</button>
        <span id="ctis-msg" style="font-size:15px"></span>
      </div>`);
    el.querySelector('#ctis-toggle').addEventListener('click', async () => {
      const ok = await window.EasyConfirm.ask(on ? {
        title: '要關閉「以 CTIS 為準」嗎？',
        html: '關閉後，學員和櫃台可以再登記補課、調班，培訓補課也會再出現。<br>已經從 CTIS 抓來的出缺勤會保留。',
        okText: '是，關閉', noText: '不要，維持打開',
      } : {
        title: '確定要打開「以 CTIS 為準」嗎？',
        html: '打開後：<br>・每天重抓最近 60 天，<strong>人工改過的標記會被 CTIS 蓋掉</strong><br>・日補（D）、夜補（N）會變成 CTIS 的標記<br>・學員、學長、櫃台不能再登記補課和調班<br>・精舍培訓課程補課也會隱藏（已有的資料會保留）<br><br>蓋掉的標記無法自動還原，建議先到「稽核比對」下載一份差異表留底。',
        okText: '是，我們不用櫃台登記，打開', noText: '不要，維持關閉',
      });
      if (!ok) return;
      const btn = el.querySelector('#ctis-toggle'), msg = el.querySelector('#ctis-msg');
      btn.disabled = true; msg.textContent = '儲存中…';
      const { error: e2 } = await sb.from('settings').update({ ctis_mirror: !on }).eq('id', row.id);
      if (e2) { btn.disabled = false; msg.style.color = 'var(--danger-tx)'; msg.textContent = `❌ ${e2.message}`; return; }
      render(sb, el);
    });
  }
  window.PanelCtisMode = { render };
})();
