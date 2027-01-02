"""Check the eight authored 1.1 variants against the actual Python outputs."""

import json
from pathlib import Path
import subprocess
import unittest


class WrittenPaper(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        script = """
        import {prompt, rubric, firstOpening} from './backend/test-1-1.mjs';
        const questions = {};
        for (const stem of 'concert race locker library tokens tickets books laps'.split(' ')) {
          const id = firstOpening(stem+'1');
          questions[stem] = {...prompt(id), criteria:rubric(id), original:prompt(stem+'1')};
        }
        console.log(JSON.stringify(questions));
        """
        cls.paper = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e", script],
            cwd=Path(__file__).resolve().parents[1], encoding="utf-8"
        ))

    def test_questions_and_totals(self):
        for name, item in self.paper.items():
            with self.subTest(name=name):
                self.assertEqual(item["marks"], 3)
                self.assertEqual(len(item["criteria"]), 3)
                self.assertEqual(item.get("code"), item["original"].get("code"))
                self.assertNotEqual(item["question"], item["original"]["question"])
                parts = item["question"].splitlines()
                marks = [2, 1] if name in ("tokens", "tickets") else [1, 1, 1]
                self.assertEqual(len(parts), len(marks))
                for part, letter, score in zip(parts, "abc", marks):
                    self.assertTrue(part.startswith(f"({letter}) "))
                    self.assertTrue(part.endswith(f"({score} mark{'s' if score > 1 else ''})"))

    def test_printed_values_in_order(self):
        for name, expected in [("tickets", ["13", "6"]), ("tokens", ["11", "8"])]:
            item = self.paper[name]
            self.assertIn("What will be output from running this code?", item["question"])
            self.assertEqual(self.run_example(item["code"]), expected)
            for mark, value in zip(item["criteria"], expected):
                self.assertIn(" " + value + ".", mark)

    def test_input_is_text_until_converted(self):
        for name, number in [("books", 7), ("laps", 6)]:
            item = self.paper[name]
            self.assertEqual(self.run_example(item["code"], number), [str(number)*2])
            self.assertIn(str(number)*2, item["criteria"][0])
            corrected = item["criteria"][2].split("e.g. ")[1].split(". Accept")[0]
            for n in (number, 0, 23):
                self.assertEqual(self.run_example(corrected + "\n" + item["code"].splitlines()[1], n), [str(2*n)])

    def test_updates_and_leading_zeros(self):
        for name, count in [("concert", "sold"), ("race", "taken")]:
            item = self.paper[name]
            for update in item["criteria"][2].split("e.g. ")[1].rstrip(".").split(" or "):
                self.assertEqual(self.run_example("\n".join([item["code"], update, update, f"print({count})"])), ["2"])
        for name, code in [("locker", "0047"), ("library", "0059")]:
            self.assertIn(code, self.paper[name]["question"])
            self.assertIn(str(int(code)), self.paper[name]["criteria"][1])

    @staticmethod
    def run_example(code, value=None):
        # Fixed, repository-authored examples only. No submitted answers.
        output = []
        scope = {"__builtins__": {}, "print": lambda v: output.append(str(v)),
                 "int": int, "input": lambda _: str(value)}
        exec(code, scope)
        return output
