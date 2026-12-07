/* Final registered summary readback. No producer, replay, analysis or policy action. */
(() => {
  'use strict';
  const root = document.getElementById('refined-characterization');
  if (!root) return;
  const SCHEMA = 'refined_characterization_ui_view_v1';
  const HEX = /^[a-f0-9]{64}$/;
  const POLICY = 'd50fa77a9647713748ee08dd354bf89bb0da3bf7eb0acc78d6b82145c173b35f';
  const MAX = 16 * 1024 * 1024;
  const node = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = String(text); if (cls) n.className = cls; return n; };
  const title = node('div', undefined, 'section-title');
  const refresh = node('button', 'Refresh publication'), download = node('button', 'Download exact summary');
  refresh.type = download.type = 'button'; download.disabled = true;
  title.append(node('h2', 'Refined study'), refresh, download);
  const status = node('p', 'Study not published. Reading begins when this tab opens.', 'refined-study-status');
  status.id = 'refined-study-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const body = node('div', undefined, 'refined-study-body'); body.id = 'refined-study-body';
  root.classList.add('refined-study'); root.append(title, status, body);
  let generation = 0, current = null, opened = false;

  function require(value, message) { if (!value) throw Error(message); }
  const sha = value => typeof value === 'string' && HEX.test(value);
  const text = value => typeof value === 'string' && value.length <= 4096;
  const count = value => Number.isInteger(value) && value >= 0 && value <= 128;
  function envelope(data) {
    require(data && data.schema === SCHEMA && ['pending', 'available', 'unavailable'].includes(data.state) && text(data.message), 'Unsupported publication response.');
    if (data.state !== 'available') {
      require(data.report === null, 'Unavailable response contains a result.'); return data;
    }
    require(sha(data.registration_identity) && sha(data.report_sha256) && sha(data.study_input_sha256), 'Publication identity unavailable.');
    require(['producer_only', 'accepted', 'rejected'].includes(data.review_status), 'Independent status unsupported.');
    if (data.review_status === 'producer_only') require(data.independent_verdict === null && data.independent_verdict_sha256 === null, 'Producer-only response has conflicting audit identity.');
    else require(sha(data.independent_verdict_sha256) && data.independent_verdict?.status === data.review_status && data.independent_verdict.report_sha256 === data.report_sha256 && data.independent_verdict.study_input_sha256 === data.study_input_sha256 && data.independent_verdict.scope === 'independent_raw_trace_identity_grid_metrics_and_accounting_v1', 'Independent audit binding differs.');
    const r = data.report;
    require(r?.schema === 'refined_characterization_summary_v1' && r.scientific_scope === 'fixed_descriptive_grid_uncalibrated_not_iid_no_promotion' && ['complete', 'stopped_partial'].includes(r.lifecycle), 'Final report unsupported.');
    require(r.execution_freeze_sha256 === data.study_input_sha256 && sha(r.source_map_sha256) && Array.isArray(r.rows) && r.rows.length <= 128, 'Report provenance/rows unavailable.');
    require(r.counts && ['planned','attempted','completed','failed_or_incomplete_attempts','unattempted','task_successes','task_timeouts'].every(k => count(r.counts[k])) && r.counts.planned === 128 && r.counts.completed === r.rows.length, 'Report counts unavailable.');
    require(r.counts.attempted === r.counts.completed + r.counts.failed_or_incomplete_attempts && r.counts.attempted + r.counts.unattempted === 128 && r.counts.completed === r.counts.task_successes + r.counts.task_timeouts, 'Report counts disagree.');
    require(r.lifecycle !== 'complete' || (r.counts.completed === 128 && r.stop_reason === null), 'Complete report has missing cases/failure.');
    require(r.lifecycle !== 'stopped_partial' || (r.stop_reason && ['type','message','traceback'].every(k => text(r.stop_reason[k]))), 'Partial report has no retained reason.');
    r.rows.forEach(row => require(text(row.case_id) && row.config && text(row.config.track) && text(row.nuisance) && row.metrics?.outcome && typeof row.metrics.outcome.success === 'boolean' && row.metrics.source_summaries?.simulation_pose && row.metrics.pose_wheel_consistency && sha(row.build_manifest_id), 'Completed row unavailable.'));
    return data;
  }

  function unavailable(message) {
    current = null; download.disabled = true; body.replaceChildren();
    root.dataset.state = 'unavailable'; status.textContent = message + ' No current counts are claimed; refresh explicitly.';
  }
  function table(columns, rows) {
    const wrap = node('div', undefined, 'refined-study-table'), t = node('table'), head = node('thead'), tr = node('tr');
    columns.forEach(x => tr.append(node('th', x))); head.append(tr); t.append(head);
    const tbody = node('tbody');
    rows.forEach(values => { const row = node('tr'); values.forEach(x => row.append(x instanceof Node ? x : node('td', x))); tbody.append(row); });
    t.append(tbody); wrap.append(t); return wrap;
  }
  function render(data) {
    const fragment = document.createDocumentFragment(), report = data.report;
    root.dataset.state = data.state;
    if (data.state !== 'available') {
      current = null; download.disabled = true; body.replaceChildren(); status.textContent = data.message; return;
    }
    const review = data.review_status === 'producer_only' ? 'Producer-only; not independently reviewed' : data.review_status === 'rejected' ? 'Independent integrity review failed; counts below remain producer declarations' : 'Independent raw-trace identity, grid, metrics and accounting review accepted';
    status.textContent = `${report.lifecycle === 'complete' ? 'Complete final report' : 'Stopped partial study'} · ${review}. Completion is separate from task success.`;
    if (data.review_status === 'rejected') fragment.append(node('p', data.independent_verdict.reasons.join(' · '), 'refined-study-warning'));
    if (report.stop_reason) {
      fragment.append(node('p', `${report.stop_reason.type}: ${report.stop_reason.message}`, 'refined-study-warning'));
      const detail = node('details'), summary = node('summary', 'Retained original stop traceback'); detail.append(summary, node('pre', report.stop_reason.traceback)); fragment.append(detail);
    }
    fragment.append(node('p', 'Named descriptive counts from the fixed grid. Valid scientific timeouts are completed episodes; operational failures and unattempted cases are separate. No rates, confidence intervals, recovery-probability or physical-performance inference.', 'refined-study-note'));
    const names = {planned:'Planned', attempted:'Attempted', completed:'Validated and diagnosed', failed_or_incomplete_attempts:'Failed/incomplete attempts', unattempted:'Unattempted', task_successes:'Qualified task successes', task_timeouts:'Scientific timeouts'};
    fragment.append(table(['Coverage/outcome', 'Declared case count'], Object.entries(names).map(([key,label]) => [label, report.counts[key]])));
    const provenance = node('details'), summary = node('summary', 'Exact publication, input and independent provenance');
    provenance.append(summary, node('pre', JSON.stringify({registration_sha256:data.registration_identity, report_sha256:data.report_sha256, execution_freeze_sha256:data.study_input_sha256, source_map_sha256:report.source_map_sha256, policy_id:POLICY, plant_model_id:'refined_dynamics_si_v1_uncalibrated', build_manifest_ids:[...new Set(report.rows.map(r => r.build_manifest_id))], independent_verdict_sha256:data.independent_verdict_sha256, independent_verdict:data.independent_verdict, artifact_refs:report.artifact_refs}, null, 2)));
    fragment.append(provenance);
    const groupLabel = node('label', 'Group descriptive counts by '), groupSelect = node('select'); groupSelect.id = 'refined-study-group';
    for (const key of ['track','gap_mm','horizon','nuisance']) { const opt = node('option', key.replace('_mm', ' / mm')); opt.value = key; groupSelect.append(opt); }
    groupLabel.append(groupSelect); fragment.append(groupLabel);
    const groups = node('div'); fragment.append(groups);
    function groupRows() {
      const grouped = new Map();
      for (const row of report.rows) {
        const key = groupSelect.value === 'nuisance' ? row.nuisance : row.config[groupSelect.value];
        if (!grouped.has(key)) grouped.set(key, {completed:0, success:0, timeout:0});
        const value = grouped.get(key); value.completed++; row.metrics.outcome.success ? value.success++ : value.timeout++;
      }
      groups.replaceChildren(table([groupSelect.value, 'Completed cases', 'Qualified task successes', 'Scientific timeouts'], [...grouped].map(([k,v]) => [k,v.completed,v.success,v.timeout])));
    }
    groupSelect.onchange = groupRows; groupRows();
    fragment.append(node('h3', 'Retained completed case rows'));
    const filters = node('div', undefined, 'refined-study-filters'), selections = {};
    for (const key of ['track','gap_mm','horizon','nuisance']) {
      const label = node('label', key + ' '), select = node('select'); select.id = 'refined-study-filter-'+key;
      const all = node('option', 'All'); all.value = ''; select.append(all);
      const values = key === 'track' ? ['straight','left_curve','right_curve','s_curve'] : key === 'gap_mm' ? [180,300,600,1200] : key === 'horizon' ? [12,60] : ['nominal','positive','negative','noisy'];
      values.forEach(value => { const opt = node('option', value); opt.value = String(value); select.append(opt); });
      label.append(select); filters.append(label); selections[key] = select;
    }
    fragment.append(filters);
    const filteredCount = node('p', '', 'refined-study-note'); filteredCount.id = 'refined-study-filter-count'; fragment.append(filteredCount);
    const cases = node('div'); fragment.append(cases);
    const selected = node('details'), selectedTitle = node('summary', 'Select a retained row for full projected sources and artifact references'), selectedText = node('pre', 'No row selected.'); selected.append(selectedTitle, selectedText); fragment.append(selected);
    function rows() {
      const visible = report.rows.filter(row => Object.entries(selections).every(([key,select]) => !select.value || String(key === 'nuisance' ? row.nuisance : row.config[key]) === select.value));
      filteredCount.textContent = `${visible.length} retained completed rows shown of ${report.counts.completed}. Filters do not change the study coverage counts above; no future rows are padded.`;
      const rendered = visible.map(row => {
        const p = row.metrics.source_summaries.simulation_pose, cell = node('td'), button = node('button', row.case_id); button.type = 'button';
        button.onclick = () => { selectedText.textContent = JSON.stringify(row, null, 2); selected.open = true; }; cell.append(button);
        return [cell,row.config.track,row.config.gap_mm,row.config.horizon,row.nuisance,row.metrics.outcome.success ? 'Qualified success' : 'Scientific timeout',row.metrics.visibility_event_counts.line_found,p.v3_compatible_same_direction_revolutions.positive,p.v3_compatible_same_direction_revolutions.negative,p.spatial_return_assessable,p.spatial_return_not_assessable,p.spatial_return_candidates,row.metrics.pose_wheel_consistency.consistent ? 'Consistent' : 'Global mismatch; local eligibility separate'];
      });
      cases.replaceChildren(table(['Case','Track','Gap / mm','Horizon / s','Nuisance','Task outcome','Line-found events','Left heading turns','Right heading turns','Assessable returns','Not assessable','Return candidates','Pose/wheel'], rendered));
    }
    Object.values(selections).forEach(select => select.onchange = rows); rows();
    fragment.append(node('p', 'Heading turns are not closed circles or successful tape recovery. Spatial returns are producer-declared candidates under uncalibrated tolerances; local trust is assessed by the separately bound audit. Full diagnostics stay hash-referenced offline. The service checks structure and identities, not raw scientific correctness.', 'refined-study-note'));
    body.replaceChildren(fragment); current = data; download.disabled = false;
  }

  async function refreshPublication() {
    const epoch = ++generation; current = null; download.disabled = true; body.replaceChildren();
    status.textContent = 'Reading the fixed final publication · no study or analysis is running from this action.'; root.dataset.state = 'reading';
    try {
      const response = await fetch('/api/refined-characterization', {cache:'no-store'});
      if (!response.ok) throw Error('Publication read unavailable.');
      const data = envelope(await response.json()); if (epoch !== generation) return;
      render(data);
    } catch (error) { if (epoch === generation) unavailable(error.message); }
  }
  async function downloadPublication() {
    if (!current) return;
    const data = current, epoch = generation; download.disabled = true;
    try {
      const response = await fetch('/api/refined-characterization/report.json', {cache:'no-store',headers:{'X-Refined-Registration-SHA256':data.registration_identity}});
      if (!response.ok) throw Error(response.status === 409 ? 'Publication changed; refresh explicitly.' : 'Exact-summary download unavailable.');
      const checks = {'X-Refined-Registration-SHA256':data.registration_identity,'X-Refined-Report-SHA256':data.report_sha256,'X-Refined-Input-SHA256':data.study_input_sha256,'X-Refined-Verdict-SHA256':data.independent_verdict_sha256 || 'none'};
      require(Object.entries(checks).every(([key,value]) => response.headers.get(key) === value), 'Download publication binding differs.');
      const bytes = await response.arrayBuffer(); require(bytes.byteLength <= MAX, 'Download exceeds summary bound.');
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2,'0')).join('');
      require(digest === data.report_sha256, 'Download exact bytes/hash differ.');
      if (epoch !== generation || current !== data) return;
      const url = URL.createObjectURL(new Blob([bytes], {type:'application/json'})), link = node('a');
      link.href = url; link.download = 'refined-characterization-report.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { if (epoch === generation && current === data) unavailable(error.message); }
    finally { if (epoch === generation && current === data) download.disabled = false; }
  }
  refresh.onclick = refreshPublication; download.onclick = downloadPublication;
  function enter() { if (root.getClientRects().length && !opened) { opened = true; refreshPublication(); } }
  new MutationObserver(enter).observe(root.closest('.page-pane'), {attributes:true,attributeFilter:['hidden']});
  window.addEventListener('dashboard:view', enter); enter();
})();
