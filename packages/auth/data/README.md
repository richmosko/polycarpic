# The common-password list

The sign-in service refuses a new password that is on `common-passwords.txt` (POLY-168; seceng P1 to P5, P12). The file is
generated, never edited by hand, and checked against its SHA-256 and count at start.

| | |
|---|---|
| Source | SecLists, `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt` |
| Commit | `c205c36a445bff37f8e58a9ec829105cd4975c58` |
| Source SHA-256 | `424a3e03a17df0a2bc2b3ca749d81b04e79d59cb7aeec8876a5a3f308d0caf51` |
| Licence | MIT, in `SECLISTS-LICENSE` (it ships with the list, in the repository and in the image) |
| Added words | the service's own name and its variants of 10 or more characters (listed in `generate.ts`) |
| Rule | each line as `NFKC`, trimmed, lower-cased; kept at 10 to 128 code points; duplicates removed; sorted; LF ends |
| Entries | 117585 |
| Output SHA-256 | `7b793985f50cab16dd887c97741e5c0c3bbc7f3924aa08e2baf3a98a4c05908b` |

To regenerate (needs network): `node packages/auth/data/generate.ts`. Then put the printed count and SHA-256 in
`../src/common-password.ts` and in this table. The upstream file is pinned: the script refuses any other bytes.
