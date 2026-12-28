"""Emit a complete Maple View report from already authorized source rows."""
import json
from decimal import Decimal


def report(title, source, unit, kind, rows):
    values = []
    for name, amount in rows:
        exact = Decimal(str(amount))
        number = float(exact)
        if not exact.is_finite() or abs(exact) > 10**14 or Decimal(str(number)) != exact:
            raise ValueError("Use text for values outside chart precision")
        values.append([name, number])
    return json.dumps(dict(title=title, source=source, unit=unit, type=kind, rows=values),
                      allow_nan=False)
