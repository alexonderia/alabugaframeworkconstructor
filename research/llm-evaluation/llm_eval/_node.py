import json
import subprocess
from pathlib import Path

LAB = Path(__file__).resolve().parent.parent
ROOT = LAB.parent.parent


def helper(command, timeout=60):
    result = subprocess.run(
        ["node", "--import", "tsx", str(LAB / "bridge" / "python-helper.ts")],
        input=json.dumps(command, ensure_ascii=False) + "\n", text=True,
        encoding="utf-8", cwd=ROOT, capture_output=True, timeout=timeout, check=True,
    )
    response = json.loads(result.stdout)
    if not response["ok"]:
        raise ValueError(response["error"])
    return response["value"]
