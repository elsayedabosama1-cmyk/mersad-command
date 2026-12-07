-- 008: سجل حقوق الوسائط. لكل أصل مالك ورخصة ونطاق جغرافي وتاريخ انتهاء ومتطلبات إسناد.
-- الحالة تُحسب ولا تُخزَّن، حتى لا تصبح قديمة بصمت بعد تغيّر التاريخ.
CREATE TABLE IF NOT EXISTS media_assets (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id        INTEGER REFERENCES content_items(id) ON DELETE SET NULL,
  label          TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('photo','video','graphic','audio','document')),
  owner_name     TEXT NOT NULL,
  license_type   TEXT NOT NULL CHECK (license_type IN ('owned','licensed','agency','creative_commons','unknown')),
  license_ref    TEXT,
  territory      TEXT NOT NULL DEFAULT 'EG',
  attribution    TEXT,
  restrictions   TEXT,
  starts_on      TEXT,
  expires_on     TEXT,
  created_by     INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS media_assets_item ON media_assets(item_id);
CREATE INDEX IF NOT EXISTS media_assets_expiry ON media_assets(expires_on);
