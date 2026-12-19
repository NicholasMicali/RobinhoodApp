"""Estimate equity unrealized P&L using Robinhood quotes and matched open tax lots."""

from decimal import Decimal

from read_holdings import position, quote_prices
from read_portfolio import RobinhoodMCPAuthError, account_identity, amount, now, pages, run


def verify_basis(client, number, row):
    quantity = Decimal(row["quantity"])
    if quantity <= 0:
        return None
    lots = pages(client, "get_equity_tax_lots", {"account_number": number, "symbol": row["symbol"]}, "tax_lots")
    if not lots:
        return None
    open_quantity = Decimal(0)
    total_basis = Decimal(0)
    for lot in lots:
        values = [amount(lot.get(field)) for field in ("quantity", "cost_per_share", "tax_cost_basis")]
        if None in values:
            return None
        lot_quantity, price, basis = map(Decimal, values)
        if lot_quantity <= 0 or price < 0 or basis < 0:
            return None
        # Permit source rounding in the per-share price plus a cent of lot-level rounding.
        per_share_precision = Decimal("0.5").scaleb(price.as_tuple().exponent)
        tolerance = Decimal("0.01") + lot_quantity * per_share_precision
        if abs(basis - lot_quantity * price) > tolerance:
            return None
        open_quantity += lot_quantity
        total_basis += basis
    return total_basis if open_quantity == quantity else None


def read_unrealized(client, accounts, key):
    output = []
    positions = {}
    for account in accounts:
        row = {**account_identity(account, key), "equities": None}
        output.append(row)
        try:
            number = account.get("account_number") or account.get("accountNumber")
            raw = pages(client, "get_equity_positions", {"account_number": number, "nonzero": True}, "positions")
            equities = [position("equity", item["symbol"], item) for item in raw]
            positions[row["id"]] = (number, [item for item in equities if Decimal(item["quantity"]) != 0])
        except RobinhoodMCPAuthError:
            raise
        except Exception:
            continue

    # Fetch quotes after the lot reads so the current prices are as recent as possible.
    for row in output:
        if row["id"] not in positions:
            continue
        number, holdings = positions[row["id"]]
        row["equities"] = []
        for holding in holdings:
            try:
                basis = verify_basis(client, number, holding)
            except RobinhoodMCPAuthError:
                raise
            except Exception:
                basis = None
            row["equities"].append({**holding, "costBasis": amount(basis)})

    prices = quote_prices(client, [item for account in output for item in account["equities"] or []])
    stamp = now()
    for row in output:
        if row["equities"] is None:
            continue
        for equity in row["equities"]:
            price = prices.get(("equity", equity["symbol"]))
            value = Decimal(equity["quantity"]) * price if price is not None else None
            basis = equity["costBasis"]
            equity["marketValue"] = amount(value)
            equity["gain"] = amount(value - Decimal(basis)) if value is not None and basis is not None else None
        row["updatedAt"] = stamp
    return output


if __name__ == "__main__":
    run(read_unrealized)
