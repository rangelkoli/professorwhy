"""Render the public demo board's narration to static audio with the app's TTS voice.

Run from backend/: uv run python scripts/render_demo_narration.py
Sentences live in frontend/src/components/live-board/simulation/narration.json; rerun after editing them.
"""

import json
import subprocess
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "frontend/src/components/live-board/simulation/narration.json"
OUT = ROOT / "frontend/public/demo/narration"

load_dotenv(ROOT / "backend/.env")
sys.path.insert(0, str(ROOT / "backend"))
from app.tts import synthesize  # noqa: E402


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for slug, sentences in json.loads(SCRIPT.read_text()).items():
        for i, sentence in enumerate(sentences):
            target = OUT / f"{slug}-{i}.mp3"
            subprocess.run(
                ["ffmpeg", "-v", "error", "-y", "-i", "pipe:0", "-ac", "1", "-b:a", "64k", str(target)],
                input=synthesize(sentence),
                check=True,
            )
            print(target.relative_to(ROOT))


if __name__ == "__main__":
    main()
