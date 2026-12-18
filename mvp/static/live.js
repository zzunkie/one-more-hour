// One visible poller (Worker) or one persistent EventSource (FastAPI) per browser.
export function subscribe(update, status) {
  const channel = new BroadcastChannel("night.live");
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let timer, poller;
  function receive(data) {
    if (signal.aborted) return;
    status(data !== null);
    if (data) update(data);
  }
  function publish(data) {
    if (signal.aborted) return;
    channel.postMessage(data);
    receive(data);
  }
  channel.onmessage = ({ data }) => receive(data);
  const untilAbort = (s) =>
    new Promise((resolve) =>
      s.addEventListener("abort", resolve, { once: true }),
    );
  function exclusive(name, s, run) {
    if (!navigator.locks) return run();
    navigator.locks.request(name, { signal: s }, run).catch(() => {
      if (!s.aborted) status(false);
    });
  }
  async function stream() {
    const source = new EventSource("/api/events");
    source.onmessage = (event) => publish(JSON.parse(event.data));
    source.onerror = () => publish(null);
    await untilAbort(signal);
    source.close();
  }
  async function read(s) {
    const r = await fetch("/api/state", { cache: "no-store", signal: s });
    if (!r.ok) throw new Error("State unavailable");
    return r.json();
  }
  function visibility() {
    poller?.abort();
    if (document.hidden || signal.aborted) return;
    poller = new AbortController();
    const s = poller.signal;
    exclusive("night.poll", s, async () => {
      let pending = false;
      async function poll() {
        if (pending || s.aborted || document.hidden) return;
        pending = true;
        try {
          const data = await read(s);
          if (!s.aborted) publish(data);
        } catch {
          if (!s.aborted) publish(null);
        } finally {
          pending = false;
        }
      }
      poll();
      const interval = setInterval(poll, 1500);
      await untilAbort(s);
      clearInterval(interval);
    });
  }
  async function start() {
    try {
      const data = await read(signal);
      if (signal.aborted) return;
      receive(data);
      if (data.transport === "poll") {
        document.addEventListener("visibilitychange", visibility, { signal });
        visibility();
      } else exclusive("night.stream", signal, stream);
    } catch {
      if (signal.aborted) return;
      status(false);
      timer = setTimeout(start, 1500);
    }
  }
  window.addEventListener(
    "pagehide",
    () => {
      lifetime.abort();
      poller?.abort();
      clearTimeout(timer);
      channel.close();
    },
    { once: true },
  );
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  start();
  return publish;
}
