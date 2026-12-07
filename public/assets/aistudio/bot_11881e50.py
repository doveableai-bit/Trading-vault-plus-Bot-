"""
Crypto Bot v2 (CCXT) - runs on your Windows PC, no VPS.
Default = PAPER mode (no real money, no API keys needed).
Dashboard: http://127.0.0.1:8080
Every order is saved in bot_data.json (bot remembers after restart).
"""
import os, re, json, time, threading, secrets, urllib.request, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
import ccxt

CFG = {"exchange": "binance", "mode": "paper", "testnet": True,
       "timeframe": "15m", "poll_sec": 10, "port": 8080, "min_usdt": 5.0}
LIVE = CFG["mode"] == "live"
ex = getattr(ccxt, CFG["exchange"])({
    "apiKey": os.getenv("API_KEY"), "secret": os.getenv("API_SECRET"),
    "enableRateLimit": True})
if LIVE and CFG["testnet"]:
    ex.set_sandbox_mode(True)

HERE = os.path.dirname(os.path.abspath(__file__))
FILE = os.path.join(HERE, "bot_data.json")
SET = {"browser": True, "voice": True, "tg_token": "", "tg_chat": "", "ntfy": "",
       "per": 10.0, "profit": 1.0}
DB = {"next": 1, "orders": [], "chat": [], "watches": [], "tasks": [],
      "pending": None, "settings": SET}
lock = threading.RLock()
TOKEN = secrets.token_hex(8)
ACTIVE = ("WAITING", "HOLDING")
KEYS = ("symbol", "per", "budget", "total", "target_pct", "stop_pct",
        "entry", "limit", "rsi_below", "repeat", "src")


def save():
    with open(FILE, "w") as f:
        json.dump(DB, f, indent=1)


def note(o, m):
    o["notes"] = (o["notes"] + [time.strftime("%d %H:%M:%S ") + m])[-20:]
    print(f"#{o['id']} {o['symbol']} {m}")


def rsi(c, n=14):
    g = l = 0.0
    for i in range(1, n + 1):
        d = c[i] - c[i - 1]; g += max(d, 0); l += max(-d, 0)
    g /= n; l /= n
    for i in range(n + 1, len(c)):
        d = c[i] - c[i - 1]
        g = (g * (n - 1) + max(d, 0)) / n
        l = (l * (n - 1) + max(-d, 0)) / n
    return 100.0 if l == 0 else 100 - 100 / (1 + g / l)


def scan(q):
    f = lambda k, d: float(q[k][0]) if q.get(k) and q[k][0] != "" else d
    vmin, vmax = f("vmin", 0), f("vmax", 1e18)
    pmin, pmax = f("pmin", 0), f("pmax", 1e18)
    cmin, cmax = f("cmin", -1e9), f("cmax", 1e9)
    rmin, rmax = f("rmin", 0), f("rmax", 100)
    rows = []
    for s, t in ex.fetch_tickers().items():
        if not s.endswith("/USDT") or not t.get("last"):
            continue
        v, p, c = t.get("quoteVolume") or 0, t["last"], t.get("percentage") or 0
        if vmin <= v <= vmax and pmin <= p <= pmax and cmin <= c <= cmax:
            rows.append({"symbol": s, "price": p, "vol_usdt": round(v), "chg_pct": round(c, 2)})
    key = {"volume": "vol_usdt", "change": "chg_pct", "price": "price"}.get(
        q.get("sort", ["volume"])[0], "vol_usdt")
    rows = sorted(rows, key=lambda r: r[key], reverse=True)[:int(f("topn", 15))]
    for r in rows:
        try:
            r["rsi"] = round(rsi([x[4] for x in ex.fetch_ohlcv(r["symbol"], CFG["timeframe"], limit=100)]), 1)
        except Exception:
            r["rsi"] = None
    rows = [r for r in rows if r["rsi"] is not None and rmin <= r["rsi"] <= rmax]
    for r in rows:
        r["signal"] = "OVERSOLD (buy zone)" if r["rsi"] < 30 else "OVERBOUGHT" if r["rsi"] > 70 else "neutral"
    return rows


