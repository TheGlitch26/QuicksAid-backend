-- Phase 5: timeline events of the old type "priority" become "level" (the contract has no "priority" event any more).
-- A confirmation gets the new text with the call's level. A manual 1–5 change keeps its old text and numbers:
-- it cannot be turned into a Qırmızı / Sadə change honestly.
UPDATE "Call" AS c
SET "events" = (
  SELECT jsonb_agg(
    CASE
      WHEN e->>'type' <> 'priority' THEN e
      WHEN e->>'text' LIKE 'Prioritet təsdiqləndi%' THEN e || jsonb_build_object(
        'type', 'level',
        'text', 'Dərəcə təsdiqləndi: {level}',
        'params', jsonb_build_object('level', CASE WHEN c."redFlag" THEN 'Qırmızı' ELSE 'Sadə' END)
      )
      ELSE e || jsonb_build_object('type', 'level')
    END
    ORDER BY t.ord
  )
  FROM jsonb_array_elements(c."events") WITH ORDINALITY AS t(e, ord)
)
WHERE c."events" @> '[{"type": "priority"}]';
