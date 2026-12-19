"""Read one asset across brokerage accounts, with isolated failures per data source."""

import sys
from decimal import Decimal

from read_activity import recent_orders
from read_holdings import crypto_positions, equity_positions, position, quote_prices
from read_portfolio import RobinhoodMCPAuthError, account_identity, amount, now, pages, run
from read_unrealized import verify_basis


def read_holding(client, account, kind, symbol):
    if kind == "crypto":
        raw = crypto_positions(client, account)
        matches = [item for item in raw if item["currency"]["code"].upper() == symbol]
    else:
        raw = equity_positions(client, account)
        matches = [item for item in raw if item["symbol"].upper() == symbol]
    if not matches:
        return None
    positions = [position(kind, symbol, item) for item in matches]
    quantity = sum(Decimal(item["quantity"]) for item in positions)
    if quantity == 0:
        return None

    holding = {"quantity": amount(quantity), "costBasis": None, "marketValue": None, "gain": None, "heldForSell": None}
    if kind == "equity":
        try:
            number = account.get("account_number") or account.get("accountNumber")
            holding["costBasis"] = amount(verify_basis(client, number, {"symbol": symbol, **holding}))
        except RobinhoodMCPAuthError:
            raise
        except Exception:
            pass
    else:
        held = [amount(item.get("quantity_held_for_sell")) for item in matches]
        if all(value is not None for value in held):
            holding["heldForSell"] = amount(sum(Decimal(value) for value in held))
    return holding


def realized_for_symbol(client, account, kind, symbol):
    number = account.get("rhs_account_number")
    if not number:
        raise ValueError("Missing brokerage ID for realized trades")
    args = {"account_number": number, "span": "3month", "asset_classes": [kind]}
    if kind == "equity":
        args["symbol"] = symbol
    trades = pages(client, "get_pnl_trade_history", args, "trades")
    names = {symbol, f"{symbol}-USD", f"{symbol}USD"} if kind == "crypto" else {symbol}
    gains = [amount(trade.get("realized_gain")) for trade in trades if trade["symbol"].upper() in names]
    if None in gains:
        raise ValueError("Invalid realized P&L")
    return amount(sum(Decimal(value) for value in gains))


def read_position(client, accounts, key, kind, symbol):
    output = []
    for account in accounts:
        row = {**account_identity(account, key), "detail": None}
        detail = {"holding": None, "positionAvailable": False, "orders": None, "realized": None, "price": None}
        try:
            detail["holding"] = read_holding(client, account, kind, symbol)
            detail["positionAvailable"] = True
        except RobinhoodMCPAuthError:
            raise
        except Exception:
            pass
        try:
            detail["orders"] = recent_orders(client, account, key, row["id"], kind, symbol)
        except RobinhoodMCPAuthError:
            raise
        except Exception:
            pass
        try:
            detail["realized"] = realized_for_symbol(client, account, kind, symbol)
        except RobinhoodMCPAuthError:
            raise
        except Exception:
            pass
        if detail["positionAvailable"] or detail["orders"] is not None or detail["realized"] is not None:
            row["detail"] = detail
        output.append(row)

    prices = quote_prices(client, [{"kind": kind, "symbol": symbol}])
    price = prices.get((kind, symbol))
    stamp = now()
    for row in output:
        detail = row["detail"]
        if detail is None:
            continue
        detail["price"] = amount(price)
        holding = detail["holding"]
        if holding and price is not None:
            value = Decimal(holding["quantity"]) * price
            holding["marketValue"] = amount(value)
            if holding["costBasis"] is not None:
                holding["gain"] = amount(value - Decimal(holding["costBasis"]))
        row["updatedAt"] = stamp
    return output


if __name__ == "__main__":
    kind, symbol = sys.argv[1:]
    run(lambda client, accounts, key: read_position(client, accounts, key, kind, symbol))
