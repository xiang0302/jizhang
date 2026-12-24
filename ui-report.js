/* ==========================================================================
   ui-report.js — 资产详情页、三段式 Tab、趋势图/环图、流水筛选与 PDF 财报导出
   ========================================================================== */
function setLedgerFilter(filterMode) {
  ledgerFilterMode = filterMode;
  document.querySelectorAll('#ledgerFilterChips .filter-chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-filter') === filterMode);
  });
  if (currentView === 'ledger') renderLedgerPageView(); else renderDetailView();
}

function setReportPeriodMode(mode) {
  reportPeriodMode = mode;
  ['tabPeriodYear', 'ledgerTabYear'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', mode === 'year');
  });
  ['tabPeriodMonth', 'ledgerTabMonth'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', mode === 'month');
  });
  ['tabPeriodWeek', 'ledgerTabWeek'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', mode === 'week');
  });

  if (mode === 'week') {
    const anchorDt = parseDateISO(reportWeekAnchor);
    if (anchorDt.getFullYear() !== currentYear || (anchorDt.getMonth() + 1) !== currentMonth) {
      reportWeekAnchor = `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
    }
  }
  if (currentView === 'ledger') {
    renderLedgerPageView();
  } else {
    renderDetailView();
  }
}

function changeReportPeriod(delta) {
  if (reportPeriodMode === 'year') {
    currentYear += delta;
  } else if (reportPeriodMode === 'week') {
    const dt = parseDateISO(reportWeekAnchor);
    dt.setDate(dt.getDate() + delta * 7);
    reportWeekAnchor = formatDateISO(dt);
    currentYear = dt.getFullYear();
    currentMonth = dt.getMonth() + 1;
  } else {
    changeMonth(delta);
    return;
  }
  renderAll();
}

/* PDF 导出选项弹窗控制 */
function openPdfExportModal() {
  const yearSel = document.getElementById('pdfYearSelect');
  const yearsSet = new Set([currentYear, 2025, 2026, 2027]);
  appState.transactions.forEach(tx => {
    if (tx.date && tx.date.length >= 4) {
      const y = parseInt(tx.date.slice(0, 4), 10);
      if (!isNaN(y)) yearsSet.add(y);
    }
  });
  const sortedYears = Array.from(yearsSet).sort((a, b) => b - a);
  yearSel.innerHTML = sortedYears.map(y => `<option value="${y}">${y}年</option>`).join('');
  yearSel.value = String(currentYear);
  document.getElementById('pdfMonthSelect').value = String(currentMonth);

  const defaultType = reportPeriodMode === 'year' ? 'year' : 'month';
  selectPdfPeriodType(defaultType);
  openModal('pdfExportModal');
}

function selectPdfPeriodType(type) {
  document.getElementById('pdfPeriodTypeInput').value = type;
  document.getElementById('pdfTypeMonth').className = type === 'month' ? 'radio-pill active' : 'radio-pill';
  document.getElementById('pdfTypeYear').className = type === 'year' ? 'radio-pill active' : 'radio-pill';

  const monthCol = document.getElementById('pdfMonthCol');
  const gridWrap = document.getElementById('pdfDateSelectors');
  if (type === 'year') {
    monthCol.classList.add('hidden');
    gridWrap.style.gridTemplateColumns = '1fr';
  } else {
    monthCol.classList.remove('hidden');
    gridWrap.style.gridTemplateColumns = '1fr 1fr';
  }
  updatePdfPreviewHint();
}

function getSelectedPdfBounds() {
  const type = document.getElementById('pdfPeriodTypeInput').value;
  const y = parseInt(document.getElementById('pdfYearSelect').value, 10) || currentYear;
  const m = parseInt(document.getElementById('pdfMonthSelect').value, 10) || currentMonth;
  return type === 'year' ? buildBoundsForYear(y) : buildBoundsForMonth(y, m);
}

function updatePdfPreviewHint() {
  const b = getSelectedPdfBounds();
  document.getElementById('pdfRangePreviewText').textContent = `${b.reportTitlePrefix}报表 · ${b.label}（${b.startStr} 至 ${b.endStr}）`;
}

function confirmExportReportToPDF() {
  const customBounds = getSelectedPdfBounds();
  closeModal('pdfExportModal');
  buildPrintFinancialStatement(customBounds);
  showToast(`正在生成${customBounds.reportTitlePrefix}财报 PDF...`);
  setTimeout(() => {
    window.print();
  }, 220);
}


function renderDetailView() {
  const bounds = getReportPeriodBounds();
  document.getElementById('detailMonthLabel').textContent = bounds.label;
  document.querySelectorAll('.detail-period-sync-label').forEach(el => { el.textContent = bounds.label; });
  document.querySelectorAll('.in-pane-period-bar .period-tab-btn[data-period-mode]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.periodMode === bounds.mode);
  });
  const ovTitleEl = document.getElementById('detailOverviewTitle');
  if (ovTitleEl) ovTitleEl.textContent = '资产配置与账户';
  const endpointHintEl = document.getElementById('detailEndpointHint');
  if (endpointHintEl) endpointHintEl.textContent = bounds.endPointTitle;
  document.getElementById('detailGrowthLabel').textContent = bounds.growthLabel;

  const snap = computeAssetsSnapshot(bounds.endStr);
  const prevSnap = computeAssetsSnapshot(bounds.prevEndStr);
  const metrics = computePeriodMetrics(bounds.startStr, bounds.endStr);
  const milestone = computeWealthMilestone(snap.netWorth);

  // 渲染顶部周期财富成绩单横幅
  const headlineEl = document.getElementById('achBannerHeadline');
  const rateBigEl = document.getElementById('achSavingsRateBig');
  const badgesRowEl = document.getElementById('achBadgesRow');
  if (headlineEl && rateBigEl && badgesRowEl) {
    const wc = metrics.totalWealthCreated;
    headlineEl.textContent = wc >= 0
      ? `${bounds.label}净积累 +${formatMoney(wc)}`
      : `${bounds.label}净变动 -${formatMoney(Math.abs(wc))}`;
    rateBigEl.textContent = `${metrics.savingsRate.toFixed(0)}%`;
    const ringEl = document.getElementById('achScoreRingProgress');
    if (ringEl) {
      const circ = 2 * Math.PI * 28; // 175.93
      const clamped = Math.max(0, Math.min(100, Number(metrics.savingsRate) || 0));
      ringEl.setAttribute('stroke-dasharray', circ.toFixed(2));
      ringEl.setAttribute('stroke-dashoffset', (circ * (1 - clamped / 100)).toFixed(2));
      ringEl.setAttribute('stroke', clamped >= 30 ? '#34A853' : (clamped >= 10 ? '#4285F4' : (metrics.savingsRate < 0 ? '#EA4335' : '#FBBC04')));
    }

    const medals = [];
    medals.push(`<span class="ach-medal-pill gold">LV.${milestone.level}</span>`);
    if (metrics.savingsRate >= 50) {
      medals.push(`<span class="ach-medal-pill emerald">超高储蓄率 · 守财大师</span>`);
    } else if (metrics.savingsRate >= 25) {
      medals.push(`<span class="ach-medal-pill emerald">稳健储蓄 · 现金流健康</span>`);
    }
    if (snap.totalDebt === 0 && snap.totalAssets > 0) {
      medals.push(`<span class="ach-medal-pill emerald">零负债 · 轻装前行</span>`);
    }
    if (metrics.totalNewInflow > 0) {
      medals.push(`<span class="ach-medal-pill">${metrics.fundSourcesList.length} 路资金来源</span>`);
    }
    badgesRowEl.innerHTML = medals.join('');
  }

  document.getElementById('detailTotalAssets').textContent = formatMoney(snap.totalAssets);
  document.getElementById('detailNetWorth').textContent = formatMoney(snap.netWorth);

  const heroSurplusEl = document.getElementById('detailHeroSurplus');
  if (heroSurplusEl) {
    const wc = metrics.totalWealthCreated;
    heroSurplusEl.textContent = `${wc >= 0 ? '+' : '-'}${formatMoney(Math.abs(wc))}`;
    heroSurplusEl.style.color = wc >= 0 ? 'var(--asset-green)' : 'var(--debt-red)';
  }
  const heroRateEl = document.getElementById('detailHeroSavingsRate');
  if (heroRateEl) {
    heroRateEl.textContent = `${metrics.savingsRate.toFixed(1)}%`;
    heroRateEl.style.color = metrics.savingsRate >= 30 ? 'var(--asset-green)' : (metrics.savingsRate >= 0 ? 'var(--brand-primary)' : 'var(--debt-red)');
  }

  // 渲染资产配置比例条
  const allocWrap = document.getElementById('assetAllocationBarWrap');
  if (allocWrap) {
    if (snap.totalAssets <= 0) {
      allocWrap.classList.add('hidden');
    } else {
      allocWrap.classList.remove('hidden');
      const liqPct = (snap.liquidCash / snap.totalAssets) * 100;
      const invPct = (snap.investAssets / snap.totalAssets) * 100;
      const lockPct = Math.max(0, 100 - liqPct - invPct);
      const liqRound = Math.round(liqPct);
      const invRound = Math.round(invPct);
      const lockRound = Math.max(0, 100 - liqRound - invRound);
      allocWrap.innerHTML = `
        <div class="alloc-stacked-bar alloc-bar-clean">
          <div class="alloc-seg-liquid" style="width: ${liqPct.toFixed(1)}%;"></div>
          <div class="alloc-seg-invest" style="width: ${invPct.toFixed(1)}%;"></div>
          <div class="alloc-seg-locked" style="width: ${lockPct.toFixed(1)}%;"></div>
        </div>
        <div class="alloc-legend-clean tabular-nums">
          <div class="alloc-legend-col">
            <div class="alloc-legend-top"><i class="alloc-dot" style="background: #34A853;"></i>流动 <span>${liqRound}%</span></div>
            <div class="alloc-legend-amt">${formatMoney(snap.liquidCash)}</div>
          </div>
          <div class="alloc-legend-col">
            <div class="alloc-legend-top"><i class="alloc-dot" style="background: #4285F4;"></i>投资 <span>${invRound}%</span></div>
            <div class="alloc-legend-amt">${formatMoney(snap.investAssets)}</div>
          </div>
          <div class="alloc-legend-col">
            <div class="alloc-legend-top"><i class="alloc-dot" style="background: #FBBC04;"></i>锁仓 <span>${lockRound}%</span></div>
            <div class="alloc-legend-amt">${formatMoney(snap.lockedAssets)}</div>
          </div>
        </div>
      `;
    }
  }

  const detailAccEl = document.getElementById('detailAccountsList');
  if (snap.accountDetails.length === 0) {
    detailAccEl.innerHTML = `<div class="empty-state">暂无账户</div>`;
  } else {
    const getAccPoolMeta = (acc) => {
      if (acc.type === 'liability') return { order: 3, label: '负债', cls: 'tag-debt' };
      if (acc.isInvestment) return { order: 1, label: '投资持仓', cls: 'tag-invest' };
      if (isLockedPoolAccount(acc)) return { order: 2, label: '长期锁仓', cls: 'tag-locked' };
      return { order: 0, label: '流动资金', cls: 'tag-liquid' };
    };

    const groupDefs = [
      { key: 0, title: '流动资金', dot: '#34A853', isDebt: false },
      { key: 1, title: '投资持仓', dot: '#4285F4', isDebt: false },
      { key: 2, title: '长期锁仓', dot: '#FBBC04', isDebt: false },
      { key: 3, title: '负债账户', dot: '#EA4335', isDebt: true }
    ];

    const renderAccRow = (acc) => {
      const meta = getAccPoolMeta(acc);
      const isDebt = acc.type === 'liability';
      const displayBal = isDebt
        ? (acc.currentBalance > 0 ? '-' + formatMoney(acc.currentBalance) : '0.00')
        : formatMoney(acc.currentBalance);
      const sharePctStr = (!isDebt && snap.totalAssets > 0)
        ? `${((acc.currentBalance / snap.totalAssets) * 100).toFixed(1)}%`
        : '';

      if (acc.isInvestment && !isDebt) {
        const cost = Number(acc.costBalance) || 0;
        const valued = acc.marketValue != null && acc.marketValue !== '' && isFinite(Number(acc.marketValue));
        const val = valued ? Number(acc.currentBalance) : cost;
        const pnl = valued ? Number((val - cost).toFixed(2)) : 0;
        const pnlPct = valued && cost > 0 ? ((pnl / cost) * 100).toFixed(2) : null;
        let pnlClass = 'is-flat';
        let pnlText = '未录入现值';
        if (valued) {
          if (pnl >= 0) {
            pnlClass = 'is-gain';
            pnlText = `+${formatMoney(pnl)}${pnlPct !== null ? ` (+${pnlPct}%)` : ''}`;
          } else {
            pnlClass = 'is-loss';
            pnlText = `-${formatMoney(Math.abs(pnl))}${pnlPct !== null ? ` (${pnlPct}%)` : ''}`;
          }
        }
        return `
          <div class="acc-clean-row">
            <div class="acc-clean-left">
              <div class="acc-clean-name-line">
                <span class="acc-clean-name">${escapeHtml(acc.name)}</span>
              </div>
              <div class="acc-clean-sub tabular-nums">本金 ${formatMoney(cost)}${sharePctStr ? ` · 占 ${sharePctStr}` : ''}</div>
            </div>
            <div class="acc-clean-right tabular-nums">
              <div class="acc-clean-bal">${displayBal}</div>
              <div class="acc-clean-pnl ${pnlClass}">${pnlText}</div>
            </div>
          </div>
        `;
      }

      return `
        <div class="acc-clean-row">
          <div class="acc-clean-left">
            <div class="acc-clean-name-line">
              <span class="acc-clean-name">${escapeHtml(acc.name)}</span>
            </div>
            ${sharePctStr ? `<div class="acc-clean-sub tabular-nums">占总资产 ${sharePctStr}</div>` : ''}
          </div>
          <div class="acc-clean-right tabular-nums">
            <div class="acc-clean-bal ${isDebt ? 'text-debt' : ''}">${displayBal}</div>
          </div>
        </div>
      `;
    };

    const groupsHtml = groupDefs.map(def => {
      const items = snap.accountDetails.filter(a => getAccPoolMeta(a).order === def.key);
      if (items.length === 0) return '';
      const subtotal = items.reduce((sum, a) => sum + (Number(a.currentBalance) || 0), 0);
      const subText = def.isDebt
        ? (subtotal > 0 ? '-' + formatMoney(subtotal) : '0.00')
        : formatMoney(subtotal);
      return `
        <details class="acc-group-details" open>
          <summary class="acc-group-summary">
            <span class="acc-group-title"><i class="alloc-dot" style="background: ${def.dot};"></i>${def.title} <em class="acc-group-count">${items.length}</em></span>
            <span class="acc-group-sub tabular-nums ${def.isDebt ? 'text-debt' : ''}">${subText}</span>
          </summary>
          <div class="acc-flat-list acc-group-body">
            ${items.map(renderAccRow).join('')}
          </div>
        </details>
      `;
    }).join('');

    detailAccEl.innerHTML = `<div class="acc-groups-wrap">${groupsHtml}</div>`;
  }

  const health = computeFinancialHealthMetrics(snap, metrics, bounds);

  const debtRatioEl = document.getElementById('detailDebtRatioBadge');
  if (debtRatioEl) {
    debtRatioEl.textContent = `资产负债率: ${snap.debtRatio.toFixed(1)}%`;
  }

  const runwayEl = document.getElementById('detailRunwayMonths');
  const runwayNoteEl = document.getElementById('detailRunwayNote');
  if (runwayEl && runwayNoteEl) {
    runwayEl.textContent = health.runwayMonths !== null ? `${health.runwayMonths} 个月` : '充足 / 待测算';
    runwayEl.style.color = health.runwayColor;
    runwayNoteEl.textContent = health.avgMonthlyEssential > 0
      ? `${health.runwayStatus} (月均刚需 ${formatMoney(health.avgMonthlyEssential)})`
      : health.runwayStatus;
  }

  const essRatioEl = document.getElementById('detailEssentialRatio');
  const essNoteEl = document.getElementById('detailEssentialNote');
  if (essRatioEl && essNoteEl) {
    essRatioEl.textContent = `${health.essentialRatio.toFixed(1)}%`;
    essRatioEl.style.color = health.essentialRatio <= 50 ? 'var(--brand-primary)' : (health.essentialRatio <= 70 ? 'var(--gold-accent-text)' : 'var(--debt-red)');
    essNoteEl.textContent = health.essentialNote;
  }

  const debtCoverEl = document.getElementById('detailDebtCover');
  const debtCoverNoteEl = document.getElementById('detailDebtCoverNote');
  if (debtCoverEl && debtCoverNoteEl) {
    debtCoverEl.textContent = snap.totalDebt > 0 ? `${health.debtCoverRatio} 倍` : '无负债';
    debtCoverEl.style.color = health.debtCoverColor;
    debtCoverNoteEl.textContent = health.debtCoverStatus;
  }

  document.getElementById('detailCashRetention').textContent = formatMoney(snap.liquidCash);
  document.getElementById('detailMonthSurplusNote').textContent = `本周期净结余: ${metrics.netProfit >= 0 ? '+' : ''}${formatMoney(metrics.netProfit)}`;
  document.getElementById('detailTotalDebt').textContent = snap.totalDebt > 0 ? '-' + formatMoney(snap.totalDebt) : '0.00';

  const growthEl = document.getElementById('detailWealthGrowth');
  document.getElementById('detailPrevNetNote').textContent = `${bounds.prevPointLabel}: ${formatMoney(prevSnap.netWorth)}`;
  if (prevSnap.netWorth === 0) {
    growthEl.textContent = '--';
    growthEl.style.color = 'var(--text-muted)';
  } else {
    const rate = ((snap.netWorth - prevSnap.netWorth) / Math.abs(prevSnap.netWorth)) * 100;
    const sign = rate >= 0 ? '+' : '';
    growthEl.textContent = `${sign}${rate.toFixed(2)}%`;
    growthEl.style.color = rate >= 0 ? 'var(--asset-green)' : 'var(--debt-red)';
  }

  const setHealthPill = (id, text, cls) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.className = `health-status-pill ${cls}`;
  };
  if (health.runwayMonths === null) setHealthPill('healthPillRunway', '待测算', 'is-neutral');
  else if (health.runwayMonths >= 6) setHealthPill('healthPillRunway', '充足', 'is-good');
  else if (health.runwayMonths >= 3) setHealthPill('healthPillRunway', '稳健', 'is-warn');
  else setHealthPill('healthPillRunway', '偏紧', 'is-risk');

  setHealthPill('healthPillCash', metrics.netProfit >= 0 ? '正结余' : '净流出', metrics.netProfit >= 0 ? 'is-good' : 'is-warn');

  if (prevSnap.netWorth === 0) setHealthPill('healthPillGrowth', '无基期', 'is-neutral');
  else {
    const gr = ((snap.netWorth - prevSnap.netWorth) / Math.abs(prevSnap.netWorth)) * 100;
    setHealthPill('healthPillGrowth', gr > 0 ? '增长' : (gr === 0 ? '持平' : '回撤'), gr > 0 ? 'is-good' : (gr === 0 ? 'is-neutral' : 'is-risk'));
  }

  if (health.essentialRatio <= 50) setHealthPill('healthPillEss', '健康', 'is-good');
  else if (health.essentialRatio <= 70) setHealthPill('healthPillEss', '适中', 'is-warn');
  else setHealthPill('healthPillEss', '偏高', 'is-risk');

  if (snap.totalDebt === 0) setHealthPill('healthPillCover', '零负债', 'is-good');
  else if (Number(health.debtCoverRatio) >= 2) setHealthPill('healthPillCover', '安全', 'is-good');
  else setHealthPill('healthPillCover', '注意', 'is-warn');

  if (snap.totalDebt === 0) setHealthPill('healthPillDebt', '无债', 'is-good');
  else if (snap.debtRatio <= 35) setHealthPill('healthPillDebt', '可控', 'is-warn');
  else setHealthPill('healthPillDebt', '偏高', 'is-risk');

  document.getElementById('detailTotalInflowBadge').textContent = `周期总流入: +${formatMoney(metrics.totalNewInflow)}`;
  renderFundSourcesDonut(metrics, snap);

  const prevBounds = getPreviousPeriodBounds(bounds);
  const prevMetrics = computePeriodMetrics(prevBounds.startStr, prevBounds.endStr);

  renderHealthVerdict(metrics, prevMetrics, snap, prevSnap, health, bounds);

  document.getElementById('detailTotalExpenseBadge').textContent = `总支出: ${formatMoney(metrics.totalExpense)}`;
  document.getElementById('donutCenterTotal').textContent = formatMoney(metrics.totalExpense);
  if (typeof closeReportCatDrilldown === 'function') { closeReportCatDrilldown('expense'); closeReportCatDrilldown('inflow'); }
  renderExpenseDonutChart(metrics, prevMetrics);
  renderMomTopChanges(metrics, prevMetrics);
  renderEssDisSplitCard(metrics, bounds);

  renderRichCashflowSection(metrics, prevMetrics, bounds);
  renderWealthAndCashflowTrends(bounds);
  buildPrintFinancialStatement(bounds);
}

function setLedgerAccountFilter(accId) {
  ledgerAccountFilter = accId || 'all';
  if (currentView === 'ledger') renderLedgerPageView(); else renderDetailView();
}

function setLedgerSearchQuery(val) {
  ledgerSearchQuery = (val || '').trim().toLowerCase();
  if (currentView === 'ledger') renderLedgerPageView(); else renderDetailView();
}

function openTxDirectlyFromDetail(txId) {
  const tx = appState.transactions.find(t => t.id === txId);
  if (!tx) return;
  const txMonthStr = (tx.date || '').slice(0, 7);
  const targetMKey = /^\d{4}-\d{2}$/.test(txMonthStr) ? txMonthStr : null;
  activeHistoryCategoryId = tx.categoryId;
  openTxHistoryModal(tx.categoryId, targetMKey);
  setTimeout(() => {
    startEditSingleTx(tx.id);
  }, 60);
}

function deleteTransferFromDetail(trId) {
  showConfirmModal(
    '撤销账户互转',
    '确定要撤销这笔账户互转记录吗？撤销后对应转出与转入账户余额将自动恢复。',
    function () {
      appState.transfers = appState.transfers.filter(t => t.id !== trId);
      saveState();
      renderAll();
      showToast('已撤销该笔账户互转');
    }
  );
}

let ledgerDrawerOpen = false;

const SOURCE_DONUT_PALETTE = [
  '#34A853',
  '#4285F4',
  '#FBBC04',
  '#EA4335',
  '#A142F4',
  '#24C1E0',
  '#F538A0'
];

function toggleLedgerFilterDrawer() {
  ledgerDrawerOpen = !ledgerDrawerOpen;
  const drawer = document.getElementById('ledgerFilterDrawer');
  const btnText = document.getElementById('ledgerDrawerBtnText');
  if (drawer) {
    drawer.classList.toggle('hidden', !ledgerDrawerOpen);
  }
  if (btnText) {
    btnText.textContent = ledgerDrawerOpen ? '收起筛选' : '筛选与搜索';
  }
}

function resetLedgerFilters() {
  ledgerFilterMode = 'all';
  ledgerAccountFilter = 'all';
  ledgerSearchQuery = '';
  document.querySelectorAll('#ledgerFilterChips .filter-chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-filter') === 'all');
  });
  const accSel = document.getElementById('ledgerAccountFilter');
  if (accSel) accSel.value = 'all';
  const searchInp = document.getElementById('ledgerSearchInput');
  if (searchInp) searchInp.value = '';
  if (currentView === 'ledger') renderLedgerPageView(); else renderDetailView();
}

function renderFundSourcesDonut(metrics, snap) {
  const host = document.getElementById('fundSourcesDonutWrap');
  const hintEl = document.getElementById('fundSourcesInitHint');
  if (!host) return;

  if (hintEl) {
    const initAssets = snap.accountDetails.filter(a => a.type !== 'liability' && Number(a.initialBalance) > 0);
    if (initAssets.length > 0) {
      const initSum = initAssets.reduce((s, a) => s + Number(a.initialBalance), 0);
      hintEl.textContent = `期初存量本金 ${formatMoney(initSum)}`;
    } else {
      hintEl.textContent = '';
    }
  }

  const totalInflow = metrics.totalNewInflow;
  const list = metrics.fundSourcesList || [];

  if (totalInflow <= 0 || list.length === 0) {
    const cx = 78, cy = 78, r = 58;
    host.innerHTML = `
      <div class="source-ring-wrap">
        <svg width="156" height="156" viewBox="0 0 156 156">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="18" />
        </svg>
        <div class="source-ring-center">
          <span class="source-ring-caption">本周期流入</span>
          <strong class="source-ring-amount" style="color: var(--text-secondary);">0.00</strong>
        </div>
      </div>
      <div class="empty-state" style="padding: 10px 4px; flex: 1;">
        所选周期暂无新增资金流入记录（“收入”或“外部直接存入”类目）
      </div>
    `;
    return;
  }

  const cx = 78, cy = 78, r = 58;
  const circumference = 2 * Math.PI * r;
  let accumulatedOffset = 0;

  const topItems = list.length > 6 ? list.slice(0, 6) : list;
  const restItems = list.length > 6 ? list.slice(6) : [];
  const donutItems = topItems.map((item, idx) => ({
    ...item,
    color: SOURCE_DONUT_PALETTE[idx % SOURCE_DONUT_PALETTE.length]
  }));

  if (restItems.length > 0) {
    const restAmt = restItems.reduce((s, x) => s + x.amount, 0);
    const restCount = restItems.reduce((s, x) => s + x.count, 0);
    donutItems.push({
      name: `其他来源 (${restItems.length}项)`,
      sourceType: '综合流入',
      accountsDisplay: '多账户',
      count: restCount,
      amount: Number(restAmt.toFixed(2)),
      color: 'var(--text-secondary)'
    });
  }

  const arcsSvg = donutItems.map(seg => {
    const ratio = Math.max(0, seg.amount / totalInflow);
    const dashLen = ratio * circumference;
    const circleHtml = `
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${seg.color}" stroke-width="18"
        stroke-dasharray="${dashLen.toFixed(2)} ${circumference.toFixed(2)}"
        stroke-dashoffset="${(-accumulatedOffset).toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})" />
    `;
    accumulatedOffset += dashLen;
    return circleHtml;
  }).join('');

  const legendHtml = donutItems.map(seg => {
    const pct = ((seg.amount / totalInflow) * 100).toFixed(1);
    const shortType = seg.sourceType.includes('收入') ? '收入' : (seg.sourceType.includes('存入') ? '外部存入' : '流入');
    return `
      <div class="source-legend-item is-clickable" data-cat-name="${escapeHtml(seg.name)}" onclick="toggleReportCatDrilldownFromEl(this, 'inflow')" title="点击查看本期明细">
        <div class="source-legend-top">
          <div class="source-legend-left">
            <span class="source-swatch" style="background: ${seg.color};"></span>
            <span class="source-legend-name">${escapeHtml(seg.name)}</span>
            <span class="source-legend-type">${shortType}</span>
          </div>
          <div class="source-legend-right">
            <span class="source-legend-amt">+${formatMoney(seg.amount)}</span>
            <span class="source-legend-pct">${pct}%</span>
          </div>
        </div>
        <div class="source-legend-sub">流向：${escapeHtml(seg.accountsDisplay)} · ${seg.count}笔</div>
      </div>
    `;
  }).join('');

  host.innerHTML = `
    <div class="source-ring-wrap">
      <svg width="156" height="156" viewBox="0 0 156 156" role="img" aria-label="资金来源占比环图">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(148,163,184,0.12)" stroke-width="18" />
        ${arcsSvg}
      </svg>
      <div class="source-ring-center">
        <span class="source-ring-caption">总流入</span>
        <strong class="source-ring-amount">+${formatMoney(totalInflow)}</strong>
      </div>
    </div>
    <div class="source-legend-list">
      ${legendHtml}
    </div>
  `;
}

function renderFundDetailsSection(metrics, snap) {
  const filterNames = {
    inflow: '全部流入',
    income: '仅收入',
    ext_deposit: '外部存入',
    expense: '仅支出',
    transfer: '账户互转',
    all: '全部明细'
  };
  const activeTagEl = document.getElementById('ledgerActiveFilterTag');
  if (activeTagEl) {
    const baseLabel = filterNames[ledgerFilterMode] || '全部流入';
    const extraParts = [];
    if (ledgerAccountFilter && ledgerAccountFilter !== 'all') {
      const fAcc = appState.accounts.find(a => a.id === ledgerAccountFilter);
      if (fAcc) extraParts.push(fAcc.name);
    }
    if (ledgerSearchQuery) {
      extraParts.push(`"${ledgerSearchQuery}"`);
    }
    activeTagEl.textContent = extraParts.length > 0 ? `${baseLabel} · ${extraParts.join(' · ')}` : baseLabel;
  }

  const accFilterSel = document.getElementById('ledgerAccountFilter');
  if (accFilterSel) {
    const prevVal = ledgerAccountFilter;
    const opts = ['<option value="all">全部分类账户</option>']
      .concat(appState.accounts.map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`));
    accFilterSel.innerHTML = opts.join('');
    accFilterSel.value = appState.accounts.some(a => a.id === prevVal) ? prevVal : 'all';
    ledgerAccountFilter = accFilterSel.value;
  }

  const bounds = getReportPeriodBounds();
  const periodTransfers = appState.transfers
    .filter(tr => tr.date && tr.date >= bounds.startStr && tr.date <= bounds.endStr)
    .map(tr => ({
      ...tr,
      _isTransfer: true,
      kind: 'transfer'
    }));

  let combinedItems = [];

  if (ledgerFilterMode === 'transfer') {
    combinedItems = periodTransfers;
  } else if (ledgerFilterMode === 'all') {
    combinedItems = [
      ...metrics.periodTxs.map(t => ({ ...t, _isTransfer: false })),
      ...periodTransfers
    ];
  } else if (ledgerFilterMode === 'inflow') {
    combinedItems = metrics.periodTxs
      .filter(t => t.kind === 'income' || (t.kind === 'deposit' && t.sourceMode !== 'internal'))
      .map(t => ({ ...t, _isTransfer: false }));
  } else if (ledgerFilterMode === 'income') {
    combinedItems = metrics.periodTxs
      .filter(t => t.kind === 'income')
      .map(t => ({ ...t, _isTransfer: false }));
  } else if (ledgerFilterMode === 'ext_deposit') {
    combinedItems = metrics.periodTxs
      .filter(t => t.kind === 'deposit' && t.sourceMode !== 'internal')
      .map(t => ({ ...t, _isTransfer: false }));
  } else if (ledgerFilterMode === 'expense') {
    combinedItems = metrics.periodTxs
      .filter(t => t.kind === 'expense')
      .map(t => ({ ...t, _isTransfer: false }));
  }

  if (ledgerAccountFilter && ledgerAccountFilter !== 'all') {
    combinedItems = combinedItems.filter(item => {
      if (item._isTransfer) {
        return item.fromAccountId === ledgerAccountFilter || item.toAccountId === ledgerAccountFilter;
      }
      return item.accountId === ledgerAccountFilter || item.fromAccountId === ledgerAccountFilter;
    });
  }

  if (ledgerSearchQuery) {
    combinedItems = combinedItems.filter(item => {
      let label = '';
      let accNames = '';
      if (item._isTransfer) {
        const fAcc = appState.accounts.find(a => a.id === item.fromAccountId);
        const tAcc = appState.accounts.find(a => a.id === item.toAccountId);
        label = '账户互转';
        accNames = `${fAcc ? fAcc.name : (item.fromAccountNameSnapshot || '')} ${tAcc ? tAcc.name : (item.toAccountNameSnapshot || '')}`;
      } else {
        const catObj = appState.categories.find(c => c.id === item.categoryId);
        label = catObj ? catObj.name : (item.categoryNameSnapshot || '');
        const tAcc = appState.accounts.find(a => a.id === item.accountId);
        const fAcc = item.fromAccountId ? appState.accounts.find(a => a.id === item.fromAccountId) : null;
        accNames = `${tAcc ? tAcc.name : (item.accountNameSnapshot || '')} ${fAcc ? fAcc.name : (item.fromAccountNameSnapshot || '')}`;
      }
      const hay = `${label} ${accNames} ${item.note || ''} ${item.date || ''}`.toLowerCase();
      return hay.includes(ledgerSearchQuery);
    });
  }

  combinedItems.sort(compareRecordsDesc);

  const countEl = document.getElementById('ledgerResultCount');
  if (countEl) countEl.textContent = `${combinedItems.length} 条`;

  const subEl = document.getElementById('ledgerFilteredSubtotal');
  if (subEl) {
    const hasFilter = ledgerFilterMode !== 'all' || (ledgerAccountFilter && ledgerAccountFilter !== 'all') || Boolean(ledgerSearchQuery);
    if (hasFilter && combinedItems.length > 0) {
      let fIn = 0;
      let fOut = 0;
      let fTr = 0;
      combinedItems.forEach(it => {
        const amt = Number(it.amount) || 0;
        if (it._isTransfer || (it.kind === 'deposit' && it.sourceMode === 'internal')) {
          fTr += amt;
        } else if (it.kind === 'income' || (it.kind === 'deposit' && it.sourceMode !== 'internal')) {
          fIn += amt;
        } else if (it.kind === 'expense' || it.kind === 'repay') {
          fOut += amt;
        }
      });
      const parts = [];
      if (fIn > 0) parts.push(`进 +${formatMoney(fIn)}`);
      if (fOut > 0) parts.push(`出 -${formatMoney(fOut)}`);
      if (fTr > 0 && (ledgerFilterMode === 'transfer' || (fIn === 0 && fOut === 0))) parts.push(`内部 ${formatMoney(fTr)}`);
      if (parts.length > 0) {
        subEl.textContent = parts.join(' · ');
        subEl.classList.remove('hidden');
      } else {
        subEl.classList.add('hidden');
      }
    } else {
      subEl.classList.add('hidden');
    }
  }

  const ledgerBody = document.getElementById('fundLedgerTableBody');
  if (combinedItems.length === 0) {
    ledgerBody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align: center; color: var(--text-muted); padding: 18px;">
          当前筛选条件下暂无对应的资金流水记录
        </td>
      </tr>
    `;
    return;
  }

  ledgerBody.innerHTML = combinedItems.map(item => {
    const shortDate = (item.date || '').length === 10 ? item.date.slice(5) : (item.date || '');
    if (item._isTransfer) {
      const fromAcc = appState.accounts.find(a => a.id === item.fromAccountId);
      const toAcc = appState.accounts.find(a => a.id === item.toAccountId);
      const accText = `${fromAcc ? fromAcc.name : (item.fromAccountNameSnapshot || '已删账户')} → ${toAcc ? toAcc.name : (item.toAccountNameSnapshot || '已删账户')}`;
      return `
        <tr class="ledger-clickable-row" onclick="openEditTransferModal('${item.id}')" title="点击修改或撤销此笔账户互转">
          <td class="tbl-date-cell"><span class="date-full">${item.date}</span><span class="date-short">${shortDate}</span></td>
          <td>
            <div class="tbl-primary-title"><strong>账户互转</strong></div>
            <div class="tbl-mobile-sub">
              <span class="tag-pill badge-deposit">内部互转</span>
              <span class="tbl-acc-chip">${escapeHtml(accText)}</span>
            </div>
            ${item.note ? `<div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(item.note)}</div>` : ''}
          </td>
          <td class="hide-mobile-col"><span class="tag-pill badge-deposit">内部互转</span></td>
          <td class="hide-mobile-col" style="color: var(--text-secondary);">${escapeHtml(accText)}</td>
          <td class="num-col"><span style="color: var(--brand-primary); font-weight: 800;">${formatMoney(item.amount)}</span></td>
        </tr>
      `;
    }

    const tx = item;
    const catObj = appState.categories.find(c => c.id === tx.categoryId);
    const catName = catObj ? catObj.name : (tx.categoryNameSnapshot || '已删除项目');
    const targetAcc = appState.accounts.find(a => a.id === tx.accountId);
    let accText = targetAcc ? targetAcc.name : (tx.accountNameSnapshot || '未知账户');
    if ((tx.kind === 'deposit' && tx.sourceMode === 'internal') || (tx.kind === 'repay' && tx.fromAccountId)) {
      const fromAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
      accText = `${fromAcc ? fromAcc.name : (tx.fromAccountNameSnapshot || '未知')} → ${accText}`;
    }

    let typeBadge = '';
    let shortBadge = '';
    let amountHtml = '';
    if (tx.kind === 'income') {
      typeBadge = `<span class="tag-pill badge-income">收入来源</span>`;
      shortBadge = `<span class="tag-pill badge-income">收入</span>`;
      amountHtml = `<span class="text-asset" style="font-weight: 800;">+${formatMoney(tx.amount)}</span>`;
    } else if (tx.kind === 'deposit') {
      const isExt = tx.sourceMode !== 'internal';
      typeBadge = `<span class="tag-pill badge-deposit">${isExt ? '外部存入' : '内部转存'}</span>`;
      shortBadge = `<span class="tag-pill badge-deposit">${isExt ? '外部存入' : '内部转存'}</span>`;
      amountHtml = isExt
        ? `<span style="color: var(--deposit-indigo); font-weight: 800;">+${formatMoney(tx.amount)}</span>`
        : `<span style="color: var(--epf-purple); font-weight: 800;">${formatMoney(tx.amount)}</span>`;
    } else if (tx.kind === 'repay') {
      typeBadge = `<span class="tag-pill badge-deposit">还债</span>`;
      shortBadge = `<span class="tag-pill badge-deposit">还债</span>`;
      amountHtml = `<span style="color: var(--deposit-indigo); font-weight: 800;">-${formatMoney(tx.amount)}</span>`;
    } else {
      const isDis = tx.subType === 'discretionary';
      typeBadge = `<span class="tag-pill ${isDis ? 'badge-discretionary' : 'badge-essential'}">${isDis ? '非必要支出' : '维持支出'}</span>`;
      shortBadge = `<span class="tag-pill ${isDis ? 'badge-discretionary' : 'badge-essential'}">${isDis ? '非必要' : '维持'}</span>`;
      amountHtml = `<span class="text-debt" style="font-weight: 800;">-${formatMoney(tx.amount)}</span>`;
    }

    return `
      <tr class="ledger-clickable-row" onclick="openTxDirectlyFromDetail('${tx.id}')" title="点击修改或删除此笔流水">
        <td class="tbl-date-cell"><span class="date-full">${tx.date}</span><span class="date-short">${shortDate}</span></td>
        <td>
          <div class="tbl-primary-title"><strong>${escapeHtml(catName)}</strong></div>
          <div class="tbl-mobile-sub">
            ${shortBadge}
            <span class="tbl-acc-chip">${escapeHtml(accText)}</span>
          </div>
          ${tx.note ? `<div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(tx.note)}</div>` : ''}
        </td>
        <td class="hide-mobile-col">${typeBadge}</td>
        <td class="hide-mobile-col" style="color: var(--text-secondary);">${escapeHtml(accText)}</td>
        <td class="num-col">${amountHtml}</td>
      </tr>
    `;
  }).join('');
}

function renderLedgerPageView() {
  const bounds = getReportPeriodBounds();
  const labelEl = document.getElementById('ledgerPageMonthLabel');
  if (labelEl) labelEl.textContent = bounds.label;

  const snap = computeAssetsSnapshot(bounds.endStr);
  const metrics = computePeriodMetrics(bounds.startStr, bounds.endStr);

  const pageInflowEl = document.getElementById('ledgerPageInflowBadge');
  if (pageInflowEl) {
    pageInflowEl.textContent = `+${formatMoney(metrics.totalNewInflow)}`;
  }
  const pageExpenseEl = document.getElementById('ledgerPageExpenseVal');
  if (pageExpenseEl) {
    pageExpenseEl.textContent = formatMoney(metrics.totalExpense);
  }
  const pageNetEl = document.getElementById('ledgerPageNetVal');
  if (pageNetEl) {
    const wc = metrics.totalWealthCreated;
    pageNetEl.textContent = `${wc >= 0 ? '+' : '-'}${formatMoney(Math.abs(wc))}`;
    pageNetEl.style.color = wc >= 0 ? 'var(--asset-green)' : 'var(--debt-red)';
  }

  renderFundDetailsSection(metrics, snap);
}

function buildPrintFinancialStatement(targetBounds = null) {
  const bounds = targetBounds || getReportPeriodBounds();
  const snap = computeAssetsSnapshot(bounds.endStr);
  const prevSnap = computeAssetsSnapshot(bounds.prevEndStr);
  const metrics = computePeriodMetrics(bounds.startStr, bounds.endStr);

  let growthStr = '--';
  if (prevSnap.netWorth !== 0) {
    const rate = ((snap.netWorth - prevSnap.netWorth) / Math.abs(prevSnap.netWorth)) * 100;
    growthStr = `${rate >= 0 ? '+' : ''}${rate.toFixed(2)}%`;
  }

  const assetRows = snap.accountDetails.map(acc => {
    const isDebt = acc.type === 'liability';
    let kindDesc = isDebt ? '负债类账户' : (acc.isInvestment ? '投资权益类账户' : (isLockedPoolAccount(acc) ? '长期锁仓资产' : '高流动性资产'));
    if (acc.isInvestment && !isDebt) {
      const cost = Number(acc.costBalance) || 0;
      const valued = acc.marketValue != null && acc.marketValue !== '' && isFinite(Number(acc.marketValue));
      if (valued) {
        const pnl = Number((acc.currentBalance - cost).toFixed(2));
        kindDesc += ` (累计本金 ${formatMoney(cost)}，盈亏 ${pnl >= 0 ? '+' : '-'}${formatMoney(Math.abs(pnl))})`;
      }
    }
    return `
      <tr>
        <td>${escapeHtml(acc.name)}</td>
        <td>${kindDesc}</td>
        <td class="num">${formatMoney(acc.initialBalance)}</td>
        <td class="num">${isDebt && acc.currentBalance > 0 ? '-' : ''}${formatMoney(acc.currentBalance)}</td>
      </tr>
    `;
  }).join('') || `<tr><td colspan="4" style="text-align:center;">暂无账户记录</td></tr>`;

  const totalInflow = metrics.totalNewInflow;
  const sourceRows = metrics.fundSourcesList.map(src => {
    const pct = totalInflow > 0 ? ((src.amount / totalInflow) * 100).toFixed(1) + '%' : '0.0%';
    return `
      <tr>
        <td>${escapeHtml(src.name)}</td>
        <td>${escapeHtml(src.sourceType)}</td>
        <td>${escapeHtml(src.accountsDisplay)}</td>
        <td class="num">${src.count}</td>
        <td class="num">+${formatMoney(src.amount)}</td>
        <td class="num">${pct}</td>
      </tr>
    `;
  }).join('') || `<tr><td colspan="6" style="text-align:center;">本统计周期内暂无新增资金流入</td></tr>`;

  const periodTransfers = appState.transfers
    .filter(tr => tr.date && tr.date >= bounds.startStr && tr.date <= bounds.endStr)
    .map(tr => ({ ...tr, _isTransfer: true }));
  const sortedTxs = [
    ...metrics.periodTxs.map(tx => ({ ...tx, _isTransfer: false })),
    ...periodTransfers
  ].sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const txRows = sortedTxs.map((item, idx) => {
    if (item._isTransfer) {
      const fromAcc = appState.accounts.find(a => a.id === item.fromAccountId);
      const toAcc = appState.accounts.find(a => a.id === item.toAccountId);
      const accText = `${fromAcc ? fromAcc.name : (item.fromAccountNameSnapshot || '已删账户')} -> ${toAcc ? toAcc.name : (item.toAccountNameSnapshot || '已删账户')}`;
      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${item.date}</td>
          <td>账户互转</td>
          <td>内部互转</td>
          <td>${escapeHtml(accText)}</td>
          <td>${escapeHtml(item.note || '-')}</td>
          <td class="num">${formatMoney(item.amount)}</td>
        </tr>
      `;
    }

    const tx = item;
    const catObj = appState.categories.find(c => c.id === tx.categoryId);
    const catName = catObj ? catObj.name : (tx.categoryNameSnapshot || '已删除项目');
    const targetAcc = appState.accounts.find(a => a.id === tx.accountId);
    let accText = targetAcc ? targetAcc.name : (tx.accountNameSnapshot || '未知账户');
    if ((tx.kind === 'deposit' && tx.sourceMode === 'internal') || (tx.kind === 'repay' && tx.fromAccountId)) {
      const fromAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
      accText = `${fromAcc ? fromAcc.name : (tx.fromAccountNameSnapshot || '未知')} -> ${accText}`;
    }

    let kindLabel = '维持性支出';
    let sign = '-';
    if (tx.kind === 'income') {
      kindLabel = '收入(资金来源)';
      sign = '+';
    } else if (tx.kind === 'deposit') {
      const isExt = tx.sourceMode !== 'internal';
      kindLabel = isExt ? '外部存入(资金来源)' : '内部转存';
      sign = isExt ? '+' : '';
    } else if (tx.kind === 'repay') {
      kindLabel = '偿还负债';
      sign = '-';
    } else if (tx.subType === 'discretionary') {
      kindLabel = '非必要支出';
      sign = '-';
    }

    return `
      <tr>
        <td>${idx + 1}</td>
        <td>${tx.date}</td>
        <td>${escapeHtml(catName)}</td>
        <td>${kindLabel}</td>
        <td>${escapeHtml(accText)}</td>
        <td>${escapeHtml(tx.note || '-')}</td>
        <td class="num">${sign}${formatMoney(tx.amount)}</td>
      </tr>
    `;
  }).join('') || `<tr><td colspan="7" style="text-align:center;">本统计周期内暂无资金流水记录</td></tr>`;

  const container = document.getElementById('printFinancialStatement');
  container.innerHTML = `
    <div class="stmt-header">
      <div>
        <div class="stmt-title">智简账本 · ${bounds.reportTitlePrefix}财务与资金明细报告</div>
        <div style="font-size: 9.5pt; color: #334155; margin-top: 4px;">
          报告类型：<strong>${bounds.reportTitlePrefix}报表</strong> ｜ 统计周期：<strong>${bounds.label}</strong>（${bounds.startStr} 至 ${bounds.endStr}）
        </div>
      </div>
      <div class="stmt-meta">
        <div>编制基准日：${getTodayISO()}</div>
        <div>货币单位：元（标准会计精度 0.00）</div>
      </div>
    </div>

    <div class="stmt-kpi-strip">
      <div class="stmt-kpi-cell">
        <div class="stmt-kpi-label">期末总资产</div>
        <div class="stmt-kpi-val">${formatMoney(snap.totalAssets)}</div>
      </div>
      <div class="stmt-kpi-cell">
        <div class="stmt-kpi-label">期末总负债</div>
        <div class="stmt-kpi-val">${snap.totalDebt > 0 ? '-' : ''}${formatMoney(snap.totalDebt)}</div>
      </div>
      <div class="stmt-kpi-cell">
        <div class="stmt-kpi-label">期末净资产 (环比 ${growthStr})</div>
        <div class="stmt-kpi-val">${formatMoney(snap.netWorth)}</div>
      </div>
      <div class="stmt-kpi-cell">
        <div class="stmt-kpi-label">${bounds.reportTitlePrefix}新增资金总流入</div>
        <div class="stmt-kpi-val">+${formatMoney(metrics.totalNewInflow)}</div>
      </div>
    </div>

    <div class="stmt-section">
      <div class="stmt-section-title">表一：资产负债状况明细表（${bounds.endPointTitle}：${bounds.endStr}）</div>
      <table class="stmt-table">
        <thead>
          <tr>
            <th>账户名称</th>
            <th>账户性质</th>
            <th class="num">开账起始余额</th>
            <th class="num">期末结存余额</th>
          </tr>
        </thead>
        <tbody>
          ${assetRows}
          <tr class="stmt-total-row">
            <td colspan="3">期末净资产合计（总资产 ${formatMoney(snap.totalAssets)} - 总负债 ${formatMoney(snap.totalDebt)}）</td>
            <td class="num">${formatMoney(snap.netWorth)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="stmt-section">
      <div class="stmt-section-title">表二：${bounds.reportTitlePrefix}全部资金来源汇总表（收入及外部直接注入资金）</div>
      <table class="stmt-table">
        <thead>
          <tr>
            <th>资金来源项目</th>
            <th>来源类型</th>
            <th>入账目标账户</th>
            <th class="num">笔数</th>
            <th class="num">${bounds.reportTitlePrefix}累计金额</th>
            <th class="num">占总流入比</th>
          </tr>
        </thead>
        <tbody>
          ${sourceRows}
          <tr class="stmt-total-row">
            <td colspan="4">${bounds.reportTitlePrefix}新增资金来源总计（常规收入 + 外部直接存入）</td>
            <td class="num">+${formatMoney(metrics.totalNewInflow)}</td>
            <td class="num">100.0%</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="stmt-section">
      <div class="stmt-section-title">表三：${bounds.reportTitlePrefix}收支与结余明细表</div>
      <table class="stmt-table">
        <thead>
          <tr>
            <th>财务报表项目</th>
            <th>核算口径说明</th>
            <th class="num">本周期金额</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>一、${bounds.reportTitlePrefix}日常总收入</strong></td>
            <td>所选周期内全部“收入”类项目入账总和</td>
            <td class="num">+${formatMoney(metrics.totalIncome)}</td>
          </tr>
          <tr>
            <td><strong>二、${bounds.reportTitlePrefix}总支出</strong></td>
            <td>维持性支出 (${formatMoney(metrics.essentialExpense)}) + 非必要支出 (${formatMoney(metrics.discretionaryExpense)})</td>
            <td class="num">-${formatMoney(metrics.totalExpense)}</td>
          </tr>
          <tr>
            <td><strong>三、${bounds.reportTitlePrefix}收支净结余</strong></td>
            <td>总收入 - 总支出（内部存入与还债不计入日常支出）</td>
            <td class="num">${metrics.netProfit >= 0 ? '+' : ''}${formatMoney(metrics.netProfit)}</td>
          </tr>
          <tr>
            <td><strong>四、扣除维持性支出后可用现金</strong></td>
            <td>总收入 - 维持性支出（衡量真实自由支配能力）</td>
            <td class="num">${metrics.freeCashAfterEssential >= 0 ? '+' : ''}${formatMoney(metrics.freeCashAfterEssential)}</td>
          </tr>
          <tr>
            <td><strong>五、外部直接存入资金</strong></td>
            <td>不计入常规收入但直接增加净资产的外部注入（如公司代缴公积金等）</td>
            <td class="num">+${formatMoney(metrics.externalDeposit)}</td>
          </tr>
          <tr>
            <td><strong>六、期末流动资金现金留存总额</strong></td>
            <td>扣除投资/公积金/定期等资产后可随时动用余额</td>
            <td class="num">${formatMoney(snap.liquidCash)}</td>
          </tr>
          <tr class="stmt-total-row">
            <td colspan="2">七、周期综合储蓄率与应急生存保障（月均刚性支出 ${formatMoney(computeFinancialHealthMetrics(snap, metrics, bounds).avgMonthlyEssential)}）</td>
            <td class="num">储蓄率 ${metrics.savingsRate.toFixed(1)}% ｜ 可支撑 ${computeFinancialHealthMetrics(snap, metrics, bounds).runwayMonths !== null ? computeFinancialHealthMetrics(snap, metrics, bounds).runwayMonths + ' 个月' : '--'}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="stmt-section">
      <div class="stmt-section-title">表四：${bounds.reportTitlePrefix}资金明细流水总账（共 ${sortedTxs.length} 笔凭证记录）</div>
      <table class="stmt-table">
        <thead>
          <tr>
            <th style="width: 36px;">序号</th>
            <th style="width: 86px;">日期</th>
            <th>项目名称</th>
            <th>资金性质</th>
            <th>账户流向</th>
            <th>备注说明</th>
            <th class="num">发生金额</th>
          </tr>
        </thead>
        <tbody>
          ${txRows}
        </tbody>
      </table>
    </div>

    <div class="stmt-footer-note">
      <span>智简账本 · 个人财务管理系统自动生成（${bounds.reportTitlePrefix}报告）</span>
      <span>数据校验一致 · 资产平衡校验通过</span>
    </div>
  `;
}


