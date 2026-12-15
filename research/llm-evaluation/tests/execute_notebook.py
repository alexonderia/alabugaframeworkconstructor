"""Execute the committed notebook with its separately installed temporary kernel."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import nbformat
from nbclient import NotebookClient


def main():
    with tempfile.TemporaryDirectory(prefix='constructor-kernel-') as prefix:
        subprocess.run([sys.executable, '-m', 'ipykernel', 'install', '--prefix', prefix,
                        '--name', 'constructor-llm-eval', '--display-name', 'Constructor LLM evaluation'], check=True)
        existing = os.environ.get('JUPYTER_PATH', '')
        os.environ['JUPYTER_PATH'] = str(Path(prefix) / 'share' / 'jupyter') + (os.pathsep + existing if existing else '')
        notebook = nbformat.read('notebooks/01_generate.ipynb', as_version=4)
        NotebookClient(notebook, timeout=300, kernel_name='constructor-llm-eval').execute()
        print('Fixture notebook and custom kernel: OK (' + str(len(notebook.cells)) + ' cells)')


if __name__ == '__main__': main()
