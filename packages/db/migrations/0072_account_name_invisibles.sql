-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-313: the account-name class of 0063 gains the remaining characters that draw nothing: U+034F, U+115F, U+1160, U+17B4, U+17B5,
-- U+180B to U+180D and U+180F, U+2061 to U+2064, U+206A to U+206F, U+2800, U+3164, U+FE00 to U+FE0E, U+FFA0, U+FFF9 to U+FFFB,
-- U+1BCA0 to U+1BCA3, U+1D173 to U+1D17A, U+E0000 to U+E007F and U+E0100 to U+E01EF.
-- U+FE0F, the emoji presentation mark, is kept only where it changes what is drawn: straight after a symbol whose default drawing is the
-- plain one (Unicode 18: Emoji and not Emoji_Presentation, 207 code points, listed in the second pattern), and inside a keycap (a digit,
-- # or *, the mark, U+20E3). Anywhere else it is refused: at the start, after a letter, after an emoji that already draws as an emoji,
-- after another U+FE0F. So no name has a twin that differs by the mark alone.
-- name is NOT NULL, so no branch of the CHECK can be NULL. No row is written, so no deferred trigger event is queued. Ends on poly_owner.

ALTER TABLE public.ledger_account DROP CONSTRAINT ledger_account_name_text_check;--> statement-breakpoint
ALTER TABLE public.ledger_account ADD CONSTRAINT ledger_account_name_text_check
  CHECK (name !~ '[\x01-\x1f\x7f-\x9f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180d\u180e\u180f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff9-\ufffb\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E007F\U000E0100-\U000E01EF]'
     AND name !~ '(^|[^0-9#*\u00a9\u00ae\u203c\u2049\u2122\u2139\u2194-\u2199\u21a9-\u21aa\u2328\u23cf\u23ed-\u23ef\u23f1-\u23f2\u23f8-\u23fa\u24c2\u25aa-\u25ab\u25b6\u25c0\u25fb-\u25fc\u2600-\u2604\u260e\u2611\u2618\u261d\u2620\u2622-\u2623\u2626\u262a\u262e-\u262f\u2638-\u263a\u2640\u2642\u265f-\u2660\u2663\u2665-\u2666\u2668\u267b\u267e\u2692\u2694-\u2697\u2699\u269b-\u269c\u26a0\u26a7\u26b0-\u26b1\u26c8\u26cf\u26d1\u26d3\u26e9\u26f0-\u26f1\u26f4\u26f7-\u26f9\u2702\u2708-\u2709\u270c-\u270d\u270f\u2712\u2714\u2716\u271d\u2721\u2733-\u2734\u2744\u2747\u2763-\u2764\u27a1\u2934-\u2935\u2b05-\u2b07\u3030\u303d\u3297\u3299\U0001F170-\U0001F171\U0001F17E-\U0001F17F\U0001F202\U0001F237\U0001F321\U0001F324-\U0001F32C\U0001F336\U0001F37D\U0001F396-\U0001F397\U0001F399-\U0001F39B\U0001F39E-\U0001F39F\U0001F3CB-\U0001F3CE\U0001F3D4-\U0001F3DF\U0001F3F3\U0001F3F5\U0001F3F7\U0001F43F\U0001F441\U0001F4FD\U0001F549-\U0001F54A\U0001F56F-\U0001F570\U0001F573-\U0001F579\U0001F587\U0001F58A-\U0001F58D\U0001F590\U0001F5A5\U0001F5A8\U0001F5B1-\U0001F5B2\U0001F5BC\U0001F5C2-\U0001F5C4\U0001F5D1-\U0001F5D3\U0001F5DC-\U0001F5DE\U0001F5E1\U0001F5E3\U0001F5E8\U0001F5EF\U0001F5F3\U0001F5FA\U0001F6CB\U0001F6CD-\U0001F6CF\U0001F6E0-\U0001F6E5\U0001F6E9\U0001F6F0\U0001F6F3])\ufe0f'
     AND name !~ '[0-9#*]\ufe0f($|[^\u20e3])') NOT VALID;--> statement-breakpoint

-- The stored rows, counted before the constraint is validated. The owner has no policy on the table, so FORCE comes off for this block
-- alone and goes back on in the statement after it. The block reads only. VALIDATE takes SHARE UPDATE EXCLUSIVE.
ALTER TABLE public.ledger_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $mig$
DECLARE
  v_n bigint;
BEGIN
  -- A count read through a policy could read 0 by filtering: the table is the current role's own, with FORCE off.
  SELECT count(*) INTO v_n FROM pg_catalog.pg_class c
   WHERE c.oid = 'public.ledger_account'::regclass
     AND c.relowner = (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user) AND NOT c.relforcerowsecurity;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'POLY-313: the count needs the owner with FORCE off on ledger_account (found %)', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.ledger_account a
   WHERE a.name ~ '[\u180b-\u180d\u180e\u180f\u2066-\u206f\u2800\ufff9-\ufffb\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E007F\U000E0100-\U000E01EF\u034f\u115f\u1160\u17b4\u17b5\u2061-\u2064\u3164\ufe00-\ufe0e\uffa0]'
      OR a.name ~ '(^|[^0-9#*\u00a9\u00ae\u203c\u2049\u2122\u2139\u2194-\u2199\u21a9-\u21aa\u2328\u23cf\u23ed-\u23ef\u23f1-\u23f2\u23f8-\u23fa\u24c2\u25aa-\u25ab\u25b6\u25c0\u25fb-\u25fc\u2600-\u2604\u260e\u2611\u2618\u261d\u2620\u2622-\u2623\u2626\u262a\u262e-\u262f\u2638-\u263a\u2640\u2642\u265f-\u2660\u2663\u2665-\u2666\u2668\u267b\u267e\u2692\u2694-\u2697\u2699\u269b-\u269c\u26a0\u26a7\u26b0-\u26b1\u26c8\u26cf\u26d1\u26d3\u26e9\u26f0-\u26f1\u26f4\u26f7-\u26f9\u2702\u2708-\u2709\u270c-\u270d\u270f\u2712\u2714\u2716\u271d\u2721\u2733-\u2734\u2744\u2747\u2763-\u2764\u27a1\u2934-\u2935\u2b05-\u2b07\u3030\u303d\u3297\u3299\U0001F170-\U0001F171\U0001F17E-\U0001F17F\U0001F202\U0001F237\U0001F321\U0001F324-\U0001F32C\U0001F336\U0001F37D\U0001F396-\U0001F397\U0001F399-\U0001F39B\U0001F39E-\U0001F39F\U0001F3CB-\U0001F3CE\U0001F3D4-\U0001F3DF\U0001F3F3\U0001F3F5\U0001F3F7\U0001F43F\U0001F441\U0001F4FD\U0001F549-\U0001F54A\U0001F56F-\U0001F570\U0001F573-\U0001F579\U0001F587\U0001F58A-\U0001F58D\U0001F590\U0001F5A5\U0001F5A8\U0001F5B1-\U0001F5B2\U0001F5BC\U0001F5C2-\U0001F5C4\U0001F5D1-\U0001F5D3\U0001F5DC-\U0001F5DE\U0001F5E1\U0001F5E3\U0001F5E8\U0001F5EF\U0001F5F3\U0001F5FA\U0001F6CB\U0001F6CD-\U0001F6CF\U0001F6E0-\U0001F6E5\U0001F6E9\U0001F6F0\U0001F6F3])\ufe0f'
      OR a.name ~ '[0-9#*]\ufe0f($|[^\u20e3])';
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'POLY-313: % account names hold a character that draws nothing', v_n;
  END IF;
  ALTER TABLE public.ledger_account VALIDATE CONSTRAINT ledger_account_name_text_check;
END
$mig$;--> statement-breakpoint
ALTER TABLE public.ledger_account FORCE ROW LEVEL SECURITY;
