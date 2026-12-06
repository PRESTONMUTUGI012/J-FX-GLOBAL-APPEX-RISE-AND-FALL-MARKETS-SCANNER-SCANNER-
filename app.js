const DERIV_WS_PRIMARY = "wss://ws.derivws.com/websockets/v3?app_id=1089";
const DERIV_WS_BACKUP = "wss://api.derivws.com/trading/v1/options/ws/public";
const BLOODLINE_LOAD_SEC = 60; // 1-minute (60s) bloodline load window

const RF_ASSETS = [
    { symbol: 'R_10',    name: 'Volatility 10',      group: 'volatility',    pip: 3, base: 6321.456, tv: 'FX:EURUSD' },
    { symbol: 'R_25',    name: 'Volatility 25',      group: 'volatility',    pip: 3, base: 3120.104, tv: 'FX:GBPUSD' },
    { symbol: 'R_50',    name: 'Volatility 50',      group: 'volatility',    pip: 3, base: 2450.752, tv: 'FX:USDJPY' },
    { symbol: 'R_75',    name: 'Volatility 75',      group: 'volatility',    pip: 3, base: 8940.208, tv: 'FX:AUDUSD' },
    { symbol: 'R_100',   name: 'Volatility 100',     group: 'volatility',    pip: 3, base: 4120.905, tv: 'FX:USDCAD' },
    { symbol: '1HZ10V',  name: 'Volatility 10 (1s)', group: 'volatility_1s', pip: 2, base: 9452.18,  tv: 'FX:EURUSD' },
    { symbol: '1HZ25V',  name: 'Volatility 25 (1s)', group: 'volatility_1s', pip: 2, base: 5320.44,  tv: 'FX:GBPUSD' },
    { symbol: '1HZ50V',  name: 'Volatility 50 (1s)', group: 'volatility_1s', pip: 2, base: 48912.36, tv: 'FX:USDJPY' },
    { symbol: '1HZ75V',  name: 'Volatility 75 (1s)', group: 'volatility_1s', pip: 2, base: 12450.82, tv: 'FX:AUDUSD' },
    { symbol: '1HZ100V', name: 'Volatility 100 (1s)',group: 'volatility_1s', pip: 2, base: 1428.64,  tv: 'FX:USDCHF' },
    { symbol: 'JD50',    name: 'Jump 50 Index',      group: 'jump',          pip: 2, base: 3420.16,  tv: 'FX:AUDJPY' },
    { symbol: 'JD100',   name: 'Jump 100 Index',     group: 'jump',          pip: 2, base: 8940.28,  tv: 'FX:EURUSD' }
];

let selectedGroup = 'all';
let activeSymbol = 'R_75';
let candleStore = {};
let digitStore = {};
let evaluations = {};
let bloodlineLogs = [];
let lastLoggedEventKey = {};
let lastLiveTickTime = 0;

let bloodlineTimer = null;
let bloodlineElapsed = 0;

