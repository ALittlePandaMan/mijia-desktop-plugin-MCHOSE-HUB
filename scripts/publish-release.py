"""Publish one tested plugin ZIP through a resumable GitHub Release draft."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile


MARKER = "<!-- mijia-plugin-auto-release -->"


def gh(*args: str) -> str:
    return subprocess.check_output(["gh", *args], text=True, encoding="utf-8")


def main():
    tag, source, previous, path = sys.argv[1:]
    file = Path(path)
    with ZipFile(file) as archive:
        manifest = json.loads(archive.read("manifest.json"))
    if file.name != "mijia-plugin.zip" or (manifest["id"], f"v{manifest['version']}") != ("mchose.hub", tag):
        sys.exit(f"Plugin manifest does not match release {tag}")

    repo = os.environ["GITHUB_REPOSITORY"]
    endpoint = f"repos/{repo}/releases"
    pages = json.loads(gh("api", "--paginate", "--slurp", f"{endpoint}?per_page=100"))
    candidates = [item for page in pages for item in page if item["tag_name"] == tag]
    if len(candidates) > 1:
        sys.exit(f"Multiple releases have tag {tag}")

    if candidates:
        draft = candidates[0]
        if not draft["draft"] or MARKER not in (draft["body"] or ""):
            sys.exit(f"Refusing to modify an existing release {tag}")
        if draft["target_commitish"] != source:
            subprocess.run(
                ["git", "merge-base", "--is-ancestor", draft["target_commitish"], source],
                check=True,
            )
            gh("api", "--method", "PATCH", f"{endpoint}/{draft['id']}", "-f", f"target_commitish={source}")
    else:
        # Creating a draft for a new tag leaves the tag uncreated until publish.
        gh(
            "release", "create", tag, "--repo", repo, "--target", source,
            "--draft", "--title", f"MCHOSE HUB {tag}", "--generate-notes",
            "--notes-start-tag", previous, "--notes", MARKER,
        )
        pages = json.loads(gh("api", "--paginate", "--slurp", f"{endpoint}?per_page=100"))
        draft, = (item for page in pages for item in page if item["tag_name"] == tag)

    content = file.read_bytes()
    digest = hashlib.sha256(content).hexdigest()
    gh("release", "upload", tag, str(file), "--clobber", "--repo", repo)
    current = json.loads(gh("api", f"{endpoint}/{draft['id']}"))
    if not current["draft"] or current["target_commitish"] != source:
        sys.exit(f"Unexpected state for release draft {tag}")
    asset, = (asset for asset in current["assets"] if asset["name"] == file.name)
    if (asset["state"], asset["size"], asset["digest"]) != ("uploaded", len(content), f"sha256:{digest}"):
        sys.exit(f"GitHub asset verification failed for {tag}")

    published = json.loads(gh(
        "api", "--method", "PATCH", f"{endpoint}/{draft['id']}",
        "-F", "draft=false", "-f", "make_latest=true",
    ))
    if published["draft"] or published["tag_name"] != tag:
        sys.exit(f"GitHub did not publish {tag}")
    print(published["html_url"])


if __name__ == "__main__":
    main()
