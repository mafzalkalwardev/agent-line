#!/usr/bin/env python3
"""Version comparison for the laptop bridge self-update."""
import importlib.util
import re
import unittest
from pathlib import Path

# Names shipped before build numbers existed. The greatest string is hold6,
# which is why a hold6 laptop skipped capture2.
LEGACY_NAMES = (
    "2026-12-02-hold2",
    "2026-12-02-hold3",
    "2026-12-02-hold4",
    "2026-12-02-hold5",
    "2026-12-03-capture2",
    "2026-12-03-hold6",
)
# Highest numeric suffix on those names. The first real build number must be higher.
LEGACY_MAX_NUMBER = 6


def load_client():
    path = Path(__file__).with_name("laptop-client.py")
    spec = importlib.util.spec_from_file_location("laptop_client", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("could not load laptop-client.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def legacy_client_would_install(remote_name: str, local_name: str) -> bool:
    """Old laptops skip when the remote name is empty or <= the local name."""
    if remote_name and remote_name <= local_name:
        return False
    return bool(remote_name)


class BridgeVersionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = load_client()

    def test_capture2_sorts_before_hold6(self):
        self.assertLess("2026-12-03-capture2", "2026-12-03-hold6")
        self.assertFalse(legacy_client_would_install("2026-12-03-capture2", "2026-12-03-hold6"))

    def test_current_name_sorts_after_every_shipped_name(self):
        name = self.client.BRIDGE_BUILD
        for legacy in LEGACY_NAMES:
            self.assertGreater(name, legacy, legacy)
            self.assertTrue(legacy_client_would_install(name, legacy), legacy)

    def test_build_number_is_greater_than_every_shipped_suffix(self):
        self.assertIsInstance(self.client.BRIDGE_NUMBER, int)
        self.assertGreater(self.client.BRIDGE_NUMBER, LEGACY_MAX_NUMBER)

    def test_numeric_compare_ignores_name_order(self):
        remote = b'BRIDGE_BUILD = "2026-12-03-capture2"\nBRIDGE_NUMBER = 7\n'
        self.assertTrue(self.client.remote_is_newer(remote, 6))
        self.assertFalse(self.client.remote_is_newer(remote, 7))
        self.assertFalse(self.client.remote_is_newer(remote, 8))

    def test_numeric_compare_orders_10_after_9(self):
        # String order would put "10" before "9". The integer must not.
        self.assertLess("10", "9")
        remote = b"BRIDGE_NUMBER = 10\n"
        self.assertTrue(self.client.remote_is_newer(remote, 9))
        self.assertFalse(self.client.remote_is_newer(b"BRIDGE_NUMBER = 9\n", 10))

    def test_missing_number_is_not_newer(self):
        remote = b'BRIDGE_BUILD = "2026-12-08-build7"\n'
        self.assertIsNone(self.client.parse_bridge_number(remote))
        self.assertFalse(self.client.remote_is_newer(remote, 1))
        self.assertFalse(self.client.remote_is_newer(b"", 1))

    def test_number_must_be_its_own_line(self):
        remote = b'note = "BRIDGE_NUMBER = 99"\nBRIDGE_NUMBER = 7\n'
        self.assertEqual(self.client.parse_bridge_number(remote), 7)

    def test_shipped_script_parses_its_own_number(self):
        source = Path(__file__).with_name("laptop-client.py").read_bytes()
        self.assertEqual(self.client.parse_bridge_number(source), self.client.BRIDGE_NUMBER)
        self.assertFalse(self.client.remote_is_newer(source, self.client.BRIDGE_NUMBER))
        self.assertTrue(self.client.remote_is_newer(source, self.client.BRIDGE_NUMBER - 1))
        # Old laptops install only when this marker is present.
        self.assertIn(b"def rewrite_for_phone", source)
        match = re.search(rb'BRIDGE_BUILD = "([^"]+)"', source)
        self.assertIsNotNone(match)
        self.assertEqual(match.group(1).decode("ascii"), self.client.BRIDGE_BUILD)


if __name__ == "__main__":
    unittest.main()