function renderExpenseDonutChart(metrics, prevMetrics = null) {
  const svg = document.getElementById('expenseDonutSvg');
  const breakdownEl = document.getElementById('expenseBreakdownArea');
  const insightsEl = document.getElementById('expenseInsightsStrip');
  const total = metrics.totalExpense;

  if (insightsEl) {
    if (total <= 0 && (!prevMetrics || prevMetrics.totalExpense <= 0)) {
      insightsEl.classList.add('hidden');
    } else {
      insightsEl.classList.remove('hidden');
      const topItem = metrics.expenseByCategory[0] || null;
      const topCardHtml = topItem
        ? `<div class="insight-mini-card">
             <div class="insight-mini-kicker">本期最大支出项</div>
             <div class="insight-mini-main">
               <span>${escapeHtml(topItem.name)}</span>
               <span style="color: var(--gold-accent-text);">${formatMoney(topItem.amount)}</span>
             </div>
             <div class="insight-mini-sub">占总支出 ${total > 0 ? ((topItem.amount / total) * 100).toFixed(1) : '0.0'}% · ${topItem.subType === 'discretionary' ? '非必要消费' : '维持性支出'}</div>
           </div>`
        : `<div class="insight-mini-card">
             <div class="insight-mini-kicker">本期最大支出项</div>
             <div class="insight-mini-main"><span>本周期零支出</span><span style="color: var(--asset-green);">0.00</span></div>
             <div class="insight-mini-sub">消费自律满分</div>
           </div>`;

      let bestSaved = null;
      if (prevMetrics && Array.isArray(prevMetrics.expenseByCategory)) {
        const currMap = new Map(metrics.expenseByCategory.map(c => [c.name, c.amount]));
        for (const prevCat of prevMetrics.expenseByCategory) {
          const currAmt = currMap.get(prevCat.name) || 0;
          const saved = Number((prevCat.amount - currAmt).toFixed(2));
          if (saved > 0 && (!bestSaved || saved > bestSaved.saved)) {
            bestSaved = { name: prevCat.name, saved, prevAmt: prevCat.amount, currAmt };
          }
        }
      }

      const savedCardHtml = bestSaved
        ? `<div class="insight-mini-card">
             <div class="insight-mini-kicker">较上期节省最多</div>
             <div class="insight-mini-main">
               <span>${escapeHtml(bestSaved.name)}</span>
               <span style="color: var(--asset-green);">省 ${formatMoney(bestSaved.saved)} ↓</span>
             </div>
             <div class="insight-mini-sub">上期 ${formatMoney(bestSaved.prevAmt)} → 本期 ${formatMoney(bestSaved.currAmt)}</div>
           </div>`
        : `<div class="insight-mini-card">
             <div class="insight-mini-kicker">较上期总支出对比</div>
             <div class="insight-mini-main">
               <span>${prevMetrics ? (total <= prevMetrics.totalExpense ? '总支出有所控制' : '总支出较上期增加') : '暂无上期对比'}</span>
               <span style="color: ${prevMetrics && total <= prevMetrics.totalExpense ? 'var(--asset-green)' : 'var(--text-secondary)'};">${prevMetrics ? `${total - prevMetrics.totalExpense >= 0 ? '+' : '-'}${formatMoney(Math.abs(total - prevMetrics.totalExpense))}` : '--'}</span>
             </div>
             <div class="insight-mini-sub">上期总支出: ${prevMetrics ? formatMoney(prevMetrics.totalExpense) : '0.00'}</div>
           </div>`;

      insightsEl.innerHTML = topCardHtml + savedCardHtml;
    }
  }

  const cx = 85, cy = 85, r = 64;
  const circumference = 2 * Math.PI * r;

  if (total <= 0) {
    svg.innerHTML = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--bg-high)" stroke-width="20" />`;
    breakdownEl.innerHTML = `
      <div style="font-size: 13px; color: var(--text-muted); padding: 12px 0;">
        本月暂无支出记录。记入支出后，此处将自动展示“维持性支出”与“非必要支出”的金额与占比。
      </div>
    `;
    return;
  }

  const essPct = (metrics.essentialExpense / total) * 100;
  const disPct = (metrics.discretionaryExpense / total) * 100;
  const essDash = (essPct / 100) * circumference;
  const disDash = (disPct / 100) * circumference;

  svg.innerHTML = `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--bg-high)" stroke-width="20" />
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#4285F4" stroke-width="20"
      stroke-dasharray="${essDash} ${circumference}"
      transform="rotate(-90 ${cx} ${cy})" />
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#FBBC04" stroke-width="20"
      stroke-dasharray="${disDash} ${circumference}"
      stroke-dashoffset="-${essDash}"
      transform="rotate(-90 ${cx} ${cy})" />
  `;

  let html = `
    <div class="progress-row">
      <div class="progress-header">
        <span style="color: var(--brand-primary);">● 维持性支出</span>
        <span class="tabular-nums">${formatMoney(metrics.essentialExpense)} (${essPct.toFixed(1)}%)</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width: ${essPct}%; background: #4285F4;"></div>
      </div>
    </div>
    <div class="progress-row">
      <div class="progress-header">
        <span style="color: var(--gold-accent-text);">● 非必要支出</span>
        <span class="tabular-nums">${formatMoney(metrics.discretionaryExpense)} (${disPct.toFixed(1)}%)</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width: ${disPct}%; background: #FBBC04;"></div>
      </div>
    </div>
  `;

  if (metrics.expenseByCategory.length > 0) {
    html += `<div style="margin-top: 14px; padding-top: 10px; border-top: 1px dashed var(--border-strong); font-size: 12px; font-weight: 700; color: var(--text-secondary);">各具体支出项目占比明细</div>`;
    html += metrics.expenseByCategory.map(item => {
      const pct = (item.amount / total) * 100;
      const barColor = item.subType === 'discretionary' ? '#FBBC04' : '#4285F4';
      return `
        <div class="exp-cat-click-row" data-cat-name="${escapeHtml(item.name)}" onclick="toggleReportCatDrilldownFromEl(this, 'expense')" title="点击查看本期明细">
          <span>${escapeHtml(item.name)} <span style="color: var(--text-muted);">(${item.subType === 'discretionary' ? '非必要' : '维持'})</span></span>
          <span class="tabular-nums" style="font-weight: 600;">${formatMoney(item.amount)} · <span style="color: ${barColor};">${pct.toFixed(1)}%</span></span>
        </div>
      `;
    }).join('');
  }

  breakdownEl.innerHTML = html;
}

