// A notice only signals that the remote version may have changed. The owner
// still needs to fetch and verify the new version with an authenticated read.
const service = "https://arbor-beta-sync.noahveenstra.workers.dev";
const protocol = "arbor-v1";

export function subscribe({ base, token, signal, onVersion, onOpen, onClose }) {
  if (signal?.aborted) return () => {};
  if (base?.replace(/\/$/, "") !== service || !/^[a-zA-Z0-9_-]{43}$/.test(token)) {
    throw new Error("Invalid subscription");
  }
  const socket = new WebSocket(service.replace("https:", "wss:") + "/v1/live", [protocol, `bearer.${token}`]);
  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    signal?.removeEventListener("abort", stop);
    socket.close();
  }
  signal?.addEventListener("abort", stop, { once: true });
  socket.onopen = () => {
    if (socket.protocol !== protocol) socket.close();
    else if(!stopped) onOpen?.();
  };
  socket.onmessage = ({ data }) => {
    if (stopped || socket.protocol !== protocol || typeof data !== "string" || data.length > 128) return;
    let notice;
    try { notice = JSON.parse(data); } catch { return; }
    if (typeof notice?.version === "string" && /^[0-9a-f]{64}$/.test(notice.version)) onVersion(notice.version);
  };
  socket.onclose = () => {
    if (stopped) return;
    stopped = true;
    signal?.removeEventListener("abort", stop);
    onClose?.();
  };
  return stop;
}
