// 職責：讀「以 CTIS 為準」開關；打開的精舍，隱藏禪修班補課／調班的登記按鈕，並顯示說明文字。
// 不負責：開關的設定（ui/admin/panel_ctis_mode.js）；真正擋下登記（資料庫 _block_when_ctis_mirror，按鈕沒藏到也送不出去）。
// 做法：開啟時在 <html> 加 class「ctis-mirror」，要藏哪些東西寫在 ui/theme.css 的「以 CTIS 為準」那一段。
// 讀不到（資料庫還沒執行第 12 號、斷線）＝當作沒開，畫面和原本一樣。
// 2026-12-29 新增。
'use strict';
(async function () {
  if (typeof CONFIG === 'undefined' || !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY) return;
  try {
    const res = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/rpc/get_ctis_mode`, {
      method: 'POST',
      headers: { apikey: CONFIG.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!res.ok) return;
    const data = await res.json();
    document.documentElement.classList.toggle('ctis-mirror', !!(data && data.mirror));
  } catch (e) { /* 連不上就維持原本畫面 */ }
})();
