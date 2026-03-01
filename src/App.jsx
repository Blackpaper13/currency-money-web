import { useState, useEffect, useCallback, useMemo } from "react";

// ══════════════════════════════════════════════════════════════════════════════
// CONFIGURATION
// ══════════════════════════════════════════════════════════════════════════════
const FCA_KEY     = "fca_live_JoKcCwQcczAwLegcj2YHds89rt11ddoqOZWJvW73";
const FRANKFURTER = "https://api.frankfurter.app";
const FINNHUB     = "https://finnhub.io/api/v1";
const BI_RATE     = 6.00;

const CURRENCIES = {
  USD: { name: "Dolar Amerika",     flag: "🇺🇸", country: "US", ir: 5.25, irSrc: "The Fed",  oanda: "OANDA:USD_IDR" },
  EUR: { name: "Euro",              flag: "🇪🇺", country: "DE", ir: 4.00, irSrc: "ECB",       oanda: "OANDA:EUR_IDR" },
  GBP: { name: "Pound Inggris",     flag: "🇬🇧", country: "GB", ir: 5.25, irSrc: "BoE",       oanda: "OANDA:GBP_IDR" },
  JPY: { name: "Yen Jepang",        flag: "🇯🇵", country: "JP", ir: 0.10, irSrc: "BoJ",       oanda: "OANDA:JPY_IDR" },
  SGD: { name: "Dolar Singapura",   flag: "🇸🇬", country: "SG", ir: 3.68, irSrc: "MAS",       oanda: "OANDA:SGD_IDR" },
  AUD: { name: "Dolar Australia",   flag: "🇦🇺", country: "AU", ir: 4.35, irSrc: "RBA",       oanda: "OANDA:AUD_IDR" },
  CNY: { name: "Yuan China",        flag: "🇨🇳", country: "CN", ir: 3.45, irSrc: "PBOC",      oanda: "OANDA:CNH_IDR" },
  MYR: { name: "Ringgit Malaysia",  flag: "🇲🇾", country: "MY", ir: 3.00, irSrc: "BNM",       oanda: "OANDA:MYR_IDR" },
  CHF: { name: "Franc Swiss",       flag: "🇨🇭", country: "CH", ir: 1.50, irSrc: "SNB",       oanda: "OANDA:CHF_IDR" },
  HKD: { name: "Dolar Hong Kong",   flag: "🇭🇰", country: "HK", ir: 5.75, irSrc: "HKMA",     oanda: "OANDA:HKD_IDR" },
  KRW: { name: "Won Korea Selatan", flag: "🇰🇷", country: "KR", ir: 3.50, irSrc: "BoK",       oanda: "OANDA:KRW_IDR" },
};
const CODES = Object.keys(CURRENCIES);

// ══════════════════════════════════════════════════════════════════════════════
// FORMATTERS
// ══════════════════════════════════════════════════════════════════════════════
const fmtIDR = (n) => (!n || isNaN(n)) ? "–" : n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPct = (n) => n != null ? `${n > 0 ? "+" : ""}${n.toFixed(2)}%` : "–";
const fmtNum = (n, d = 2) => n != null ? n.toFixed(d) : "–";
const dateStr = (d) => { const dt = new Date(d); return dt.toLocaleDateString("id-ID", { day: "2-digit", month: "short" }); };

// ══════════════════════════════════════════════════════════════════════════════
// TECHNICAL ANALYSIS ENGINE
// ══════════════════════════════════════════════════════════════════════════════
const calcEMA = (arr, n) => {
  if (!arr || arr.length < n) return arr?.[arr.length - 1] || 0;
  const k = 2 / (n + 1);
  let ema = arr.slice(0, n).reduce((a, b) => a + b, 0) / n;
  for (let i = n; i < arr.length; i++) ema = arr[i] * k + ema * (1 - k);
  return ema;
};

const calcRSI = (arr, n = 14) => {
  if (!arr || arr.length < n + 1) return 50;
  let g = 0, l = 0;
  const sl = arr.slice(-(n + 1));
  for (let i = 1; i < sl.length; i++) {
    const d = sl[i] - sl[i - 1];
    d > 0 ? (g += d) : (l -= d);
  }
  const rs = g / (l || 1e-10);
  return 100 - 100 / (1 + rs);
};

const calcBB = (arr, n = 20) => {
  if (!arr || arr.length < n) return null;
  const sl = arr.slice(-n);
  const mid = sl.reduce((a, b) => a + b, 0) / n;
  const std = Math.sqrt(sl.reduce((a, b) => a + (b - mid) ** 2, 0) / n);
  return { upper: mid + 2 * std, mid, lower: mid - 2 * std };
};

const calcMACD = (arr) => {
  if (!arr || arr.length < 26) return { macd: 0, signal: 0, hist: 0 };
  const ema12 = calcEMA(arr, 12);
  const ema26 = calcEMA(arr, 26);
  const macd = ema12 - ema26;
  // Approximate: use recent MACD values for signal line
  const prevMacd = calcEMA(arr.slice(0, -5), 12) - calcEMA(arr.slice(0, -5), 26);
  const sig = prevMacd * 0.85 + macd * 0.15;
  return { macd, signal: sig, hist: macd - sig };
};

