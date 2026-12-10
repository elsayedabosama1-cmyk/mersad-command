-- ترخيص المحتوى للخارج: من يطلب، وماذا يُسمح له، وإلى أين، وحتى متى، وبأي سعر.
-- القاعدة الحاكمة: لا نفترض أن «مرصد» تملك الأصل. الأساس والمستند مطلوبان قبل أي ترخيص.

CREATE TABLE IF NOT EXISTS content_licenses (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  code                TEXT NOT NULL UNIQUE,
  client_name         TEXT NOT NULL,
  client_contact      TEXT,
  package_name        TEXT,
  item_id             INTEGER REFERENCES content_items(id) ON DELETE SET NULL,
  ownership_basis     TEXT NOT NULL CHECK (ownership_basis IN ('owned','authorized','agency')),
  ownership_evidence  TEXT,
  permitted_usage     TEXT NOT NULL,               -- JSON array: publish/broadcast/archive/translate/redistribute
  permitted_destinations TEXT NOT NULL,            -- JSON array of destination names or ids
  territory           TEXT NOT NULL DEFAULT 'EG',
  exclusivity         TEXT NOT NULL DEFAULT 'non_exclusive' CHECK (exclusivity IN ('exclusive','non_exclusive')),
  attribution_required TEXT,
  restrictions        TEXT,
  starts_on           TEXT,
  expires_on          TEXT,
  fee_amount          REAL,
  currency            TEXT NOT NULL DEFAULT 'EGP',
  approval_state      TEXT NOT NULL DEFAULT 'requested' CHECK (approval_state IN ('requested','approved','rejected','revoked')),
  decision_note       TEXT,
  decided_by          TEXT,
  decided_at          TEXT,
  created_by          TEXT,
  created_at          TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS content_licenses_state ON content_licenses(approval_state);
CREATE INDEX IF NOT EXISTS content_licenses_expiry ON content_licenses(expires_on);
CREATE INDEX IF NOT EXISTS content_licenses_client ON content_licenses(client_name);

-- كل استخدام فعلي يُسجَّل، مسموحاً كان أو مرفوضاً، مع سبب الرفض وقتها.
CREATE TABLE IF NOT EXISTS license_usage_records (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  license_id  INTEGER NOT NULL REFERENCES content_licenses(id) ON DELETE CASCADE,
  used_at     TEXT NOT NULL DEFAULT (datetime('now')),
  destination TEXT NOT NULL,
  usage_type  TEXT NOT NULL,
  allowed     INTEGER NOT NULL CHECK (allowed IN (0,1)),
  block_reason TEXT,
  note        TEXT,
  recorded_by TEXT
);

CREATE INDEX IF NOT EXISTS license_usage_license ON license_usage_records(license_id);
