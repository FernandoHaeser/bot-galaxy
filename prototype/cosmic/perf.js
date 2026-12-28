const MAX_PENDING = 64;
const MAX_SAMPLES = 4000;

export function createPerf(renderer, { gpu: useGpu = true } = {}) {
  const gl = renderer.getContext();
  const extension = useGpu ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  const pending = [];
  const gpu = {};
  const cpu = {};
  const frames = [];
  let active = null;

  function push(store, label, value) {
    const list = store[label] || (store[label] = []);
    list.push(value);
    if (list.length > MAX_SAMPLES) list.shift();
  }

  function begin(label) {
    if (!extension || active || pending.length >= MAX_PENDING) return;
    const query = gl.createQuery();
    gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
    active = { label, query };
  }

  function end() {
    if (!active) return;
    gl.endQuery(extension.TIME_ELAPSED_EXT);
    pending.push(active);
    active = null;
  }

  function collect() {
    if (!extension) return;
    const disjoint = gl.getParameter(extension.GPU_DISJOINT_EXT);
    while (pending.length) {
      const entry = pending[0];
      if (!gl.getQueryParameter(entry.query, gl.QUERY_RESULT_AVAILABLE)) break;
      pending.shift();
      if (!disjoint) push(gpu, entry.label, gl.getQueryParameter(entry.query, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(entry.query);
    }
  }

  function wrap(label, target, method) {
    const original = target[method].bind(target);
    target[method] = (...args) => {
      begin(label);
      const result = original(...args);
      end();
      return result;
    };
  }

  function recordCpu(label, milliseconds) {
    push(cpu, label, milliseconds);
  }

  function recordFrame(delta) {
    frames.push(delta * 1000);
    if (frames.length > MAX_SAMPLES) frames.shift();
  }

  function percentile(list, fraction) {
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
  }

  function summarize(store) {
    const out = {};
    Object.keys(store).forEach((label) => {
      const list = store[label];
      out[label] = {
        mean: list.reduce((sum, value) => sum + value, 0) / list.length,
        p95: percentile(list, 0.95),
        max: Math.max(...list),
        n: list.length
      };
    });
    return out;
  }

  function reset() {
    Object.keys(gpu).forEach((key) => delete gpu[key]);
    Object.keys(cpu).forEach((key) => delete cpu[key]);
    frames.length = 0;
  }

  return {
    supported: Boolean(extension),
    begin,
    end,
    collect,
    wrap,
    recordCpu,
    recordFrame,
    reset,
    report: () => ({
      supported: Boolean(extension),
      gpu: summarize(gpu),
      cpu: summarize(cpu),
      frame: frames.length
        ? { mean: frames.reduce((sum, value) => sum + value, 0) / frames.length, p50: percentile(frames, 0.5), p95: percentile(frames, 0.95), p99: percentile(frames, 0.99), max: Math.max(...frames), n: frames.length }
        : null
    })
  };
}