def new_order(p, seq=1):
    o = {"id": DB["next"], "state": "WAITING", "seq": seq, "buy": None, "qty": 0,
         "target": None, "sell_id": None, "exit": None, "profit_pct": None, "now": None,
         "created": time.strftime("%Y-%m-%d %H:%M:%S"), "notes": [], **p}
    DB["next"] += 1
    DB["orders"].append(o)
    note(o, f"created: {p['per']} USDT, entry={p['entry']}, target {p['target_pct']}%")
    return o


def place_sell(o):
    o["target"] = o["buy"] * (1 + o["target_pct"] / 100)
    if LIVE:
        p = float(ex.price_to_precision(o["symbol"], o["target"]))
        o["sell_id"] = ex.create_limit_sell_order(o["symbol"], o["qty"], p)["id"]
    note(o, f"SELL target {o['target']:.6g} ({o['target_pct']}%)")


def buy(o, px):
    sym, qty, fill = o["symbol"], o["per"] / px, px
    if LIVE:
        qty = float(ex.amount_to_precision(sym, qty))
        r = ex.create_order(sym, "market", "buy", qty)
        fill, qty = r.get("average") or px, r.get("filled") or qty
    o.update(buy=fill, qty=qty, state="HOLDING")
    note(o, f"BUY {qty:.6f} @ {fill} ({'LIVE' if LIVE else 'PAPER'})")
    notify(f"🟢 Order #{o['id']} {sym} buy ho gaya @ {fill:.6g} ({o['per']} USDT)")
    place_sell(o)


def finish(o, exit_px, why):
    o.update(exit=exit_px, state="DONE", closed=time.strftime("%Y-%m-%d %H:%M:%S"),
             profit_pct=round((exit_px / o["buy"] - 1) * 100, 2))
    note(o, f"{why}: profit {o['profit_pct']}%")
    if why == "TARGET HIT":
        notify(f"🎉 Mubarak ho sir! Order #{o['id']} {o['symbol']} {o['profit_pct']}% profit par "
               f"close ho gaya (+{o['per'] * o['profit_pct'] / 100:.2f} USDT)", "profit")
    else:
        notify(f"⚠️ Order #{o['id']} {o['symbol']} stop loss par close ({o['profit_pct']}%)", "warn")
    if why == "TARGET HIT" and (o["repeat"] or o["seq"] < o["total"]):
        new_order({k: o.get(k, "") for k in KEYS}, o["seq"] + 1)   # next order only after this one is done


def step(o):
    sym = o["symbol"]
    px = o["now"] = ex.fetch_ticker(sym)["last"]
    if o["state"] == "WAITING":
        e = o["entry"]
        if e == "market":
            go = True
        elif e == "limit":
            go = px <= o["limit"]
        else:
            go = rsi([x[4] for x in ex.fetch_ohlcv(sym, CFG["timeframe"], limit=100)]) < o["rsi_below"]
        if go:
            buy(o, px)
    elif o["state"] == "HOLDING":
        sl = o["stop_pct"]
        if sl and px <= o["buy"] * (1 - sl / 100):
            if LIVE:
                ex.cancel_order(o["sell_id"], sym)
                ex.create_order(sym, "market", "sell", o["qty"])
            finish(o, px, "STOP LOSS")
        elif LIVE:
            if ex.fetch_order(o["sell_id"], sym)["status"] == "closed":
                finish(o, o["target"], "TARGET HIT")
        elif px >= o["target"]:
            finish(o, o["target"], "TARGET HIT")


def cancel(o):
    if o["state"] not in ACTIVE:
        raise ValueError("order already closed")
    held = o["state"] == "HOLDING"
    if held and LIVE and o["sell_id"]:
        ex.cancel_order(o["sell_id"], o["symbol"])
    o["state"] = "CANCELLED"
    o["closed"] = time.strftime("%Y-%m-%d %H:%M:%S")
    note(o, "CANCELLED" + (" (sell order cancelled, coins are still in your wallet)" if held else ""))


def set_target(o, pct):
    if o["state"] not in ACTIVE or pct <= 0:
        raise ValueError("cannot update this order")
    if o["state"] == "HOLDING" and LIVE and o["sell_id"]:
        ex.cancel_order(o["sell_id"], o["symbol"])   # cancel first, so no double order
    o["target_pct"] = pct
    if o["state"] == "HOLDING":
        place_sell(o)
    else:
        note(o, f"target changed to {pct}%")