function analyzeTechnical(prices, current) {
  const FALLBACK = { score: 0, reasons: [{ t: "Data historis belum cukup (perlu 30+ hari)", ok: null }], rsi: 50, ema20: current, ema50: current, bb: null, macd: null };
  if (!prices || prices.length < 30) return FALLBACK;

  let score = 0;
  const reasons = [];

  // RSI (14)
  const rsi = calcRSI(prices);
  if (rsi < 30)      { score += 2; reasons.push({ t: `RSI ${rsi.toFixed(1)} — Oversold, Potensi Rebound 🔥`, ok: true }); }
  else if (rsi < 45) { score += 1; reasons.push({ t: `RSI ${rsi.toFixed(1)} — Zona Akumulasi`, ok: true }); }
  else if (rsi > 70) { score -= 2; reasons.push({ t: `RSI ${rsi.toFixed(1)} — Overbought, Waspada Koreksi ⚠️`, ok: false }); }
  else if (rsi > 58) { score -= 1; reasons.push({ t: `RSI ${rsi.toFixed(1)} — Mulai Jenuh Beli`, ok: false }); }
  else               { reasons.push({ t: `RSI ${rsi.toFixed(1)} — Zona Netral`, ok: null }); }

  // EMA Trend & Crossover
  const ema20 = calcEMA(prices, 20);
  const ema50 = calcEMA(prices, 50);
  if (current > ema50)  { score += 1; reasons.push({ t: "Di atas EMA-50 → Uptrend Jangka Menengah", ok: true }); }
  else                  { score -= 1; reasons.push({ t: "Di bawah EMA-50 → Downtrend Jangka Menengah", ok: false }); }
  if (ema20 > ema50)    { score += 1; reasons.push({ t: "EMA20 > EMA50 → Golden Cross (Bullish)", ok: true }); }
  else                  { score -= 1; reasons.push({ t: "EMA20 < EMA50 → Death Cross (Bearish)", ok: false }); }

  // Bollinger Bands
  const bb = calcBB(prices);
  if (bb) {
    const bbPos = ((current - bb.lower) / (bb.upper - bb.lower) * 100);
    if (current < bb.lower)  { score += 1; reasons.push({ t: `BB: Harga di Bawah Lower Band (Oversold Zone)`, ok: true }); }
    else if (current > bb.upper) { score -= 1; reasons.push({ t: `BB: Harga Tembus Upper Band (Overbought Zone)`, ok: false }); }
    else { reasons.push({ t: `BB: Harga di Tengah Band (posisi ${bbPos.toFixed(0)}%)`, ok: null }); }
  }

  // MACD
  const macdData = calcMACD(prices);
  if (macdData.hist > 0) { score += 1; reasons.push({ t: `MACD Histogram +${fmtNum(macdData.hist, 4)} → Momentum Bullish`, ok: true }); }
  else                   { score -= 1; reasons.push({ t: `MACD Histogram ${fmtNum(macdData.hist, 4)} → Momentum Bearish`, ok: false }); }

  // 30-day price momentum
  const chg30 = prices.length >= 30 ? (current - prices[prices.length - 30]) / prices[prices.length - 30] * 100 : 0;
  if (chg30 > 2)       { score += 1; reasons.push({ t: `Momentum 30H: ${fmtPct(chg30)} (Kuat Naik)`, ok: true }); }
  else if (chg30 < -2) { score -= 1; reasons.push({ t: `Momentum 30H: ${fmtPct(chg30)} (Kuat Turun)`, ok: false }); }
  else                 { reasons.push({ t: `Momentum 30H: ${fmtPct(chg30)} (Sideways)`, ok: null }); }

  return { score, reasons, rsi, ema20, ema50, bb, macd: macdData };
}

// ══════════════════════════════════════════════════════════════════════════════
// FUNDAMENTAL ANALYSIS ENGINE (Finnhub Economic Calendar)
// ══════════════════════════════════════════════════════════════════════════════
const HIGH_IMPACT_EVENTS = [
  "interest rate", "gdp", "cpi", "unemployment", "nonfarm", "inflation",
  "trade balance", "pmi", "consumer price", "retail sales", "industrial production"
];

const isKeyEvent = (name = "") => HIGH_IMPACT_EVENTS.some(k => name.toLowerCase().includes(k));

function analyzeFundamental(code, ecoEvents) {
  const meta = CURRENCIES[code];
  let score = 0;
  const reasons = [];

  // ── 1. Interest Rate Differential ──────────────────────────────────
  const carry = meta.ir - BI_RATE;
  if (carry > 1)       { score += 2; reasons.push({ t: `Suku Bunga ${meta.ir}% > BI Rate ${BI_RATE}% → Carry Positif ✦`, ok: true }); }
  else if (carry > 0)  { score += 1; reasons.push({ t: `Suku Bunga ${meta.ir}% sedikit di atas BI Rate`, ok: true }); }
  else if (carry < -2) { score -= 2; reasons.push({ t: `Suku Bunga ${meta.ir}% jauh di bawah BI Rate → Carry Negatif`, ok: false }); }
  else                 { reasons.push({ t: `Suku Bunga ${meta.ir}% — Bersaing Ketat dengan IDR`, ok: null }); }

  // ── 2. Economic Surprise Scoring (Finnhub) ─────────────────────────
  const countryEvents = (ecoEvents || [])
    .filter(e => e.country?.toUpperCase() === meta.country)
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  const scoreable = countryEvents.filter(
    e => e.actual != null && e.estimate != null &&
    (e.impact === "high" || (e.impact === "medium" && isKeyEvent(e.event)))
  );

  if (scoreable.length > 0) {
    let surpScore = 0;
    scoreable.slice(0, 5).forEach(e => {
      const actual = parseFloat(e.actual);
      const estimate = parseFloat(e.estimate);
      if (isNaN(actual) || isNaN(estimate)) return;
      const diff = actual - estimate;
      const name = (e.event || "").slice(0, 38);
      const impact = e.impact === "high" ? 2 : 1;

      if (diff > 0) {
        surpScore += impact;
        reasons.push({ t: `↑ ${name}: ${e.actual} vs est.${e.estimate}`, ok: true });
      } else if (diff < 0) {
        surpScore -= impact;
        reasons.push({ t: `↓ ${name}: ${e.actual} vs est.${e.estimate}`, ok: false });
      } else {
        reasons.push({ t: `= ${name}: ${e.actual} (sesuai estimasi)`, ok: null });
      }
    });
    // Normalize: cap score contribution to ±4
    score += Math.max(-4, Math.min(4, surpScore));

    if (scoreable.length > 5) {
      reasons.push({ t: `+ ${scoreable.length - 5} event lainnya dianalisis`, ok: null });
    }
  } else if (countryEvents.length > 0) {
    reasons.push({ t: `${countryEvents.length} event ditemukan, data aktual belum rilis`, ok: null });
  } else {
    reasons.push({ t: "Tidak ada event ekonomi dari Finnhub (30H terakhir)", ok: null });
  }

  return { score, reasons, events: countryEvents.slice(0, 8) };
}

