"""Shared test setup.

baseline/ is a read-only reference copy; importing it must not leave __pycache__ folders there.
"""
import sys

sys.dont_write_bytecode = True