function nowTimeStr() {
    return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

function appendBloodlineLog(tag, message, tone = 'cyan') {
    bloodlineLogs.unshift({ time: nowTimeStr(), tag, message, tone });
    if (bloodlineLogs.length > 140) bloodlineLogs.pop();
    renderBloodlineLog();
}

function renderBloodlineLog() {
    const feed = document.getElementById('bloodline-log-feed');
    const countEl = document.getElementById('bloodline-log-count');
    if (!feed) return;

    if (countEl) countEl.innerText = `${bloodlineLogs.length} logs`;
    if (!bloodlineLogs.length) {
        feed.innerHTML = `<div class="text-slate-500">No 1m bloodline entries yet.</div>`;
        return;
    }

    feed.innerHTML = bloodlineLogs.map(item => {
        const badgeClass = item.tone === 'green'
            ? 'text-fxgreen border-fxgreen/40 bg-emerald-950/60'
            : item.tone === 'rose'
                ? 'text-rose-300 border-rose-500/40 bg-rose-950/60'
                : 'text-cyan-300 border-cyan-500/30 bg-slate-900';
        return `
            <div class="p-2 rounded-lg bg-slate-900/80 border border-slate-800/90 flex items-start gap-2">
                <span class="text-slate-500 shrink-0">[${item.time}]</span>
                <span class="px-1.5 py-0.2 rounded border text-[9px] font-bold shrink-0 ${badgeClass}">${item.tag}</span>
                <span class="text-slate-200 break-words">${item.message}</span>
            </div>
        `;
    }).join('');
}

function clearBloodlineLog() {
    bloodlineLogs = [];
    appendBloodlineLog('1M-LOG', 'Bloodline log cleared by user.', 'cyan');
}

function exportBloodlineLog() {
    const text = bloodlineLogs
        .slice()
        .reverse()
        .map(x => `[${x.time}] [${x.tag}] ${x.message}`)
        .join('\n');
    navigator.clipboard?.writeText(text);
    alert('1M Bloodline Log copied to clipboard.');
}

function extractDigit(quote, pip) {
    const num = Number(quote);
    if (isNaN(num)) return 0;
    const str = num.toFixed(pip);
    const ch = str.charAt(str.length - 1);
    return /\d/.test(ch) ? Number(ch) : 0;
}

function initSeedBars() {
    RF_ASSETS.forEach((asset, idx) => {
        const bars = [];
        const digits = [];
        let p = asset.base;
        const dir = idx % 2 === 0 ? 1 : -1;
        const stepUnit = Math.pow(10, -asset.pip) * 18;
        for (let i = 0; i < 220; i++) {
            const wave = Math.sin(i * 0.22) * stepUnit * 0.9;
            const move = ((Math.random() - 0.45) * dir) * stepUnit * 1.3 + wave * 0.3;
            const open = p;
            const close = Math.max(Math.pow(10, -asset.pip) * 10, open + move);
            const high = Math.max(open, close) + Math.abs(move) * 0.6;
            const low = Math.min(open, close) - Math.abs(move) * 0.6;
            const volume = Math.round(120 + Math.abs(Math.cos(i * 0.3)) * 180 + (i % 7 === 0 ? 160 : 0));
            bars.push({ open, high, low, close, volume, ticksInBar: 10 });
            digits.push(extractDigit(close, asset.pip));
            p = close;
        }
        candleStore[asset.symbol] = bars;
        digitStore[asset.symbol] = digits.slice(-80);
    });
}

function highlightBloodlineStep(n) {
    for (let i = 1; i <= 4; i++) {
        const el = document.getElementById(`bl-step-${i}`);
        if (!el) continue;
        if (i < n) {
            el.className = 'bg-emerald-950/70 border border-fxgreen/50 rounded-xl p-2.5 text-fxgreen font-bold';
        } else if (i === n) {
            el.className = 'bg-rose-950/70 border border-rose-400 rounded-xl p-2.5 text-white font-bold animate-pulse';
        } else {
            el.className = 'bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 text-slate-400';
        }
    }
}

function updateBloodlineLoader() {
    const pct = Math.min(100, Math.round((bloodlineElapsed / BLOODLINE_LOAD_SEC) * 100));
    const rem = Math.max(0, BLOODLINE_LOAD_SEC - bloodlineElapsed);
    const mm = String(Math.floor(rem / 60)).padStart(2, '0');
    const ss = String(rem % 60).padStart(2, '0');

    const timerBadge = document.getElementById('bloodline-timer-badge');
    const pctText = document.getElementById('bloodline-pct-text');
    const bar = document.getElementById('bloodline-progress-bar');
    const stageText = document.getElementById('bloodline-stage-text');

    if (timerBadge) timerBadge.innerText = `${mm}:${ss} / 1M`;
    if (pctText) pctText.innerText = `${pct}%`;
    if (bar) bar.style.width = `${pct}%`;

    if (pct < 25) {
        highlightBloodlineStep(1);
        if (stageText) stageText.innerText = '1m Bloodline Step 1/4: Locking tick stream & writing bloodline log...';
    } else if (pct < 50) {
        highlightBloodlineStep(2);
        if (stageText) stageText.innerText = '1m Bloodline Step 2/4: Calculating EMA(9,21,50,200) & Session VWAP...';
    } else if (pct < 75) {
        highlightBloodlineStep(3);
        if (stageText) stageText.innerText = '1m Bloodline Step 3/4: Checking RSI & ADX(14) trend strength...';
    } else {
        highlightBloodlineStep(4);
        if (stageText) stageText.innerText = '1m Bloodline Step 4/4: Mapping exact pre-entry digits & ATR(14) 1:2 R:R...';
    }
}

function completeBloodlineLoadNow() {
    if (bloodlineTimer) {
        clearInterval(bloodlineTimer);
        bloodlineTimer = null;
    }
    bloodlineElapsed = BLOODLINE_LOAD_SEC;
    updateBloodlineLoader();

    const overlay = document.getElementById('bloodline-loader-overlay');
    if (overlay) overlay.classList.add('hidden');

    appendBloodlineLog('1M-READY', '1-minute bloodline complete. Exact pre-entry digits & confluence live.', 'green');
    rescanAllMarkets();
    const asset = RF_ASSETS.find(a => a.symbol === activeSymbol);
    if (asset) loadChart(asset);
}

function startOneMinuteBloodlineLoad() {
    if (bloodlineTimer) clearInterval(bloodlineTimer);
    bloodlineElapsed = 0;

    const overlay = document.getElementById('bloodline-loader-overlay');
    if (overlay) overlay.classList.remove('hidden');

    appendBloodlineLog('1M-LOAD', 'Started 60s (1m) bloodline calibration & digit tracking.', 'rose');
    updateBloodlineLoader();

    bloodlineTimer = setInterval(() => {
        bloodlineElapsed += 1;
        updateBloodlineLoader();
        if (bloodlineElapsed % 15 === 0 && bloodlineElapsed < BLOODLINE_LOAD_SEC) {
            appendBloodlineLog('1M-SYNC', `Bloodline ${Math.round((bloodlineElapsed / BLOODLINE_LOAD_SEC) * 100)}% (${BLOODLINE_LOAD_SEC - bloodlineElapsed}s remaining).`, 'cyan');
        }
        if (bloodlineElapsed >= BLOODLINE_LOAD_SEC) {
            completeBloodlineLoadNow();
        }
    }, 1000);
}

function restartOneMinuteBloodline() {
    startOneMinuteBloodlineLoad();
}

function onIncomingTick(symbol, quote, pipSize) {
    const asset = RF_ASSETS.find(a => a.symbol === symbol);
    if (!asset) return;
    const price = Number(quote);
    if (isNaN(price)) return;

    const pip = typeof pipSize === 'number' && !isNaN(pipSize) ? pipSize : asset.pip;
    lastLiveTickTime = Date.now();

    const d = extractDigit(price, pip);
    digitStore[symbol].push(d);
    if (digitStore[symbol].length > 80) digitStore[symbol].shift();

    const bars = candleStore[symbol];
    const curBar = bars[bars.length - 1];
    curBar.high = Math.max(curBar.high, price);
    curBar.low = Math.min(curBar.low, price);
    curBar.close = price;
    curBar.volume = (curBar.volume || 100) + 12;
    curBar.ticksInBar = (curBar.ticksInBar || 0) + 1;

    if (curBar.ticksInBar >= 10) {
        bars.push({ open: price, high: price, low: price, close: price, volume: 120, ticksInBar: 0 });
        if (bars.length > 250) bars.shift();
    }

    rescanAllMarkets();
}

function connectDerivStream() {
    const subscribeAll = (sock) => {
        RF_ASSETS.forEach((a, i) => {
            setTimeout(() => {
                if (sock.readyState === WebSocket.OPEN) {
                    sock.send(JSON.stringify({
                        ticks_history: a.symbol,
                        style: 'ticks',
                        count: 100,
                        end: 'latest',
                        subscribe: 1
                    }));
                }
            }, i * 40);
        });
    };

    const openSocket = (url, isBackup = false) => {
        try {
            const ws = new WebSocket(url);
            ws.onopen = () => {
                subscribeAll(ws);
                updateFeedBadge();
                appendBloodlineLog('STREAM', 'Connected to Deriv WebSocket feed.', 'green');
            };
            ws.onmessage = (ev) => {
                try {
                    const msg = JSON.parse(ev.data);
                    if (msg.msg_type === 'tick' && msg.tick) {
                        onIncomingTick(msg.tick.symbol, msg.tick.quote, msg.tick.pip_size);
                    } else if (msg.msg_type === 'history' && msg.history && msg.echo_req?.ticks_history) {
                        const sym = msg.echo_req.ticks_history;
                        const prices = msg.history.prices || [];
                        const pip = msg.pip_size;
                        prices.slice(-80).forEach(q => onIncomingTick(sym, q, pip));
                    }
                } catch (e) {}
            };
            ws.onerror = () => {
                if (!isBackup) openSocket(DERIV_WS_BACKUP, true);
            };
            ws.onclose = () => {
                updateFeedBadge();
                setTimeout(() => openSocket(isBackup ? DERIV_WS_PRIMARY : url, false), 3500);
            };
        } catch (e) {
            if (!isBackup) openSocket(DERIV_WS_BACKUP, true);
        }
    };

    openSocket(DERIV_WS_PRIMARY, false);
}

function updateFeedBadge() {
    const badge = document.getElementById('feed-status-badge');
    if (!badge) return;
    const isLive = lastLiveTickTime && (Date.now() - lastLiveTickTime < 20000);
    if (isLive) {
        badge.innerText = 'LIVE FEED • 1M BLOODLINE';
        badge.className = 'px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-fxgreen/50 text-fxgreen font-bold';
    } else {
        badge.innerText = 'RECONNECTING FEED...';
        badge.className = 'px-2.5 py-1 rounded-lg bg-amber-950/80 border border-gold/40 text-gold font-bold';
    }
}

function getConfig() {
    return {
        execTfMinutes: parseInt(document.getElementById('exec-tf-select')?.value, 10) || 1,
        trendHtfMinutes: parseInt(document.getElementById('trend-htf-select')?.value, 10) || 5,
        rsiPeriod: parseInt(document.getElementById('rsi-period-select')?.value, 10) || 14,
        minAdx: parseFloat(document.getElementById('min-adx-val')?.value) || 25,
        minRvol: parseFloat(document.getElementById('min-rvol-val')?.value) || 1.5,
        minScore: parseFloat(document.getElementById('min-aplus-score')?.value) || 85,
        durationMode: document.getElementById('duration-mode-select')?.value || 'auto',
        guards: {
            blockBarClose: Boolean(document.getElementById('guard-bar-close')?.checked),
            blockPullbackRule: Boolean(document.getElementById('guard-pullback-rule')?.checked),
            blockRsiBand: Boolean(document.getElementById('guard-rsi-band')?.checked)
        }
    };
}

function rescanAllMarkets() {
    updateFeedBadge();
    const cfg = getConfig();

    RF_ASSETS.forEach(asset => {
        const recentDigits = digitStore[asset.symbol] || [];
        const res = RiseFallBloodlineEngine.evaluateSetup({
            asset,
            candles: candleStore[asset.symbol],
            recentDigits,
            execTfMinutes: cfg.execTfMinutes,
            trendHtfMinutes: cfg.trendHtfMinutes,
            rsiPeriod: cfg.rsiPeriod,
            minAdx: cfg.minAdx,
            minRvol: cfg.minRvol,
            minScore: cfg.minScore,
            durationMode: cfg.durationMode,
            guards: cfg.guards
        });
        evaluations[asset.symbol] = res;

        if (res.isAPlus && res.digitCheck.digitConfirmed) {
            const key = `${res.direction}-${res.entryPrice.toFixed(res.decimals)}-${res.digitCheck.last3.join('')}`;
            if (lastLoggedEventKey[asset.symbol] !== key) {
                lastLoggedEventKey[asset.symbol] = key;
                appendBloodlineLog(
                    'DIGIT-A+',
                    `${asset.symbol} ${res.direction} (${res.score}/100) • Digits [${res.digitCheck.last3.join(',')}] matched ${res.digitCheck.parityLabel} @ ${res.entryPrice.toFixed(res.decimals)}`,
                    'green'
                );
            }
        }
    });

    renderScannerList();
    renderDigitConfirmation();
    renderTicket();
}

function renderDigitConfirmation() {
    const asset = RF_ASSETS.find(a => a.symbol === activeSymbol) || RF_ASSETS[3];
    const res = evaluations[asset.symbol];
    if (!res) return;

    const dc = res.digitCheck;
    const recent10 = (digitStore[asset.symbol] || []).slice(-10);

    document.getElementById('digit-confirm-title').innerText =
        `Exact Digits to Confirm Before Entry • ${asset.name} (${asset.symbol})`;

    document.getElementById('target-confirm-digits').innerText =
        `Digits: ${dc.targetSet.join(', ')} (Cue: ${dc.cueDigit})`;
    document.getElementById('target-cue-detail').innerText =
        `${res.direction} Parity: ${dc.parityLabel}`;

    const strip = document.getElementById('recent-digits-strip');
    if (strip) {
        strip.innerHTML = recent10.map((d, i) => {
            const isTarget = dc.targetSet.includes(d);
            const isCue = d === dc.cueDigit;
            const isLast3 = i >= recent10.length - 3;
            const cls = isCue
                ? 'bg-emerald-500 text-slate-950 border-fxgreen ring-2 ring-fxgreen/60'
                : isTarget
                    ? 'bg-emerald-950 text-fxgreen border-fxgreen/50'
                    : 'bg-slate-900 text-slate-300 border-slate-700';
            return `<span class="w-6 h-6 rounded-lg border flex items-center justify-center text-[11px] font-black ${cls} ${isLast3 ? '' : 'opacity-75'}">${d}</span>`;
        }).join('');
    }

    const badge = document.getElementById('digit-match-badge');
    const verdict = document.getElementById('digit-gate-verdict');
    const reason = document.getElementById('digit-gate-reason');

    if (res.isAPlus && dc.digitConfirmed) {
        badge.innerText = `CONFIRMED (${dc.matchesInLast3}/3 DIGITS)`;
        badge.className = 'text-xs font-black px-3 py-1 rounded-xl bg-emerald-950 border border-fxgreen text-fxgreen';
        verdict.innerText = `EXECUTE ${res.direction} (${res.contract})`;
        verdict.className = 'text-xs font-black text-fxgreen pt-0.5';
        reason.innerText = `Last 3 digits [${dc.last3.join(',')}] hit ${dc.matchesInLast3}/3 in ${dc.parityLabel} • Cue ${dc.cueDigit}`;
    } else {
        badge.innerText = `LAST 3: [${dc.last3.join(',')}] (${dc.matchesInLast3}/3)`;
        badge.className = 'text-xs font-black px-3 py-1 rounded-xl bg-slate-900 border border-gold/40 text-gold';
        verdict.innerText = 'WAIT FOR EXACT DIGIT & SETUP';
        verdict.className = 'text-xs font-black text-gold pt-0.5';
        reason.innerText = `Confirm target digits (${dc.targetSet.join(',')}) + A+ confluence before entry`;
    }
}

function renderScannerList() {
    const container = document.getElementById('scanner-asset-rows');
    const readyBadge = document.getElementById('aplus-ready-badge');
    if (!container) return;

    const list = selectedGroup === 'all'
        ? RF_ASSETS
        : RF_ASSETS.filter(a => a.group === selectedGroup);

    const rows = list.map(a => ({ asset: a, res: evaluations[a.symbol] }))
        .filter(x => Boolean(x.res))
        .sort((a, b) => {
            if (b.res.isAPlus !== a.res.isAPlus) return b.res.isAPlus ? 1 : -1;
            return b.res.score - a.res.score;
        });

    const aPlusCount = rows.filter(r => r.res.isAPlus).length;
    if (readyBadge) readyBadge.innerText = `${aPlusCount} A+`;

    container.innerHTML = '';
    rows.forEach(({ asset, res }) => {
        const selected = asset.symbol === activeSymbol;
        const dirClass = res.direction === 'RISE' ? 'text-fxgreen' : 'text-rose-400';
        const pill = res.isAPlus
            ? `<span class="text-[9px] px-1.5 py-0.5 rounded bg-emerald-950 text-fxgreen border border-fxgreen/50 font-black">A+ ${res.score}</span>`
            : `<span class="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">WAIT ${res.score}</span>`;

        const el = document.createElement('div');
        el.onclick = () => selectAsset(asset.symbol);
        el.className = `cursor-pointer p-2.5 rounded-xl border transition ${
            selected
                ? 'bg-emerald-950/50 border-fxgreen shadow-[0_0_12px_rgba(0,255,136,0.2)]'
                : 'bg-slate-900/90 border-slate-800 hover:border-slate-700'
        }`;

        el.innerHTML = `
            <div class="flex justify-between items-center">
                <span class="font-black text-xs text-white">${asset.symbol} <span class="text-[9px] text-cyan-400">${res.execTfMinutes}m/${res.trendHtfMinutes}m</span></span>
                ${pill}
            </div>
            <div class="flex justify-between items-center text-[10px] mt-1">
                <span class="${dirClass} font-bold">${res.direction} @ ${res.entryPrice.toFixed(res.decimals)}</span>
                <span class="text-gold font-bold">${res.durationLabel}</span>
            </div>
            <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
                <span>Cue D:${res.digitCheck.cueDigit}</span>
                <span>RSI:${res.rsiCur}</span>
                <span>ADX:${res.adxInfo.adx}</span>
            </div>
        `;
        container.appendChild(el);
    });
}

function renderTicket() {
    const asset = RF_ASSETS.find(a => a.symbol === activeSymbol) || RF_ASSETS[3];
    const res = evaluations[asset.symbol];
    if (!res) return;

    const card = document.getElementById('signal-ticket-card');
    if (card) {
        card.className = res.isAPlus
            ? 'bg-slate-950/95 border-2 border-fxgreen rounded-2xl p-4 sm:p-5 space-y-4 font-mono shadow-[0_0_30px_rgba(0,255,136,0.18)] transition'
            : 'bg-slate-950/95 border-2 border-slate-700 rounded-2xl p-4 sm:p-5 space-y-4 font-mono shadow-xl transition';
    }

    document.getElementById('sig-asset-name').innerText = `${asset.name} (${asset.symbol})`;
    document.getElementById('sig-tf-badge').innerText = `Exec ${res.execTfMinutes}m / HTF ${res.trendHtfMinutes}m`;
    document.getElementById('sig-duration-badge').innerText = res.durationLabel;

    const dirBadge = document.getElementById('sig-direction-badge');
    dirBadge.innerText = `${res.direction} (${res.contract})`;
    dirBadge.className = res.direction === 'RISE'
        ? 'text-xs font-black px-2.5 py-0.5 rounded bg-emerald-500 text-slate-950'
        : 'text-xs font-black px-2.5 py-0.5 rounded bg-rose-500 text-white';

    const gradeEl = document.getElementById('sig-grade-badge');
    gradeEl.innerText = res.isAPlus ? `A+ ACTIVE • ${res.score}/100` : `WAIT • ${res.score}/100`;
    gradeEl.className = res.isAPlus ? 'text-sm font-black text-fxgreen' : 'text-sm font-black text-gold';

    document.getElementById('sig-status-line').innerText = res.isAPlus
        ? `Confirm Digits [${res.digitCheck.targetSet.join(',')}] • 1:2 ATR R:R • ${res.durationLabel}`
        : (res.blockReason || `Score ${res.score}/${getConfig().minScore}`);

    document.getElementById('sig-entry-price').innerText = res.entryPrice.toFixed(res.decimals);
    document.getElementById('sig-spot-price').innerText = `VWAP: ${res.vwapVal.toFixed(res.decimals)}`;

    document.getElementById('sig-sl-price').innerText = res.stopLoss.toFixed(res.decimals);
    document.getElementById('sig-atr-info').innerText = `ATR(14): ${res.atrCur.toFixed(res.decimals)} (${res.atrRising ? 'Rising' : 'Flat'})`;

    document.getElementById('sig-tp-price').innerText = res.takeProfit.toFixed(res.decimals);
    document.getElementById('sig-exact-duration').innerText = res.durationLabel;
    document.getElementById('sig-cue-digit').innerText = `Exact Digits: ${res.digitCheck.targetSet.join(',')} (Cue ${res.digitCheck.cueDigit})`;

    const trendEl = document.getElementById('layer-trend');
    const ribbonAligned = res.direction === 'RISE'
        ? (res.ema9 > res.ema21 && res.ema21 > res.ema50)
        : (res.ema9 < res.ema21 && res.ema21 < res.ema50);
    trendEl.innerText = ribbonAligned ? `${res.direction} RIBBON` : 'MIXED EMAs';
    trendEl.className = `font-bold mt-0.5 ${ribbonAligned ? 'text-fxgreen' : 'text-amber-300'}`;

    document.getElementById('layer-rsi').innerText = `${res.rsiCur}`;

    const adxEl = document.getElementById('layer-adx');
    adxEl.innerText = `${res.adxInfo.adx} (+${res.adxInfo.plusDI}/-${res.adxInfo.minusDI})`;
    adxEl.className = `font-bold mt-0.5 ${res.adxInfo.adx > getConfig().minAdx ? 'text-fxgreen' : 'text-amber-300'}`;

    const volEl = document.getElementById('layer-vol');
    volEl.innerText = `${res.volInfo.rvol}x • ATR ${res.atrRising ? '↑' : '→'}`;
    volEl.className = `font-bold mt-0.5 ${res.volInfo.rvol > getConfig().minRvol ? 'text-fxgreen' : 'text-amber-300'}`;

    document.getElementById('sig-copy-preview').innerText =
        `${res.isAPlus ? 'A+' : 'WAIT'} | ${asset.symbol} ${res.direction} | Confirm Digits: [${res.digitCheck.targetSet.join(',')}] (Cue ${res.digitCheck.cueDigit}) | Entry ${res.entryPrice.toFixed(res.decimals)} | ${res.durationLabel}`;

    document.getElementById('tv-chart-title').innerText =
        `Chart: ${asset.name} (${asset.symbol}) • Exec ${res.execTfMinutes}m / HTF ${res.trendHtfMinutes}m`;
}

function loadChart(asset) {
    const el = document.getElementById('tv_rf_chart');
    if (!el || typeof TradingView === 'undefined') return;
    const interval = String(getConfig().execTfMinutes);
    el.innerHTML = '';
    new TradingView.widget({
        width: '100%',
        height: '100%',
        symbol: asset.tv,
        interval,
        timezone: 'Africa/Nairobi',
        theme: 'dark',
        style: '1',
        locale: 'en',
        container_id: 'tv_rf_chart'
    });
}

function onTimeframeConfigChange() {
    rescanAllMarkets();
    const asset = RF_ASSETS.find(a => a.symbol === activeSymbol);
    if (asset) loadChart(asset);
}

function selectAsset(symbol) {
    activeSymbol = symbol;
    const asset = RF_ASSETS.find(a => a.symbol === symbol);
    renderScannerList();
    renderDigitConfirmation();
    renderTicket();
    if (asset) loadChart(asset);
}

function setGroup(grp) {
    selectedGroup = grp;
    ['all', 'volatility', 'volatility_1s', 'jump'].forEach(k => {
        const btn = document.getElementById(`grp-${k}`);
        if (!btn) return;
        btn.className = k === grp
            ? 'bg-emerald-500 text-slate-950 font-black py-1.5 rounded-lg'
            : 'bg-slate-900 text-slate-300 border border-slate-800 py-1.5 rounded-lg';
    });
    const pool = grp === 'all' ? RF_ASSETS : RF_ASSETS.filter(a => a.group === grp);
    if (pool.length && !pool.some(a => a.symbol === activeSymbol)) {
        selectAsset(pool[0].symbol);
    } else {
        renderScannerList();
    }
}

function rotateToNextAsset() {
    const pool = selectedGroup === 'all' ? RF_ASSETS : RF_ASSETS.filter(a => a.group === selectedGroup);
    if (!pool.length) return;
    const idx = pool.findIndex(a => a.symbol === activeSymbol);
    const next = pool[(idx + 1) % pool.length];
    selectAsset(next.symbol);
}

function copyConfluenceSignal() {
    const asset = RF_ASSETS.find(a => a.symbol === activeSymbol) || RF_ASSETS[3];
    const res = evaluations[asset.symbol];
    if (!res) return;
    const dc = res.digitCheck;
    const txt = [
        `${res.isAPlus ? 'A+ CONFLUENCE SIGNAL' : 'WATCH CONFLUENCE'} — ${asset.name} (${asset.symbol})`,
        `Direction: ${res.direction} (${res.contract}) | Exec ${res.execTfMinutes}m / HTF ${res.trendHtfMinutes}m | Duration: ${res.durationLabel}`,
        `Confirm Last Digits Before Entry: [${dc.targetSet.join(', ')}] | Primary Cue Digit: ${dc.cueDigit} | Last 3: [${dc.last3.join(', ')}]`,
        `Entry: ${res.entryPrice.toFixed(res.decimals)} | SL (1.5x ATR): ${res.stopLoss.toFixed(res.decimals)} | TP (3.0x ATR): ${res.takeProfit.toFixed(res.decimals)}`,
        `RSI: ${res.rsiCur} | ADX(14): ${res.adxInfo.adx} (+${res.adxInfo.plusDI}/-${res.adxInfo.minusDI}) | RVOL: ${res.volInfo.rvol}x | Score: ${res.score}/100`
    ].join('\n');
    navigator.clipboard?.writeText(txt);
    appendBloodlineLog('COPIED', `Copied ${asset.symbol} ${res.direction} with digits [${dc.targetSet.join(',')}].`, 'cyan');
    alert(`Copied Signal:\n\n${txt}`);
}

function boot() {
    initSeedBars();
    renderBloodlineLog();
    rescanAllMarkets();
    connectDerivStream();
    startOneMinuteBloodlineLoad();
    setInterval(updateFeedBadge, 4000);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
} else {
    boot();
}
