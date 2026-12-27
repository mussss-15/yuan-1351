import { useState } from 'preact/hooks';
import { getLocalNodesForRegion, isNodeReachable, type ResolvedLocalNode } from '../../engine/localMap';
import { totalSoldiers } from '../../engine/engine';
import type { GameAction, GameState, TerrainId } from '../../engine/types';
import localMapData from '../../../data/local_map_template.json';

const TERRAIN_TH: Record<TerrainId, string> = {
  plain: 'ที่ราบ',
  hill: 'เนินเขา',
  mountain: 'ภูเขา',
  river_basin: 'ลุ่มน้ำ',
  coast: 'ชายฝั่ง',
};

const NODE_ZH_ICON: Record<ResolvedLocalNode['kind'], string> = {
  home: '家',
  village: '村',
  bandit: '賊',
  stronghold: '堡',
  market: '市',
  resource: '鐵',
  district_office: '衙',
};

function nodeFillColor(node: ResolvedLocalNode, owned: boolean): { fill: string; text: string } {
  if (owned) return { fill: '#a8231c', text: '#fff' };
  if (node.kind === 'bandit') return { fill: '#4b4035', text: '#fff' };
  if (node.kind === 'market') return { fill: '#c8952f', text: '#1c1612' };
  if (node.kind === 'resource') return { fill: '#8a5a34', text: '#fff' };
  if (node.kind === 'district_office') return { fill: '#1f3f77', text: '#fff' };
  return { fill: '#efe0bb', text: '#1c1612' };
}

function rewardSummary(node: ResolvedLocalNode): string {
  switch (node.id) {
    case 1:
      return 'ฐานที่มั่นหลักของเรา';
    case 2:
    case 4:
      return `พลเรือน +${node.pop.toLocaleString()} · ที่นา +${Math.round(node.pop * 0.65).toLocaleString()}`;
    case 3:
      return `พลเรือน +${node.pop.toLocaleString()} · ที่นาพื้นฐาน + โบนัสที่นา +15%`;
    case 5:
      return 'บารมี +4 · เงิน +60 · โอกาสโจรปล้น ×0.7 · จับหัวหน้าโจร';
    case 6:
      return 'บารมี +8 · เงิน +250 · อาวุธ +60 · โอกาสโจรปล้น ×0.5 · จับหัวหน้าโจร';
    case 7:
      return `พลเรือน +${node.pop.toLocaleString()} · ทหารหอกบ้าน +10 (แทนแม่ทัพในเฟส 2)`;
    case 8:
      return `พลเรือน +${node.pop.toLocaleString()} · มูลค่าการค้า +25%`;
    case 9:
      return `พลเรือน +${node.pop.toLocaleString()} · ผลผลิตทรัพยากรถิ่น/เหล็ก +50%`;
    case 10:
      return `พลเรือน +${node.pop.toLocaleString()} · เงื่อนไขสำคัญขึ้นขั้น 3 เมืองอำเภอ`;
    default:
      return '';
  }
}

