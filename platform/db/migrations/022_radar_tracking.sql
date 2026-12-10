-- وحدة الرصد والتتبع: نوع المادة (شهادة/خبر/دليل)، وحالة تتبع بميعاد فحص ومسؤول،
-- وتاريخ صوت المصدر وعلم إعادة استخدامه. الحاجات دي تظهر على الشاشة كحقول،
-- مش جوّه JSON التفريغ، عشان اللي بيقرأ المادة يشوفها من غير ما يفتح حاجة.

ALTER TABLE manual_intake ADD COLUMN material_kind TEXT;
ALTER TABLE manual_intake ADD COLUMN track_state TEXT;
ALTER TABLE manual_intake ADD COLUMN track_due_at TEXT;
ALTER TABLE manual_intake ADD COLUMN track_owner TEXT;
ALTER TABLE manual_intake ADD COLUMN source_audio_at TEXT;
ALTER TABLE manual_intake ADD COLUMN audio_reused INTEGER NOT NULL DEFAULT 0;
