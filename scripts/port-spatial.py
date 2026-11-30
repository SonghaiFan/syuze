#!/usr/bin/env python3
"""Stage an upstream snapshot for review without overwriting the maintained canvas."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess


PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT = PROJECT_ROOT / ".spatial-upstream"


def git_output(upstream, *arguments):
    return subprocess.run(
        ["git", "-C", str(upstream), *arguments],
        check=True, capture_output=True, text=True,
    ).stdout.strip()


def stage_snapshot(upstream, output):
    upstream = Path(upstream).resolve()
    output = Path(output).resolve()
    # Fail before copying anything. Never stage into tracked runtime or source directories.
    if output.is_relative_to(PROJECT_ROOT) and not output.is_relative_to(DEFAULT_OUTPUT):
        raise ValueError("Use .spatial-upstream or a directory outside the project")
    if output.is_relative_to(upstream) or upstream.is_relative_to(output):
        raise ValueError("Snapshot and upstream directories must not contain each other")
    if output.exists():
        raise FileExistsError(f"Snapshot already exists: {output}. Choose a new --output directory.")

    required = ["src", "src/app.js", "dist/mdx-lite.js", "dist/mdx-lite.css", "index.html", "LICENSE"]
    for relative in required:
        if not (upstream / relative).exists():
            raise FileNotFoundError(f"Missing upstream {relative}; build the upstream editor first")

    manifest = {
        "repository": "whie-board",
        "commit": git_output(upstream, "rev-parse", "HEAD"),
        "sourceWorkingTreeModified": bool(git_output(upstream, "status", "--porcelain", "--", "src")),
        "appSha256": hashlib.sha256((upstream / "src/app.js").read_bytes()).hexdigest(),
        "editorSha256": hashlib.sha256((upstream / "dist/mdx-lite.js").read_bytes()).hexdigest(),
    }
    output.mkdir(parents=True)
    shutil.copytree(upstream / "src", output / "src")
    for relative in ["dist/mdx-lite.js", "dist/mdx-lite.css", "index.html", "LICENSE"]:
        destination = output / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(upstream / relative, destination)
    if (upstream / "tests").is_dir():
        shutil.copytree(upstream / "tests", output / "tests")
    (output / "upstream.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("upstream", type=Path, help="Path to a built whie-board checkout")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    arguments = parser.parse_args()
    try:
        output = stage_snapshot(arguments.upstream, arguments.output)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Could not stage upstream: {error}\n")
    print(f"Staged upstream at {output}. Review and port individual changes; src/spatial was not modified.")


if __name__ == "__main__":
    main()