// ══════════════════════════════════════════════════════════════════════════════
// SIGNAL GENERATOR
// ══════════════════════════════════════════════════════════════════════════════
function getSignal(total) {
  if (total >= 6)  return { label: "BELI KUAT",  short: "BK", c: "#00ff88", bg: "#00ff8818", border: "#00ff8840", desc: "Teknikal & fundamental sangat bullish. Momentum kuat." };
  if (total >= 3)  return { label: "BELI",        short: "B",  c: "#69ffb8", bg: "#69ffb812", border: "#69ffb835", desc: "Sinyal positif dominan. Pertimbangkan akumulasi bertahap." };
  if (total >= 1)  return { label: "LIHAT DULU",  short: "LD", c: "#f5d020", bg: "#f5d02015", border: "#f5d02040", desc: "Sinyal campuran. Tunggu konfirmasi sebelum entry." };
  if (total <= -5) return { label: "JUAL KUAT",   short: "JK", c: "#ff2255", bg: "#ff225518", border: "#ff225540", desc: "Tekanan jual dominan. Fundamental melemah signifikan." };
  if (total <= -2) return { label: "WASPADA",      short: "W",  c: "#ff7700", bg: "#ff770018", border: "#ff770040", desc: "Risiko tekanan turun. Kurangi eksposur atau tahan." };
  return           { label: "NETRAL",              short: "N",  c: "#8899bb", bg: "#8899bb12", border: "#8899bb30", desc: "Belum ada sinyal jelas. Pantau perkembangan data." };
}

// ══════════════════════════════════════════════════════════════════════════════
// UI COMPONENTS
// ══════════════════════════════════════════════════════════════════════════════
function Sparkline({ prices, color, width = 70, height = 30 }) {
  if (!prices || prices.length < 2) return <div style={{ width, height }} />;
  const valid = prices.filter(p => p != null && !isNaN(p));
  if (valid.length < 2) return <div style={{ width, height }} />;
  const min = Math.min(...valid), max = Math.max(...valid), range = max - min || 1;
  const step = width / (valid.length - 1);
  const pts = valid.map((p, i) => `${i * step},${height - ((p - min) / range) * (height - 2) - 1}`).join(" ");
  return (
    <svg width={width} height={height} style={{ overflow: "visible" }}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />
    </svg>
  );
}

function RsiBar({ value }) {
  const v = Math.min(100, Math.max(0, value || 50));
  const col = v > 70 ? "#ff2255" : v < 30 ? "#00ff88" : "#f5d020";
  return (
    <div>
      <div style={{ height: 6, background: "#0d1821", borderRadius: 3, overflow: "hidden", position: "relative" }}>
        <div style={{ height: "100%", width: `${v}%`, background: `linear-gradient(90deg, ${col}88, ${col})`, borderRadius: 3, transition: "width 0.6s ease" }} />
        <div style={{ position: "absolute", left: "30%", top: 0, bottom: 0, width: 1, background: "#ffffff15" }} />
        <div style={{ position: "absolute", left: "70%", top: 0, bottom: 0, width: 1, background: "#ffffff15" }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 8, color: "#3a5570", marginTop: 3, letterSpacing: 0.5 }}>
        <span>30 OVERSOLD</span><span>NETRAL</span><span>OVERBOUGHT 70</span>
      </div>
    </div>
  );
}

