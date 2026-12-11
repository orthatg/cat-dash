"""Build the weekly release: find the PRs merged into main since the last tag,
write their changelog section into CHANGELOG.md and the release notes file,
and tell the workflow which tag to create.

Run from the repository root on a full clone (the workflow checks out main
with fetch-depth 0). Uses only the standard library and git.
"""

import argparse
import datetime
import os
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

CHANGELOG_HEADER = """# Changelog

Weekly releases of cat-dash, newest first. Each release lists the pull
requests merged into `main` since the one before. Tags are `vYYYY.MM.DD`, the
UTC date of the release, with `.2`, `.3` and so on for a second or third
release on the same day.
"""

# "Merge pull request #19 from orthatg/roomba-start-stop", as GitHub writes
# the subject of a merge commit. The body's first line is the PR title.
MERGE_SUBJECT = re.compile(r"^Merge pull request #(?P<number>\d+) from (?P<branch>\S+)")
# "Fix the hopper read-out (#21)", as GitHub writes a squash-merge subject.
SQUASH_SUBJECT = re.compile(r"^(?P<title>.+) \(#(?P<number>\d+)\)$")

FIELD_SEPARATOR = "\x1f"
RECORD_SEPARATOR = "\x1e"


@dataclass(frozen=True)
class PullRequest:
    number: int
    title: str


def git(*arguments):
    return subprocess.run(["git", *arguments], check=True, capture_output=True, text=True).stdout


def previous_tag(head):
    """The nearest tag reachable from head, or None on the first release."""
    result = subprocess.run(
        ["git", "describe", "--tags", "--abbrev=0", head],
        capture_output=True,
        text=True,
        check=False,
    )
    return result.stdout.strip() if result.returncode == 0 else None


def merged_pull_requests(since_tag, head):
    """The PRs merged into head after since_tag, oldest first.

    Walks the first-parent history of main, so a commit inside a merged
    branch is never mistaken for a merge into main.
    """
    revision_range = f"{since_tag}..{head}" if since_tag else head
    log = git(
        "log",
        "--first-parent",
        "--reverse",
        f"--format=%s{FIELD_SEPARATOR}%b{RECORD_SEPARATOR}",
        revision_range,
    )
    records = [record.strip() for record in log.split(RECORD_SEPARATOR)]
    return parse_commits(record for record in records if record)


def parse_commits(records):
    pull_requests = []
    for record in records:
        subject, _, body = record.partition(FIELD_SEPARATOR)
        pull_request = parse_commit(subject.strip(), body)
        if pull_request:
            pull_requests.append(pull_request)
    return pull_requests


def parse_commit(subject, body):
    merge = MERGE_SUBJECT.match(subject)
    if merge:
        body_lines = [line.strip() for line in body.splitlines() if line.strip()]
        title = body_lines[0] if body_lines else merge["branch"]
        return PullRequest(int(merge["number"]), title)
    squash = SQUASH_SUBJECT.match(subject)
    if squash:
        return PullRequest(int(squash["number"]), squash["title"])
    return None


def next_tag(release_date, existing_tags):
    base = f"v{release_date:%Y.%m.%d}"
    if base not in existing_tags:
        return base
    counter = 2
    while f"{base}.{counter}" in existing_tags:
        counter += 1
    return f"{base}.{counter}"


def release_notes(pull_requests, repository, tag, since_tag):
    server = "https://github.com"
    lines = [
        f"- {pull_request.title} ([#{pull_request.number}]"
        f"({server}/{repository}/pull/{pull_request.number}))"
        for pull_request in pull_requests
    ]
    if since_tag:
        lines += [
            "",
            (
                f"**Full diff:** [{since_tag}...{tag}]"
                f"({server}/{repository}/compare/{since_tag}...{tag})"
            ),
        ]
    return "\n".join(lines) + "\n"


def changelog_section(tag, release_date, notes):
    return f"## {tag} ({release_date:%Y-%m-%d})\n\n{notes}"


def insert_section(changelog, section):
    """Put section above the newest release, keeping the header on top."""
    if not changelog.strip():
        return f"{CHANGELOG_HEADER}\n{section}"
    match = re.search(r"^## ", changelog, flags=re.MULTILINE)
    if not match:
        return f"{changelog.rstrip()}\n\n{section}"
    position = match.start()
    return f"{changelog[:position]}{section}\n{changelog[position:]}"


def write_outputs(outputs):
    """Hand values to later workflow steps, or print them when run by hand."""
    output_path = os.environ.get("GITHUB_OUTPUT")
    lines = [f"{name}={value}" for name, value in outputs.items()]
    if output_path:
        with open(output_path, "a", encoding="utf-8") as output_file:
            output_file.write("\n".join(lines) + "\n")
    else:
        print("\n".join(lines))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", required=True, help="owner/name on GitHub")
    parser.add_argument("--notes-file", required=True, type=Path)
    parser.add_argument("--changelog", default="CHANGELOG.md", type=Path)
    parser.add_argument("--head", default="HEAD")
    parser.add_argument(
        "--date",
        type=datetime.date.fromisoformat,
        default=datetime.datetime.now(datetime.UTC).date(),
        help="release date, YYYY-MM-DD (default: today in UTC)",
    )
    arguments = parser.parse_args()

    since_tag = previous_tag(arguments.head)
    pull_requests = merged_pull_requests(since_tag, arguments.head)
    if not pull_requests:
        print(f"No pull requests merged since {since_tag or 'the first commit'}.")
        write_outputs({"release": "false"})
        return

    tag = next_tag(arguments.date, set(git("tag", "--list").split()))
    notes = release_notes(pull_requests, arguments.repo, tag, since_tag)
    arguments.notes_file.write_text(notes, encoding="utf-8")

    changelog = (
        arguments.changelog.read_text(encoding="utf-8") if arguments.changelog.exists() else ""
    )
    section = changelog_section(tag, arguments.date, notes)
    arguments.changelog.write_text(insert_section(changelog, section), encoding="utf-8")

    print(f"{tag}: {len(pull_requests)} pull requests since {since_tag or 'the first commit'}.")
    write_outputs({"release": "true", "tag": tag, "count": len(pull_requests)})


if __name__ == "__main__":
    main()