def make(q):
    g = lambda k, d="": q.get(k, [d])[0]
    per = float(g("per", 10)); bud = float(g("bud", per) or per)
    p = {"symbol": g("symbol"), "per": per, "budget": bud, "total": max(int(g("cnt", 1) or 1), 1),
         "target_pct": float(g("tg", 1.5)), "stop_pct": float(g("sl", 0) or 0),
         "entry": g("en", "market"), "limit": float(g("lp", 0) or 0),
         "rsi_below": float(g("rs", 30) or 30), "repeat": g("rep") == "1", "src": g("src")}
    if per < CFG["min_usdt"]: raise ValueError(f"minimum {CFG['min_usdt']} USDT per order")
    if per > bud: raise ValueError("USDT per order cannot be more than max budget")
    if p["target_pct"] <= 0: raise ValueError("target % must be above 0")
    if p["entry"] not in ("market", "limit", "signal"): raise ValueError("bad entry")
    if p["entry"] == "limit" and p["limit"] <= 0: raise ValueError("enter limit price")
    if p["symbol"] not in ex.load_markets(): raise ValueError("unknown coin")
    return p


def info(sym):
    k = ex.fetch_ohlcv(sym, CFG["timeframe"], limit=100)
    c = [x[4] for x in k]
    r, sup = rsi(c), min(x[3] for x in k[-50:])
    return {"price": c[-1], "rsi": round(r, 1), "support": sup, "tf": CFG["timeframe"],
            "zone": r < 30 or c[-1] <= sup * 1.01}


def bulk(op, ids, pct=0.0):
    done, bad = 0, []
    for i in ids:
        o = next((x for x in DB["orders"] if x["id"] == i), None)
        try:
            if not o:
                raise ValueError("not found")
            if op == "cancel":
                cancel(o)
            elif op == "target":
                set_target(o, pct)
            elif op == "delete":
                if o["state"] in ACTIVE:
                    raise ValueError("active order, pehle cancel karein")
                DB["orders"].remove(o)
            done += 1
        except Exception as e:
            bad.append(f"#{i}: {e}")
    return {"ok": done, "errors": bad}


def loop():
    while True:
        with lock:
            for o in [x for x in DB["orders"] if x["state"] in ACTIVE]:
                try:
                    step(o)
                except Exception as e:
                    note(o, "ERROR (will retry): " + str(e)[:120])
            check_watches()
            save()
        time.sleep(CFG["poll_sec"])


ALIAS = {"bitcoin": "BTC", "ethereum": "ETH", "solana": "SOL", "ripple": "XRP", "cardano": "ADA",
         "dogecoin": "DOGE", "polkadot": "DOT", "chainlink": "LINK", "litecoin": "LTC",
         "stellar": "XLM", "avalanche": "AVAX", "tron": "TRX", "binance": "BNB", "matic": "POL"}
STOP = set("""invest usdt profit trade trades one market limit buy ok okay sir scan coin coins search
kro karo kar karna krna ma mein me ka ki ko se aur and stop loss sl price at for the new aj aaj each per
pr par ya or jab jb mile milee to inform dena do de hai ha sell take taken order cancel status list help
hi yes han haan point bata batao banao bana dekho dekh name naam tasks task of in on a kitni mujhe mujy
please pls hello""".split())
HELP = ("Examples:\n• SOL invest 7 USDT one trade profit 5%\n• Solusdt ma buy point search kro\n"
        "• ok buy (ya: ok buy 2%)\n• aj 5 coins search kro each 5 USDT 5%\n• coin scan kro 5 USDT 1%\n"
        "• order 2 ka status  |  order 3 profit 2%  |  cancel order 3 (confirm poochta hai)\n"
        "• scan 100 coins for buy  |  10 rsi wale coin search kro\n"
        "• btcusdt chart kholo  |  btcusdt buy zone mein kab jayega\n• BTCusdt market buy  |  status")


