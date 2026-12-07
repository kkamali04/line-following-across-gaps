/* GET-only V5 records. This view cannot start, stop, replay or promote a policy. */
(() => {
  'use strict';
  const root = document.getElementById('v5-learning');
  if (!root) return;
  const node = (tag, className, value) => {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (value !== undefined) result.textContent = value;
    return result;
  };
  const fmt = value => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString(undefined, {maximumFractionDigits: 3}) : 'Not reported';
  // Nine significant digits distinguish stored float32 values, including near ties.
  const fmtLearning = value => typeof value === 'number' && Number.isFinite(value) ? String(Number(value.toPrecision(9))) : 'Not reported';
  const short = value => typeof value === 'string' ? value.slice(0, 16) : 'Not exported';
  root.classList.add('v5-view');
  const heading = node('div', 'section-title');
  heading.append(node('h2', '', 'V5 learning'), node('span', 'pill', 'Read only'));
  const intro = node('p', 'v5-note', 'Four same-spec training replicas, when an actual V5 job is registered. Frozen d50 owns raw-visible frames; learned recovery owns raw-dark frames. The detector remains engineered. The sole final candidate is the fixed arithmetic mean of all four complete final Q tables. Individual worker records are diagnostic only.');
  const lineage = node('p', 'v5-note', 'Attempt v2 restarts from zero after v1 stopped on a status-file I/O error. V1 evidence is retained, and its work still counts against the original limits.');
  const status = node('p', 'v5-status', 'No V5 records loaded. Opening this view does not start training.');
  status.id = 'v5-view-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const identity = node('p', 'v5-identity'); identity.id = 'v5-view-identity';
  const grid = node('div', 'v5-worker-grid'); grid.id = 'v5-worker-grid';
  const footer = node('p', 'v5-note', 'Recorded transition samples are pre-action poses and sensors paired with the verified subsequent applied command. Paths contain only received samples; no intermediate motion is invented. These are assumed simulated worlds, not physical measurements. Main Run remains a separate frozen replay.');
  root.append(heading, intro, lineage, status, identity, grid, footer);
  let timer = null, pending = false;
  const visible = () => root.getClientRects().length > 0;
  function line(parent, label, value) {
    const item = node('div', 'v5-reading'); item.append(node('span', '', label), node('strong', '', value)); parent.append(item);
  }
  function path(canvas, points) {
    const c = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    c.fillStyle = '#10191b'; c.fillRect(0, 0, w, h);
    if (!points.length) { c.fillStyle = '#9fb3ab'; c.font = '14px Segoe UI'; c.fillText('No recorded episode path yet', 12, 28); return; }
    const xs = points.map(p => p.x_mm), ys = points.map(p => p.y_mm);
    const xmin = Math.min(...xs), xmax = Math.max(...xs), ymin = Math.min(...ys), ymax = Math.max(...ys);
    const scale = Math.min((w-40)/Math.max(100, xmax-xmin), (h-45)/Math.max(60, ymax-ymin));
    const sx = x => w/2 + (x-(xmin+xmax)/2)*scale, sy = y => h/2 - (y-(ymin+ymax)/2)*scale;
    c.strokeStyle = '#b4fb39'; c.lineWidth = 2; c.beginPath();
    points.forEach((p, i) => i ? c.lineTo(sx(p.x_mm), sy(p.y_mm)) : c.moveTo(sx(p.x_mm), sy(p.y_mm))); c.stroke();
    const end = points.at(-1); c.fillStyle = '#36ddd4'; c.beginPath(); c.arc(sx(end.x_mm), sy(end.y_mm), 4, 0, 2*Math.PI); c.fill();
    c.fillStyle = '#9fb3ab'; c.font = '12px Segoe UI'; c.fillText(`Recorded x ${fmt(end.x_mm)} / y ${fmt(end.y_mm)} mm · equal axes`, 10, h-10);
  }
  function card(worker, stale, jobStatus) {
    const card = node('article', 'v5-worker-card'); card.dataset.workerId = worker.worker_id;
    const inactive = ['failed', 'incomplete', 'cancelled'].includes(jobStatus);
    const recordedStatus = inactive ? `Job ${jobStatus} · recorded ${worker.status}` : stale || worker.stale ? 'Stale recorded data' : worker.status;
    const title = node('div', 'v5-worker-heading'); title.append(node('h3', '', `Replica ${worker.worker_id + 1}`), node('span', inactive || stale || worker.stale ? 'v5-stale-label' : '', recordedStatus)); card.append(title);
    card.append(node('p', 'v5-worker-identity', `Worker ${worker.worker_id} · recorded PID ${worker.pid} · attempt ${short(worker.attempt_id)}`));
    line(card, 'Completed episodes', `${fmt(worker.episodes_completed)} / ${fmt(worker.episodes_target)}`);
    line(card, 'Plant transitions', fmt(worker.plant_transitions));
    line(card, 'Recovery decisions', fmt(worker.recovery_decisions));
    line(card, 'Committed TD updates', fmt(worker.td_updates));
    line(card, 'Stored Q value changes', fmt(worker.q_value_changes_float32));
    line(card, 'Visited states / pairs', `${fmt(worker.unique_visited_states)} / ${fmt(worker.unique_visited_pairs)}`);
    line(card, 'Partial episode return', worker.current_episode_return_partial === null ? 'No partial return reported' : fmt(worker.current_episode_return_partial));
    line(card, 'Last completed return', worker.last_completed_return === null ? 'No completed return yet' : fmt(worker.last_completed_return));
    line(card, 'Epsilon / alpha / gamma', `${fmtLearning(worker.epsilon)} / ${fmtLearning(worker.alpha)} / ${fmtLearning(worker.gamma)}`);
    line(card, 'Intent / age saturation samples', `${fmt(worker.intent_saturated_samples)} / ${fmt(worker.age_saturated_samples)}`);
    card.append(node('p', 'v5-sample-age', `Worker record age ${fmt(worker.sample_age_s)} s at read · sequence ${fmt(worker.frame_seq)}. PID is recorded identity, not a live-process check.`));
    const canvas = node('canvas', 'v5-recorded-path'); canvas.width = 440; canvas.height = 190; canvas.setAttribute('aria-label', `Replica ${worker.worker_id + 1} recorded current-episode trajectory`); card.append(canvas); path(canvas, worker.trajectory);
    const frame = worker.latest_frame;
    if (frame) {
      card.append(node('p', 'v5-frame-caption', `Recorded episode ${frame.episode_index} · pre-action tick ${frame.simulation_tick} / ${fmt(frame.time_ms/1000)} simulated s · frame age ${fmt(frame.sample_age_s)} s. This is a sampled transition, not an instantaneous live position.`));
      line(card, 'Applied owner', frame.owner === 'frozen_d50_visible' ? 'Frozen d50 · visible' : 'Learned V5 · raw dark');
      line(card, 'Requested / applied action', `${frame.requested_action} / ${frame.applied_action}${frame.exploration ? ' · exploration' : ' · non-exploratory'}`);
      line(card, 'Verified applied PWM', `L ${frame.motor_commands.left} / R ${frame.motor_commands.right}`);
      card.append(node('p', 'v5-sensors', `Sensors [${frame.sensors.join(', ')}]`));
      if (frame.q_values) card.append(node('p', 'v5-q-values', `Recorded float Q row [${frame.q_values.map(fmtLearning).join(', ')}]. Applied action may be exploratory; integer rounding does not select the actor.`));
      if (frame.state_decoded) card.append(node('p', 'v5-decoded-state', `Observed/history state ${JSON.stringify(frame.state_decoded)}. Intent is command history, not measured yaw.`));
    } else card.append(node('p', 'v5-frame-caption', 'No recorded transition frame available. No worker motion is shown.'));
    const checkpoint = worker.latest_checkpoint;
    card.append(node('p', 'v5-checkpoint', checkpoint ? `${checkpoint.artifact_role === 'worker_final' ? 'Final replica archive · diagnostic only' : 'Diagnostic checkpoint'} ${checkpoint.id} · recorded policy ${short(checkpoint.policy_id)} · Q SHA ${short(checkpoint.q_values_sha256)} · ${fmt(checkpoint.td_updates)} TD updates. Producer-recorded identity; no preview or selection here.` : 'Mutable training replica · no immutable checkpoint exported. No worker/checkpoint selection or policy promotion.'));
    return card;
  }
  function render(data) {
    root.dataset.viewStatus = data.view_status;
    status.textContent = data.message;
    grid.replaceChildren(); identity.textContent = '';
    if (!['ok', 'stale'].includes(data.view_status)) return;
    const stale = data.view_status === 'stale';
    status.textContent = `${stale ? 'Stale telemetry · last recorded values only' : data.job_status === 'training' ? 'Actual producer reports training' : `Producer status: ${data.job_status}`} · ${data.workers.length} of ${data.requested_workers} replicas observed · record age ${fmt(data.sample_age_s)} s at read. Opening this view does not train.`;
    identity.textContent = `Job ${data.job_id} · attempt ${short(data.attempt_id)} · ${fmt(data.contract.states)} loss-only states · ${data.contract.observation_schema} · reward ${data.contract.reward_version} · metric ${data.contract.metric_version}. Published frozen d50 ${short(data.contract.frozen_visible_policy_id)} is separate.`;
    if (data.candidate) identity.textContent += ` Final fixed mean ${short(data.candidate.policy_id)} · ${data.candidate.parent_worker_q_sha256.length} ordered final-table parents · changed greedy rows ${fmt(data.candidate.changed_greedy_rows_from_initial_straight)} · training gate ${data.candidate.training_gate_passed ? 'passed' : 'not passed'}. This is not validation, promotion or physical performance evidence.`;
    if (!data.workers.length) grid.append(node('p', 'v5-empty', 'No worker records have been published. No trajectories, counters or learning activity are being invented.'));
    data.workers.forEach(worker => grid.append(card(worker, stale, data.job_status)));
  }
  async function poll() {
    clearTimeout(timer);
    if (!visible() || pending) return;
    pending = true;
    try {
      const response = await fetch('/api/v5-training', {cache: 'no-store'});
      if (!response.ok) throw Error('V5 records could not be read.');
      render(await response.json());
    } catch {
      root.dataset.viewStatus = 'unavailable';
      status.textContent = 'V5 telemetry unavailable. No current learning is claimed; old frames are not animated.';
      identity.textContent = ''; grid.replaceChildren();
    } finally {
      pending = false;
      if (visible()) timer = setTimeout(poll, 1000);
    }
  }
  const pane = root.closest('.page-pane');
  new MutationObserver(() => { if (visible()) poll(); else clearTimeout(timer); }).observe(pane, {attributes: true, attributeFilter: ['hidden']});
  window.addEventListener('dashboard:view', () => { if (visible()) poll(); else clearTimeout(timer); });
  poll();
})();
