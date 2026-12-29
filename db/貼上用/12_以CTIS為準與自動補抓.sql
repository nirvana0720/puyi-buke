-- ============================================================
-- 更新 2026-12-29（民國115年12月29日）：「以 CTIS 為準」開關＋自動補抓漏掉的日子
--
-- 用途：
--   1. settings 加 ctis_mirror（預設關閉）。關閉時，出缺勤的寫入規則和原本完全一樣。
--   2. get_sync_plan()：告訴同步程式要補抓哪些日子（關閉＝最近 14 天漏掉的；開啟＝最近 60 天全部重抓）。
--   3. 開啟時：CTIS 寫什麼就存什麼，並且不接受新的禪修班補課／調班登記。
-- ⚠️ 普宜、普印、普因執行這份修正是安全的，但「不要」到後台打開開關。
-- ⚠️ 執行前請確認第 11 號已執行過。
-- 使用方式：整份貼到 Supabase 的 SQL Editor 按 Run，可重複執行。
-- （主檔：db/rpc_ctis_mode.sql、db/rpc_ingest.sql；db/full_setup_all_in_one.sql 已包含，新安裝不用另外跑）
-- ============================================================

ALTER TABLE settings ADD COLUMN IF NOT EXISTS ctis_mirror BOOLEAN NOT NULL DEFAULT false;

-- 內部用：開關是否打開
CREATE OR REPLACE FUNCTION _ctis_mirror_on()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT COALESCE((SELECT ctis_mirror FROM settings WHERE class_ref IS NULL LIMIT 1), false);
$$;
REVOKE EXECUTE ON FUNCTION _ctis_mirror_on() FROM PUBLIC, anon, authenticated;

-- 各頁讀開關，決定要不要隱藏登記按鈕（ui/ctis_mode.js）
CREATE OR REPLACE FUNCTION get_ctis_mode()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT jsonb_build_object('mirror', _ctis_mirror_on());
$$;
REVOKE EXECUTE ON FUNCTION get_ctis_mode() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION get_ctis_mode() TO anon, authenticated;

-- 要重抓哪些日期（不含今天，今天由原本的同步負責）：
--   開啟：最近 60 天每一堂都重抓（CTIS 事後補登補課、調班，改的是原本那一堂）。
--   關閉：最近 14 天裡「漏掉的日子」＝還沒有資料，或只有同步寫的 O（例如同步到一半電腦就關了）；
--         只要那堂已有任何出席、補課或人工標記，就不列入、不去動它。
-- 沒有堂次、但星期符合的日子也列入（電腦整天沒開、堂次還沒建）；官方若沒有任何標記，抓的那一端會略過。
CREATE OR REPLACE FUNCTION get_sync_plan()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  WITH cfg AS (
    SELECT _ctis_mirror_on() AS mirror,
           CASE WHEN _ctis_mirror_on() THEN 60 ELSE 14 END AS days,
           (now() AT TIME ZONE 'Asia/Taipei')::date AS today
  ),
  cls AS (
    SELECT c.*, (SELECT min(s.date) FROM sessions s WHERE s.class_ref = c.id) AS first_date
      FROM classes c
     WHERE c.status = '進行中' AND c.class_id NOT LIKE 'MANUAL-%'
  ),
  cand AS (
    SELECT s.class_ref, s.date, s.id AS session_ref
      FROM sessions s JOIN cls ON cls.id = s.class_ref CROSS JOIN cfg
     WHERE s.date BETWEEN cfg.today - cfg.days AND cfg.today - 1
    UNION ALL
    SELECT cls.id, d::date, NULL
      FROM cls CROSS JOIN cfg
     CROSS JOIN LATERAL generate_series(greatest(cfg.today - cfg.days, cls.first_date), cfg.today - 1, interval '1 day') d
     WHERE cls.first_date IS NOT NULL
       AND cls.day_of_week = (ARRAY['日','一','二','三','四','五','六'])[extract(dow FROM d)::int + 1]
       AND NOT EXISTS (SELECT 1 FROM sessions s2 WHERE s2.class_ref = cls.id AND s2.date = d::date)
  ),
  picked AS (
    SELECT cand.class_ref, jsonb_agg(to_char(cand.date, 'YYYY-MM-DD') ORDER BY cand.date) AS dates
      FROM cand CROSS JOIN cfg
     WHERE cfg.mirror
        OR NOT EXISTS (SELECT 1 FROM attendance a
                        WHERE a.session_ref = cand.session_ref
                          AND (a.mark IS DISTINCT FROM 'O' OR a.source = 'manual'))
     GROUP BY cand.class_ref
  )
  SELECT jsonb_build_object(
    'mirror', cfg.mirror,
    'days',   cfg.days,
    'items',  COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'class_ref', cls.id, 'class_name', cls.class_name, 'class_id', cls.class_id,
               'level', cls.level, 'day_night', cls.day_night, 'day_of_week', cls.day_of_week,
               'start_time', cls.start_time, 'end_time', cls.end_time, 'dates', picked.dates
             ) ORDER BY cls.class_name)
        FROM picked JOIN cls ON cls.id = picked.class_ref), '[]'::jsonb)
  ) FROM cfg;