function ScoreMeter({ score, max = 10, label, color }) {
  const pct = Math.min(100, Math.max(0, (score + max) / (max * 2) * 100));
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: "#5a7a99", letterSpacing: 1 }}>{label}</span>
        <span style={{ fontSize: 13, fontWeight: "700", color: score > 0 ? "#00ff88" : score < 0 ? "#ff2255" : "#8899bb" }}>
          {score > 0 ? "+" : ""}{score}
        </span>
      </div>
      <div style={{ height: 4, background: "#0d1821", borderRadius: 2, overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${pct}%`, background: `linear-gradient(90deg, ${color}60, ${color})`, borderRadius: 2, transition: "width 0.6s ease" }} />
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// SETUP SCREEN
// ══════════════════════════════════════════════════════════════════════════════
function SetupScreen({ onReady }) {
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);

  return (
    <div style={{
      minHeight: "100vh", background: "#030810",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontFamily: "'IBM Plex Mono', 'Courier New', monospace",
    }}>
      {/* Grid Background */}
      <div style={{
        position: "fixed", inset: 0, pointerEvents: "none",
        backgroundImage: "linear-gradient(#0a1f3510 1px, transparent 1px), linear-gradient(90deg, #0a1f3510 1px, transparent 1px)",
        backgroundSize: "40px 40px"
      }} />
      
      <div style={{
        background: "#060e1a", border: "1px solid #1a3a60", borderRadius: 16,
        padding: "44px 48px", maxWidth: 500, width: "90%", position: "relative",
        boxShadow: "0 0 80px #00aaff10"
      }}>
        {/* Accent corner */}
        <div style={{ position: "absolute", top: 0, left: 0, width: 60, height: 3, background: "linear-gradient(90deg, #00ff88, transparent)", borderRadius: "16px 0 0 0" }} />

        <div style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 24, fontWeight: "800", color: "#fff", letterSpacing: -1 }}>
            FOREX<span style={{ color: "#00ff88" }}>PRO</span>
          </span>
          <span style={{ fontSize: 10, background: "#00ff8820", color: "#00ff88", border: "1px solid #00ff8840", borderRadius: 4, padding: "2px 8px", letterSpacing: 1 }}>v2.0</span>
        </div>

        <p style={{ fontSize: 12, color: "#4a7090", lineHeight: 1.8, marginBottom: 28 }}>
          Analisis multi-layer: <span style={{ color: "#00aaff" }}>Teknikal</span> (RSI · EMA · BB · MACD) +
          <span style={{ color: "#aa66ff" }}> Fundamental</span> real-time via Finnhub Economic Calendar.
          Data suku bunga, economic surprise, & momentum harga terintegrasi dalam satu sinyal.
        </p>

        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, color: "#5a7a99", marginBottom: 8, letterSpacing: 1 }}>FINNHUB API KEY</div>
          <div style={{ position: "relative" }}>
            <input
              type={show ? "text" : "password"}
              value={key}
              onChange={e => setKey(e.target.value)}
              onKeyDown={e => e.key === "Enter" && onReady(key)}
              placeholder="Paste API Key kamu di sini..."
              style={{
                width: "100%", boxSizing: "border-box",
                background: "#030810", border: "1px solid #1a3a60",
                borderRadius: 8, padding: "13px 44px 13px 16px",
                color: "#c8e0f8", fontFamily: "inherit", fontSize: 13,
                outline: "none", caretColor: "#00ff88",
                transition: "border-color 0.3s"
              }}
              onFocus={e => e.target.style.borderColor = "#00ff8860"}
              onBlur={e => e.target.style.borderColor = "#1a3a60"}
            />
            <button onClick={() => setShow(!show)} style={{
              position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)",
              background: "none", border: "none", color: "#3a5570", cursor: "pointer", fontSize: 16, padding: 2
            }}>{show ? "🙈" : "👁"}</button>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10 }}>
          <button
            onClick={() => onReady(key)}
            disabled={!key.trim()}
            style={{
              flex: 1, background: key.trim() ? "linear-gradient(135deg, #00cc66, #00ff88)" : "#0d1821",
              color: key.trim() ? "#030810" : "#3a5570",
              border: key.trim() ? "none" : "1px solid #1a3a60",
              borderRadius: 8, padding: "13px 0",
              fontWeight: "800", fontFamily: "inherit", fontSize: 14,
              cursor: key.trim() ? "pointer" : "not-allowed",
              letterSpacing: 0.5, transition: "all 0.2s"
            }}
          >AKTIFKAN FINNHUB →</button>
          <button
            onClick={() => onReady("")}
            style={{
              background: "transparent", color: "#3a5570",
              border: "1px solid #1a3a60", borderRadius: 8,
              padding: "13px 18px", fontFamily: "inherit", fontSize: 12,
              cursor: "pointer", transition: "border-color 0.2s"
            }}
            onMouseEnter={e => e.target.style.borderColor = "#2a4a70"}
            onMouseLeave={e => e.target.style.borderColor = "#1a3a60"}
          >Lewati</button>
        </div>

        <div style={{ marginTop: 20, padding: 14, background: "#030810", borderRadius: 8, border: "1px solid #0f2035" }}>
          <div style={{ fontSize: 10, color: "#3a5570", lineHeight: 1.8 }}>
            <div>📊 <span style={{ color: "#4a7090" }}>Teknikal</span> — Frankfurter API (90 hari, gratis)</div>
            <div>🏛️ <span style={{ color: "#4a7090" }}>Fundamental</span> — Finnhub Economic Calendar (30H terakhir)</div>
            <div>⚡ <span style={{ color: "#4a7090" }}>Live Rates</span> — FreeCurrencyAPI (update 15 menit)</div>
            <div style={{ marginTop: 8, color: "#2a4060" }}>Daftar Finnhub gratis di <span style={{ color: "#1a6090" }}>finnhub.io</span> → 60 req/menit</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN APP
// ══════════════════════════════════════════════════════════════════════════════
export default function App() {
  const [finnhubKey, setFinnhubKey] = useState(null);   // null = setup screen
  const [livePrices, setLivePrices] = useState({});
  const [baseRates,  setBaseRates]  = useState({});
  const [history,    setHistory]    = useState({});
  const [ecoEvents,  setEcoEvents]  = useState([]);
  const [flash,      setFlash]      = useState({});
  const [selected,   setSelected]   = useState("USD");
  const [activeTab,  setActiveTab]  = useState("analysis"); // analysis | calendar
  const [apiStatus,  setApiStatus]  = useState({ fca: "…", hist: "…", fb: "–" });
  const [loadingFb,  setLoadingFb]  = useState(false);
  const [lastUpdate, setLastUpdate] = useState(null);

  // ── Fetch Live Rates ──────────────────────────────────────────────────────
  const fetchLive = useCallback(async () => {
    try {
      const tgt = ["IDR", ...CODES.filter(c => c !== "USD")].join(",");
      const res  = await fetch(`https://api.freecurrencyapi.com/v1/latest?apikey=${FCA_KEY}&currencies=${tgt}`);
      const json = await res.json();
      if (!json.data) throw new Error("No data");
      const d = json.data;
      const rates = { USD: d.IDR };
      CODES.forEach(c => { if (c !== "USD" && d[c]) rates[c] = d.IDR / d[c]; });
      setBaseRates(rates);
      setLivePrices(prev => Object.keys(prev).length === 0 ? rates : prev);
      setLastUpdate(new Date());
      setApiStatus(s => ({ ...s, fca: "🟢 LIVE" }));
    } catch {
      setApiStatus(s => ({ ...s, fca: "🔴 ERROR" }));
    }
  }, []);

  // ── Fetch History (Frankfurter) ───────────────────────────────────────────
  const fetchHistory = useCallback(async () => {
    try {
      const d = new Date(); d.setDate(d.getDate() - 92);
      const start = d.toISOString().split("T")[0];
      const res  = await fetch(`${FRANKFURTER}/${start}..?from=IDR&to=${CODES.join(",")}`);
      const json = await res.json();
      const series = {}; CODES.forEach(c => series[c] = []);
      Object.keys(json.rates || {}).sort().forEach(date => {
        CODES.forEach(c => { if (json.rates[date]?.[c]) series[c].push(1 / json.rates[date][c]); });
      });
      setHistory(series);
      setApiStatus(s => ({ ...s, hist: `🟢 ${Object.keys(json.rates || {}).length}H` }));
    } catch {
      setApiStatus(s => ({ ...s, hist: "🔴 ERROR" }));
    }
  }, []);

  // ── Fetch Finnhub Economic Calendar ──────────────────────────────────────
  const fetchFinnhub = useCallback(async (key) => {
    if (!key) { setApiStatus(s => ({ ...s, fb: "⚪ SKIP" })); return; }
    setLoadingFb(true);
    try {
      const to   = new Date();
      const from = new Date(); from.setDate(from.getDate() - 30);
      const url  = `${FINNHUB}/calendar/economic?from=${from.toISOString().split("T")[0]}&to=${to.toISOString().split("T")[0]}&token=${key}`;
      const res  = await fetch(url);
      const json = await res.json();
      const events = json.economicCalendar || [];
      setEcoEvents(events);
      setApiStatus(s => ({ ...s, fb: `🟢 ${events.length} Events` }));
    } catch {
      setApiStatus(s => ({ ...s, fb: "🔴 ERROR" }));
    } finally {
      setLoadingFb(false);
    }
  }, []);

  // ── Init ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (finnhubKey === null) return;
    fetchLive();
    fetchHistory();
    fetchFinnhub(finnhubKey);
    const inv = setInterval(fetchLive, 15 * 60 * 1000);
    return () => clearInterval(inv);
  }, [finnhubKey, fetchLive, fetchHistory, fetchFinnhub]);

  // ── Micro-fluctuation ────────────────────────────────────────────────────
  useEffect(() => {
    if (Object.keys(baseRates).length === 0) return;
    const inv = setInterval(() => {
      setLivePrices(prev => {
        const next = { ...prev };
        const f = {};
        CODES.forEach(c => {
          if (Math.random() > 0.55) {
            const chg  = (Math.random() - 0.5) * (baseRates[c] * 0.00025);
            const pull = (baseRates[c] - next[c]) * 0.08;
            next[c] = (next[c] || baseRates[c]) + chg + pull;
            f[c] = chg >= 0 ? "up" : "down";
          }
        });
        setFlash(f);
        setTimeout(() => setFlash({}), 280);
        return next;
      });
    }, 1800);
    return () => clearInterval(inv);
  }, [baseRates]);

  // ── Per-selection analysis ───────────────────────────────────────────────
  const selPrice = livePrices[selected] || 0;
  const selMeta  = CURRENCIES[selected];
  const hist     = history[selected] || [];
  const fullPrices = useMemo(() => selPrice ? [...hist, selPrice] : hist, [hist, selPrice]);

  const tech   = useMemo(() => analyzeTechnical(fullPrices, selPrice), [fullPrices, selPrice]);
  const fund   = useMemo(() => analyzeFundamental(selected, ecoEvents), [selected, ecoEvents]);
  const total  = tech.score + fund.score;
  const signal = getSignal(total);

  // ── 90-day change ─────────────────────────────────────────────────────────
  const chg90 = hist.length > 1 && selPrice ? (selPrice - hist[0]) / hist[0] * 100 : null;
  const chgColor = chg90 > 0 ? "#00ff88" : chg90 < 0 ? "#ff2255" : "#8899bb";

  // ── Setup screen ─────────────────────────────────────────────────────────
  if (finnhubKey === null) {
    return <SetupScreen onReady={key => setFinnhubKey(key || "")} />;
  }

  // ═════════════════════════════════════════════════════════════════════════
  // MAIN UI
  // ═════════════════════════════════════════════════════════════════════════
  return (
    <div style={{
      minHeight: "100vh", background: "#030810",
      color: "#c8e0f8", fontFamily: "'IBM Plex Mono', 'Courier New', monospace",
      display: "flex", flexDirection: "column",
    }}>
      {/* Grid bg */}
      <div style={{
        position: "fixed", inset: 0, pointerEvents: "none", zIndex: 0,
        backgroundImage: "linear-gradient(#0a1f3508 1px, transparent 1px), linear-gradient(90deg, #0a1f3508 1px, transparent 1px)",
        backgroundSize: "40px 40px"
      }} />

      {/* ── TOP BAR ─────────────────────────────────────────────────────── */}
      <div style={{
        position: "relative", zIndex: 10,
        background: "#060e1a", borderBottom: "1px solid #0f2540",
        padding: "0 20px", display: "flex", alignItems: "center",
        justifyContent: "space-between", height: 50, flexShrink: 0
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <span style={{ fontWeight: "800", fontSize: 16, letterSpacing: -0.5 }}>
            FOREX<span style={{ color: "#00ff88" }}>PRO</span>
          </span>
          <div style={{ width: 1, height: 20, background: "#1a3a60" }} />
          <span style={{ fontSize: 11, color: "#3a6080", letterSpacing: 0.5 }}>IDR ANALYTICS</span>
        </div>

        <div style={{ display: "flex", gap: 20, fontSize: 10, alignItems: "center" }}>
          <span style={{ color: "#3a6080" }}>Rates: <span style={{ color: "#00ff88" }}>{apiStatus.fca}</span></span>
          <span style={{ color: "#3a6080" }}>Hist: <span style={{ color: apiStatus.hist.includes("🟢") ? "#00ff88" : "#ff2255" }}>{apiStatus.hist}</span></span>
          <span style={{ color: "#3a6080" }}>Finnhub: <span style={{ color: apiStatus.fb.includes("🟢") ? "#00ff88" : apiStatus.fb.includes("⚪") ? "#5a7a99" : "#ff2255" }}>{loadingFb ? "⏳ memuat..." : apiStatus.fb}</span></span>
          {lastUpdate && <span style={{ color: "#2a4060" }}>{lastUpdate.toLocaleTimeString("id-ID")}</span>}
          {!finnhubKey && (
            <button onClick={() => setFinnhubKey(null)} style={{
              background: "#0d1821", color: "#3a6080", border: "1px solid #1a3a60",
              borderRadius: 4, padding: "3px 10px", fontFamily: "inherit", fontSize: 10, cursor: "pointer"
            }}>+ Tambah Finnhub Key</button>
          )}
        </div>
      </div>

      <div style={{ display: "flex", flex: 1, overflow: "hidden", position: "relative", zIndex: 1 }}>

        {/* ── SIDEBAR ───────────────────────────────────────────────────── */}
        <div style={{
          width: 280, flexShrink: 0,
          background: "#040c18", borderRight: "1px solid #0f2540",
          overflowY: "auto", display: "flex", flexDirection: "column"
        }}>
          <div style={{ padding: "10px 16px", fontSize: 9, color: "#1e3a55", letterSpacing: 2, borderBottom: "1px solid #0a1a2a" }}>
            WATCHLIST ↕ CURRENCY / IDR
          </div>

          {CODES.map(c => {
            const isAct = selected === c;
            const p = livePrices[c] || 0;
            const h = history[c] || [];
            const chg = h.length > 1 && p ? (p - h[0]) / h[0] * 100 : 0;
            const up  = chg >= 0;

            // Quick signal for badge
            const hFull = p ? [...h, p] : h;
            const tQ = hFull.length >= 30 ? analyzeTechnical(hFull, p) : { score: 0 };
            const fQ = analyzeFundamental(c, ecoEvents);
            const sigQ = getSignal(tQ.score + fQ.score);

            const flashUp   = flash[c] === "up";
            const flashDown = flash[c] === "down";
            const bgColor   = flashUp ? "#00ff8812" : flashDown ? "#ff225512" : isAct ? "#0a1e35" : "transparent";
            const priceCol  = flashUp ? "#00ff88"   : flashDown ? "#ff2255"   : "#c8e0f8";

            return (
              <div key={c} onClick={() => setSelected(c)} style={{
                padding: "11px 16px", cursor: "pointer",
                borderBottom: "1px solid #07111e",
                background: bgColor,
                borderLeft: `3px solid ${isAct ? "#00ff88" : "transparent"}`,
                transition: flash[c] ? "none" : "background 0.4s",
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                    <span style={{ fontSize: 18 }}>{CURRENCIES[c].flag}</span>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                        <span style={{ fontSize: 13, fontWeight: "700", color: isAct ? "#ffffff" : "#8aa8c4" }}>{c}</span>
                        <span style={{
                          fontSize: 8, padding: "1px 5px", borderRadius: 3, letterSpacing: 0.5, fontWeight: "700",
                          background: sigQ.bg, color: sigQ.c, border: `1px solid ${sigQ.border}`
                        }}>{sigQ.short}</span>
                      </div>
                      <div style={{ fontSize: 9, color: "#1e3a55" }}>{CURRENCIES[c].name}</div>
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 12, fontWeight: "700", color: priceCol, transition: flash[c] ? "none" : "color 0.4s" }}>
                      {fmtIDR(p)}
                    </div>
                    <div style={{ fontSize: 9, color: up ? "#00ff88" : "#ff2255", marginTop: 1 }}>
                      {up ? "▲" : "▼"} {Math.abs(chg).toFixed(2)}%
                    </div>
                  </div>
                </div>
                {h.length > 5 && (
                  <div style={{ marginTop: 6 }}>
                    <Sparkline prices={[...h.slice(-28), p].filter(Boolean)} color={up ? "#00ff88" : "#ff2255"} width={235} height={22} />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* ── MAIN PANEL ────────────────────────────────────────────────── */}
        <div style={{ flex: 1, overflowY: "auto", padding: "24px 28px", display: "flex", flexDirection: "column", gap: 22 }}>

          {/* ── Price Header ─────────────────────────────────────────── */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 20 }}>
            <div style={{ display: "flex", gap: 18, alignItems: "center" }}>
              <span style={{ fontSize: 54, lineHeight: 1 }}>{selMeta.flag}</span>
              <div>
                <div style={{ fontSize: 11, color: "#3a6080", marginBottom: 4, letterSpacing: 1 }}>
                  {selMeta.name.toUpperCase()} / IDR · {selMeta.irSrc}
                </div>
                <div style={{
                  fontSize: 42, fontWeight: "800", letterSpacing: -1.5, lineHeight: 1,
                  color: flash[selected] === "up" ? "#00ff88" : flash[selected] === "down" ? "#ff2255" : "#ffffff",
                  transition: flash[selected] ? "none" : "color 0.4s",
                  textShadow: flash[selected] === "up" ? "0 0 20px #00ff8860" : flash[selected] === "down" ? "0 0 20px #ff225560" : "none"
                }}>
                  Rp {fmtIDR(selPrice)}
                </div>
                {chg90 !== null && (
                  <div style={{ display: "flex", gap: 16, marginTop: 6, fontSize: 12 }}>
                    <span style={{ color: chgColor }}>
                      {chg90 > 0 ? "▲" : "▼"} {Math.abs(chg90).toFixed(2)}% (90H)
                    </span>
                    {hist.length > 0 && (
                      <span style={{ color: "#3a6080" }}>
                        Low: {fmtIDR(Math.min(...hist))} · High: {fmtIDR(Math.max(...hist))}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ── Signal Box ───────────────────────────────────────── */}
            <div style={{
              background: signal.bg, border: `1px solid ${signal.border}`,
              borderRadius: 12, padding: "18px 24px", minWidth: 260,
              boxShadow: `0 0 40px ${signal.c}10`
            }}>
              <div style={{ fontSize: 9, color: signal.c, letterSpacing: 2, marginBottom: 6 }}>SINYAL REKOMENDASI</div>
              <div style={{ fontSize: 28, fontWeight: "800", color: signal.c, letterSpacing: -0.5 }}>{signal.label}</div>
              <div style={{ fontSize: 11, color: "#8aa8c4", marginTop: 6, lineHeight: 1.7 }}>{signal.desc}</div>
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${signal.border}`, display: "flex", gap: 20 }}>
                <div>
                  <div style={{ fontSize: 9, color: "#3a6080", letterSpacing: 1 }}>TEKNIKAL</div>
                  <div style={{ fontSize: 18, fontWeight: "700", color: "#00aaff", marginTop: 2 }}>
                    {tech.score > 0 ? "+" : ""}{tech.score}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 9, color: "#3a6080", letterSpacing: 1 }}>FUNDAMENTAL</div>
                  <div style={{ fontSize: 18, fontWeight: "700", color: "#aa66ff", marginTop: 2 }}>
                    {fund.score > 0 ? "+" : ""}{fund.score}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 9, color: "#3a6080", letterSpacing: 1 }}>TOTAL SKOR</div>
                  <div style={{ fontSize: 18, fontWeight: "700", color: signal.c, marginTop: 2 }}>
                    {total > 0 ? "+" : ""}{total}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ── Mini Price Chart ─────────────────────────────────────── */}
          {hist.length > 5 && (
            <div style={{ background: "#060e1a", border: "1px solid #0f2540", borderRadius: 8, padding: "16px 20px" }}>
              <div style={{ fontSize: 10, color: "#3a6080", letterSpacing: 1, marginBottom: 12 }}>
                GRAFIK HARGA 90 HARI TERAKHIR
              </div>
              <Sparkline
                prices={[...hist, selPrice].filter(Boolean)}
                color={chg90 >= 0 ? "#00ff88" : "#ff2255"}
                width={Math.min(900, typeof window !== "undefined" ? window.innerWidth - 380 : 600)}
                height={70}
              />
            </div>
          )}

          {/* ── Tab Navigation ──────────────────────────────────────── */}
          <div style={{ display: "flex", gap: 2, background: "#060e1a", border: "1px solid #0f2540", borderRadius: 8, padding: 4 }}>
            {[["analysis", "📊 Analisis"], ["calendar", `🗓️ Kalender Ekonomi${ecoEvents.length ? ` (${ecoEvents.filter(e => e.country === selMeta.country).length})` : ""}`]].map(([tab, label]) => (
              <button key={tab} onClick={() => setActiveTab(tab)} style={{
                flex: 1, padding: "9px 16px", borderRadius: 6, border: "none",
                background: activeTab === tab ? "#0d2240" : "transparent",
                color: activeTab === tab ? "#c8e0f8" : "#3a6080",
                fontFamily: "inherit", fontSize: 12, cursor: "pointer",
                borderBottom: activeTab === tab ? "2px solid #00ff88" : "2px solid transparent",
                transition: "all 0.2s"
              }}>{label}</button>
            ))}
          </div>

          {activeTab === "analysis" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>

              {/* ── Technical Card ─────────────────────────────────── */}
              <div style={{ background: "#060e1a", border: "1px solid #0f2540", borderRadius: 10, padding: 22 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 18 }}>
                  <span style={{ fontSize: 14 }}>📊</span>
                  <span style={{ fontSize: 11, color: "#00aaff", fontWeight: "700", letterSpacing: 1 }}>ANALISIS TEKNIKAL</span>
                  <span style={{ fontSize: 9, color: "#1e3a55", marginLeft: "auto" }}>90H CLOSING PRICE</span>
                </div>

                {/* Score bar */}
                <ScoreMeter score={tech.score} max={8} label="SKOR TEKNIKAL" color="#00aaff" />

                {/* RSI */}
                <div style={{ background: "#040c18", borderRadius: 8, padding: 14, marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={{ fontSize: 10, color: "#3a6080", letterSpacing: 1 }}>RSI (14-DAY)</span>
                    <span style={{
                      fontSize: 20, fontWeight: "700",
                      color: tech.rsi > 70 ? "#ff2255" : tech.rsi < 30 ? "#00ff88" : "#f5d020"
                    }}>{tech.rsi.toFixed(1)}</span>
                  </div>
                  <RsiBar value={tech.rsi} />
                </div>

                {/* EMA + BB */}
                {tech.ema50 > 0 && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
                    <div style={{ background: "#040c18", borderRadius: 8, padding: 12 }}>
                      <div style={{ fontSize: 9, color: "#3a6080", letterSpacing: 1, marginBottom: 4 }}>EMA-20</div>
                      <div style={{ fontSize: 13, fontWeight: "700", color: selPrice > tech.ema20 ? "#00ff88" : "#ff2255" }}>
                        {fmtIDR(tech.ema20)}
                      </div>
                    </div>
                    <div style={{ background: "#040c18", borderRadius: 8, padding: 12 }}>
                      <div style={{ fontSize: 9, color: "#3a6080", letterSpacing: 1, marginBottom: 4 }}>EMA-50</div>
                      <div style={{ fontSize: 13, fontWeight: "700", color: selPrice > tech.ema50 ? "#00ff88" : "#ff2255" }}>
                        {fmtIDR(tech.ema50)}
                      </div>
                    </div>
                  </div>
                )}

                {tech.bb && (
                  <div style={{ background: "#040c18", borderRadius: 8, padding: 12, marginBottom: 12 }}>
                    <div style={{ fontSize: 9, color: "#3a6080", letterSpacing: 1, marginBottom: 8 }}>BOLLINGER BANDS (20,2)</div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                      <div><div style={{ fontSize: 8, color: "#1e3a55" }}>LOWER</div><div style={{ color: "#ff7700" }}>{fmtIDR(tech.bb.lower)}</div></div>
                      <div style={{ textAlign: "center" }}><div style={{ fontSize: 8, color: "#1e3a55" }}>MID</div><div style={{ color: "#8aa8c4" }}>{fmtIDR(tech.bb.mid)}</div></div>
                      <div style={{ textAlign: "right" }}><div style={{ fontSize: 8, color: "#1e3a55" }}>UPPER</div><div style={{ color: "#00aaff" }}>{fmtIDR(tech.bb.upper)}</div></div>
                    </div>
                  </div>
                )}

                {/* Reasons */}
                <div style={{ borderTop: "1px solid #0f2540", paddingTop: 14 }}>
                  <div style={{ fontSize: 9, color: "#1e3a55", letterSpacing: 1, marginBottom: 8 }}>BREAKDOWN SINYAL</div>
                  {tech.reasons.map((r, i) => (
                    <div key={i} style={{
                      display: "flex", gap: 8, padding: "5px 0",
                      borderBottom: "1px solid #070f1a", fontSize: 11,
                      color: r.ok === true ? "#00cc66" : r.ok === false ? "#ff4466" : "#4a6a88",
                      lineHeight: 1.4
                    }}>
                      <span style={{ flexShrink: 0 }}>{r.ok === true ? "✅" : r.ok === false ? "❌" : "➖"}</span>
                      <span>{r.t}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* ── Fundamental Card ───────────────────────────────── */}
              <div style={{ background: "#060e1a", border: "1px solid #0f2540", borderRadius: 10, padding: 22 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 18 }}>
                  <span style={{ fontSize: 14 }}>🏛️</span>
                  <span style={{ fontSize: 11, color: "#aa66ff", fontWeight: "700", letterSpacing: 1 }}>ANALISIS FUNDAMENTAL</span>
                  {loadingFb && <span style={{ fontSize: 9, color: "#aa66ff60", marginLeft: "auto" }}>⏳ memuat...</span>}
                </div>

                {/* Score bar */}
                <ScoreMeter score={fund.score} max={8} label="SKOR FUNDAMENTAL" color="#aa66ff" />

                {/* Interest Rate */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
                  <div style={{ background: "#040c18", borderRadius: 8, padding: 14 }}>
                    <div style={{ fontSize: 9, color: "#3a6080", letterSpacing: 1, marginBottom: 6 }}>SUKU BUNGA</div>
                    <div style={{ fontSize: 22, fontWeight: "700", color: selMeta.ir > BI_RATE ? "#00ff88" : "#ff4466" }}>
                      {selMeta.ir}%
                    </div>
                    <div style={{ fontSize: 10, color: "#3a6080", marginTop: 2 }}>{selMeta.irSrc}</div>
                  </div>
                  <div style={{ background: "#040c18", borderRadius: 8, padding: 14 }}>
                    <div style={{ fontSize: 9, color: "#3a6080", letterSpacing: 1, marginBottom: 6 }}>CARRY vs IDR</div>
                    <div style={{ fontSize: 22, fontWeight: "700", color: (selMeta.ir - BI_RATE) > 0 ? "#00ff88" : "#ff4466" }}>
                      {selMeta.ir - BI_RATE > 0 ? "+" : ""}{(selMeta.ir - BI_RATE).toFixed(2)}%
                    </div>
                    <div style={{ fontSize: 10, color: "#3a6080", marginTop: 2 }}>vs BI Rate {BI_RATE}%</div>
                  </div>
                </div>

                {/* Reasons */}
                <div style={{ borderTop: "1px solid #0f2540", paddingTop: 14 }}>
                  <div style={{ fontSize: 9, color: "#1e3a55", letterSpacing: 1, marginBottom: 8 }}>
                    BREAKDOWN — ECONOMIC SURPRISE
                    {!finnhubKey && <span style={{ color: "#ff7700", marginLeft: 8 }}>⚠️ tanpa Finnhub key</span>}
                  </div>
                  {fund.reasons.map((r, i) => (
                    <div key={i} style={{
                      display: "flex", gap: 8, padding: "5px 0",
                      borderBottom: "1px solid #070f1a", fontSize: 11,
                      color: r.ok === true ? "#00cc66" : r.ok === false ? "#ff4466" : "#4a6a88",
                      lineHeight: 1.4
                    }}>
                      <span style={{ flexShrink: 0 }}>{r.ok === true ? "✅" : r.ok === false ? "❌" : "➖"}</span>
                      <span>{r.t}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === "calendar" && (
            <div style={{ background: "#060e1a", border: "1px solid #0f2540", borderRadius: 10, padding: 22 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
                <div>
                  <div style={{ fontSize: 11, color: "#aa66ff", fontWeight: "700", letterSpacing: 1 }}>
                    🗓️ KALENDER EKONOMI — {selMeta.name.toUpperCase()} ({selMeta.country})
                  </div>
                  <div style={{ fontSize: 10, color: "#3a6080", marginTop: 4 }}>
                    30 Hari Terakhir · Powered by Finnhub · {fund.events.length} event ditemukan
                  </div>
                </div>
                <div style={{ display: "flex", gap: 12, fontSize: 10 }}>
                  <span style={{ color: "#ff2255" }}>🔴 HIGH</span>
                  <span style={{ color: "#f5d020" }}>🟡 MEDIUM</span>
                  <span style={{ color: "#4a6a88" }}>⚪ LOW</span>
                </div>
              </div>

              {!finnhubKey ? (
                <div style={{ textAlign: "center", padding: "40px 20px", color: "#3a6080" }}>
                  <div style={{ fontSize: 32, marginBottom: 12 }}>🔑</div>
                  <div style={{ fontSize: 13 }}>Tambahkan Finnhub API Key untuk melihat data kalender ekonomi real-time.</div>
                  <button onClick={() => setFinnhubKey(null)} style={{
                    marginTop: 16, background: "#00ff8820", color: "#00ff88",
                    border: "1px solid #00ff8840", borderRadius: 8,
                    padding: "10px 20px", fontFamily: "inherit", fontSize: 12, cursor: "pointer"
                  }}>Tambahkan Key Sekarang →</button>
                </div>
              ) : fund.events.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px 20px", color: "#3a6080" }}>
                  <div style={{ fontSize: 32, marginBottom: 12 }}>📭</div>
                  <div style={{ fontSize: 13 }}>{loadingFb ? "Memuat data dari Finnhub..." : `Tidak ada event ekonomi untuk ${selMeta.country} dalam 30 hari terakhir`}</div>
                </div>
              ) : (
                <div>
                  {/* Table header */}
                  <div style={{
                    display: "grid", gridTemplateColumns: "100px 1fr 80px 80px 80px 80px",
                    gap: 8, padding: "8px 12px",
                    fontSize: 9, color: "#1e3a55", letterSpacing: 1,
                    borderBottom: "1px solid #0f2540", marginBottom: 4
                  }}>
                    <span>TANGGAL</span><span>EVENT</span><span style={{ textAlign: "right" }}>AKTUAL</span>
                    <span style={{ textAlign: "right" }}>ESTIMASI</span><span style={{ textAlign: "right" }}>SEBELUM</span>
                    <span style={{ textAlign: "right" }}>DAMPAK</span>
                  </div>

                  {fund.events.map((e, i) => {
                    const actual = e.actual != null ? parseFloat(e.actual) : null;
                    const est = e.estimate != null ? parseFloat(e.estimate) : null;
                    const surprise = actual != null && est != null ? actual - est : null;
                    const impactCol = e.impact === "high" ? "#ff2255" : e.impact === "medium" ? "#f5d020" : "#4a6a88";
                    const impactIcon = e.impact === "high" ? "🔴" : e.impact === "medium" ? "🟡" : "⚪";

                    return (
                      <div key={i} style={{
                        display: "grid", gridTemplateColumns: "100px 1fr 80px 80px 80px 80px",
                        gap: 8, padding: "10px 12px",
                        borderBottom: "1px solid #07111e",
                        background: i % 2 === 0 ? "transparent" : "#040c1808",
                        alignItems: "center"
                      }}>
                        <span style={{ fontSize: 10, color: "#3a6080" }}>{e.date ? dateStr(e.date) : "–"}</span>
                        <span style={{ fontSize: 11, color: "#8aa8c4", lineHeight: 1.3 }}>
                          {(e.event || "–").slice(0, 45)}
                          {(e.event || "").length > 45 && "…"}
                        </span>
                        <span style={{
                          textAlign: "right", fontSize: 12, fontWeight: "700",
                          color: surprise > 0 ? "#00ff88" : surprise < 0 ? "#ff2255" : "#8aa8c4"
                        }}>
                          {actual != null ? e.actual : "–"}
                          {e.unit && <span style={{ fontSize: 9, opacity: 0.6 }}>{e.unit}</span>}
                        </span>
                        <span style={{ textAlign: "right", fontSize: 11, color: "#4a6a88" }}>
                          {e.estimate != null ? e.estimate : "–"}
                        </span>
                        <span style={{ textAlign: "right", fontSize: 11, color: "#2a4060" }}>
                          {e.prev != null ? e.prev : "–"}
                        </span>
                        <span style={{ textAlign: "right", fontSize: 10, color: impactCol }}>
                          {impactIcon} {e.impact || "–"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div style={{ fontSize: 9, color: "#1a3050", textAlign: "center", paddingTop: 4, lineHeight: 2 }}>
            Data: FreeCurrencyAPI · Frankfurter ECB · Finnhub Economic Calendar · Disclaimer: Bukan saran investasi. Selalu verifikasi dengan sumber resmi sebelum mengambil keputusan.
          </div>
        </div>
      </div>
    </div>
  );
}