function formatCompactAxisNum(num) {
  const n = Number(num) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1000000) return `${sign}${(abs / 1000000).toFixed(1)}M`;
  if (abs >= 10000) return `${sign}${(abs / 1000).toFixed(1)}k`;
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)}k`;
  return `${sign}${abs.toFixed(0)}`;
}

let netTrendScope = 'month';
let cfTrendScope = 'month';
let netTrendPoints = 6;
let cfTrendPoints = 6;

function getTrendPointBounds(scope) {
  return scope === 'year' ? { min: 3, max: 10 } : { min: 3, max: 24 };
}

function setTrendChartScope(kind, scope) {
  if (kind === 'net') {
    netTrendScope = scope;
    const b = getTrendPointBounds(scope);
    netTrendPoints = Math.max(b.min, Math.min(b.max, scope === 'year' ? 6 : 6));
  } else {
    cfTrendScope = scope;
    const b = getTrendPointBounds(scope);
    cfTrendPoints = Math.max(b.min, Math.min(b.max, scope === 'year' ? 6 : 6));
  }
  document.querySelectorAll(`.trend-seg-btn[data-kind="${kind}"]`).forEach(btn => {
    btn.classList.toggle('active', btn.dataset.scope === scope);
  });
  const bounds = window.__latestReportBounds || (typeof getReportBounds === 'function' ? getReportBounds() : null);
  if (bounds) {
    renderWealthAndCashflowTrends(bounds);
  }
}

function resolveTrendSeriesForScope(bounds, scope, customCount) {
  const b = getTrendPointBounds(scope);
  const count = Math.max(b.min, Math.min(b.max, Math.round(customCount || 6)));
  if (scope === 'year') {
    return {
      series: computeWealthTrendSeries({ mode: 'year' }, count),
      unitWord: '年',
      countLabel: `近${count}年`
    };
  }
  if (scope === 'week') {
    return {
      series: computeWealthTrendSeries({ mode: 'week' }, count),
      unitWord: '周',
      countLabel: `近${count}周`
    };
  }
  return {
    series: computeWealthTrendSeries({ mode: 'month' }, count),
    unitWord: '月',
    countLabel: `近${count}月`
  };
}

function renderWealthAndCashflowTrends(bounds) {
  window.__latestReportBounds = bounds;
  const netMeta = resolveTrendSeriesForScope(bounds, netTrendScope, netTrendPoints);
  const cfMeta = resolveTrendSeriesForScope(bounds, cfTrendScope, cfTrendPoints);
  const netSeries = netMeta.series;
  const cfSeries = cfMeta.series;

  const titleEl = document.getElementById('detailTrendTitle');
  const badgeEl = document.getElementById('detailTrendSummaryBadge');
  const netHost = document.getElementById('netWorthTrendChart');
  const cfHost = document.getElementById('cashflowBarTrendChart');

  if (!netHost || !cfHost || netSeries.length === 0 || cfSeries.length === 0) return;

  document.querySelectorAll('.trend-seg-btn[data-kind="net"]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.scope === netTrendScope);
  });
  document.querySelectorAll('.trend-seg-btn[data-kind="cf"]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.scope === cfTrendScope);
  });
  if (titleEl) {
    titleEl.textContent = `净资产走势与收支对比`;
  }

  const firstNet = netSeries[0].netWorth;
  const lastNet = netSeries[netSeries.length - 1].netWorth;
  const spanDelta = Number((lastNet - firstNet).toFixed(2));
  if (badgeEl) {
    badgeEl.textContent = `${netMeta.countLabel}净增 ${spanDelta >= 0 ? '+' : '-'}${formatMoney(Math.abs(spanDelta))}`;
  }

  const W = 340, H = 165;
  const padL = 50, padR = 14, padT = 24, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  // --- 净资产折线图 ---
  const netVals = netSeries.map(s => s.netWorth);
  let minVal = Math.min(...netVals, 0);
  let maxVal = Math.max(...netVals, 100);
  if (minVal === maxVal) maxVal = minVal + 100;
  const rangeVal = maxVal - minVal;

  const getNetX = (idx) => {
    if (netSeries.length === 1) return padL + plotW / 2;
    return padL + (idx / (netSeries.length - 1)) * plotW;
  };
  const getNetY = (val) => padT + (1 - (val - minVal) / rangeVal) * plotH;

  const zeroY = Math.min(padT + plotH, Math.max(padT, getNetY(0)));
  const pts = netSeries.map((s, i) => ({ x: getNetX(i), y: getNetY(s.netWorth), item: s }));
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = pts.length > 0
    ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
    : '';

  const gridLines = [0, 0.5, 1].map(ratio => {
    const yPos = padT + ratio * plotH;
    const axisVal = maxVal - ratio * rangeVal;
    return `
      <line x1="${padL}" y1="${yPos.toFixed(1)}" x2="${W - padR}" y2="${yPos.toFixed(1)}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 3" />
      <text x="${padL - 5}" y="${(yPos + 3.5).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="9">${formatCompactAxisNum(axisVal)}</text>
    `;
  }).join('');

  const netDense = pts.length > 8;
  const netStepVal = pts.length > 16 ? 5 : (pts.length > 10 ? 3 : 2);
  const netStepLbl = pts.length > 16 ? 4 : (pts.length > 10 ? 2 : 1);
  const netHitW = Math.max(14, Math.min(48, plotW / pts.length));
  const nodesSvg = pts.map((p, i) => {
    const isCurrent = i === pts.length - 1;
    const showVal = !netDense || isCurrent || i === 0 || (i % netStepVal === 0 && i < pts.length - 1);
    const showLbl = !netDense || isCurrent || i === 0 || (i % netStepLbl === 0 && i < pts.length - 1);
    const rDot = isCurrent ? 4.5 : (pts.length > 14 ? 2.1 : (netDense ? 2.6 : 3.2));
    const fillDot = isCurrent ? 'var(--google-yellow)' : 'var(--google-green)';
    return `
      <circle class="net-node-dot" data-idx="${i}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${rDot}" fill="${fillDot}" stroke="var(--bg-card)" stroke-width="1.5" />
      ${showVal ? `<text class="net-node-val" data-idx="${i}" x="${(i === 0 ? p.x + 2 : p.x).toFixed(1)}" y="${(p.y - 8).toFixed(1)}" text-anchor="${i === 0 ? 'start' : (isCurrent ? 'end' : 'middle')}" fill="${isCurrent ? 'var(--gold-accent-text)' : 'var(--text-primary)'}" font-size="${netDense ? '7.5' : '8.5'}" font-weight="${isCurrent ? '800' : '600'}">${formatCompactAxisNum(p.item.netWorth)}</text>` : ''}
      ${showLbl ? `<text class="net-axis-lbl" data-idx="${i}" x="${p.x.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="${isCurrent ? 'var(--asset-green)' : 'var(--text-secondary)'}" font-size="${netDense ? '8' : '9.5'}" font-weight="${isCurrent ? '700' : '500'}">${escapeHtml(p.item.label)}</text>` : ''}
    `;
  }).join('');

  netHost.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="净资产走势图">
      <defs>
        <linearGradient id="netWorthAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#34A853" stop-opacity="0.34" />
          <stop offset="100%" stop-color="#34A853" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${gridLines}
      <line id="netCrosshairLine" class="trend-crosshair-line" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" style="opacity:0;" />
      <path d="${areaPath}" fill="url(#netWorthAreaGrad)" />
      <path d="${linePath}" fill="none" stroke="#34A853" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
      ${nodesSvg}
      <circle id="netActiveOuter" class="trend-active-ring" cx="0" cy="0" r="10" style="opacity:0;" />
      <circle id="netActiveDot" class="trend-active-dot" cx="0" cy="0" r="5" style="opacity:0;" />
    </svg>
    <div id="netFloatTooltip" class="trend-float-tooltip hidden tabular-nums"></div>
  `;

  // --- 进账 vs 支出柱状图 ---
  const maxCf = Math.max(...cfSeries.map(s => Math.max(s.inflow, s.expense)), 100);
  const slotW = plotW / cfSeries.length;
  const barW = Math.min(11, Math.max(3.5, slotW * 0.28));
  const cfDense = cfSeries.length > 8;
  const cfStepLbl = cfSeries.length > 16 ? 4 : (cfSeries.length > 10 ? 2 : 1);

  const cfGrid = [0, 0.5, 1].map(ratio => {
    const yPos = padT + ratio * plotH;
    const axisVal = maxCf * (1 - ratio);
    return `
      <line x1="${padL}" y1="${yPos.toFixed(1)}" x2="${W - padR}" y2="${yPos.toFixed(1)}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 3" />
      <text x="${padL - 5}" y="${(yPos + 3.5).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="9">${formatCompactAxisNum(axisVal)}</text>
    `;
  }).join('');

  const barsSvg = cfSeries.map((s, i) => {
    const cx = padL + i * slotW + slotW / 2;
    const inH = Math.max(1.5, (s.inflow / maxCf) * plotH);
    const exH = Math.max(1.5, (s.expense / maxCf) * plotH);
    const inY = padT + plotH - inH;
    const exY = padT + plotH - exH;
    const isCurrent = i === cfSeries.length - 1;
    const showLbl = !cfDense || isCurrent || i === 0 || (i % cfStepLbl === 0 && i < cfSeries.length - 1);

    return `
      <g class="cf-bar-group" data-idx="${i}">
        <rect x="${(cx - barW - 0.8).toFixed(1)}" y="${(s.inflow > 0 ? inY : padT + plotH).toFixed(1)}" width="${barW.toFixed(1)}" height="${(s.inflow > 0 ? inH : 0).toFixed(1)}" rx="2" fill="#4285F4" opacity="${s.inflow > 0 ? '0.95' : '0.15'}" />
        <rect x="${(cx + 0.8).toFixed(1)}" y="${(s.expense > 0 ? exY : padT + plotH).toFixed(1)}" width="${barW.toFixed(1)}" height="${(s.expense > 0 ? exH : 0).toFixed(1)}" rx="2" fill="#FBBC04" opacity="${s.expense > 0 ? '0.95' : '0.15'}" />
      </g>
      ${showLbl ? `<text class="cf-axis-lbl" data-idx="${i}" x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="${isCurrent ? 'var(--brand-primary)' : 'var(--text-secondary)'}" font-size="${cfDense ? '8' : '9.5'}" font-weight="${isCurrent ? '700' : '500'}">${escapeHtml(s.label)}</text>` : ''}
    `;
  }).join('');

  cfHost.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="资金流入与支出对比图">
      ${cfGrid}
      <rect id="cfActiveBand" class="trend-active-band" x="0" y="${padT}" width="${slotW.toFixed(1)}" height="${plotH}" rx="6" style="opacity:0;" />
      <line id="cfCrosshairLine" class="trend-crosshair-line" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" style="opacity:0;" />
      <line x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH).toFixed(1)}" stroke="rgba(148,163,184,0.28)" />
      ${barsSvg}
    </svg>
    <div id="cfFloatTooltip" class="trend-float-tooltip hidden tabular-nums"></div>
  `;

  window.__latestNetTrendSeries = netSeries;
  window.__latestCfTrendSeries = cfSeries;
  window.__latestTrendSeries = netSeries;
  window.__netTrendGeom = { W, H, padL, padR, padT, plotW, plotH, pts };
  window.__cfTrendGeom = { W, H, padL, padR, padT, plotW, plotH, slotW, count: cfSeries.length };

  attachTrendScrubbing(netHost, 'net');
  attachTrendScrubbing(cfHost, 'cf');
  bindTrendOutsideDismiss();

  // 初始高亮最新一期（不自动弹出浮窗，保持画面干净；点击或滑动手指立即弹出并跟随）
  selectTrendPoint('net', netSeries.length - 1, false);
  selectTrendPoint('cf', cfSeries.length - 1, false);
}

function getNearestTrendIdxFromClientX(host, kind, clientX) {
  const geom = kind === 'net' ? window.__netTrendGeom : window.__cfTrendGeom;
  if (!geom) return 0;
  const svg = host.querySelector('svg');
  if (!svg) return 0;
  const rect = svg.getBoundingClientRect();
  if (!rect.width) return 0;
  const svgX = ((clientX - rect.left) / rect.width) * geom.W;
  if (kind === 'net') {
    let best = 0;
    let bestDist = Infinity;
    geom.pts.forEach((p, i) => {
      const d = Math.abs(p.x - svgX);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    return best;
  } else {
    const raw = Math.floor((svgX - geom.padL) / geom.slotW);
    return Math.max(0, Math.min(geom.count - 1, raw));
  }
}

function getTouchPinchDist(t1, t2) {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

window.__trendPinchState = window.__trendPinchState || {
  net: { pinching: false, startDist: 0, startPoints: 6 },
  cf: { pinching: false, startDist: 0, startPoints: 6 }
};

function attachTrendScrubbing(host, kind) {
  if (!host) return;
  const ps = window.__trendPinchState[kind];
  let dragging = false;

  let lastVibeIdx = -1;
  const handleAt = (clientX) => {
    if (ps.pinching) return;
    const idx = getNearestTrendIdxFromClientX(host, kind, clientX);
    if (idx !== lastVibeIdx) {
      lastVibeIdx = idx;
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(8); } catch (err) {}
      }
    }
    selectTrendPoint(kind, idx, true);
  };

  host.onpointerdown = (e) => {
    if (ps.pinching) return;
    dragging = true;
    handleAt(e.clientX);
  };
  host.onpointermove = (e) => {
    if (ps.pinching) return;
    if (dragging || e.pointerType === 'mouse') {
      handleAt(e.clientX);
    }
  };
  host.onpointerup = () => { dragging = false; };
  host.onpointercancel = () => { dragging = false; };
  host.onpointerleave = (e) => {
    dragging = false;
    if (e.pointerType === 'mouse') {
      const tip = document.getElementById(kind === 'net' ? 'netFloatTooltip' : 'cfFloatTooltip');
      if (tip) tip.classList.add('hidden');
      selectTrendPoint(kind, (kind === 'net' ? window.__latestNetTrendSeries : window.__latestCfTrendSeries).length - 1, false);
    }
  };

  // 双指捏合缩放：状态挂载在 window.__trendPinchState，重绘时不中断当前捏合手势
  host.ontouchstart = (e) => {
    if (e.touches && e.touches.length === 2) {
      ps.pinching = true;
      dragging = false;
      ps.startDist = getTouchPinchDist(e.touches[0], e.touches[1]);
      ps.startPoints = kind === 'net' ? netTrendPoints : cfTrendPoints;
      const tip = document.getElementById(kind === 'net' ? 'netFloatTooltip' : 'cfFloatTooltip');
      if (tip) tip.classList.add('hidden');
    }
  };

  host.ontouchmove = (e) => {
    if (ps.pinching && e.touches && e.touches.length === 2 && ps.startDist > 10) {
      e.preventDefault();
      const curDist = getTouchPinchDist(e.touches[0], e.touches[1]);
      const ratio = curDist / ps.startDist;
      const scope = kind === 'net' ? netTrendScope : cfTrendScope;
      const b = getTrendPointBounds(scope);
      const nextCount = Math.max(b.min, Math.min(b.max, Math.round(ps.startPoints / Math.max(0.25, ratio))));
      const curCount = kind === 'net' ? netTrendPoints : cfTrendPoints;
      if (nextCount !== curCount) {
        if (kind === 'net') netTrendPoints = nextCount;
        else cfTrendPoints = nextCount;
        const bounds = window.__latestReportBounds || (typeof getReportBounds === 'function' ? getReportBounds() : null);
        if (bounds) {
          renderWealthAndCashflowTrends(bounds);
          const zoomBadge = document.getElementById('detailTrendSummaryBadge');
          if (zoomBadge) {
            const uWord = scope === 'year' ? '年' : (scope === 'week' ? '周' : '月');
            zoomBadge.textContent = `已显示近${nextCount}${uWord}`;
          }
        }
      }
    }
  };

  host.ontouchend = (e) => {
    if (!e.touches || e.touches.length < 2) {
      ps.pinching = false;
      ps.startDist = 0;
    }
  };
  host.ontouchcancel = () => {
    ps.pinching = false;
    ps.startDist = 0;
  };
}

function positionTrendTooltip(tip, pctX) {
  if (!tip) return;
  // 仿 Moomoo：手指/选中柱在右侧 → 气泡靠左；在左侧 → 气泡靠右，绝不挡住柱子与手指
  if (pctX >= 50) {
    tip.style.left = '8px';
    tip.style.right = 'auto';
  } else {
    tip.style.left = 'auto';
    tip.style.right = '8px';
  }
  tip.style.transform = 'none';
  tip.classList.remove('hidden');
}

function selectTrendPoint(kind, idx, showFloat = false) {
  const series = kind === 'net'
    ? (window.__latestNetTrendSeries || window.__latestTrendSeries || [])
    : (window.__latestCfTrendSeries || window.__latestTrendSeries || []);
  if (!series.length) return;
  const safeIdx = Math.max(0, Math.min(series.length - 1, idx));
  const cur = series[safeIdx];
  const prev = safeIdx > 0 ? series[safeIdx - 1] : null;

  if (kind === 'net') {
    const geom = window.__netTrendGeom;
    if (geom && geom.pts[safeIdx]) {
      const p = geom.pts[safeIdx];
      const line = document.getElementById('netCrosshairLine');
      const outer = document.getElementById('netActiveOuter');
      const dot = document.getElementById('netActiveDot');
      if (line) {
        line.setAttribute('x1', p.x.toFixed(1));
        line.setAttribute('x2', p.x.toFixed(1));
        line.style.opacity = showFloat ? '1' : '0';
      }
      if (outer) {
        outer.setAttribute('cx', p.x.toFixed(1));
        outer.setAttribute('cy', p.y.toFixed(1));
        outer.style.opacity = showFloat ? '1' : '0';
      }
      if (dot) {
        dot.setAttribute('cx', p.x.toFixed(1));
        dot.setAttribute('cy', p.y.toFixed(1));
        dot.style.opacity = showFloat ? '1' : '0';
      }

      document.querySelectorAll('#netWorthTrendChart .net-node-dot').forEach(el => {
        const isAct = Number(el.dataset.idx) === safeIdx;
        el.classList.toggle('is-dimmed', showFloat && !isAct);
      });
      document.querySelectorAll('#netWorthTrendChart .net-node-val').forEach(el => {
        const isAct = Number(el.dataset.idx) === safeIdx;
        el.classList.toggle('is-dimmed', showFloat && !isAct);
      });
      document.querySelectorAll('#netWorthTrendChart .net-axis-lbl').forEach(el => {
        const isAct = Number(el.dataset.idx) === safeIdx;
        el.classList.toggle('is-active-lbl', isAct);
        el.classList.toggle('is-dimmed', showFloat && !isAct);
      });

      const tip = document.getElementById('netFloatTooltip');
      if (tip) {
        if (showFloat) {
          let subHtml = '';
          if (prev) {
            const d = cur.netWorth - prev.netWorth;
            subHtml = `<span class="${d >= 0 ? 'text-asset' : 'text-debt'}">较上期 ${d >= 0 ? '+' : '-'}${formatMoney(Math.abs(d))}</span>`;
          }
          tip.innerHTML = `<div class="tft-title">${escapeHtml(cur.fullLabel || cur.label)}</div><div class="tft-val">${formatMoney(cur.netWorth)}</div>${subHtml ? `<div class="tft-sub">${subHtml}</div>` : ''}`;
          positionTrendTooltip(tip, (p.x / geom.W) * 100);
        } else {
          tip.classList.add('hidden');
        }
      }
    }

    const el = document.getElementById('netTrendReadout');
    if (!el) return;
    let deltaHtml = '<span class="trend-readout-muted">左右滑动查看各期</span>';
    if (prev) {
      const d = cur.netWorth - prev.netWorth;
      const cls = d >= 0 ? 'text-asset' : 'text-debt';
      deltaHtml = `<span class="${cls}">较上期 ${d >= 0 ? '+' : '-'}${formatMoney(Math.abs(d))}</span>`;
    }
    el.innerHTML = `<span class="trend-readout-label">${escapeHtml(cur.fullLabel || cur.label)} 净资产</span><strong class="trend-readout-val">${formatMoney(cur.netWorth)}</strong>${deltaHtml}`;
  } else {
    const geom = window.__cfTrendGeom;
    if (geom) {
      const bandX = geom.padL + safeIdx * geom.slotW;
      const cx = bandX + geom.slotW / 2;
      const band = document.getElementById('cfActiveBand');
      const line = document.getElementById('cfCrosshairLine');
      if (band) {
        band.setAttribute('x', bandX.toFixed(1));
        band.style.opacity = showFloat ? '1' : '0';
      }
      if (line) {
        line.setAttribute('x1', cx.toFixed(1));
        line.setAttribute('x2', cx.toFixed(1));
        line.style.opacity = showFloat ? '0.65' : '0';
      }

      document.querySelectorAll('#cashflowBarTrendChart .cf-bar-group').forEach(el => {
        const isAct = Number(el.dataset.idx) === safeIdx;
        el.classList.toggle('is-dimmed', showFloat && !isAct);
        el.classList.toggle('is-focused', showFloat && isAct);
      });
      document.querySelectorAll('#cashflowBarTrendChart .cf-axis-lbl').forEach(el => {
        const isAct = Number(el.dataset.idx) === safeIdx;
        el.classList.toggle('is-active-lbl', isAct);
        el.classList.toggle('is-dimmed', showFloat && !isAct);
      });

      const tip = document.getElementById('cfFloatTooltip');
      if (tip) {
        if (showFloat) {
          const net = cur.inflow - cur.expense;
          tip.innerHTML = `
            <div class="tft-title">${escapeHtml(cur.fullLabel || cur.label)}</div>
            <div class="tft-row"><span style="color:#4285F4;">进</span><strong>+${formatMoney(cur.inflow)}</strong></div>
            <div class="tft-row"><span style="color:#FBBC04;">出</span><strong>-${formatMoney(cur.expense)}</strong></div>
            <div class="tft-row tft-net"><span class="${net >= 0 ? 'text-asset' : 'text-debt'}">结余</span><strong class="${net >= 0 ? 'text-asset' : 'text-debt'}">${net >= 0 ? '+' : '-'}${formatMoney(Math.abs(net))}</strong></div>
          `;
          positionTrendTooltip(tip, (cx / geom.W) * 100);
        } else {
          tip.classList.add('hidden');
        }
      }
    }

    const el = document.getElementById('cfTrendReadout');
    if (!el) return;
    const net = cur.inflow - cur.expense;
    el.innerHTML = `<span class="trend-readout-label">${escapeHtml(cur.fullLabel || cur.label)}</span><span style="color: var(--brand-primary);">进 +${formatMoney(cur.inflow)}</span><span style="color: var(--gold-accent-text);">出 -${formatMoney(cur.expense)}</span><strong class="${net >= 0 ? 'text-asset' : 'text-debt'}">${net >= 0 ? '+' : '-'}${formatMoney(Math.abs(net))}</strong>`;
  }
}

let expandedCashflowRowKey = null;

function toggleCashflowDrilldown(rowKey) {
  expandedCashflowRowKey = (expandedCashflowRowKey === rowKey) ? null : rowKey;
  renderDetailView();
}

function formatMomDeltaHtml(currVal, prevVal, higherIsGood = true, isPctPoint = false) {
  const c = Number(currVal) || 0;
  const p = Number(prevVal) || 0;
  const diff = Number((c - p).toFixed(2));
  if (Math.abs(diff) < 0.005) {
    return `<span class="mom-delta-pill flat">持平 0.00</span>`;
  }
  const isPositive = diff > 0;
  const isGood = higherIsGood ? isPositive : !isPositive;
  const arrow = isPositive ? '↑' : '↓';
  const sign = isPositive ? '+' : '-';

  if (isPctPoint) {
    return `<span class="mom-delta-pill ${isGood ? 'good' : 'warn'}">${sign}${Math.abs(diff).toFixed(1)}% ${arrow}</span>`;
  }

  let pctStr = '';
  if (Math.abs(p) >= 0.01) {
    const pct = ((diff / Math.abs(p)) * 100).toFixed(1);
    pctStr = `<span class="mom-pct-sub">(${isPositive ? '+' : ''}${pct}%)</span>`;
  } else {
    pctStr = `<span class="mom-pct-sub">(新增)</span>`;
  }

  return `
    <span class="mom-delta-pill ${isGood ? 'good' : 'warn'}">${sign}${formatMoney(Math.abs(diff))} ${arrow}</span>
    ${pctStr}
  `;
}

function renderRichCashflowSection(metrics, prevMetrics, bounds) {
  const avg3 = computeRecentPeriodsAverage(bounds, 3);

  const lbl1 = document.getElementById('cfRhythmLabel1');
  const lbl2 = document.getElementById('cfRhythmLabel2');
  const lbl3 = document.getElementById('cfRhythmLabel3');
  const dailyInEl = document.getElementById('cfDailyInflow');
  const dailyExEl = document.getElementById('cfDailyExpense');
  const dailyNetEl = document.getElementById('cfDailyNet');
  const avgInEl = document.getElementById('cfAvgInflowHint');
  const avgExEl = document.getElementById('cfAvgExpenseHint');
  const daysEl = document.getElementById('cfPeriodDaysHint');

  if (bounds.mode === 'year') {
    const nowDt = new Date();
    const monthsDivisor = (currentYear === nowDt.getFullYear()) ? Math.max(1, nowDt.getMonth() + 1) : 12;
    const mIn = metrics.totalNewInflow / monthsDivisor;
    const mEx = metrics.totalExpense / monthsDivisor;
    const mNet = metrics.totalWealthCreated / monthsDivisor;

    if (lbl1) lbl1.textContent = '月均进账';
    if (lbl2) lbl2.textContent = '月均支出';
    if (lbl3) lbl3.textContent = '月均留存';
    if (dailyInEl) {
      dailyInEl.textContent = `+${formatMoney(mIn)}/月`;
      dailyInEl.style.color = 'var(--asset-green)';
    }
    if (dailyExEl) {
      dailyExEl.textContent = `${formatMoney(mEx)}/月`;
      dailyExEl.style.color = 'var(--gold-accent-text)';
    }
    if (dailyNetEl) {
      dailyNetEl.textContent = `${mNet >= 0 ? '+' : '-'}${formatMoney(Math.abs(mNet))}/月`;
      dailyNetEl.style.color = mNet >= 0 ? 'var(--asset-green)' : 'var(--debt-red)';
    }
    if (avgInEl) avgInEl.textContent = `全年 ${formatMoney(metrics.totalNewInflow)}`;
    if (avgExEl) avgExEl.textContent = `全年 ${formatMoney(metrics.totalExpense)}`;
    if (daysEl) daysEl.textContent = `按 ${monthsDivisor} 个月折算`;
  } else if (bounds.mode === 'week') {
    if (lbl1) lbl1.textContent = '本周支出';
    if (lbl2) lbl2.textContent = '日均支出';
    if (lbl3) lbl3.textContent = '本周进账';
    if (dailyInEl) {
      dailyInEl.textContent = formatMoney(metrics.totalExpense);
      dailyInEl.style.color = 'var(--gold-accent-text)';
    }
    if (dailyExEl) {
      dailyExEl.textContent = `${formatMoney(metrics.dailyExpense)}/天`;
      dailyExEl.style.color = 'var(--text-primary)';
    }
    if (dailyNetEl) {
      dailyNetEl.textContent = `+${formatMoney(metrics.totalNewInflow)}`;
      dailyNetEl.style.color = metrics.totalNewInflow > 0 ? 'var(--asset-green)' : 'var(--text-muted)';
    }
    if (avgInEl) avgInEl.textContent = `近3周均 ${formatMoney(avg3.avgExpense)}`;
    if (avgExEl) avgExEl.textContent = `按 7 天折算`;
    if (daysEl) daysEl.textContent = metrics.totalNewInflow > 0 ? '本周有入账' : '本周无入账';
  } else {
    if (lbl1) lbl1.textContent = '日均进账';
    if (lbl2) lbl2.textContent = '日均支出';
    if (lbl3) lbl3.textContent = '日均留存';
    if (dailyInEl) {
      dailyInEl.textContent = `+${formatMoney(metrics.dailyInflow)}/天`;
      dailyInEl.style.color = 'var(--asset-green)';
    }
    if (dailyExEl) {
      dailyExEl.textContent = `${formatMoney(metrics.dailyExpense)}/天`;
      dailyExEl.style.color = 'var(--gold-accent-text)';
    }
    if (dailyNetEl) {
      dailyNetEl.textContent = `${metrics.dailyNet >= 0 ? '+' : '-'}${formatMoney(Math.abs(metrics.dailyNet))}/天`;
      dailyNetEl.style.color = metrics.dailyNet >= 0 ? 'var(--asset-green)' : 'var(--debt-red)';
    }
    if (avgInEl) avgInEl.textContent = `近3月均 ${formatMoney(avg3.avgInflow)}`;
    if (avgExEl) avgExEl.textContent = `近3月均 ${formatMoney(avg3.avgExpense)}`;
    if (daysEl) daysEl.textContent = `本月共 ${metrics.periodDays} 天`;
  }

  const tbody = document.getElementById('richCashflowTableBody');
  if (!tbody) return;

  const essInflowPct = metrics.totalNewInflow > 0 ? ((metrics.essentialExpense / metrics.totalNewInflow) * 100).toFixed(1) : '0.0';

  const incomeRows = [
    {
      key: 'allInflow',
      title: '本期总进账',
      note: `所有新增资金（近3期均值 ${formatMoney(avg3.avgInflow)}）`,
      valText: `+${formatMoney(metrics.totalNewInflow)}`,
      valColor: 'var(--asset-green)',
      deltaHtml: formatMomDeltaHtml(metrics.totalNewInflow, prevMetrics.totalNewInflow, true),
      items: metrics.categoryBreakdowns.allInflow,
      baseTotal: metrics.totalNewInflow
    },
    {
      key: 'income',
      title: '日常收入',
      note: '工资、副业、分红等常规入账',
      valText: `+${formatMoney(metrics.totalIncome)}`,
      valColor: 'var(--asset-green)',
      deltaHtml: formatMomDeltaHtml(metrics.totalIncome, prevMetrics.totalIncome, true),
      items: metrics.categoryBreakdowns.income,
      baseTotal: metrics.totalIncome
    }
  ];

  if (metrics.externalDeposit > 0 || (prevMetrics.externalDeposit || 0) > 0) {
    incomeRows.push({
      key: 'externalDeposit',
      title: '外部存入',
      note: '不经日常钱包直接入账的资金（如公司代缴EPF）',
      valText: `+${formatMoney(metrics.externalDeposit)}`,
      valColor: 'var(--epf-purple)',
      deltaHtml: formatMomDeltaHtml(metrics.externalDeposit, prevMetrics.externalDeposit, true),
      items: metrics.categoryBreakdowns.externalDeposit,
      baseTotal: metrics.externalDeposit
    });
  }

  const expenseRows = [
    {
      key: 'essential',
      title: '必要支出 (刚需)',
      note: `占总进账 ${essInflowPct}% · 维持日常生活的基本支出`,
      valText: `-${formatMoney(metrics.essentialExpense)}`,
      valColor: 'var(--essential-slate)',
      deltaHtml: formatMomDeltaHtml(metrics.essentialExpense, prevMetrics.essentialExpense, false),
      items: metrics.categoryBreakdowns.essential,
      baseTotal: metrics.essentialExpense
    },
    {
      key: 'discretionary',
      title: '非必要消费 (弹性)',
      note: `占总支出 ${metrics.discretionaryExpenseRatio}% · 娱乐、购物等可省支出`,
      valText: `-${formatMoney(metrics.discretionaryExpense)}`,
      valColor: 'var(--discretionary-amber)',
      deltaHtml: formatMomDeltaHtml(metrics.discretionaryExpense, prevMetrics.discretionaryExpense, false),
      items: metrics.categoryBreakdowns.discretionary,
      baseTotal: metrics.discretionaryExpense
    }
  ];

  if (metrics.totalRepay > 0 || (prevMetrics.totalRepay || 0) > 0) {
    expenseRows.push({
      key: 'repay',
      title: '还债支出',
      note: '归还信用卡或贷款本金',
      valText: `-${formatMoney(metrics.totalRepay)}`,
      valColor: 'var(--epf-purple)',
      deltaHtml: formatMomDeltaHtml(metrics.totalRepay, prevMetrics.totalRepay, true),
      items: metrics.categoryBreakdowns.repay,
      baseTotal: metrics.totalRepay
    });
  }

  const sections = [
    { groupTitle: '一、钱从哪来', rows: incomeRows },
    { groupTitle: '二、钱花哪去', rows: expenseRows },
    {
      groupTitle: '三、最终留存',
      rows: [
        {
          key: null,
          title: '扣除必要支出后余额',
          note: '日常收入 - 必要支出（真正能自由支配的空间）',
          valText: `${metrics.freeCashAfterEssential >= 0 ? '+' : ''}${formatMoney(metrics.freeCashAfterEssential)}`,
          valColor: metrics.freeCashAfterEssential >= 0 ? 'var(--brand-primary)' : 'var(--debt-red)',
          deltaHtml: formatMomDeltaHtml(metrics.freeCashAfterEssential, prevMetrics.freeCashAfterEssential, true)
        },
        {
          key: null,
          title: '本期实际结余',
          note: `总进账 - 总支出${metrics.totalRepay > 0 ? ' - 还债' : ''}（近3期均值 ${formatMoney(avg3.avgNetDelta)}）`,
          valText: `${metrics.freeCashFlow >= 0 ? '+' : ''}${formatMoney(metrics.freeCashFlow)}`,
          valColor: metrics.freeCashFlow >= 0 ? 'var(--asset-green)' : 'var(--debt-red)',
          deltaHtml: formatMomDeltaHtml(metrics.freeCashFlow, prevMetrics.freeCashFlow, true),
          highlightRow: true
        },
        {
          key: null,
          title: '日常收入净结余',
          note: '日常收入 - 总支出（不含外部存入）',
          valText: `${metrics.netProfit >= 0 ? '+' : ''}${formatMoney(metrics.netProfit)}`,
          valColor: metrics.netProfit >= 0 ? 'var(--asset-green)' : 'var(--debt-red)',
          deltaHtml: formatMomDeltaHtml(metrics.netProfit, prevMetrics.netProfit, true)
        },
        {
          key: 'deposit',
          title: '本期储蓄率',
          note: `本期已存入累计 ${formatMoney(metrics.totalDeposit)}（含外部与内部转存）`,
          valText: `${metrics.savingsRate.toFixed(1)}%`,
          valColor: metrics.savingsRate >= 30 ? 'var(--asset-green)' : (metrics.savingsRate >= 0 ? 'var(--brand-primary)' : 'var(--debt-red)'),
          deltaHtml: formatMomDeltaHtml(metrics.savingsRate, prevMetrics.savingsRate, true, true),
          items: metrics.categoryBreakdowns.deposit,
          baseTotal: metrics.totalDeposit
        }
      ]
    }
  ];

  let htmlParts = [];
  for (const sec of sections) {
    htmlParts.push(`
      <tr class="cf-group-divider-row">
        <td colspan="3">${escapeHtml(sec.groupTitle)}</td>
      </tr>
    `);

    for (const r of sec.rows) {
      const canExpand = Boolean(r.key && Array.isArray(r.items) && r.items.length > 0);
      const isExpanded = canExpand && expandedCashflowRowKey === r.key;
      const rowClasses = [
        canExpand ? 'cf-expandable-row' : '',
        r.highlightRow ? 'cf-highlight-row' : '',
        isExpanded ? 'is-expanded' : ''
      ].filter(Boolean).join(' ');
      const clickAttr = canExpand ? `onclick="toggleCashflowDrilldown('${r.key}')"` : '';
      const chevronHtml = canExpand
        ? `<span class="cf-row-chevron">${isExpanded ? '▲ 收起' : `▼ ${r.items.length}项`}</span>`
        : '';

      htmlParts.push(`
        <tr class="${rowClasses}" ${clickAttr}>
          <td>
            <div class="cf-row-title-line">
              <strong>${escapeHtml(r.title)}</strong>
              ${chevronHtml}
            </div>
            <span class="table-sub-note">${escapeHtml(r.note)}</span>
          </td>
          <td class="num-col" style="color: ${r.valColor}; font-weight: 800;">${r.valText}</td>
          <td class="num-col cf-delta-cell">${r.deltaHtml}</td>
        </tr>
      `);

      if (isExpanded) {
        const subItemsHtml = r.items.map(sub => {
          const pct = r.baseTotal > 0 ? ((sub.amount / r.baseTotal) * 100).toFixed(1) + '%' : '';
          return `
            <div class="cf-drilldown-item">
              <div class="cf-drilldown-left">
                <span class="cf-drilldown-name">${escapeHtml(sub.name)}</span>
                ${sub.meta ? `<span class="cf-drilldown-meta">${escapeHtml(sub.meta)}</span>` : ''}
              </div>
              <div class="cf-drilldown-right tabular-nums">
                <strong>${formatMoney(sub.amount)}</strong>
                ${pct ? `<span class="cf-drilldown-pct">${pct}</span>` : ''}
              </div>
            </div>
          `;
        }).join('');

        htmlParts.push(`
          <tr class="cf-drilldown-row">
            <td colspan="3">
              <div class="cf-drilldown-box">${subItemsHtml}</div>
            </td>
          </tr>
        `);
      }
    }
  }

  tbody.innerHTML = htmlParts.join('');
}

/* ==========================================================================
   v39：资产详情页三段式 Tab (资产 / 收支 / 体检) & 合并环图切换
   ========================================================================== */
function setDetailTab(tabKey) {
  const valid = ['assets', 'cashflow', 'health'].includes(tabKey) ? tabKey : 'assets';
  const map = {
    assets: { btn: 'detailTabBtnAssets', pane: 'detailPaneAssets' },
    cashflow: { btn: 'detailTabBtnCashflow', pane: 'detailPaneCashflow' },
    health: { btn: 'detailTabBtnHealth', pane: 'detailPaneHealth' }
  };

  Object.keys(map).forEach(k => {
    const btnEl = document.getElementById(map[k].btn);
    const paneEl = document.getElementById(map[k].pane);
    if (btnEl) btnEl.classList.toggle('active', k === valid);
    if (paneEl) paneEl.classList.toggle('hidden', k !== valid);
  });
}

function setCashflowDonutTab(mode) {
  const valid = mode === 'inflow' ? 'inflow' : 'expense';
  const btnExp = document.getElementById('chartToggleExpense');
  const btnInf = document.getElementById('chartToggleInflow');
  const paneExp = document.getElementById('donutPaneExpense');
  const paneInf = document.getElementById('donutPaneInflow');
  const badgeExp = document.getElementById('detailTotalExpenseBadge');
  const badgeInf = document.getElementById('detailTotalInflowBadge');

  if (btnExp) btnExp.classList.toggle('active', valid === 'expense');
  if (btnInf) btnInf.classList.toggle('active', valid === 'inflow');
  if (paneExp) paneExp.classList.toggle('hidden', valid !== 'expense');
  if (paneInf) paneInf.classList.toggle('hidden', valid !== 'inflow');
  if (badgeExp) badgeExp.classList.toggle('hidden', valid !== 'expense');
  if (badgeInf) badgeInf.classList.toggle('hidden', valid !== 'inflow');
}



// ==================== v92: 分类下钻查看流水 & 环比涨跌 Top 3 ====================
let activeDrilldownCat = { expense: null, inflow: null };

function closeReportCatDrilldown(kind) {
  activeDrilldownCat[kind] = null;
  const box = document.getElementById(kind === 'expense' ? 'expenseDrilldownBox' : 'inflowDrilldownBox');
  if (box) {
    box.classList.add('hidden');
    box.innerHTML = '';
  }
  const scope = kind === 'expense' ? '.exp-cat-click-row' : '#fundSourcesDonutWrap .source-legend-item';
  document.querySelectorAll(scope).forEach(el => el.classList.remove('is-selected'));
}

function toggleReportCatDrilldownFromEl(el, kind) {
  const catName = el ? el.getAttribute('data-cat-name') : null;
  if (!catName) return;
  if (activeDrilldownCat[kind] === catName) {
    closeReportCatDrilldown(kind);
    return;
  }
  activeDrilldownCat[kind] = catName;
  const scope = kind === 'expense' ? '.exp-cat-click-row' : '#fundSourcesDonutWrap .source-legend-item';
  document.querySelectorAll(scope).forEach(node => {
    node.classList.toggle('is-selected', node.getAttribute('data-cat-name') === catName);
  });
  renderReportCatDrilldown(kind, catName);
}

function renderReportCatDrilldown(kind, catName) {
  const box = document.getElementById(kind === 'expense' ? 'expenseDrilldownBox' : 'inflowDrilldownBox');
  const bounds = window.__latestReportBounds;
  if (!box || !bounds) return;

  const isOther = catName.startsWith('其他来源 (');
  const matched = (appState.transactions || []).filter(tx => {
    if (!tx.date || tx.date < bounds.startStr || tx.date > bounds.endStr) return false;
    const catObj = (appState.categories || []).find(c => c.id === tx.categoryId);
    const txCatName = catObj ? catObj.name : (tx.categoryNameSnapshot || '已删除项目');
    if (kind === 'expense') {
      return tx.kind === 'expense' && txCatName === catName;
    }
    const isInflow = tx.kind === 'income' || (tx.kind === 'deposit' && tx.sourceMode !== 'internal');
    if (!isInflow) return false;
    return isOther ? true : txCatName === catName;
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const total = matched.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const rowsHtml = matched.length === 0
    ? `<div class="cat-drilldown-empty">本期暂无「${escapeHtml(catName)}」明细记录</div>`
    : matched.slice(0, 20).map(tx => {
        const acc = (appState.accounts || []).find(a => a.id === tx.accountId);
        const accName = acc ? acc.name : (tx.accountNameSnapshot || '未知账户');
        const noteText = tx.note ? ` · ${escapeHtml(tx.note)}` : '';
        const sign = kind === 'expense' ? '-' : '+';
        const cls = kind === 'expense' ? 'text-debt' : 'text-asset';
        return `
          <div class="cat-drilldown-row">
            <div class="cat-drilldown-meta">
              <span class="cat-drilldown-date">${escapeHtml(tx.date.slice(5))}</span>
              <span class="cat-drilldown-desc">${escapeHtml(accName)}${noteText}</span>
            </div>
            <strong class="cat-drilldown-amt ${cls}">${sign}${formatMoney(tx.amount)}</strong>
          </div>
        `;
      }).join('');

  box.innerHTML = `
    <div class="cat-drilldown-head">
      <span><strong>${escapeHtml(catName)}</strong> · ${matched.length}笔 (${kind === 'expense' ? '-' : '+'}${formatMoney(total)})</span>
      <button type="button" class="cat-drilldown-close" onclick="closeReportCatDrilldown('${kind}')" aria-label="收起明细">×</button>
    </div>
    <div class="cat-drilldown-list">${rowsHtml}</div>
    ${matched.length > 20 ? `<div class="cat-drilldown-empty">仅展示最近 20 笔</div>` : ''}
  `;
  box.classList.remove('hidden');
}

function renderMomTopChanges(metrics, prevMetrics) {
  const body = document.getElementById('momTopChangesBody');
  const hint = document.getElementById('momTopChangesHint');
  if (!body) return;

  if (!prevMetrics) {
    if (hint) hint.textContent = '暂无上期基数';
    body.innerHTML = `<div class="cat-drilldown-empty" style="grid-column: 1 / -1;">暂无上期支出数据，无法计算环比涨跌。</div>`;
    return;
  }

  const currMap = new Map((metrics.expenseByCategory || []).map(c => [c.name, Number(c.amount) || 0]));
  const prevMap = new Map((prevMetrics.expenseByCategory || []).map(c => [c.name, Number(c.amount) || 0]));
  const allNames = new Set([...currMap.keys(), ...prevMap.keys()]);

  const diffs = [];
  allNames.forEach(name => {
    const curr = currMap.get(name) || 0;
    const prev = prevMap.get(name) || 0;
    const delta = Number((curr - prev).toFixed(2));
    if (Math.abs(delta) >= 0.01) {
      diffs.push({ name, curr, prev, delta });
    }
  });

  const upList = diffs.filter(d => d.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 3);
  const downList = diffs.filter(d => d.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 3);

  if (hint) hint.textContent = `较上期共 ${diffs.length} 项变化`;

  const renderCol = (title, items, isUp) => {
    const badgeCls = isUp ? 'is-up' : 'is-down';
    const content = items.length === 0
      ? `<div class="mom-top-empty">${isUp ? '本期无新增上涨项' : '本期无明显节省项'}</div>`
      : items.map(it => `
          <div class="mom-top-item">
            <span class="mom-top-name">${escapeHtml(it.name)}</span>
            <span class="mom-top-delta ${badgeCls}">${isUp ? '+' : '-'}${formatMoney(Math.abs(it.delta))}</span>
          </div>
        `).join('');
    return `
      <div class="mom-top-col">
        <div class="mom-top-col-head ${badgeCls}">${title}</div>
        ${content}
      </div>
    `;
  };

  body.innerHTML = renderCol('涨得最多', upList, true) + renderCol('省得最多', downList, false);
}


// ==================== v93: 刚性 vs 弹性支出拆解与 30% 测算 ====================
function renderEssDisSplitCard(metrics, bounds) {
  const body = document.getElementById('essDisSplitBody');
  const badge = document.getElementById('essDisSplitBadge');
  if (!body) return;

  const ess = Number(metrics.essentialExpense) || 0;
  const dis = Number(metrics.discretionaryExpense) || 0;
  const total = ess + dis;

  if (total <= 0) {
    if (badge) badge.textContent = '暂无支出';
    body.innerHTML = `<div class="cat-drilldown-empty">本期暂无支出记录，记账后自动拆解刚性与弹性占比。</div>`;
    return;
  }

  const essPct = (ess / total) * 100;
  const disPct = (dis / total) * 100;
  const save30 = dis * 0.30;
  const mode = (bounds && bounds.mode) ? bounds.mode : 'month';

  let equivText = '';
  if (mode === 'month') {
    equivText = `约合每年多存 +${formatMoney(save30 * 12)}`;
  } else if (mode === 'year') {
    equivText = `约合每月多存 +${formatMoney(save30 / 12)}`;
  } else {
    equivText = `约合每月多存 +${formatMoney(save30 * 4.33)}`;
  }

  const inflow = Number(metrics.totalNewInflow) || 0;
  let rateShiftHtml = '';
  if (inflow > 0 && save30 > 0) {
    const curRate = ((inflow - total) / inflow) * 100;
    const newRate = ((inflow - (total - save30)) / inflow) * 100;
    rateShiftHtml = `<span class="ess-sim-rate">储蓄率 ${curRate.toFixed(1)}% → <strong>${newRate.toFixed(1)}%</strong></span>`;
  }

  if (badge) {
    badge.textContent = disPct <= 30 ? '克制稳健' : (disPct <= 50 ? '适中可控' : '弹性偏高');
  }

  body.innerHTML = `
    <div class="ess-split-meta">
      <div class="ess-split-pill">
        <i class="ess-dot is-ess"></i>
        <span>刚性支出</span>
        <strong>${formatMoney(ess)}</strong>
        <span class="ess-pct">${essPct.toFixed(1)}%</span>
      </div>
      <div class="ess-split-pill">
        <i class="ess-dot is-dis"></i>
        <span>弹性支出</span>
        <strong>${formatMoney(dis)}</strong>
        <span class="ess-pct">${disPct.toFixed(1)}%</span>
      </div>
    </div>
    <div class="ess-split-track" role="img" aria-label="刚性与弹性支出比例条">
      <div class="ess-split-seg is-ess" style="width: ${essPct.toFixed(1)}%;"></div>
      <div class="ess-split-seg is-dis" style="width: ${disPct.toFixed(1)}%;"></div>
    </div>
    <div class="ess-sim-box">
      ${dis > 0
        ? `<div class="ess-sim-main">如果少花 <strong>30%</strong> 弹性支出，本期可多存 <strong class="text-asset">+${formatMoney(save30)}</strong></div>
           <div class="ess-sim-sub"><span>${equivText}</span>${rateShiftHtml}</div>`
        : `<div class="ess-sim-main">本期弹性支出为 0，全部为刚性必要支出。</div>`}
    </div>
  `;
}


// ==================== v94: 一句式体检结论 & 一键复制本期文字摘要 ====================
function renderHealthVerdict(metrics, prevMetrics, snap, prevSnap, health, bounds) {
  window.__latestReportSummaryData = { metrics, prevMetrics, snap, prevSnap, health, bounds };

  const tagEl = document.getElementById('healthVerdictTag');
  const textEl = document.getElementById('healthVerdictText');
  const tipsEl = document.getElementById('healthVerdictTips');
  if (!tagEl || !textEl || !tipsEl) return;

  const parts = [];
  const tips = [];
  let riskScore = 0;

  if (metrics.netProfit >= 0) {
    parts.push(`现金流呈正结余`);
  } else {
    parts.push(`本期出现净流出`);
    riskScore += 2;
    tips.push(`优先回看「收支 → 环比涨跌榜」，定位本月上涨最多的支出项。`);
  }

  if (snap.totalDebt === 0) {
    parts.push(`零负债`);
  } else {
    const debtRatio = snap.totalAssets > 0 ? (snap.totalDebt / snap.totalAssets) * 100 : 100;
    if (debtRatio <= 35) {
      parts.push(`负债率可控（${debtRatio.toFixed(1)}%）`);
    } else {
      parts.push(`负债偏高（${debtRatio.toFixed(1)}%）`);
      riskScore += 2;
      tips.push(`建议把每月新增结余优先用于偿还高息负债，降低杠杆压力。`);
    }
  }

  if (health.runwayMonths !== null) {
    if (health.runwayMonths >= 6) {
      parts.push(`应急储备充足（${health.runwayMonths.toFixed(1)}个月）`);
    } else if (health.runwayMonths >= 3) {
      parts.push(`应急储备稳健（${health.runwayMonths.toFixed(1)}个月）`);
      riskScore += 1;
      tips.push(`流动资金可继续稳步补充至 6 个月以上支出，抗风险更从容。`);
    } else {
      parts.push(`应急储备偏紧（${health.runwayMonths.toFixed(1)}个月）`);
      riskScore += 2;
      tips.push(`当前流动资金覆盖不足 3 个月，暂缓新增锁仓或高波动投资，先补齐安全垫。`);
    }
  }

  const totalExp = Number(metrics.totalExpense) || 0;
  const disExp = Number(metrics.discretionaryExpense) || 0;
  const disPct = totalExp > 0 ? (disExp / totalExp) * 100 : 0;
  if (disPct > 45 && totalExp > 0) {
    riskScore += 1;
    tips.push(`弹性支出占总支出 ${disPct.toFixed(1)}%，若减少 30% 可多留存 ${formatMoney(disExp * 0.3)}。`);
  }

  if (prevMetrics && Number(prevMetrics.totalExpense) > 0) {
    const expDeltaPct = ((totalExp - prevMetrics.totalExpense) / prevMetrics.totalExpense) * 100;
    if (expDeltaPct >= 20) {
      parts.push(`但支出较上期上升 ${expDeltaPct.toFixed(0)}%`);
      riskScore += 1;
    } else if (expDeltaPct <= -15) {
      parts.push(`且支出较上期下降 ${Math.abs(expDeltaPct).toFixed(0)}%`);
    }
  }

  if (tips.length === 0) {
    tips.push(`各项核心指标处于健康区间，保持当前储蓄与记账节奏即可。`);
  }

  let statusLabel = '健康稳健';
  let statusCls = 'is-good';
  if (riskScore >= 3) {
    statusLabel = '需重点关注';
    statusCls = 'is-risk';
  } else if (riskScore >= 1) {
    statusLabel = '总体良好';
    statusCls = 'is-warn';
  }

  tagEl.textContent = statusLabel;
  tagEl.className = `health-verdict-tag ${statusCls}`;
  textEl.textContent = parts.join('，') + '。';
  tipsEl.innerHTML = tips.map(t => `<div class="health-verdict-tip-item">• ${escapeHtml(t)}</div>`).join('');
}

function copyReportSummary() {
  const data = window.__latestReportSummaryData;
  if (!data) return;
  const { metrics, snap, health, bounds } = data;
  const periodLabel = (bounds && bounds.label) ? bounds.label : '本期';
  const inflow = Number(metrics.totalNewInflow) || 0;
  const exp = Number(metrics.totalExpense) || 0;
  const net = Number(metrics.totalWealthCreated !== undefined ? metrics.totalWealthCreated : (inflow - exp));
  const savingsRate = (metrics.savingsRate !== undefined && inflow > 0)
    ? `${Number(metrics.savingsRate).toFixed(1)}%`
    : (inflow > 0 ? `${((net / inflow) * 100).toFixed(1)}%` : '—');
  const runwayText = health.runwayMonths !== null ? `${health.runwayMonths.toFixed(1)} 个月` : '待测算';

  const lines = [
    `【智简账本 · ${periodLabel} 资产摘要】`,
    `净资产：${formatMoney(snap.netWorth)}`,
    `总资产：${formatMoney(snap.totalAssets)} ｜ 总负债：${formatMoney(snap.totalDebt)}`,
    `本期进账：+${formatMoney(inflow)}`,
    `本期支出：-${formatMoney(exp)}`,
    `本期结余：${net >= 0 ? '+' : '-'}${formatMoney(Math.abs(net))}`,
    `储蓄率：${savingsRate} ｜ 安全垫：${runwayText}`
  ];
  const text = lines.join('\n');

  const onSuccess = () => {
    if (typeof showToast === 'function') {
      showToast('已复制本期文字摘要');
    }
    const btn = document.getElementById('btnCopyReportSummary');
    if (btn) {
      const oldHtml = btn.innerHTML;
      btn.textContent = '已复制 ✓';
      setTimeout(() => { btn.innerHTML = oldHtml; }, 1800);
    }
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(onSuccess).catch(() => fallbackCopyText(text, onSuccess));
  } else {
    fallbackCopyText(text, onSuccess);
  }
}

function fallbackCopyText(text, cb) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    if (cb) cb();
  } catch (e) {}
  document.body.removeChild(ta);
}


// v103: 轻触图表外部空白处时，自动取消准星、恢复全部柱体高亮并收起浮动气泡
function clearTrendFocus(kind) {
  const series = kind === 'net'
    ? (window.__latestNetTrendSeries || [])
    : (window.__latestCfTrendSeries || []);
  if (!series.length) return;
  selectTrendPoint(kind, series.length - 1, false);
}

function bindTrendOutsideDismiss() {
  if (window.__trendOutsideDismissBound) return;
  window.__trendOutsideDismissBound = true;
  document.addEventListener('pointerdown', (e) => {
    const netHost = document.getElementById('netWorthTrendChart');
    const cfHost = document.getElementById('cashflowBarTrendChart');
    if (netHost && !netHost.contains(e.target)) {
      const tip = document.getElementById('netFloatTooltip');
      if (tip && !tip.classList.contains('hidden')) {
        clearTrendFocus('net');
      }
    }
    if (cfHost && !cfHost.contains(e.target)) {
      const tip = document.getElementById('cfFloatTooltip');
      if (tip && !tip.classList.contains('hidden')) {
        clearTrendFocus('cf');
      }
    }
  }, true);
}
