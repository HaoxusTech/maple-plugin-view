"""Read-only Maple renderer. Treat drawing programs as inert data. No network or execution."""

from datetime import datetime
from decimal import Decimal, localcontext
import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from maple_report import report


def safe(value, *, limit=120):
    value = str(value)
    if not value or len(value) > limit or any(c in value for c in "<>|`") or not value.isprintable():
        raise ValueError("Invalid chart label")
    return value


def decimal(value):
    result = Decimal(str(value))
    if not result.is_finite() or abs(result) > 10**14:
        raise ValueError("Invalid value")
    return result


def show(value):
    return format(decimal(value).normalize(), "f")


def chart(title, source, unit, rows, notes=(), kind="bar"):
    rows = [(safe(k), decimal(v)) for k, v in rows]
    if not rows or len(rows) > 200 or len(set(k for k, _ in rows)) != len(rows):
        raise ValueError("Invalid series")
    peak = max(abs(v) for _, v in rows) or Decimal(1)
    lines = [safe(title, limit=160) + " · " + safe(unit)]
    for key, value in rows:
        width = max(1, round(10 * abs(value) / peak)) if value else 0
        lines.append(f"{key}  {'▰' * width}  {show(value)}")
    lines.extend(notes)
    lines.append(safe(source))
    return dict(text="\n".join(lines), report=json.loads(report(title, source, unit, kind, rows)))


def trend(args):
    rows = args["rows"]
    if "history" in args or not 3 <= len(rows) <= 300:
        raise ValueError("Supply one dated series")
    points = []
    previous = ""
    for row in rows:
        day = row["label"]
        if datetime.fromisoformat(day).date().isoformat() != day or day <= previous:
            raise ValueError("Expected increasing observation dates")
        points.append((day, decimal(row["value"])))
        previous = day
    title = safe(args["title"], limit=160)
    source, unit = safe(args["source"]), safe(args["unit"])
    lines = [f"{title} ({unit})", f"{previous}  {show(points[-1][1])}",
             f"From {points[0][0]} · Low {show(min(v for _, v in points))} · High {show(max(v for _, v in points))}"]
    if "reference" in args:
        ref = args["reference"]
        label, value = safe(ref["label"]), decimal(ref["value"])
        points.append((label, value))
        lines.append(f"{label}  {show(value)}")
    data = json.loads(report(title, source, unit, "trend", points))
    if "reference" in args:
        data["reference"] = data["rows"].pop()
    lines.append(source)
    return {"text": "\n".join(lines), "report": data}


