"""Tests for release_notes.py. Run: python3 -m unittest discover -s .github/scripts"""

import datetime
import os
import subprocess
import tempfile
import unittest

import release_notes
from release_notes import PullRequest

RELEASE_DATE = datetime.date(2026, 12, 14)


class ParseCommitTest(unittest.TestCase):
    def test_merge_commit_takes_the_title_from_the_body(self):
        pull_request = release_notes.parse_commit(
            "Merge pull request #19 from orthatg/roomba-start-stop",
            "Roomba: start, stop, find and bin-pause commands\n",
        )
        self.assertEqual(
            pull_request, PullRequest(19, "Roomba: start, stop, find and bin-pause commands")
        )

    def test_merge_commit_without_a_body_falls_back_to_the_branch(self):
        pull_request = release_notes.parse_commit("Merge pull request #7 from orthatg/hopper", "")
        self.assertEqual(pull_request, PullRequest(7, "orthatg/hopper"))

    def test_squash_commit(self):
        pull_request = release_notes.parse_commit("Fix the hopper read-out (#21)", "")
        self.assertEqual(pull_request, PullRequest(21, "Fix the hopper read-out"))

    def test_plain_commit_is_not_a_pull_request(self):
        self.assertIsNone(release_notes.parse_commit("Changelog for v2026.12.07", ""))


class NextTagTest(unittest.TestCase):
    def test_date_tag(self):
        self.assertEqual(release_notes.next_tag(RELEASE_DATE, set()), "v2026.12.14")

    def test_second_release_on_the_same_day(self):
        existing = {"v2026.12.14", "v2026.12.14.2"}
        self.assertEqual(release_notes.next_tag(RELEASE_DATE, existing), "v2026.12.14.3")


class ChangelogTest(unittest.TestCase):
    notes = release_notes.release_notes(
        [PullRequest(20, "Stop hooks")], "orthatg/cat-dash", "v2026.12.14", "v2026.12.07"
    )

    def test_notes_link_each_pull_request_and_the_diff(self):
        self.assertEqual(
            self.notes,
            "- Stop hooks ([#20](https://github.com/orthatg/cat-dash/pull/20))\n"
            "\n"
            "**Full diff:** [v2026.12.07...v2026.12.14]"
            "(https://github.com/orthatg/cat-dash/compare/v2026.12.07...v2026.12.14)\n",
        )

    def test_first_release_creates_the_changelog(self):
        section = release_notes.changelog_section("v2026.12.14", RELEASE_DATE, "- One\n")
        changelog = release_notes.insert_section("", section)
        self.assertTrue(changelog.startswith("# Changelog\n"))
        self.assertTrue(changelog.endswith("## v2026.12.14 (2026-12-14)\n\n- One\n"))

    def test_newest_release_goes_above_older_ones(self):
        changelog = "# Changelog\n\nIntro.\n\n## v2026.12.07 (2026-12-07)\n\n- Old\n"
        section = release_notes.changelog_section("v2026.12.14", RELEASE_DATE, "- New\n")
        self.assertEqual(
            release_notes.insert_section(changelog, section),
            "# Changelog\n\nIntro.\n\n"
            "## v2026.12.14 (2026-12-14)\n\n- New\n\n"
            "## v2026.12.07 (2026-12-07)\n\n- Old\n",
        )


class MergedPullRequestsTest(unittest.TestCase):
    """Runs against a throwaway repository shaped like main."""

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        previous_directory = os.getcwd()
        os.chdir(directory.name)
        self.addCleanup(os.chdir, previous_directory)
        self.run_git("init", "--quiet", "--initial-branch=main")
        self.run_git("config", "user.name", "Test")
        self.run_git("config", "user.email", "test@example.com")
        self.run_git("commit", "--quiet", "--allow-empty", "--message=Start")

    def run_git(self, *arguments):
        subprocess.run(["git", *arguments], check=True, capture_output=True)

    def merge_branch(self, number, branch, title):
        self.run_git("switch", "--quiet", "--create", branch)
        self.run_git("commit", "--quiet", "--allow-empty", "--message=Work on the branch (#99)")
        self.run_git("switch", "--quiet", "main")
        self.run_git(
            "merge",
            "--quiet",
            "--no-ff",
            branch,
            f"--message=Merge pull request #{number} from orthatg/{branch}\n\n{title}",
        )

    def test_only_merges_into_main_since_the_last_tag(self):
        self.merge_branch(1, "first", "First change")
        self.run_git("tag", "v2026.12.07")
        self.merge_branch(2, "second", "Second change")
        self.merge_branch(3, "third", "Third change")

        since_tag = release_notes.previous_tag("HEAD")
        self.assertEqual(since_tag, "v2026.12.07")
        self.assertEqual(
            release_notes.merged_pull_requests(since_tag, "HEAD"),
            [PullRequest(2, "Second change"), PullRequest(3, "Third change")],
        )

    def test_nothing_merged_since_the_last_tag(self):
        self.merge_branch(1, "first", "First change")
        self.run_git("tag", "v2026.12.07")
        self.run_git("commit", "--quiet", "--allow-empty", "--message=Changelog for v2026.12.07")

        self.assertEqual(release_notes.merged_pull_requests("v2026.12.07", "HEAD"), [])

    def test_first_release_has_no_previous_tag(self):
        self.merge_branch(1, "first", "First change")
        self.assertIsNone(release_notes.previous_tag("HEAD"))
        self.assertEqual(
            release_notes.merged_pull_requests(None, "HEAD"), [PullRequest(1, "First change")]
        )


if __name__ == "__main__":
    unittest.main()
