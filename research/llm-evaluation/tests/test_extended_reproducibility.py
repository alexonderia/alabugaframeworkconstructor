"""Rebuild the extended dataset in a bounded temporary directory, without models."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

LAB = Path(__file__).resolve().parents[1]
DATASETS = LAB / 'datasets'
RELEASE = DATASETS / 'development_extended_2026_v2'


class ExtendedReleaseReproducibility(unittest.TestCase):
    def test_clean_rebuild_reproduces_every_manifest_byte(self):
        with tempfile.TemporaryDirectory(prefix='.stage3-rebuild-', dir=DATASETS) as name:
            lab = Path(name) / 'lab'
            root = lab / 'datasets'
            root.mkdir(parents=True)
            (lab / 'docs').mkdir()
            shutil.copy2(LAB / 'docs' / '05_EVALUATION_METRICS.md', lab / 'docs' / '05_EVALUATION_METRICS.md')
            shutil.copy2(DATASETS / 'build_extended.py', root / 'build_extended.py')
            shutil.copy2(DATASETS / 'build_extended_v2.py', root / 'build_extended_v2.py')
            shutil.copytree(DATASETS / 'development', root / 'development')
            (root / 'stage3_working').mkdir()
            for filename in ('ATOMIC_FACTS.json', 'HANDOVER_DETAILS.txt'):
                shutil.copy2(DATASETS / 'stage3_working' / filename, root / 'stage3_working' / filename)
            completed = subprocess.run([sys.executable, '-X', 'utf8', str(root / 'build_extended.py')],
                                       capture_output=True, text=True, encoding='utf-8', timeout=60)
            self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)
            completed = subprocess.run([sys.executable, '-X', 'utf8', str(root / 'build_extended_v2.py')],
                                       capture_output=True, text=True, encoding='utf-8', timeout=60)
            self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)
            built = root / RELEASE.name
            manifest_bytes = (RELEASE / 'release.json').read_bytes()
            self.assertEqual((built / 'release.json').read_bytes(), manifest_bytes)
            manifest = json.loads(manifest_bytes)
            for relative in manifest['files']:
                with self.subTest(path=relative):
                    self.assertEqual((built / relative).read_bytes(), (RELEASE / relative).read_bytes())
            metric = lab / 'docs' / '05_EVALUATION_METRICS.md'
            metric.write_bytes(metric.read_bytes() + b'\nchanged\n')
            changed = subprocess.run([sys.executable, '-X', 'utf8', str(root / 'build_extended_v2.py')],
                                     capture_output=True, text=True, encoding='utf-8', timeout=60)
            self.assertNotEqual(changed.returncode, 0)
            self.assertIn('Metric document differs', changed.stderr)
            self.assertEqual((built / 'release.json').read_bytes(), manifest_bytes)


if __name__ == '__main__':
    unittest.main()