def render(data, args):
    kind = args["subject"]
    if kind == "custom" and args.get("chart_type") == "trend":
        return trend(args)
    if "reference" in args:
        raise ValueError("References require a trend")
    if kind == "custom" and "history" in args:
        rows = [(r["label"], r["value"]) for r in args["rows"]]
        source = safe(args["source"])
        result = chart(args["title"], source, args["unit"], rows)
        points = [[p["date"], p["first"], p["second"]] for p in args["history"]]
        if (args["unit"] != "%" or len(rows) != 2 or not 3 <= len(points) <= 300
                or points[0][1:] != [0, 0] or points[-1][1:] != [v for _, v in rows]):
            raise ValueError("Expected two aligned percentage changes")
        previous = ""
        for day, first, second in points:
            if datetime.fromisoformat(day).date().isoformat() != day or day <= previous:
                raise ValueError("Expected increasing dates")
            decimal(first)
            decimal(second)
            previous = day
        result["report"].update(type="comparison", history=points)
        return result
    if kind == "custom":
        return chart(
            args["title"],
            "Supplied figures",
            args["unit"],
            [(r["label"], r["value"]) for r in args["rows"]],
        )
    risk = data["risk"]
    prefix = "Synthetic replay · " if data.get("synthetic") else ""
    estimated = risk.get("basis") == "recorded_units_at_both_closes"
    source = (
        ("Fixed-unit estimate · " if estimated else "")
        + prefix
        + "Syrup · "
        + safe(risk.get("as_of", [data["cutoff"]])[-1])
    )
    positions = {safe(k): decimal(v) for k, v in data.get("position_values", {}).items()}
    if estimated:
        positions = {k: v.quantize(Decimal(".01")) for k, v in positions.items()}
    if any(v < 0 for v in positions.values()):
        raise ValueError("Negative valuation")
    currency = safe(risk.get("currency", "unknown"))
    notice = []
    if kind in ("moves", "intraday", "comparisons"):
        if kind == "intraday":
            notice.append("Hourly prices unavailable. Showing completed sessions.")
        rows, periods = [], []
        for stock in data["results"]:
            name = safe(stock.get("instrument_id") or "Unknown listing")
            if args.get("instrument") and args["instrument"] not in (name, name.split(":")[-1]):
                continue
            if not stock.get("latest_close"):
                notice.append(
                    name + (" closed" if stock["status"] == "closed" else " · price unavailable")
                )
                continue
            if kind == "comparisons":
                cells, gaps = [], []
                for event in stock.get("comparisons", []):
                    for item in event["returns"]:
                        key = safe(event["session"]) + " · " + str(int(item["months"])) + "m"
                        if item["status"] == "observed":
                            cells.append((key, item["return_pct"]))
                        else:
                            gaps.append(
                                key + (" pending" if item["status"] == "pending" else " missing price")
                            )
                if cells:
                    return chart(
                        name + " after similar moves",
                        prefix + "Syrup · " + safe(stock["session"]),
                        "%",
                        cells,
                        gaps,
                    )
                notice.extend(gaps)
                continue
            value = decimal(stock["move_pct"])
            rows.append((name, value))
            periods.append(f"{safe(stock['previous_session'])} \u2013 {safe(stock['session'])}")
            note = "over 5%" if stock["status"] == "material" else "within 5%"
            notice.append(
                f"{name} {safe(stock['currency'])} {show(stock['previous_close'])} → "
                f"{show(stock['latest_close'])} ({note})"
            )
        if rows:
            source = prefix + "Syrup"
            if len(set(periods)) == 1:
                source += " \u00b7 " + periods[0]
            else:
                rows = [(f"{name} ({period})", value)
                        for (name, value), period in zip(rows, periods)]
            return chart("Split-adjusted price moves", source, "%", rows, notice)
        if kind == "moves" and positions and risk["status"] == "observed":
            closed = [
                safe(s["instrument_id"]) + " closed"
                for s in data["results"]
                if s["status"] == "closed" and s["instrument_id"] + " closed" not in notice
            ]
            return chart("Allocation only", source, currency, positions.items(), notice + closed)
        return {"text": "\n".join([prefix + "No matching price comparison.", *notice])}
    if risk["status"] != "observed":
        if risk["status"] == "partial" and risk.get("coverage"):
            coverage = risk["coverage"][-1]
            n = coverage["valued"]
            note = f"Only {n}/{n+len(coverage['missing'])} valued. Whole-portfolio percentages unavailable."
            if positions:
                return chart("Known amounts only", source, currency, positions.items(), [note])
            return {"text": source + " · " + note}
        return {"text": source + " · Portfolio valuation unavailable."}
    if kind in ("sector", "currency"):
        if estimated and kind == "sector":
            return {"text": source + " · Sector classifications unavailable."}
        selected = [r for r in risk["exposures"] if r["dimension"] == kind]
        if not selected:
            return {"text": source + " · Breakdown unavailable."}
        before = safe(risk["as_of"][0][:10])
        notes = [
            "Since "
            + before
            + " · "
            + ", ".join(
                safe(r["name"]) + " " + format(decimal(r["change_pp"]), "+.2f") + " pp"
                for r in selected
            )
        ]
        if any(r["name"] == "Unclassified" for r in selected):
            notes.append("Missing classifications do not establish a sale.")
        if kind == "sector":
            notes.append("The snapshots alone cannot explain the cause.")
        return chart(
            kind.title() + " exposure",
            source,
            "%",
            [(r["name"], r["current_pct"]) for r in selected],
            notes,
        )
    if not positions:
        return {"text": source + " · Position amounts unavailable. Refresh the valuation."}
    total = sum(positions.values())
    if not total:
        return {"text": source + " · No positive valuation available."}
    if kind == "scenario":
        keys = [k for k in positions if args.get("instrument") in (k, k.split(":")[-1])]
        if len(keys) != 1:
            return {"text": "Which holding should I change in this scenario?"}
        shock = decimal(args["percent"])
        if abs(shock) > 100:
            raise ValueError("Invalid scenario")
        delta = (positions[keys[0]] * shock / 100).quantize(Decimal(".01"))
        return chart(
            "Hypothetical " + keys[0] + " " + show(shock) + "%",
            source,
            currency,
            [("Actual", total), ("Scenario", total + delta)],
            [f"Change {show(delta)} ({show(100*delta/total)}%). Other prices and FX fixed."],
        )
    if kind not in ("allocation", "freshness"):
        raise ValueError("Unknown perspective")
    changes = []
    if kind == "freshness":
        changes = [
            "Change since "
            + safe(risk["as_of"][0][:10])
            + " · "
            + ", ".join(
                safe(r["name"]) + " " + format(decimal(r["change_pp"]), "+.2f") + " pp"
                for r in risk["exposures"]
                if r["dimension"] == "holding"
            )
        ]
    return chart("Allocation · total " + show(total), source, currency, positions.items(), changes)


