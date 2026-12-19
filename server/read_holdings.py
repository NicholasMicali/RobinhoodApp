"""Fetch open share and crypto positions and use Robinhood quotes to value them."""

from decimal import Decimal

from read_portfolio import RobinhoodMCPAuthError, account_identity, amount, now, pages, run


def equity_positions(client, account):
    number = account.get("account_number") or account.get("accountNumber")
    return pages(client, "get_equity_positions", {"account_number": number, "nonzero": True}, "positions")


def crypto_positions(client, account):
    if rhs_number := account.get("rhs_account_number"):
        return pages(client, "get_crypto_positions", {"rhs_account_number": rhs_number}, "results")
    if account.get("rhc_account_number"):
        raise ValueError("Missing linked brokerage ID")
    return []


def positions(client, account):
    rows = [position("equity", item["symbol"], item) for item in equity_positions(client, account)]
    rows.extend(position("crypto", item["currency"]["code"], item) for item in crypto_positions(client, account))
    return [row for row in rows if Decimal(row["quantity"]) != 0]


def position(kind, symbol, item):
    quantity = amount(item["quantity"])
    if quantity is None or not isinstance(symbol, str) or not symbol.strip():
        raise ValueError("Invalid position")
    return {"kind": kind, "symbol": symbol.strip().upper(), "quantity": quantity}


def quote_prices(client, rows):
    prices = {}
    for kind in ("equity", "crypto"):
        symbols = sorted({row["symbol"] for row in rows if row["kind"] == kind})
        for offset in range(0, len(symbols), 20):
            batch = symbols[offset:offset + 20]
            requested = batch if kind == "equity" else [f"{symbol}-USD" for symbol in batch]
            try:
                quotes = client.call_tool(f"get_{kind}_quotes", {"symbols": requested})["data"]["results"]
                for result in quotes:
                    symbol = result["symbol"].upper()
                    if kind == "equity":
                        quote = result.get("quote") or {}
                        value = quote.get("last_trade_price")
                    else:
                        symbol = symbol.removesuffix("-USD") if symbol.endswith("-USD") else symbol.removesuffix("USD")
                        value = result.get("mark_price")
                    price = amount(value)
                    if symbol in batch and price is not None and Decimal(price) > 0:
                        prices[kind, symbol] = Decimal(price)
            except RobinhoodMCPAuthError:
                raise
            except Exception:
                # Positions remain usable when a batch of quotes is unavailable.
                continue
    return prices


def read_holdings(client, accounts, key):
    output = []
    for account in accounts:
        row = {**account_identity(account, key), "positions": None}
        try:
            row["positions"] = positions(client, account)
        except RobinhoodMCPAuthError:
            raise
        except Exception:
            pass
        output.append(row)

    prices = quote_prices(client, [position for account in output for position in account["positions"] or []])
    timestamp = now()
    for account in output:
        if account["positions"] is None:
            continue
        for position in account["positions"]:
            price = prices.get((position["kind"], position["symbol"]))
            value = Decimal(position["quantity"]) * price if price is not None else None
            position["marketValue"] = amount(value)
        account["updatedAt"] = timestamp
    return output


if __name__ == "__main__":
    run(read_holdings)
