# POLY-224 plants (qa-engineer, POLY-224b)

Method: each guard in the build at 6372d6354 was removed by an exact text replacement, the named test file was run, and the hook was restored with `git checkout`. "Red" is the list of failing tests. With nothing planted, all 236 tests in the 11 touched files pass at e6cc928ce. No change to `.claude/hooks/` is committed by qa.

## Identity hook (`worktree_identity.py`, R3), `test_poly224_worktree_identity_hook.py`

| Guard removed | Red |
|---|---|
| `realpath(cwd) == cwd` | `test_cwd_through_a_link_with_consistent_files_and_no_project_dir` |
| `<name>` pattern | `test_worktree_name_with_a_leading_dot` |
| `.claude/worktrees` form | `test_cwd_outside_the_worktrees_form_does_not_reach_a_real_worktree` |
| `CLAUDE_PROJECT_DIR` equals `<X>` | `test_claude_project_dir_names_another_checkout` |
| `.git` pointer string compare | the four pointer cases (to main `.git`, to another admin, forged admin, `worktrees/..`) |
| admin `gitdir` back-link compare (plant 2) | `test_admin_gitdir_does_not_name_this_worktree` |
| `O_NOFOLLOW` on `<name>` | `test_admin_id_folder_is_a_symlink` |
| temp `O_EXCL\|O_NOFOLLOW` to `O_CREAT\|O_TRUNC` (plant 1) | `test_pre_planted_temp_link_leaves_the_outside_file_alone` |
| foreign-key refusal | `test_config_worktree_with_an_extra_key_is_left_alone` |
| `config.worktree` read `O_NOFOLLOW` plus temp and rename, written in place | `test_config_worktree_symlinked_to_an_outside_file` |
| role mismatch | `test_agent_type_and_argv_disagree` |
| role file | `test_agent_type_not_a_role_file`, `test_argv_role_not_a_role_file` |
| role name rule | `test_path_shaped_role_is_not_a_role` |

The temp-link plant calls `write_identity(dfd, role)` in-process, so `.identity-<os.getpid()>.tmp` is known. Each isolating case is the positive case with every other rule satisfied. `test_control_a_consistent_hand_made_worktree_is_written` is the control that shows this.

## Record hook and runner (S12, R1), `test_poly224_pending_test_runs.py` + `test_worktree_metrics_path_resolution.py`

| Guard removed | Red |
|---|---|
| walk `O_NOFOLLOW` on folders | the `process/`, `cairn/` and `metrics/` symlink cases of `OpenPendingWalkRefusesEverySymlinkTests` |
| file `O_NOFOLLOW` | `test_pending_file_is_a_symlink` (walk) |
| `flock` on the main file | `test_the_move_waits_on_an_exclusive_lock_of_the_main_file` |
| linked-worktree check | the plain-folder, main-checkout and foreign-repo cases |
| `cwd == main` refusal | `test_cwd_is_the_main_checkout_itself` |
| session match | the no-match, mismatch and move cases |
| runner pending path | six cases, the five rewritten PT-82/PT-107 pins among them |

Measured at 52803606c (the record hook is unchanged since).

## Paired guards (red only when planted together)

- Record hook, symlinked pending file: `is_symlink()` and `O_NOFOLLOW` cover each other.
- F6 at 56fc2788f, since replaced by R3: the name regex and the `st_ino` child check.

## Text and probe

N1 (`allowUnsandboxedCommands` true, `excludedCommands` added), N3 (each of the read step, the refused-set stop and "never overwrite" removed), N4 (`-u` restored, `--head` dropped from the `gh pr create` line), N4a (Docker, `!`, `ssh` removed from the section), N5 (pull dropped, `!` dropped), N6 (exit 0 when off, an id renamed): each one red in its own test.
