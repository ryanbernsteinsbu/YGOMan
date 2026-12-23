import { loadDeckCards } from "@/core/decks";
import { listen, onlineIds, watchClock } from "@/core/draft-live";
import { draftView, type DraftUpdate, getDraft } from "@/core/drafts";
import { draftViewer } from "@/core/draft-viewer";
import { db } from "@/db";

const KEEP_ALIVE_MS = 20_000; // proxies close connections that stay silent

/** Sends the draft as this person sees it, now and after every change. Browsers reconnect by themselves and get everything again. */
export async function GET(request: Request, { params }: RouteContext<"/api/drafts/[token]/events">) {
  const { token } = await params;
  const viewer = await draftViewer();
  if (!(await getDraft(db, token))) return new Response(null, { status: 404 });
  const encoder = new TextEncoder();
  const known = new Set<number>();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let sending = false;
      let again = false;
      let closed = false;
      const write = (text: string) => { if (!closed) controller.enqueue(encoder.encode(text)); };
      const send = async () => {
        if (sending) { again = true; return; } // updates that pile up become one
        sending = true;
        try {
          do {
            again = false;
            const row = await getDraft(db, token);
            let update: DraftUpdate = { gone: true };
            if (row) {
              const view = await draftView(db, row, viewer, onlineIds(token));
              const fresh = [...view.turn?.pack ?? [], ...view.picked].filter((id) => !known.has(id));
              update = { view, cards: await loadDeckCards(db, fresh) };
              fresh.forEach((id) => known.add(id));
            }
            write(`data: ${JSON.stringify(update)}\n\n`);
          } while (again);
        } catch (error) {
          console.error("Draft update failed:", error);
          stop(); // the browser reconnects and asks for everything again
        } finally {
          sending = false;
        }
      };
      const unlisten = listen(token, { ids: [viewer.userId, viewer.guestId].filter((id) => id !== null), send: () => void send() });
      const timer = setInterval(() => write(":\n\n"), KEEP_ALIVE_MS);
      stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        unlisten();
        try { controller.close(); } catch { /* the browser closed it first */ }
      };
      request.signal.addEventListener("abort", stop);
      watchClock(token).catch(console.error); // a restart of the server forgets its timers
    },
    cancel: () => stop(),
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}