$$;
REVOKE EXECUTE ON FUNCTION get_sync_plan() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION get_sync_plan() TO anon, authenticated;

-- 開啟時不接受新的禪修班補課／調班登記（學員、學長、櫃台、後台都經過這兩張表）。
-- 精舍培訓課程補課存在 training_makeups，CTIS 沒有這些資料，不受影響。
CREATE OR REPLACE FUNCTION _block_when_ctis_mirror()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _ctis_mirror_on() THEN
    RAISE EXCEPTION '本精舍以 CTIS 為準，補課與調班請直接登記在 CTIS，隔天會顯示在這裡';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION _block_when_ctis_mirror() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_makeups_ctis_mirror ON makeups;
CREATE TRIGGER trg_makeups_ctis_mirror BEFORE INSERT ON makeups
  FOR EACH ROW EXECUTE FUNCTION _block_when_ctis_mirror();
DROP TRIGGER IF EXISTS trg_transfers_ctis_mirror ON transfers;
CREATE TRIGGER trg_transfers_ctis_mirror BEFORE INSERT ON transfers
  FOR EACH ROW EXECUTE FUNCTION _block_when_ctis_mirror();

-- ── 寫入出缺勤（加入開關判斷，其餘不變）──
CREATE OR REPLACE FUNCTION ingest_kiosk_attendance(
  p_unit_id  text,
  p_date     date,
  p_class    jsonb,   -- { class_id, class_name, level, day_night, day_of_week, start_time, end_time, period_num, week_num, is_cancelled }
  p_records  jsonb    -- [ { member_id, name, dharma_name, group_id, group_num, mark, checkin_time, is_dropped } ]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class_ref   bigint;
  v_session_ref bigint;
  v_member_ref  bigint;
  v_cur_mark    text;
  v_cur_source  text;
  v_final_mark  text;
  v_synced      int := 0;
  v_inserted    boolean := false;  -- 這位學員是不是這次才新增（中途加入）
  r             jsonb;
  PROTECTED     text[] := ARRAY['V','L','ML','M','D','N'];
  v_mirror      boolean := _ctis_mirror_on();  -- 2026-12-29「以 CTIS 為準」：開啟時不套用保護規則
BEGIN
  -- 1. upsert classes（不覆蓋 total_sessions）
  INSERT INTO classes (unit_id, class_id, class_name, level, day_night,
                       day_of_week, start_time, end_time, period_num)
  VALUES (
    p_unit_id,
    p_class->>'class_id',
    p_class->>'class_name',
    p_class->>'level',
    p_class->>'day_night',
    p_class->>'day_of_week',
    NULLIF(p_class->>'start_time', '')::time,
    NULLIF(p_class->>'end_time', '')::time,
    (p_class->>'period_num')::int
  )
  ON CONFLICT (unit_id, class_id) DO UPDATE SET
    class_name  = EXCLUDED.class_name,
    level       = EXCLUDED.level,
    day_night   = EXCLUDED.day_night,
    day_of_week = EXCLUDED.day_of_week,
    start_time  = EXCLUDED.start_time,
    end_time    = EXCLUDED.end_time,
    period_num  = EXCLUDED.period_num
    -- total_sessions 刻意不更新
  RETURNING id INTO v_class_ref;

  -- 2. upsert sessions
  -- 防呆（2026-09-04）：zenclass 這次完全沒回傳任何學員資料、也沒有明確標記取消，
  -- 且這天本來就沒有堂次記錄時，不要無中生有新增一筆——避免颱風假／精舍臨時決定
  -- 不上課但 zenclass 沒被同步更新時，自動同步誤建出空堂、且抓不到 week_num
  -- 變成「第 null 堂」。已存在的堂次（例如良師父手動加的）不受影響，一樣正常更新。
  SELECT id INTO v_session_ref FROM sessions WHERE class_ref = v_class_ref AND date = p_date;

  IF v_session_ref IS NULL
     AND jsonb_array_length(COALESCE(p_records, '[]'::jsonb)) = 0
     AND NOT COALESCE((p_class->>'is_cancelled')::bool, false) THEN
    RETURN jsonb_build_object(
      'ok', true, 'class_ref', v_class_ref, 'session_ref', null,
      'synced', 0, 'skipped', true,
      'reason', '這天沒有任何學員資料、也沒有明確取消標記，且原本沒有堂次記錄，跳過新增，避免誤建空堂'
    );
  END IF;

  -- 安全閥（以 CTIS 為準時）：官方整班都沒有任何標記，而這是過去的日子、或我方這堂已有非缺席資料，
  -- 多半是官方暫時異常，整堂跳過不寫，避免把整班洗成缺課。
  IF v_mirror
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(p_records, '[]'::jsonb)) x
                      WHERE NULLIF(x->>'mark', '') IS NOT NULL)
     AND (p_date < (now() AT TIME ZONE 'Asia/Taipei')::date
          OR EXISTS (SELECT 1 FROM attendance a WHERE a.session_ref = v_session_ref AND a.mark IS DISTINCT FROM 'O')) THEN
    RETURN jsonb_build_object('ok', true, 'class_ref', v_class_ref, 'session_ref', v_session_ref,
      'synced', 0, 'skipped', true, 'reason', '官方整班都沒有標記，跳過不寫');
  END IF;

  INSERT INTO sessions (class_ref, date, is_held, week_num)
  VALUES (
    v_class_ref,
    p_date,
    NOT COALESCE((p_class->>'is_cancelled')::bool, false),
    (p_class->>'week_num')::int
  )
  ON CONFLICT (class_ref, date) DO UPDATE SET
    is_held  = NOT COALESCE((p_class->>'is_cancelled')::bool, false),
    week_num = COALESCE((p_class->>'week_num')::int, sessions.week_num)
  RETURNING id INTO v_session_ref;

  -- 3. 逐筆 upsert members + attendance
  FOR r IN SELECT * FROM jsonb_array_elements(p_records) LOOP

    -- 3-0. 防呆：已退班的人不寫入/不更新（前端書籤已過濾大部分，這裡是第二層防線）
    IF COALESCE((r->>'is_dropped')::bool, false) THEN
      CONTINUE;
    END IF;

    -- 3a. upsert member
    -- ⚠️ group_id 只在「全新學員第一次出現」才用刷卡給的值當初始值；已存在的學員
    --    ON CONFLICT 不再覆蓋 group_id（避免蓋掉「匯入資料」寫入的「男1組」格式）。
    INSERT INTO members (class_ref, member_id, name, alias_name, dharma_name, group_id, group_num)
    VALUES (
      v_class_ref,
      r->>'member_id',
      COALESCE(r->>'name', ''),
      COALESCE(r->>'name', ''),
      COALESCE(r->>'dharma_name', ''),
      COALESCE(r->>'group_id', ''),
      COALESCE(r->>'group_num', '')
    )
    ON CONFLICT (class_ref, member_id) DO UPDATE SET
      name        = EXCLUDED.name,
      alias_name  = EXCLUDED.alias_name,
      dharma_name = EXCLUDED.dharma_name,
      group_num   = EXCLUDED.group_num
      -- group_id 刻意不更新（刷卡系統沒有性別資訊，不能蓋掉已經組合好的「男1組」格式）
    RETURNING id, (xmax = 0) INTO v_member_ref, v_inserted;

    -- 3a-2. 中途加入：這位學員是這次同步才新增的，把這個班「已經上過、而且已有人出缺勤資料」
    --       的堂次補一筆缺席（O），跟 zenclass 的算法一致（zenclass 對加入前的日期也是空白＝缺席）。
    --       放香（全班都是 F）、沒上課（is_held=false）、還沒人有資料的堂次不補；目前這一堂由下面
    --       3d 處理，這裡排除；已有紀錄的不動（DO NOTHING）。
    IF v_inserted THEN
      INSERT INTO attendance (member_ref, session_ref, mark, source)
      SELECT v_member_ref, s.id, 'O', 'api'
        FROM sessions s
       WHERE s.class_ref = v_class_ref
         AND s.is_held = true
         AND s.date <= (now() AT TIME ZONE 'Asia/Taipei')::date
         AND s.id <> v_session_ref
         AND EXISTS (SELECT 1 FROM attendance a2
                      WHERE a2.session_ref = s.id AND a2.mark IS DISTINCT FROM 'F')
      ON CONFLICT (member_ref, session_ref) DO NOTHING;
    END IF;

    -- 3b. 讀現有 attendance
    SELECT mark, source
    INTO v_cur_mark, v_cur_source
    FROM attendance
    WHERE member_ref = v_member_ref AND session_ref = v_session_ref;

    -- 3c. 保護規則
    IF NOT v_mirror AND v_cur_source = 'manual' AND v_cur_mark = ANY(PROTECTED) THEN
      CONTINUE;  -- manual 補課確認過的，跳過
    END IF;
    IF NOT v_mirror AND v_cur_mark = ANY(PROTECTED) AND (r->>'mark') IS NULL THEN
      CONTINUE;  -- 已有保護標記，API 回傳 null 不蓋
    END IF;

    v_final_mark := COALESCE(NULLIF(r->>'mark', ''), 'O');

    -- 3d. upsert attendance
    INSERT INTO attendance (member_ref, session_ref, mark, source, checkin_time)
    VALUES (
      v_member_ref,
      v_session_ref,
      v_final_mark,
      'api',
      (r->>'checkin_time')::timestamptz
    )
    ON CONFLICT (member_ref, session_ref) DO UPDATE SET
      mark         = EXCLUDED.mark,
      source       = EXCLUDED.source,
      checkin_time = EXCLUDED.checkin_time;

    v_synced := v_synced + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'ok',          true,
    'class_ref',   v_class_ref,
    'session_ref', v_session_ref,
    'synced',      v_synced
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION ingest_kiosk_attendance(text, date, jsonb, jsonb) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION ingest_kiosk_attendance(text, date, jsonb, jsonb) TO anon, authenticated;

SELECT set_db_version(12) AS 目前資料庫版本號;
