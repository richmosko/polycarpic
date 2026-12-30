-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-313: the account-name class of 0063 gains the remaining characters that draw nothing: U+034F, U+115F, U+1160, U+17B4, U+17B5,
-- U+2061 to U+2064, U+3164, U+FE00 to U+FE0E, U+FFA0 and U+E0000 to U+E007F. U+FE0F, the emoji presentation mark, is kept only where it
-- draws something: straight after a character of the blocks that hold the emoji taking the mark (the listed symbols, U+2194 to U+21AA,
-- U+231A to U+23FF, U+25AA to U+25FE, U+2600 to U+27BF, U+2B05 to U+2B55, U+1F000 to U+1FAFF), and inside a keycap (a digit, # or *,
-- the mark, U+20E3). Anywhere else it is refused: at the start, after a letter of any script, after another U+FE0F.
-- name is NOT NULL, so no branch of the CHECK can be NULL. No row is written, so no deferred trigger event is queued. Ends on poly_owner.

ALTER TABLE public.ledger_account DROP CONSTRAINT ledger_account_name_text_check;--> statement-breakpoint
ALTER TABLE public.ledger_account ADD CONSTRAINT ledger_account_name_text_check
  CHECK (name !~ '[\x01-\x1f\x7f-\x9f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufe00-\ufe0e\ufeff\uffa0\U000E0000-\U000E007F]'
     AND name !~ '(^|[^0-9#*\u00a9\u00ae\u203c\u2049\u2122\u2139\u2194-\u21aa\u231a-\u23ff\u24c2\u25aa-\u25fe\u2600-\u27bf\u2934\u2935\u2b05-\u2b55\u3030\u303d\u3297\u3299\U0001F000-\U0001FAFF])\ufe0f'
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
    RAISE EXCEPTION 'POLY-313: the count needs the owner with FORCE off on ledger_account';
  END IF;
  SELECT count(*) INTO v_n FROM public.ledger_account a
   WHERE a.name ~ '[\u034f\u115f\u1160\u17b4\u17b5\u2061-\u2064\u3164\ufe00-\ufe0e\uffa0\U000E0000-\U000E007F]'
      OR a.name ~ '(^|[^0-9#*\u00a9\u00ae\u203c\u2049\u2122\u2139\u2194-\u21aa\u231a-\u23ff\u24c2\u25aa-\u25fe\u2600-\u27bf\u2934\u2935\u2b05-\u2b55\u3030\u303d\u3297\u3299\U0001F000-\U0001FAFF])\ufe0f'
      OR a.name ~ '[0-9#*]\ufe0f($|[^\u20e3])';
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'POLY-313: % account names hold a character that draws nothing', v_n;
  END IF;
  ALTER TABLE public.ledger_account VALIDATE CONSTRAINT ledger_account_name_text_check;
END
$mig$;--> statement-breakpoint
ALTER TABLE public.ledger_account FORCE ROW LEVEL SECURITY;
