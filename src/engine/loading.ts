/**
 * How far the loading has come, measured rather than guessed: while the loading screen is up, every file the page
 * fetches from its own folder (GET only: the wallet's calls are not the game's art) is one share of the bar, filled
 * as its bytes arrive. Shares keep being added as the game asks for more (an asset's json, then its images), so the
 * figure can only be trusted to grow: it never goes back, and it stops short of the end until the game is built.
 */
export function meterLoading(report: (share: number) => void): () => void {
  const original = window.fetch;
  const loads: { got: number; size: number; done: boolean }[] = [];
  let shown = 0;
  const tell = () => {
    const filled = loads.reduce((sum, load) => sum + (load.done ? 1 : load.size ? Math.min(load.got / load.size, 1) : 0), 0);
    const share = Math.min(0.95, filled / loads.length);
    if (share <= shown) return;
    shown = share;
    report(share);
  };
  const ours = (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    return method === 'GET' && url.origin === location.origin;
  };

  const metered = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!ours(input, init)) return original(input, init);
    const load = { got: 0, size: 0, done: false };
    loads.push(load);
    const finish = () => ((load.done = true), tell());
    let response: Response;
    try {
      response = await original(input, init);
    } catch (error) {
      finish();
      throw error;
    }
    // Compressed files give the size of what travelled, not of what is read: a share is never filled past its end.
    load.size = Number(response.headers.get('content-length')) || 0;
    if (!response.ok || !response.body) {
      finish();
      return response;
    }
    const counted = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          load.got += chunk.byteLength;
          tell();
          out.enqueue(chunk);
        },
        flush: finish,
      }),
    );
    return new Response(counted, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
  window.fetch = metered;
  // Undone only if nothing has wrapped fetch since.
  return () => {
    if (window.fetch === metered) window.fetch = original;
  };
}