def tg(method, **data):
    req = urllib.request.Request(f"https://api.telegram.org/bot{SET['tg_token']}/{method}",
                                 data=json.dumps(data).encode(), headers={"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=35))


def push(msg):
    def run():
        try:
            if SET["tg_token"] and SET["tg_chat"]:
                tg("sendMessage", chat_id=SET["tg_chat"], text=msg)
            if SET["ntfy"]:
                urllib.request.urlopen(urllib.request.Request(
                    "https://ntfy.sh/" + SET["ntfy"], data=msg.encode(),
                    headers={"Title": "Crypto Bot"}), timeout=10)
        except Exception as e:
            print("push error:", e)
    threading.Thread(target=run, daemon=True).start()


def chat_add(who, text, alert=False, chart=None):
    c = DB["chat"]
    c.append({"id": c[-1]["id"] + 1 if c else 1, "who": who, "text": text, "alert": alert, "chart": chart})
    DB["chat"] = c[-200:]


def notify(msg, kind="info"):
    chat_add("bot", msg, kind in ("profit", "signal", "warn"))
    push(msg)


def resolve(w, online):
    w = re.sub(r"/?usdt$", "", w)
    if not w:
        return None
    s = ALIAS.get(w, w.upper()) + "/USDT"
    if s in ex.load_markets():
        return s
    if online:   # unknown name: search CoinGecko (free, no key), keep only coins listed on the exchange
        try:
            d = json.load(urllib.request.urlopen(
                "https://api.coingecko.com/api/v3/search?query=" + urllib.parse.quote(w), timeout=10))
            for c in d.get("coins", [])[:3]:
                if c["symbol"].upper() + "/USDT" in ex.load_markets():
                    return c["symbol"].upper() + "/USDT"
        except Exception:
            pass
    return None


def find_coin(t):
    tries = 0
    for w in re.findall(r"[a-z/]{2,}", t):
        if w in STOP:
            continue
        c = resolve(w, tries < 2)
        tries += 1
        if c:
            return c
        if tries >= 3:
            break


def parse(t):
    p = {}
    m = re.search(r"(?:stop\s*loss|stop|sl)\s*(\d+(?:\.\d+)?)", t)
    if m:
        p["sl"] = float(m[1]); t = t.replace(m[0], " ")
    for k, pat in (("per", r"(\d+(?:\.\d+)?)\s*usdt|invest\s*(\d+(?:\.\d+)?)"),
                   ("profit", r"(\d+(?:\.\d+)?)\s*%|profit\s*(\d+(?:\.\d+)?)"),
                   ("n", r"(\d+)\s*coins?"), ("trades", r"(\d+|one)\s*trades?"),
                   ("rsi", r"rsi\s*(?:below|under|=)?\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*rsi"),
                   ("limit", r"\b(?:limit|price|at)\s*(\d+(?:\.\d+)?)|@\s*(\d+(?:\.\d+)?)")):
        m = re.search(pat, t)
        if m:
            v = next(x for x in m.groups() if x)
            p[k] = 1 if v == "one" else float(v) if k in ("per", "profit", "limit", "rsi") else int(v)
    p["market"], p["islimit"] = "market" in t, "limit" in t
    return p


def place(op, entry, limit=0.0):
    if op["per"] < CFG["min_usdt"]:
        return f"Minimum {CFG['min_usdt']} USDT per order chahiye."
    if op["pct"] is None:
        DB["pending"] = {"kind": "profit", "p": op, "entry": entry, "limit": limit}
        return "Kitna profit % par sell karun? (jaise 2%)"
    o = new_order({"symbol": op["symbol"], "per": op["per"], "budget": op["per"],
                   "total": op.get("trades", 1), "target_pct": op["pct"], "stop_pct": op.get("sl", 0.0),
                   "entry": entry, "limit": limit, "rsi_below": 30, "repeat": False})
    DB["pending"] = None
    return (f"Ok sir ✅ Order #{o['id']}: {op['symbol']} {op['per']} USDT, {entry}"
            f"{' @ ' + str(limit) if entry == 'limit' else ''}, profit {op['pct']}%")


def route(op, p):   # market / limit decision; asks if the user did not say
    if "limit" in p:
        return place(op, "limit", p["limit"])
    if p["market"]:
        return place(op, "market")
    if p["islimit"]:
        DB["pending"] = {"kind": "price", "p": op}
        return "Limit: kitni price par buy karun?"
    DB["pending"] = {"kind": "entry", "p": op}
    return (f"{op['symbol']}: {op['per']} USDT. Market par buy karun ya Limit par? "
            "(Limit ho to price bhi likhein)")


def status():
    act = [o for o in DB["orders"] if o["state"] in ACTIVE]
    s = f"Active orders: {len(act)}\n" + "\n".join(
        f"#{o['id']} {o['symbol']} {o['state']} {o['per']} USDT @ {o['target_pct']}%" for o in act)
    s += "\nWatching: " + (", ".join(w["symbol"] for w in DB["watches"] if w["state"] == "WATCHING") or "-")
    s += "\nTasks: " + ("; ".join(f"#{k['id']} {k['n']} coins x {k['per']} USDT @ {k['pct']}% ({k['date']})"
                                  for k in DB["tasks"][-5:]) or "-")
    return s


def handle_old(text):
    t = text.lower().strip()
    p = parse(t)
    per, pct, sl = p.get("per", SET["per"]), p.get("profit", SET["profit"]), p.get("sl", 0.0)
    pend = DB["pending"]
    find = lambda i: next(o for o in DB["orders"] if o["id"] == int(i))
    m = re.search(r"cancel\s*(?:order)?\s*#?(\d+)", t)
    if m:
        cancel(find(m[1])); return f"Ok sir ✅ Order #{m[1]} cancel."
    m = re.search(r"order\s*#?(\d+).*?(\d+(?:\.\d+)?)\s*%", t)
    if m:
        set_target(find(m[1]), float(m[2])); return f"Ok sir ✅ Order #{m[1]} ka profit ab {m[2]}% hai."
    if re.fullmatch(r"(help|hi|hello|\?)", t):
        return HELP
    if re.search(r"\b(tasks?|status|list)\b", t):
        return status()
    if pend and pend["kind"] == "entry" and (p["market"] or p["islimit"] or "limit" in p):
        if "profit" in p:
            pend["p"]["pct"] = p["profit"]
        return route(pend["p"], p)
    if pend and pend["kind"] == "price" and re.search(r"\d", t):
        return place(pend["p"], "limit", float(re.search(r"\d+(?:\.\d+)?", t)[0]))
    if pend and pend["kind"] == "buy" and re.search(r"\b(ok|okay|yes|han|haan|buy)\b", t) and "search" not in t:
        q = dict(pend["p"])
        q.update({k2: p[k1] for k1, k2 in (("per", "per"), ("profit", "pct"), ("sl", "sl")) if k1 in p})
        return place(q, "market")
    coin = find_coin(t)
    if coin and re.search(r"search|buy point|inform|alert|bata|dhoond|dekh", t) and "invest" not in t:
        DB["watches"].append({"id": len(DB["watches"]) + 1, "symbol": coin, "per": per, "pct": pct,
                              "sl": sl, "state": "WATCHING"})
        return (f"Ok sir ✅ {coin} ka buy point (RSI < 30) dekh raha hun. Mil jaye to notification dunga, "
                f"phir 'ok buy' likhna (default profit {pct}%).")
    if coin:
        return route({"symbol": coin, "per": per, "pct": p.get("profit"), "sl": sl, "trades": p.get("trades", 1)}, p)
    if "n" in p or re.search(r"scan|search|coin", t):
        rows = sorted(scan({"topn": ["20"], "sort": ["volume"]}), key=lambda r: r["rsi"])
        if not rows:
            return "Abhi koi coin nahi mila, thori dair baad try karein."
        if "n" in p:
            rows, ids = rows[:p["n"]], []
            for r in rows:
                o = new_order({"symbol": r["symbol"], "per": per, "budget": per, "total": 1, "target_pct": pct,
                               "stop_pct": sl, "entry": "market", "limit": 0.0, "rsi_below": 30, "repeat": False})
                ids.append(o["id"])
            DB["tasks"].append({"id": len(DB["tasks"]) + 1, "n": p["n"], "per": per, "pct": pct,
                                "orders": ids, "date": time.strftime("%Y-%m-%d")})
            return (f"Ok sir ✅ {len(ids)} coins par market order ({per} USDT, profit {pct}% each): "
                    + ", ".join(f"#{i} {r['symbol']} (RSI {r['rsi']})" for i, r in zip(ids, rows)))
        b = rows[0]
        DB["pending"] = {"kind": "buy", "p": {"symbol": b["symbol"], "per": per, "pct": pct, "sl": sl}}
        return (f"Ok sir ✅ Best candidate: {b['symbol']} price {b['price']}, RSI {b['rsi']}. "
                f"{per} USDT, profit {pct}% par buy karun? 'ok buy' likhein.")
    return "Samajh nahi aya. 'help' likhein."


CARD = None
STOP.update("""rsi wale wala wali zone chart graph kholo khol open show dikhao dikha watch lagao laga band hata
delete remove khatam no nahi nhi na kya hua complete holding""".split())
TV = {"binance": "BINANCE", "bybit": "BYBIT", "kucoin": "KUCOIN", "okx": "OKX"}
TF = {"1m": "1", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "4h": "240", "1d": "D"}


def order_info(o):
    try:
        px = ex.fetch_ticker(o["symbol"])["last"]
    except Exception:
        px = o.get("now") or o["buy"] or 0
    st = {"WAITING": "buy ka intezar (abhi buy nahi hua)", "HOLDING": "HOLDING (buy ho gaya, sell target ka intezar)",
          "DONE": "COMPLETE ✅", "CANCELLED": "CANCELLED"}[o["state"]]
    s = (f"Order #{o['id']} {o['symbol']}: {st}\nBanaya: {o['created']}\n"
         f"Specs: {o['per']} USDT, entry {o['entry']}" + (f" @ {o['limit']}" if o["entry"] == "limit" else "")
         + f", target {o['target_pct']}%, stop loss {o['stop_pct'] or 'nahi'}, "
         + f"plan {'repeat' if o['repeat'] else str(o['seq']) + '/' + str(o['total'])}")
    if o["buy"]:
        done = o["state"] == "DONE"
        ref = o["exit"] if done else px
        d = (ref / o["buy"] - 1) * 100
        s += (f"\nBuy price {o['buy']:.6g}, {'exit' if done else 'ab'} {ref:.6g} → "
              f"{abs(d):.2f}% {'upar (profit)' if d >= 0 else 'neeche (loss)'}")
        if o["state"] == "HOLDING" and px:
            s += f"\nTarget {o['target']:.6g} (abhi se {(o['target'] / px - 1) * 100:.2f}% door)"
    elif o["state"] == "WAITING":
        s += f"\nAbhi price {px:.6g}" + (f", limit {o['limit']} tak girne ka intezar" if o["entry"] == "limit" else "")
    return s + "\nLast: " + (o["notes"][-1] if o["notes"] else "-")


def zone(sym):
    k = ex.fetch_ohlcv(sym, CFG["timeframe"], limit=100)
    c = [x[4] for x in k]
    px, r = c[-1], rsi(c)
    sup = min(x[3] for x in k[-50:])
    lo, hi = px * 0.3, px
    for _ in range(40):   # price where RSI would be 30 if the next candle closes there
        mid = (lo + hi) / 2
        if rsi(c + [mid]) > 30:
            hi = mid
        else:
            lo = mid
    inz = r < 30 or px <= sup * 1.01
    s = f"{sym} ({CFG['timeframe']}): price {px:.6g}, RSI {r:.1f}\n"
    s += "✅ Abhi buy zone mein hai." if inz else "⏳ Abhi buy zone mein nahi."
    if r >= 30:
        s += f"\nRSI 30 ke liye agli candle ~{hi:.6g} par close honi chahiye ({(hi / px - 1) * 100:.1f}%)."
    s += f"\nSupport (pichle 50 candles ka low): {sup:.6g} ({(sup / px - 1) * 100:.1f}%)."
    if inz:
        DB["pending"] = None
        return s + "\nBuy ke liye likhein, jaise: 'btcusdt market buy'."
    DB["pending"] = {"kind": "watch", "symbol": sym}
    return s + "\nKab pahunche ga, ye koi pakka nahi bata sakta. Notification chahiye to 'watch lagao' likhein."


def bg_scan(n, rmax):
    def run():
        try:
            rows = sorted(scan({"topn": [str(n)], "sort": ["volume"]}), key=lambda r: r["rsi"])
            if rmax is None:
                head, show = "Sab se low RSI (buy ke qareeb):", rows[:15]
            else:
                show = [r for r in rows if r["rsi"] <= rmax][:15]
                head = f"RSI ≤ {rmax:g}: {len(show)} coins" if show else f"RSI ≤ {rmax:g} wala koi coin nahi. Sab se low RSI wale:"
                show = show or rows[:5]
            msg = (f"📊 {len(rows)} coins scan ({CFG['timeframe']} candles)\n{head}\n" + "\n".join(
                f"{i}. {r['symbol']}  {r['price']:.6g}  RSI {r['rsi']}{' 📉' if r['rsi'] < 30 else ''}"
                for i, r in enumerate(show, 1)) + "\nChart: 'BTCusdt chart kholo' | Buy: 'BTCusdt market buy'")
        except Exception as e:
            msg = "Scan error: " + str(e)
        with lock:
            notify(msg)
            save()
    threading.Thread(target=run, daemon=True).start()


def handle(text):
    global CARD
    t = text.lower().strip()
    p = parse(t)
    pend = DB["pending"]
    get = lambda i: next((o for o in DB["orders"] if o["id"] == int(i)), None)
    if pend and pend["kind"] == "cancel":
        if re.search(r"\b(yes|haan|han|y)\b", t):
            o = get(pend["id"]); DB["pending"] = None
            cancel(o)
            return f"Ok sir ✅ Order #{o['id']} {o['symbol']} cancel ho gaya." + (
                " Sell order cancel hua, coins wallet mein hain." if pend["held"] else "")
        if re.search(r"\b(no|nahi|nhi|na)\b", t):
            DB["pending"] = None
            return "Ok sir, order cancel nahi kiya."
    num = re.search(r"(?:order\s*(?:no\.?|number|num)?|cancel)\s*#?(\d+)", t)
    if pend and pend["kind"] == "profit" and not num and re.search(r"\d", t):
        pend["p"]["pct"] = float(re.search(r"\d+(?:\.\d+)?", t)[0])
        return place(pend["p"], pend["entry"], pend["limit"])
    if pend and pend["kind"] == "watch" and re.search(r"\b(watch|yes|haan|han|ok|lagao|laga)\b", t):
        s = pend["symbol"]; DB["pending"] = None
        DB["watches"].append({"id": len(DB["watches"]) + 1, "symbol": s, "per": SET["per"],
                              "pct": SET["profit"], "sl": 0.0, "state": "WATCHING"})
        return f"Ok sir ✅ {s} par watch lag gaya, RSI 30 se neeche aate hi notification dunga."
    if num:
        o = get(num[1])
        if not o:
            return f"Order #{num[1]} nahi mila."
        if re.search(r"cancel|band|hata|delete|remove|khatam", t):
            if o["state"] not in ACTIVE:
                return order_info(o) + "\n(Ye order pehle se band hai.)"
            held = o["state"] == "HOLDING"
            DB["pending"] = {"kind": "cancel", "id": o["id"], "held": held}
            return (order_info(o) + "\n\nIs order ko cancel karun? 'yes cancel' likhein (ya 'no')."
                    + (" Sell order cancel hoga, coins wallet mein rahenge." if held else ""))
        if "profit" in p:
            set_target(o, p["profit"])
            return f"Ok sir ✅ Order #{o['id']} ka profit ab {p['profit']:g}% hai."
        return order_info(o)
    if re.search(r"chart|graph", t):
        c = find_coin(t)
        if not c:
            return "Kis coin ka chart? Jaise: BTCusdt chart kholo"
        tv = TV.get(CFG["exchange"], CFG["exchange"].upper()) + ":" + c.replace("/", "")
        CARD = {"sym": tv, "tf": TF.get(CFG["timeframe"], "15")}
        return f"📈 {c} chart tayyar hai, neeche button dabayein.\n(Telegram: https://www.tradingview.com/chart/?symbol={tv})"
    if "zone" in t:
        c = find_coin(t)
        if c:
            return zone(c)
    if "rsi" in p or ("n" in p and "per" not in p):
        if not find_coin(t):
            n = min(p.get("n", 100), 100)
            bg_scan(n, p.get("rsi"))
            return f"Ok sir ✅ {n} coins scan ho rahe hain, thori dair mein list chat mein aa jayegi."
    return handle_old(text)


def converse(text):
    global CARD
    chat_add("me", text)
    try:
        r = handle(text)
    except Exception as e:
        r = "Error: " + str(e)
    chat_add("bot", r, chart=CARD)
    CARD = None
    save()
    return r


def check_watches():
    for w in DB["watches"]:
        if w["state"] != "WATCHING":
            continue
        try:
            c = [x[4] for x in ex.fetch_ohlcv(w["symbol"], CFG["timeframe"], limit=100)]
            r = rsi(c)
            if r < 30:
                w["state"] = "ALERTED"
                DB["pending"] = {"kind": "buy", "p": {"symbol": w["symbol"], "per": w["per"],
                                                      "pct": w["pct"], "sl": w["sl"]}}
                notify(f"📉 {w['symbol']} buy point mil gaya! Price {c[-1]}, RSI {r:.0f}. "
                       f"'ok buy' likhein ({w['per']} USDT, profit {w['pct']}%).", "signal")
        except Exception as e:
            print("watch error:", e)


def set_settings(q):
    g = lambda k: q.get(k, [None])[0]
    for k in ("tg_token", "tg_chat", "ntfy"):
        if g(k):
            SET[k] = g(k).strip()
    for k in ("browser", "voice"):
        if g(k) is not None:
            SET[k] = g(k) == "1"
    for k in ("per", "profit"):
        if g(k):
            SET[k] = float(g(k))


def tg_loop():
    off = 0
    while True:
        if not SET["tg_token"]:
            time.sleep(5)
            continue
        try:
            for u in tg("getUpdates", offset=off, timeout=20).get("result", []):
                off = u["update_id"] + 1
                m = u.get("message") or {}
                cid, txt = str(m.get("chat", {}).get("id", "")), m.get("text")
                if not txt:
                    continue
                if cid == SET["tg_chat"]:
                    with lock:
                        reply = converse(txt)
                    tg("sendMessage", chat_id=cid, text=reply)
                else:
                    tg("sendMessage", chat_id=cid, text=f"Your chat ID: {cid}. Dashboard Settings mein ye ID daal dein.")
        except Exception as e:
            print("Telegram error:", e)
            time.sleep(5)




class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def out(self, body, ct, code=200):
        self.send_response(code)
        self.send_header("Content-Type", ct + "; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if u.path == "/":
            with open(os.path.join(HERE, "dashboard.html"), encoding="utf-8") as f:
                return self.out(f.read().replace("__K__", TOKEN).encode(), "text/html")
        if q.get("k") != [TOKEN]:
            return self.out(b"{}", "application/json", 403)
        try:
            if u.path == "/scan":
                r = scan(q)
            else:
                with lock:
                    find = lambda: next(o for o in DB["orders"] if o["id"] == int(q["id"][0]))
                    if u.path == "/api":
                        r = {"orders": DB["orders"], "mode": CFG["mode"], "chat": DB["chat"][-60:],
                             "settings": {**SET, "tg_token": bool(SET["tg_token"])}}
                    elif u.path == "/new":
                        o = new_order(make(q))
                        px = ex.fetch_ticker(o["symbol"])["last"]
                        notify(f"📝 Order #{o['id']} lag gaya: {o['symbol']} {o['entry']}"
                               + (f" @ {o['limit']}" if o["entry"] == "limit" else f" (abhi {px:.6g})")
                               + f", {o['per']} USDT, profit {o['target_pct']}%")
                        save()
                        r = {"ok": 1, "id": o["id"], "symbol": o["symbol"], "entry": o["entry"], "per": o["per"],
                             "pct": o["target_pct"], "price": o["limit"] if o["entry"] == "limit" else px}
                    elif u.path == "/cancel":
                        cancel(find()); save(); r = {"ok": 1}
                    elif u.path == "/target":
                        set_target(find(), float(q["pct"][0])); save(); r = {"ok": 1}
                    elif u.path == "/bulk":
                        r = bulk(q["op"][0], [int(i) for i in q["ids"][0].split(",") if i],
                                 float(q.get("pct", ["0"])[0] or 0)); save()
                    elif u.path == "/delete":
                        r = bulk("delete", [int(i) for i in q["ids"][0].split(",") if i]); save()
                    elif u.path == "/info":
                        r = info(q["symbol"][0])
                    elif u.path == "/chat":
                        r = {"reply": converse(q["text"][0])}
                    elif u.path == "/settings":
                        set_settings(q); save(); r = {"ok": 1}
                    elif u.path == "/test":
                        notify("🎉 Test alert: Mubarak ho sir!", "profit"); save(); r = {"ok": 1}
                    else:
                        r = {}
        except Exception as e:
            r = {"error": str(e)}
        self.out(json.dumps(r).encode(), "application/json")


if __name__ == "__main__":
    if os.path.exists(FILE):
        with open(FILE) as f:
            DB.update(json.load(f))
        SET.update(DB.get("settings", {}))
        DB["settings"] = SET
    threading.Thread(target=tg_loop, daemon=True).start()
    print(f"Started: {CFG['exchange']} mode={CFG['mode']} | open http://127.0.0.1:{CFG['port']}")
    threading.Thread(target=loop, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", CFG["port"]), H).serve_forever()
