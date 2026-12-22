-- AUDIOTEST pace: the draft protocol (not yet approved by the clinical team) moves to the new starting values for the
-- pauses between tones (1.0–2.4 s instead of 1.4–3.2 s) and the answer window (1.2 s instead of 1.5 s), which makes
-- the test about a quarter shorter. An approved protocol is never changed.
UPDATE "screening_protocols"
SET "config" = "config" || '{"gapMinMs":1000,"gapMaxMs":2400,"responseWindowMs":1200}'::jsonb
WHERE "approved_at" IS NULL
  AND COALESCE(("config"->>'gapMinMs')::int, 1400) = 1400
  AND COALESCE(("config"->>'gapMaxMs')::int, 3200) = 3200
  AND COALESCE(("config"->>'responseWindowMs')::int, 1500) = 1500;