export function LocalMapTab(props: {
  state: GameState;
  onAction: (action: GameAction) => void;
}) {
  const { state, onAction } = props;
  const nodes = getLocalNodesForRegion(state.player.region);
  const ownedSet = new Set(state.localMap.ownedNodes);

  // Default selection: first reachable unowned node, or node 1
  const defaultSel =
    nodes.find((n) => !ownedSet.has(n.id) && isNodeReachable(state.localMap.ownedNodes, n.id))?.id ?? 1;
  const [selectedId, setSelectedId] = useState<number>(defaultSel);

  const selected = nodes.find((n) => n.id === selectedId) ?? nodes[0]!;
  const isOwned = ownedSet.has(selected.id);
  const reachable = !isOwned && isNodeReachable(state.localMap.ownedNodes, selected.id);
  const chief = state.localMap.denChiefs[selected.id];

  // Persuade eligibility
  const pReq = selected.persuade;
  const reqPrestige = pReq?.prestige ?? 0;
  const reqApproval = pReq?.approval ?? 0;
  const canByPrestige = !!pReq && state.prestige >= reqPrestige && state.approval >= reqApproval;
  const silverOptionCost = pReq?.or_silver_x_civilians
    ? Math.ceil(state.civilians * pReq.or_silver_x_civilians)
    : null;
  const canBySilver = silverOptionCost !== null && state.stock.silver + 1e-9 >= silverOptionCost;
  const canPersuade =
    !!pReq && reachable && state.commandsLeft >= 1 && (canByPrestige || canBySilver);

  let persuadeBtnLabel = 'เกลี้ยกล่อมไม่ได้';
  if (pReq) {
    if (!reachable) persuadeBtnLabel = isOwned ? 'ครองแล้ว' : 'ต้องยึดจุดติดกันก่อน';
    else if (canByPrestige) persuadeBtnLabel = 'เกลี้ยกล่อม · 1 คำสั่ง';
    else if (canBySilver && silverOptionCost !== null)
      persuadeBtnLabel = `ซื้อใจ (${silverOptionCost} เงิน) · 1 คำสั่ง`;
    else if (state.prestige < reqPrestige)
      persuadeBtnLabel = `บารมีขาด ${Math.ceil(reqPrestige - state.prestige)}`;
    else if (state.approval < reqApproval)
      persuadeBtnLabel = `นิยมขาด ${Math.ceil(reqApproval - state.approval)}`;
    else persuadeBtnLabel = 'เงื่อนไขไม่ครบ';
  }

  const S = totalSoldiers(state);
  const canAttack =
    reachable &&
    state.commandsLeft >= 1 &&
    !state.localMap.attackedThisSeason &&
    !state.pendingBattle &&
    S > 0;

  let attackBtnLabel = selected.kind === 'bandit' ? 'บุกรังโจร · 1 คำสั่ง' : 'บุก · ภักดี −15';
  if (isOwned) attackBtnLabel = 'เป็นเขตของเราแล้ว';
  else if (!reachable) attackBtnLabel = 'ยังไม่ติดเขตเรา';
  else if (state.localMap.attackedThisSeason) attackBtnLabel = 'บุกไปแล้วฤดูนี้';
  else if (S <= 0) attackBtnLabel = 'ไม่มีทหาร';
  else if (state.commandsLeft < 1) attackBtnLabel = 'คำสั่งหมดแล้ว';

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const edges = localMapData.edges as Array<[number, number]>;

  return (
    <div class="local-map-screen">
      {/* Interactive 10-node SVG Map (modeled on LocalMap.dc.html) */}
      <div class="local-map-svg-wrap">
        <svg
          role="img"
          aria-label="แผนที่ท้องถิ่น 10 จุด"
          viewBox="0 0 390 516"
          class="local-map-svg"
        >
          <path d="M0 0H390V516H0z" fill="#ecdcb4" />
          {/* Decorative hills */}
          <path d="M20 138C28 128 32 121 37 120C43 126 47 132 53 138z" fill="#cdb384" />
          <path d="M48 148C56 138 60 131 65 130C71 136 75 142 81 148z" fill="#cdb384" />
          <path d="M150 58C158 48 162 41 167 40C173 46 177 52 183 58z" fill="#cdb384" />
          <path d="M330 178C338 168 342 161 347 160C353 166 357 172 363 178z" fill="#cdb384" />
          <path d="M340 388C348 378 352 371 357 370C363 376 367 382 373 388z" fill="#cdb384" />
          <path d="M10 418C18 408 22 401 27 400C33 406 37 412 43 418z" fill="#cdb384" />
          <path d="M190 480C198 470 202 463 207 462C213 468 217 474 223 480z" fill="#cdb384" />
          {/* River */}
          <path
            d="M-5 280C60 262 110 300 170 270 230 242 290 200 395 214"
            fill="none"
            stroke="#1c1612"
            stroke-width="9"
          />
          <path
            d="M-5 280C60 262 110 300 170 270 230 242 290 200 395 214"
            fill="none"
            stroke="#36609f"
            stroke-width="6"
          />

          {/* 15 Edges */}
          {edges.map(([a, b]) => {
            const na = nodeById.get(a);
            const nb = nodeById.get(b);
            if (!na || !nb) return null;
            const aOwned = ownedSet.has(a);
            const bOwned = ownedSet.has(b);
            const isFrontier = (aOwned && !bOwned) || (!aOwned && bOwned);
            const isBothOwned = aOwned && bOwned;
            const touchesSelected = a === selected.id || b === selected.id;
            const stroke = isBothOwned
              ? '#a8231c'
              : isFrontier && touchesSelected
                ? '#a8231c'
                : isFrontier
                  ? '#b85038'
                  : '#8b7753';
            const width = isBothOwned || (isFrontier && touchesSelected) ? 3 : 2.2;
            return (
              <line
                key={`${a}-${b}`}
                x1={na.x}
                y1={na.y}
                x2={nb.x}
                y2={nb.y}
                stroke={stroke}
                stroke-width={width}
                stroke-dasharray={isBothOwned ? undefined : '6 5'}
              />
            );
          })}

          {/* 10 Interactive Nodes */}
          {nodes.map((node) => {
            const owned = ownedSet.has(node.id);
            const canReach = !owned && isNodeReachable(state.localMap.ownedNodes, node.id);
            const isSel = node.id === selected.id;
            const colors = nodeFillColor(node, owned);
            const icon = node.id === 6 && !owned ? '寇' : NODE_ZH_ICON[node.kind];
            return (
              <g
                key={node.id}
                transform={`translate(${node.x} ${node.y})`}
                style="cursor: pointer"
                onClick={() => setSelectedId(node.id)}
                role="button"
                tabIndex={0}
                aria-label={`จุด ${node.id} ${node.th}`}
              >
                {isSel && (
                  <circle
                    r="27"
                    fill="none"
                    stroke="#a8231c"
                    stroke-width="3.5"
                    stroke-dasharray="8 5"
                  />
                )}
                {!isSel && canReach && (
                  <circle r="23" fill="none" stroke="#c8952f" stroke-width="2" opacity="0.9" />
                )}
                <circle r="19" fill={colors.fill} stroke="#1c1612" stroke-width="2.5" />
                <text
                  y="7"
                  text-anchor="middle"
                  style="font-family:'Noto Serif TC',serif;font-weight:900;font-size:19px"
                  fill={colors.text}
                >
                  {icon}
                </text>
                <circle cx="17" cy="-15" r="9" fill="#f1e6cd" stroke="#1c1612" stroke-width="1.5" />
                <text
                  x="17"
                  y="-11"
                  text-anchor="middle"
                  style="font-family:Sarabun,sans-serif;font-size:12px;font-weight:700"
                  fill="#1c1612"
                >
                  {node.id}
                </text>
                <text
                  y="36"
                  text-anchor="middle"
                  style="font-family:Sarabun,sans-serif;font-size:13px;font-weight:700;paint-order:stroke"
                  stroke="#f1e6cd"
                  stroke-width="4"
                  stroke-linejoin="round"
                  fill="#1c1612"
                >
                  {node.id === 1 ? 'บ้านเรา' : node.th}
                </text>
              </g>
            );
          })}
        </svg>

        <div class="map-overlay-badge">
          ครองแล้ว {state.localMap.ownedNodes.length}/10 จุด · ทัพเรา {S} คน
        </div>
      </div>

      {/* Bottom Selected Node Info Sheet */}
      <section class="local-map-sheet">
        <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 8px">
          <h1 style="margin: 0; font-family: 'Trirong', serif; font-size: 18px">
            {selected.id}. {selected.th}{' '}
            <span lang="zh-Hant" class="zh-icon" style="font-size: 16px; color: var(--cinnabar)">
              {selected.zh}
            </span>
          </h1>
          <b style="font-size: 13px; color: var(--cobalt)">{TERRAIN_TH[selected.terrain]}</b>
        </div>

        <div class="row-kv" style="font-size: 13px">
          <span>
            {selected.roleTh}
            {selected.pop > 0 ? ` · คน ${selected.pop.toLocaleString()}` : ''} · ป้องกัน{' '}
            {isOwned ? 'เขตเรา' : `${selected.defense} (Q ${selected.defenderQuality})`} · กำแพง {selected.wall}
          </span>
        </div>

        {chief && !isOwned && (
          <div style="font-size: 13px; color: var(--cinnabar); font-weight: 700">
            หัวหน้าโจร: “{chief.alias}” (รู้ชื่อจริงเมื่อจับตัวได้)
          </div>
        )}

        <div class="card-sub" style="color: var(--ink)">
          ผลเมื่อครอง: {rewardSummary(selected)}
        </div>

        {pReq && !isOwned && (
          <div class="row-kv" style="font-size: 13px">
            <span>
              เกลี้ยกล่อม: บารมี {reqPrestige}
              {reqApproval > 0 ? ` · นิยม ${reqApproval}` : ''}
              {silverOptionCost !== null ? ` หรือ เงิน ${silverOptionCost}` : ''}
            </span>
            <b>
              มี {Math.round(state.prestige)} · {Math.round(state.approval)}
            </b>
          </div>
        )}

        {selected.id === 1 ? (
          <div class="btn-grid-2" style="margin-top: 2px">
            <button
              type="button"
              class="btn btn-compact"
              disabled={state.commandsLeft < 1 || state.localMap.attackedThisSeason || S <= 0}
              onClick={() => onAction({ type: 'bandit_sweep' })}
            >
              กวาดล้างโจร · 1 คำสั่ง
            </button>
            <div
              class="card-sub"
              style="display: flex; align-items: center; justify-content: center; text-align: center"
            >
              แตะจุดอื่นบนแผนที่เพื่อดูรายละเอียด
            </div>
          </div>
        ) : (
          <div class="btn-grid-2" style="margin-top: 2px">
            <button
              type="button"
              class="btn btn-compact"
              disabled={!canPersuade}
              onClick={() => onAction({ type: 'persuade_node', nodeId: selected.id })}
            >
              {persuadeBtnLabel}
            </button>
            <button
              type="button"
              class={`btn btn-compact ${canAttack ? 'btn-primary' : ''}`}
              disabled={!canAttack}
              onClick={() => onAction({ type: 'attack_node', nodeId: selected.id })}
            >
              {attackBtnLabel}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