def latest():
    # Both modules are mounted only when enabled. Use the provider's private reader.
    scripts = Path(__file__).resolve().parents[1] / "material-moves" / "scripts"
    if not scripts.is_dir():
        raise ValueError("Provider unavailable")
    sys.path.insert(0, str(scripts))
    from moves import HOME, private_holdings, read_report

    repo = HOME / "syrup" / "holdings.git"
    if not repo.is_dir():
        return None
    revision, document = private_holdings()
    if not document.get("holdings"):
        return None
    directory = HOME / "syrup" / "moves"
    if not directory.exists():
        return {}
    if directory.is_symlink() or directory.parent.is_symlink():
        raise ValueError("Invalid report directory")
    reports = {}
    for path in sorted(directory.iterdir(), reverse=True):
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}-[0-9a-f]{16}", path.name):
            continue
        if reports and next(iter(reports.values()))["local_date"] != path.name[:10]:
            break
        row = read_report(directory, path.name)
        if row["holdings_revision"] == revision and row["mode"] == "completed_session":
            reports[path.name] = row
    # A confirmed recheck shares its parent's cutoff. Keep only the leaves.
    superseded = {row.get("amends") for row in reports.values()}
    reports = [row for name, row in reports.items() if name not in superseded]
    if not reports:
        return {}
    reports.sort(key=lambda x: datetime.fromisoformat(x["cutoff"]), reverse=True)
    if len(reports) > 1 and reports[0]["cutoff"] == reports[1]["cutoff"]:
        return {}
    return reports[0]


def main(args):
    if args["subject"] == "canvas":
        # Pass a drawing body as data. The renderer has no reason to execute it.
        report = {key: args[key] for key in ("title", "summary", "source", "program")}
        if "data" in args:
            report["data"] = args["data"]
        return {"text": args["summary"], "report": dict(report, type="canvas")}
    data = None
    if args["subject"] != "custom":
        data = latest()
        if data is None:
            return {
                "text": "Which investments do you own, and how many shares or what percentage of each?"
            }
        if not data:
            return {
                "text": "No current report matches the saved holdings. Please refresh before using the chart."
            }
    with localcontext() as context:
        context.prec = 120
        response = render(data, args)
    if data:
        from moves import private_holdings

        if private_holdings()[0] != data["holdings_revision"]:
            return {"text": "The holdings changed. The chart needs a new valuation."}
    if len(response["text"]) > 1024:
        raise ValueError("Use a smaller chart")
    return response


if __name__ == "__main__":
    print(json.dumps(main(json.load(sys.stdin)), allow_nan=False))
