import { useState } from 'preact/hooks';
import { CITIES_DATA, getRegion } from '../../engine/data';
import { totalSoldiers } from '../../engine/engine';
import { pickTownsfolkQuote } from '../../engine/events';
import {
  MARKET_GOODS,
  computeMarketQuote,
  getCaravanRouteInfo,
} from '../../engine/market';
import type { GameAction, GameState, MarketGoodId, RegionId } from '../../engine/types';
import { TownsfolkPortrait } from '../svg/SvgAssets';

export function MarketSheet(props: {
  state: GameState;
  onAction: (action: GameAction) => void;
  onClose: () => void;
}) {
  const { state, onAction, onClose } = props;
  const [subTab, setSubTab] = useState<'trade' | 'caravan'>('trade');
  const [selectedGood, setSelectedGood] = useState<MarketGoodId>('royal_grain');
  const [tradeAmt, setTradeAmt] = useState<number>(20);

  // Caravan state
  const otherRegions = CITIES_DATA.regions.filter((r) => r.id !== state.player.region);
  const [destRegion, setDestRegion] = useState<RegionId>(
    (otherRegions[0]?.id as RegionId) ?? 'central_plains',
  );
  const [caravanGood, setCaravanGood] = useState<MarketGoodId>('silk');
  const [caravanAmt, setCaravanAmt] = useState<number>(10);
  const [escort, setEscort] = useState<number>(10);

  const buyQuote = computeMarketQuote({ state, good: selectedGood, side: 'buy', amount: tradeAmt });
  const sellQuote = computeMarketQuote({ state, good: selectedGood, side: 'sell', amount: tradeAmt });
  const ownedStock = Math.floor(state.stock[selectedGood] ?? 0);

  const merchantQuote = pickTownsfolkQuote(
    'market_up',
    state.events.lastQuoteIdx,
    state.elapsed + state.season + state.seed,
  ).text;
  const caravanQuote = pickTownsfolkQuote(
    'caravan_arrive',
    state.events.lastQuoteIdx,
    state.elapsed + state.market.caravans.length + state.seed,
  ).text;

  const routeInfo = getCaravanRouteInfo(
    state.player.region,
    destRegion,
    0,
    state.politics.activeDecree === 'promote_merchants',
  );
  const carLocalVal = computeMarketQuote({
    state,
    good: caravanGood,
    side: 'sell',
    amount: caravanAmt,
    ignoreRandom: true,
  });
  const carDestVal = computeMarketQuote({
    state,
    good: caravanGood,
    side: 'sell',
    amount: caravanAmt,
    destRegion,
    ignoreRandom: true,
  });
  const travelCost = Math.ceil(carLocalVal.totalSilver * routeInfo.travelCostRate);
  const maxEscort = totalSoldiers(state);

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="ตลาดและคาราวาน">
        <div class="sheet-header">
          <h2 class="sheet-title">ตลาดสินค้า 9 ชนิด & คาราวาน</h2>
          <button type="button" class="sheet-close" onClick={onClose}>
            ปิด
          </button>
        </div>

        <div class="mode-row">
          <button
            type="button"
            class={`mode-btn ${subTab === 'trade' ? 'active' : ''}`}
            onClick={() => setSubTab('trade')}
          >
            ซื้อขายในถิ่น (ฟรีคำสั่ง)
          </button>
          <button
            type="button"
            class={`mode-btn ${subTab === 'caravan' ? 'active' : ''}`}
            onClick={() => setSubTab('caravan')}
          >
            ส่งคาราวานข้ามภาค ({state.market.caravans.length})
          </button>
        </div>

        {subTab === 'trade' && (
          <>
            <div class="npc-blurb">
              <TownsfolkPortrait role="merchant_woman" label="แม่ค้าตลาด" className="portrait-xs" />
              <div>
                <div style="font-size: 12px; font-weight: 700; color: var(--ink-muted)">
                  แม่ค้าตลาด · เงินคลัง {Math.round(state.stock.silver).toLocaleString()} ตำลึง
                </div>
                <div style="font-size: 13px">“{merchantQuote}”</div>
              </div>
            </div>

            <div class="goods-grid">
              {MARKET_GOODS.map((g) => {
                const active = selectedGood === g.id;
                const stock = Math.floor(state.stock[g.id] ?? 0);
                const q = computeMarketQuote({ state, good: g.id, side: 'buy', amount: 1 });
                return (
                  <button
                    key={g.id}
                    type="button"
                    class={`good-chip ${active ? 'active' : ''}`}
                    onClick={() => setSelectedGood(g.id)}
                  >
                    <span class="zh-icon" style="font-size: 16px">{g.zh}</span>
                    <span style="font-size: 12px; font-weight: 700">{g.th}</span>
                    <span style="font-size: 11px; opacity: 0.85">
                      มี {stock} · {q.unitPrice.toFixed(1)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div class="card" style="padding: 10px">
              <div class="row-kv">
                <span>จำนวนซื้อ/ขาย</span>
                <div style="display: flex; gap: 4px">
                  {[5, 10, 20, 50].map((n) => (
                    <button
                      key={n}
                      type="button"
                      class={`preset-pill ${tradeAmt === n ? 'active' : ''}`}
                      onClick={() => setTradeAmt(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div class="row-kv">
                <span>ราคาซื้อ {tradeAmt} หน่วย</span>
                <strong>{Math.ceil(buyQuote.totalSilver)} ตำลึง ({buyQuote.unitPrice.toFixed(2)}/หน่วย)</strong>
              </div>
              <div class="row-kv">
                <span>ราคาขาย {tradeAmt} หน่วย (มี {ownedStock})</span>
                <strong>+{Math.floor(sellQuote.totalSilver)} ตำลึง ({sellQuote.unitPrice.toFixed(2)}/หน่วย)</strong>
              </div>
              <div class="btn-grid-2" style="margin-top: 6px">
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={state.stock.silver + 1e-9 < buyQuote.totalSilver}
                  onClick={() =>
                    onAction({ type: 'trade_market', good: selectedGood, side: 'buy', amount: tradeAmt })
                  }
                >
                  ซื้อ {tradeAmt}
                </button>
                <button
                  type="button"
                  class="btn btn-secondary"
                  disabled={ownedStock < tradeAmt}
                  onClick={() =>
                    onAction({ type: 'trade_market', good: selectedGood, side: 'sell', amount: tradeAmt })
                  }
                >
                  ขาย {tradeAmt}
                </button>
              </div>
            </div>
          </>
        )}

        {subTab === 'caravan' && (
          <>
            <div class="npc-blurb">
              <TownsfolkPortrait role="caravan_trader" label="พ่อค้าคาราวาน" className="portrait-xs" />
              <div>
                <div style="font-size: 12px; font-weight: 700; color: var(--ink-muted)">
                  พ่อค้าคาราวาน · ขั้น {state.stage} (ปลดล็อกขั้น 2+)
                </div>
                <div style="font-size: 13px">
                  “{state.market.lastCaravanSummary ?? caravanQuote}”
                </div>
              </div>
            </div>

            {state.stage < 2 ? (
              <div class="card">
                <div style="font-size: 14px">
                  ต้องขยายฐานะเป็น <strong>ขั้น 2 (ป้อม)</strong> ก่อนจึงจะส่งคาราวานค้าขายข้ามภูมิภาคได้
                </div>
              </div>
            ) : (
              <div class="card" style="padding: 10px">
                <div class="row-kv">
                  <span>สินค้าที่ส่ง</span>
                  <select
                    class="select-input"
                    value={caravanGood}
                    onChange={(e) => setCaravanGood((e.target as HTMLSelectElement).value as MarketGoodId)}
                  >
                    {MARKET_GOODS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.th} (มี {Math.floor(state.stock[g.id] ?? 0)})
                      </option>
                    ))}
                  </select>
                </div>

                <div class="row-kv">
                  <span>ปลายทาง</span>
                  <select
                    class="select-input"
                    value={destRegion}
                    onChange={(e) => setDestRegion((e.target as HTMLSelectElement).value as RegionId)}
                  >
                    {otherRegions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.th}
                      </option>
                    ))}
                  </select>
                </div>

                <div class="row-kv">
                  <span>จำนวน ({caravanAmt}) · ทหารคุ้มกัน ({Math.min(escort, maxEscort)}/{maxEscort})</span>
                </div>
                <div class="btn-grid-2">
                  <input
                    type="number"
                    class="text-input"
                    min={1}
                    max={Math.max(1, Math.floor(state.stock[caravanGood] ?? 0))}
                    value={caravanAmt}
                    onInput={(e) => setCaravanAmt(Math.max(1, Number((e.target as HTMLInputElement).value) || 1))}
                  />
                  <input
                    type="number"
                    class="text-input"
                    min={0}
                    max={maxEscort}
                    value={Math.min(escort, maxEscort)}
                    onInput={(e) => setEscort(Math.max(0, Number((e.target as HTMLInputElement).value) || 0))}
                  />
                </div>

                <div class="card-sub" style="margin-top: 6px">
                  ระยะทาง: {routeInfo.seasons} ฤดู ({routeInfo.isWater ? 'ทางน้ำ 7%' : 'ทางบก 12%'}) · ค่าเดินทาง {travelCost} ตำลึง · คาดขายได้ ~{Math.round(carDestVal.totalSilver)} ตำลึง
                </div>

                <button
                  type="button"
                  class="btn btn-primary"
                  style="margin-top: 6px"
                  disabled={
                    state.commandsLeft < 1 ||
                    (state.stock[caravanGood] ?? 0) < caravanAmt ||
                    state.stock.silver < travelCost
                  }
                  onClick={() =>
                    onAction({
                      type: 'send_caravan',
                      good: caravanGood,
                      amount: caravanAmt,
                      destRegion,
                      escort: Math.min(escort, maxEscort),
                    })
                  }
                >
                  ส่งคาราวาน (ใช้ 1 คำสั่ง · ค่าเดินทาง {travelCost} ตำลึง)
                </button>
              </div>
            )}

            {state.market.caravans.length > 0 && (
              <div class="card" style="padding: 10px">
                <strong style="font-size: 13px">คาราวานที่กำลังเดินทาง</strong>
                {state.market.caravans.map((c) => (
                  <div key={c.id} class="row-kv" style="font-size: 13px">
                    <span>
                      ไป {getRegion(c.destRegion).th} ({c.amount} หน่วย · คุ้มกัน {c.escortSoldiers})
                    </span>
                    <strong>อีก {c.seasonsLeft} ฤดู</strong>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
