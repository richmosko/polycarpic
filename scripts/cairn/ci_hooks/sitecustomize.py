"""POLY-224: on PYTHONPATH only for the CI steps that run Python tests (see ci_unittest.py); does nothing unless GITHUB_ACTIONS is set."""
import os
import sys

if os.environ.get("GITHUB_ACTIONS"):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import ci_unittest

    ci_unittest.install()
