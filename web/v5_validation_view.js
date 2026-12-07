/* Fixed registered GET-only validation records. No runs, jobs or policy mutations. */
(() => {
  'use strict';
  const root = document.getElementById('v5-validation');
  if (!root) return;
  root.classList.add('v5-view', 'v5-validation-view');
  const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const count = value => Number.isFinite(value) ? value.toLocaleString() : 'Not reported';
  const precise = value => Number.isFinite(value) ? String(Number(value.toPrecision(9))) : 'Not reported';
  const pp = value => `${precise(value * 100)} pp`;
  const names = {candidate: 'V5 fixed mean', q: 'Frozen d50', programmed: 'Programmed baseline'};
  const heading = node('div', 'section-title'); heading.append(node('h2', '', 'V5 validation'), node('span', 'pill', 'Read-only results'));
  const intro = node('p', 'v5-note', 'One fixed held-out validation: 896 matched configurations × 3 controllers = 2,688 episodes. Ordinary gaps 40–600 mm and long gaps 1,000–3,000 mm use separate 12 s and 60 s horizons. Assumed simulated vehicle; physical calibration remains pending. Opening this tab does not run evaluation or learn.');
  const status = node('p', 'v5-status', 'Reading registered validation metadata…'); status.id = 'v5-validation-status'; status.setAttribute('role', 'status');
  const identity = node('p', 'v5-identity'); identity.id = 'v5-validation-identity';
  const progress = node('p', 'v5-note'); progress.id = 'v5-validation-progress';
  const review = node('p', 'v5-status'); review.id = 'v5-validation-review';
  const outcome = node('section', 'v5-validation-outcome'); outcome.id = 'v5-validation-outcome'; outcome.setAttribute('aria-label', 'Declared validation outcome');
  const content = node('div', 'v5-validation-results'); content.id = 'v5-validation-results';
  const footer = node('p', 'v5-note', 'Metric post_gap_aligned_v3 requires prior loss, post-gap position, raw/ideal tape visibility and aligned sensor centroid for 108 consecutive samples. Stationary alignment can qualify; this is not route completion. Confirmation is a separate locked phase. This tab cannot authorize it. Published frozen d50 remains unchanged; no preview, selection or promotion is available.');
  root.append(heading, status, outcome, intro, identity, progress, review, content, footer);
  function table(title, columns, rows) {
    const section = node('section', 'v5-validation-section'); section.append(node('h3', '', title));
    const wrap = node('div', 'table-scroll'), table = node('table'), head = node('thead'), tr = node('tr');
    columns.forEach(value => tr.append(node('th', '', value))); head.append(tr); table.append(head);
    const body = node('tbody'); rows.forEach(row => { const tr = node('tr'); row.forEach(value => tr.append(node('td', '', String(value)))); body.append(tr); });
    table.append(body); wrap.append(table); section.append(wrap); return section;
  }
  function render(data) {
    root.dataset.viewStatus = data.view_status; content.replaceChildren(); outcome.replaceChildren();
    identity.textContent = `Candidate ${data.policy_id} · manifest ${data.manifest_id} · metric ${data.metric}. Published default ${data.published_default_id} is separate.`;
    status.textContent = `${data.view_status === 'stale' ? 'Stale recorded snapshot · ' : ''}${data.status}: ${data.message}`;
    progress.textContent = data.completed_episodes === null ? 'Completed episodes: no readable progress snapshot. No count is invented.' : `Completed episodes ${count(data.completed_episodes)} / ${count(data.total_episodes)} · recorded plant transitions ${count(data.plant_transitions)} · snapshot age ${precise(data.sample_age_s)} s at read. These are episode counts, not success rates.`;
    review.textContent = data.review.message;
    if (!data.results) { outcome.dataset.gate = 'withheld'; outcome.append(node('p', '', 'Improvement outcome withheld until the complete declared report is available. Confirmation locked · published d50 unchanged.')); content.append(node('p', 'v5-note', 'Terminal matched counts, paired comparisons and gates are withheld until the complete declared report is available. No interim success rates are shown.')); return; }
    const results = data.results, rows = [], comparisons = [];
    const ordinary = results.gates.ordinary_noninferiority, long60 = results.datasets.find(set => set.id === 'long60');
    const programmedPassed = results.gates.long60_gain_at_least_5pp.programmed && results.gates.long60_exact_mcnemar_holm.rejects.programmed;
    outcome.dataset.gate = results.gates.passed ? 'passed' : 'failed';
    outcome.append(node('h3', '', results.gates.passed ? 'Improvement gate passed' : 'Improvement gate failed'));
    outcome.append(node('p', '', `Ordinary 12 s noninferiority: ${ordinary.ordinary12 ? 'passed' : 'failed'} · 60 s: ${ordinary.ordinary60 ? 'passed' : 'failed'}.`));
    outcome.append(node('p', '', `Long60: V5 ${count(long60.successes.candidate)} / ${count(long60.n)} vs programmed ${count(long60.successes.programmed)} / ${count(long60.n)} · programmed comparison ${programmedPassed ? 'passed' : 'failed'} the required gain/Holm gate.`));
    outcome.append(node('p', '', 'Confirmation locked · published d50 unchanged. Independent audit status is separate below.'));
    results.datasets.forEach(set => {
      Object.entries(set.successes).forEach(([key, successes]) => rows.push([`${set.label} · ${set.id}`, `${set.horizon_s} s`, names[key], `${count(successes)} / ${count(set.n)}`, `${count(set.n)} matched configurations`]));
      Object.entries(set.comparisons).forEach(([base, pair]) => comparisons.push([set.id, `${set.horizon_s} s`, `V5 − ${names[base]}`, `${pair.wins} / ${pair.losses} / ${pair.ties}`, pp(pair.difference), pp(pair.conservative_lower_difference), precise(pair.exact_mcnemar_gain_p), set.id === 'long60' ? (results.gates.long60_exact_mcnemar_holm.rejects[base] ? 'Rejected by Holm' : 'Not rejected by Holm') : 'Descriptive; no Holm gate']));
    });
    content.append(table('Terminal declared matched outcomes', ['Dataset', 'Horizon', 'Controller', 'Qualified successes / trials', 'Matching'], rows));
    content.append(table('Declared paired comparisons', ['Dataset', 'Horizon', 'Comparison', 'Wins / losses / ties', 'Gain', 'Conservative CP lower difference', 'Exact one-sided McNemar p', 'Holm family'], comparisons));
    content.append(node('p', 'v5-note', 'CP lower difference = L_CP(wins,n) − U_CP(losses,n), each bound α=0.0125; the four ordinary-vs-d50 bounds jointly cover at least 95%. Long60 compares V5 against both baselines with Holm thresholds 0.025 then 0.05. Long12 is descriptive; no long12 gain gate was declared. These are declared producer statistics until independently audited.'));
    const gates = results.gates, gateRows = [
      ['Training integrity and learning activity', gates.training_integrity_and_learning_activity_passed],
      ['Ordinary12 vs d50: CP lower ≥ −2 pp', gates.ordinary_noninferiority.ordinary12],
      ['Ordinary60 vs d50: CP lower ≥ −2 pp', gates.ordinary_noninferiority.ordinary60],
      ['Long60 vs d50: gain ≥ 5 pp', gates.long60_gain_at_least_5pp.q],
      ['Long60 vs programmed: gain ≥ 5 pp', gates.long60_gain_at_least_5pp.programmed],
      ['Long60: both exact McNemar tests rejected after Holm', gates.long60_exact_mcnemar_holm.all_rejected],
      ['All declared policy gates', gates.passed]
    ].map(([label, passed]) => [label, passed ? 'Declared pass' : 'Declared fail']);
    content.append(table('Policy gates · separate from independent audit status', ['Declared requirement', 'Result'], gateRows));
    content.append(node('p', 'v5-note', `Declared raw-data SHA-256 ${results.raw_sha256}. Report SHA-256 ${data.report_sha256}. ${gates.passed ? 'Passing these declared gates does not authorize confirmation or promotion.' : 'Declared policy gate failed; no improvement or confirmation eligibility is claimed.'}`));
  }
  let pending = false, timer;
  const visible = () => root.getClientRects().length > 0;
  async function poll() {
    clearTimeout(timer); if (!visible() || pending) return; pending = true;
    try { const response = await fetch('/api/v5-validation', {cache: 'no-store'}); if (!response.ok) throw Error(); render(await response.json()); }
    catch { root.dataset.viewStatus = 'unavailable'; status.textContent = 'Validation metadata unavailable. No current progress or results are claimed.'; identity.textContent = ''; progress.textContent = ''; review.textContent = 'Independent audit status unavailable.'; content.replaceChildren(); outcome.replaceChildren(); outcome.dataset.gate = 'withheld'; }
    finally { pending = false; if (visible()) timer = setTimeout(poll, 1500); }
  }
  new MutationObserver(() => { if (visible()) poll(); else clearTimeout(timer); }).observe(root.closest('.page-pane'), {attributes: true, attributeFilter: ['hidden']});
  window.addEventListener('dashboard:view', () => { if (visible()) poll(); else clearTimeout(timer); }); poll();
})();
