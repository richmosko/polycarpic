# POLY-302: the race, reproduced (2027-01-02, this Mac)

`test_a_start_during_the_grace_window_cancels_the_exit`, run alone, with the 0.1 s sleep before the second registration replaced by 1.5 s to stand in for a slow runner's child process.

| Grace | Runs | Result |
|---|---|---|
| 1.0 s (before) | 3 | red 3 of 3: the log holds `self-stop: registry drained ... grace 1.0s elapsed` where the cancel line is expected |
| 10 s (`INSIDE_WINDOW_GRACE`) | 3 | green 3 of 3, 13.3 s each |

The delay was removed again; the committed test sleeps 0.1 s.

The file alone: 35.1 s before, 44.9 s after (one run each). The test waits out the grace to show the receiver is still up.

Not shown: which test went red in CI run 52261578500; its log is no longer kept.
