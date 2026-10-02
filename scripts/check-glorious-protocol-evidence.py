#!/usr/bin/env python3
"""Compatibility CLI entry; import the implementation from scripts/research instead."""
from pathlib import Path
import runpy

if __name__ == '__main__':
    runpy.run_path(str(Path(__file__).resolve().parent / 'research' / 'check-glorious-protocol-evidence.py'), run_name='__main__')
