"""The private pane receives the structured report without chat-only notes."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent / "modules/maple-view/skills/maple-view"))
from render import main, render


class MoveDates(unittest.TestCase):
    def test_full_report_survives_a_long_chat_fallback(self):
        title = "Weekly totals " * 90
        result = main(dict(subject="custom", title=title, unit="USD",
                           rows=[dict(label="Room", value=40)]))
        self.assertGreater(len(result["text"]), 1024)
        self.assertEqual(result["report"]["title"], title)


    def test_long_chart_text_preserved_without_allowing_mentions(self):
        for kind in ("bar", "trend", "comparison"):
            args = dict(subject="custom", unit="%", source="Closing prices", title="T" * 240,
                        rows=[dict(label="Apple", value=10), dict(label="AMD", value=25)])
            if kind == "trend":
                args.update(chart_type=kind, rows=[dict(label=f"2026-01-0{i}", value=i) for i in range(1, 4)])
            if kind == "comparison":
                args["history"] = [dict(date=f"2026-01-0{i+1}", first=a, second=b)
                                   for i, (a, b) in enumerate([(0, 0), (5, 9), (10, 25)])]
            with self.subTest(kind=kind):
                self.assertEqual(render(None, args)["report"]["title"], args["title"])
                if kind != "comparison":
                    self.assertEqual(render(None, dict(args, unit="x" * 180))["report"]["unit"], "x" * 180)
                with self.assertRaises(ValueError):
                    render(None, dict(args, title="<@someone>"))

    def test_plain_ampersands_in_fund_names(self):
        args = dict(subject="custom", chart_type="bar", title="Gains", unit="%",
                    rows=[dict(label="SPY (S&P 500)", value=9.76)])
        result = render(None, args)
        self.assertEqual(result["report"]["rows"], [["SPY (S&P 500)", 9.76]])
        self.assertIn("SPY (S&P 500)", result["text"])
        with self.assertRaises(ValueError):
            render(None, dict(args, rows=[dict(label="<@someone>", value=1)]))

    def test_single_trend_preserves_dates_and_reference(self):
        args = dict(subject="custom", chart_type="trend", title="Decline", source="Daily", unit="%",
                    rows=[dict(label=f"2026-01-0{i}", value=-i) for i in range(1, 4)],
                    reference=dict(label="Level", value=-2.5))
        result = render(None, args)
        self.assertEqual(result["report"]["reference"], ["Level", -2.5])
        self.assertEqual(result["report"]["rows"][2], ["2026-01-03", -3])
        self.assertIn("Level  -2.5", result["text"])
        for rows in [args["rows"][:2], args["rows"][::-1], args["rows"] * 2]:
            with self.assertRaises(ValueError):
                render(None, dict(args, rows=rows))

    def test_comparison_requires_aligned_dates_and_endpoints(self):
        args = dict(subject="custom", title="Price comparison", unit="%", source="Sample",
                    rows=[dict(label="A", value=2), dict(label="B", value=-3)],
                    history=[dict(date="2026-01-01", first=0, second=0),
                             dict(date="2026-01-02", first=1, second=-2),
                             dict(date="2026-01-03", first=2, second=-3)])
        report = render(None, args)["report"]
        self.assertEqual(report["history"][1], ["2026-01-02", 1, -2])
        for change in [dict(first=7), dict(date="2026-01-02"), dict(date="2026-02-30")]:
            with self.assertRaises(ValueError):
                render(None, dict(args, history=args["history"][:2] + [dict(args["history"][2], **change)]))

    def test_chart_dates_are_attached_to_the_observed_prices(self):
        stock = dict(instrument_id="A", previous_session="2026-12-10", session="2026-12-11",
                     currency="USD", previous_close="100", latest_close="105",
                     move_pct="5", status="within_threshold")
        data = dict(risk={}, cutoff="2026-12-13", results=[stock])
        for subject in ("moves", "intraday"):
            result = render(data, dict(subject=subject))
            for day in ("2026-12-10", "2026-12-11"):
                self.assertIn(day, result["report"]["source"])
                self.assertEqual(result["text"].count(day), 1)
            self.assertNotIn(data["cutoff"], result["report"]["source"])

        data["results"].append(dict(stock, instrument_id="B", previous_session="2026-12-09",
                                    session="2026-12-10"))
        report = render(data, dict(subject="moves"))["report"]
        self.assertIn("2026-12-11", report["rows"][0][0])
        self.assertIn("2026-12-09", report["rows"][1][0])
        self.assertNotIn("2026-12-11", report["rows"][1][0])
