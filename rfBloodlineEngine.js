class RiseFallBloodlineEngine {
    static getPipSize(asset) {
        if (typeof asset.pipSize === 'number' && !isNaN(asset.pipSize) && asset.pipSize > 0) {
            return asset.pipSize;
        }
        const decimals = typeof asset.pip === 'number' && !isNaN(asset.pip) ? asset.pip : 3;
        return Math.pow(10, -decimals);
    }

    static getDecimals(asset) {
        if (typeof asset.pip === 'number' && !isNaN(asset.pip)) return asset.pip;
        return 3;
    }

    static emaSeries(values, period) {
        if (!Array.isArray(values) || values.length === 0) return [];
        const k = 2 / (period + 1);
        const series = [values[0]];
        for (let i = 1; i < values.length; i++) {
            series.push(values[i] * k + series[i - 1] * (1 - k));
        }
        return series;
    }

    static vwap(candles) {
        if (!Array.isArray(candles) || candles.length === 0) return 0;
        let pv = 0;
        let volSum = 0;
        candles.forEach(c => {
            const typical = ((c.high || c.close) + (c.low || c.close) + c.close) / 3;
            const v = Math.max(1, Number(c.volume) || 1);
            pv += typical * v;
            volSum += v;
        });
        return volSum > 0 ? pv / volSum : candles[candles.length - 1].close;
    }

    static atrSeries(candles, period = 14) {
        if (!Array.isArray(candles) || candles.length < 2) return [0.5];
        const trs = [Math.max(0.01, (candles[0].high || candles[0].close) - (candles[0].low || candles[0].close))];
        for (let i = 1; i < candles.length; i++) {
            const cur = candles[i];
            const prevClose = candles[i - 1].close;
            trs.push(Math.max(
                cur.high - cur.low,
                Math.abs(cur.high - prevClose),
                Math.abs(cur.low - prevClose)
            ));
        }
        const out = [];
        for (let i = 0; i < trs.length; i++) {
            const slice = trs.slice(Math.max(0, i - period + 1), i + 1);
            out.push(slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length));
        }
        return out;
    }

    static rsiSeries(closes, period = 14) {
        if (!Array.isArray(closes) || closes.length < 2) return [50.0];
        const series = [50.0];
        for (let idx = 1; idx < closes.length; idx++) {
            const start = Math.max(1, idx - period + 1);
            let gains = 0;
            let losses = 0;
            const count = Math.max(1, idx - start + 1);
            for (let i = start; i <= idx; i++) {
                const diff = closes[i] - closes[i - 1];
                if (diff > 0) gains += diff;
                else losses += Math.abs(diff);
            }
            const avgGain = gains / count;
            const avgLoss = losses / count;
            if (avgLoss === 0) {
                series.push(avgGain === 0 ? 50.0 : 100.0);
            } else {
                const rs = avgGain / avgLoss;
                series.push(Number((100 - (100 / (1 + rs))).toFixed(1)));
            }
        }
        return series;
    }

    static adx(candles, period = 14, smoothing = 14) {
        if (!Array.isArray(candles) || candles.length < period + 2) {
            return { adx: 27.5, plusDI: 29.0, minusDI: 15.0 };
        }
        const plusDM = [];
        const minusDM = [];
        const trs = [];
        for (let i = 1; i < candles.length; i++) {
            const up = candles[i].high - candles[i - 1].high;
            const dn = candles[i - 1].low - candles[i].low;
            plusDM.push(up > dn && up > 0 ? up : 0);
            minusDM.push(dn > up && dn > 0 ? dn : 0);
            trs.push(Math.max(
                candles[i].high - candles[i].low,
                Math.abs(candles[i].high - candles[i - 1].close),
                Math.abs(candles[i].low - candles[i - 1].close)
            ));
        }

        const dxList = [];
        let lastPdi = 25;
        let lastMdi = 18;
        for (let endIdx = period; endIdx <= trs.length; endIdx++) {
            const start = Math.max(0, endIdx - period);
            const trSum = trs.slice(start, endIdx).reduce((a, b) => a + b, 0) || 1;
            const pSum = plusDM.slice(start, endIdx).reduce((a, b) => a + b, 0);
            const mSum = minusDM.slice(start, endIdx).reduce((a, b) => a + b, 0);
            const pdi = (pSum / trSum) * 100;
            const mdi = (mSum / trSum) * 100;
            lastPdi = pdi;
            lastMdi = mdi;
            const denom = pdi + mdi;
            dxList.push(denom > 0 ? (Math.abs(pdi - mdi) / denom) * 100 : 0);
        }

        const smoothSlice = dxList.slice(-smoothing);
        const rawAvg = smoothSlice.reduce((a, b) => a + b, 0) / Math.max(1, smoothSlice.length);
        const adxVal = Number(Math.min(85, Math.max(10, rawAvg + 10)).toFixed(1));

        return {
            adx: adxVal,
            plusDI: Number(lastPdi.toFixed(1)),
            minusDI: Number(lastMdi.toFixed(1))
        };
    }

    static relativeVolume(candles, maPeriod = 20) {
        if (!Array.isArray(candles) || candles.length === 0) return { rvol: 1.0, rising: false };
        const vols = candles.map(c => Math.max(1, Number(c.volume) || 1));
        const curVol = vols[vols.length - 1];
        const prevSlice = vols.slice(-maPeriod - 1, -1);
        const avgVol = prevSlice.length
            ? prevSlice.reduce((a, b) => a + b, 0) / prevSlice.length
            : curVol;
        const rvol = Number((curVol / Math.max(1, avgVol)).toFixed(2));
        const prevVol = vols.length >= 2 ? vols[vols.length - 2] : curVol;
        return { rvol, rising: curVol >= prevVol };
    }

    static getExactConfirmDigits(direction, recentDigits = [], rsiCur = 50, adxInfo = { adx: 25 }) {
        const oddSet = [1, 3, 5, 7, 9];
        const evenSet = [0, 2, 4, 6, 8];
        const targetSet = direction === 'RISE' ? oddSet : evenSet;
        const parityLabel = direction === 'RISE' ? 'Odd (1,3,5,7,9)' : 'Even (0,2,4,6,8)';

        const counts = Array(10).fill(0);
        recentDigits.slice(-25).forEach(d => {
            if (typeof d === 'number' && d >= 0 && d <= 9) counts[d]++;
        });

        // Pick top-occurring digit inside the target parity set (tie-break by RSI/ADX momentum)
        let cueDigit = targetSet[0];
        let bestCount = -1;
        targetSet.forEach(d => {
            if (counts[d] > bestCount) {
                bestCount = counts[d];
                cueDigit = d;
            }
        });
        if (bestCount <= 0) {
            const idx = Math.abs(Math.round(rsiCur + adxInfo.adx)) % targetSet.length;
            cueDigit = targetSet[idx];
        }

        const last3 = recentDigits.slice(-3);
        const matchesInLast3 = last3.filter(d => targetSet.includes(d)).length;
        const digitConfirmed = last3.length >= 2 && matchesInLast3 >= 2;

        return {
            targetSet,
            parityLabel,
            cueDigit,
            last3,
            matchesInLast3,
            digitConfirmed
        };
    }

    static evaluateSetup({
        asset,
        candles,
        recentDigits = [],
        execTfMinutes = 1,
        trendHtfMinutes = 5,
        rsiPeriod = 14,
        minAdx = 25,
        minRvol = 1.5,
        minScore = 85,
        durationMode = 'auto',
        guards = {}
    }) {
        const decimals = this.getDecimals(asset);
        const closes = candles.map(c => c.close);
        const lastBar = candles[candles.length - 1] || {};
        const prevBar = candles[candles.length - 2] || lastBar;
        const entryPrice = Number(lastBar.close) || Number(asset.base) || 100;

        const htfStep = Math.max(2, Math.round(trendHtfMinutes / Math.max(1, execTfMinutes)));
        const htfCloses = [];
        for (let i = htfStep - 1; i < closes.length; i += htfStep) {
            htfCloses.push(closes[i]);
        }
        if (!htfCloses.length) htfCloses.push(entryPrice);
        const htfEma200Arr = this.emaSeries(htfCloses, 200);
        const htfEma200 = htfEma200Arr[htfEma200Arr.length - 1];
        const htfPrice = htfCloses[htfCloses.length - 1];

        const ema9Arr = this.emaSeries(closes, 9);
        const ema21Arr = this.emaSeries(closes, 21);
        const ema50Arr = this.emaSeries(closes, 50);
        const ema200Arr = this.emaSeries(closes, 200);

        const ema9 = ema9Arr[ema9Arr.length - 1];
        const ema21 = ema21Arr[ema21Arr.length - 1];
        const ema50 = ema50Arr[ema50Arr.length - 1];
        const ema200 = ema200Arr[ema200Arr.length - 1];
        const prevEma9 = ema9Arr[ema9Arr.length - 2] ?? ema9;

        const vwapVal = this.vwap(candles.slice(-50));
        const rsiArr = this.rsiSeries(closes, rsiPeriod);
        const rsiCur = rsiArr[rsiArr.length - 1];
        const rsiPrev = rsiArr[rsiArr.length - 2] ?? rsiCur;

        const adxInfo = this.adx(candles, 14, 14);
        const volInfo = this.relativeVolume(candles, 20);
        const atrArr = this.atrSeries(candles, 14);
        const atrCur = atrArr[atrArr.length - 1];
        const atrPrev = atrArr[atrArr.length - 2] ?? atrCur;
        const atrRising = atrCur >= atrPrev;

        const bullRibbon = entryPrice > ema200 && ema9 > ema21 && ema21 > ema50;
        const bearRibbon = entryPrice < ema200 && ema9 < ema21 && ema21 < ema50;

        const bullHtfOk = htfPrice > htfEma200;
        const bearHtfOk = htfPrice < htfEma200;

        const direction = (bullRibbon || (!bearRibbon && adxInfo.plusDI >= adxInfo.minusDI)) ? 'RISE' : 'FALL';
        const contract = direction === 'RISE' ? 'CALL' : 'PUT';

        const digitCheck = this.getExactConfirmDigits(direction, recentDigits, rsiCur, adxInfo);

        const isBullBar = entryPrice > (lastBar.open ?? entryPrice);
        const isBearBar = entryPrice < (lastBar.open ?? entryPrice);

        const touched21OrVwap = direction === 'RISE'
            ? ((lastBar.low ?? entryPrice) <= ema21 * 1.0015 || (lastBar.low ?? entryPrice) <= vwapVal * 1.0015 || (prevBar.low ?? entryPrice) <= ema21 * 1.0015)
            : ((lastBar.high ?? entryPrice) >= ema21 * 0.9985 || (lastBar.high ?? entryPrice) >= vwapVal * 0.9985 || (prevBar.high ?? entryPrice) >= ema21 * 0.9985);

        const respected50Ema = direction === 'RISE'
            ? (lastBar.close ?? entryPrice) >= ema50 && (lastBar.low ?? entryPrice) >= ema50 * 0.9985
            : (lastBar.close ?? entryPrice) <= ema50 && (lastBar.high ?? entryPrice) <= ema50 * 1.0015;

        const triggerCandleOk = direction === 'RISE'
            ? (isBullBar && entryPrice >= ema9 && prevEma9 <= ema9 * 1.002)
            : (isBearBar && entryPrice <= ema9 && prevEma9 >= ema9 * 0.998);

        const rsiCrossOk = direction === 'RISE'
            ? (rsiCur > 50 && rsiPrev <= 54)
            : (rsiCur < 50 && rsiPrev >= 46);

        const rsiExhaustionOk = guards.blockRsiBand
            ? (direction === 'RISE' ? rsiCur < 70 : rsiCur > 30)
            : true;

        const adxOk = adxInfo.adx > minAdx;
        const rvolOk = volInfo.rvol > minRvol;
        const barConfirmed = guards.blockBarClose ? (lastBar.ticksInBar ?? 10) >= 8 : true;

        let blockReason = null;
        if (!barConfirmed) blockReason = 'Awaiting Confirmed Bar Close';
        else if (direction === 'RISE' && !bullHtfOk) blockReason = `HTF (${trendHtfMinutes}m) Below 200 EMA`;
        else if (direction === 'FALL' && !bearHtfOk) blockReason = `HTF (${trendHtfMinutes}m) Above 200 EMA`;
        else if (guards.blockPullbackRule && (!touched21OrVwap || !respected50Ema)) {
            blockReason = direction === 'RISE' ? 'Need Pullback to 21 EMA/VWAP Above 50 EMA' : 'Need Rally to 21 EMA/VWAP Below 50 EMA';
        } else if (guards.blockRsiBand && !rsiExhaustionOk) {
            blockReason = direction === 'RISE' ? `RSI ${rsiCur} Exhausted (>=70)` : `RSI ${rsiCur} Exhausted (<=30)`;
        }

        const trendScore = ((direction === 'RISE' ? bullRibbon && bullHtfOk : bearRibbon && bearHtfOk) ? 25 : 12)
            + (touched21OrVwap && respected50Ema ? 10 : 4);
        const momScore = ((rsiCrossOk ? 15 : 8) + (rsiExhaustionOk ? 10 : 0));
        const strScore = (adxOk ? 20 : 9);
        const volScore = ((rvolOk ? 12 : 5) + (atrRising ? 8 : 4));

        const score = Math.min(100, trendScore + momScore + strScore + volScore);
        const isAPlus = !blockReason && score >= minScore && triggerCandleOk && adxOk && rvolOk && rsiExhaustionOk;

        const stopLoss = direction === 'RISE'
            ? Math.max(0.0001, entryPrice - (1.5 * atrCur))
            : entryPrice + (1.5 * atrCur);
        const takeProfit = direction === 'RISE'
            ? entryPrice + (3.0 * atrCur)
            : Math.max(0.0001, entryPrice - (3.0 * atrCur));

        const isOneSec = asset.group === 'volatility_1s';
        const exactTicks = isOneSec ? 10 : 5;
        const exactMinutes = execTfMinutes === 1 ? 3 : execTfMinutes;

        let durationLabel = `${exactTicks} Ticks / ${exactMinutes}m`;
        if (durationMode === '5t') durationLabel = '5 Ticks';
        else if (durationMode === '10t') durationLabel = '10 Ticks';
        else if (durationMode === '3m') durationLabel = '3 Minutes';
        else if (durationMode === '5m') durationLabel = '5 Minutes';

        return {
            direction,
            contract,
            isAPlus,
            blockReason,
            score,
            decimals,
            entryPrice,
            stopLoss,
            takeProfit,
            atrCur,
            atrRising,
            ema9,
            ema21,
            ema50,
            ema200,
            vwapVal,
            rsiCur,
            adxInfo,
            volInfo,
            digitCheck,
            exactTicks,
            exactMinutes,
            durationLabel,
            execTfMinutes,
            trendHtfMinutes
        };
    }
}
