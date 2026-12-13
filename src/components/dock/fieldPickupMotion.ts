// One-frame comparison in memory only. Neither labels nor values are copied into the overlay.
type Input = HTMLInputElement | HTMLTextAreaElement;
type Point = { x: number; y: number };
type Trace = { from: Point; input: Input; rect: DOMRect; viewport: VisualViewport | null; results:Observed[] };
type Observed = { node: HTMLElement; before:string | null };
function observedResults(input:Input):Observed[] {
  if (!input.closest("[data-measure-control]")) return [];
  const surface=input.closest(".forma-surface");
  if (!surface) return [];
  return Array.from(surface.querySelectorAll<HTMLElement>("[data-metric-figure]"))
    .filter(node=>node.closest(".forma-surface")===surface)
    .map(node=>({node,before:node.textContent}));
}

const ns = "http://www.w3.org/2000/svg";
const quiet = "(prefers-reduced-motion: reduce)";

function inView(rect: DOMRect, viewport: VisualViewport | null) {
  const x = viewport?.offsetLeft ?? 0, y = viewport?.offsetTop ?? 0;
  return (viewport?.scale ?? 1) === 1 && rect.width > 0 && rect.height > 0 &&
    rect.left >= x && rect.top >= y && rect.right <= x + (viewport?.width ?? window.innerWidth) &&
    rect.bottom <= y + (viewport?.height ?? window.innerHeight);
}

function exposed(node: HTMLElement, rect: DOMRect) {
  if (node.closest("[inert], [hidden], [aria-hidden=true]")) return false;
  const hit = document.elementFromPoint(rect.left + Math.min(16,rect.width/2), rect.top + rect.height/2);
  return !!hit && (hit === node || node.contains(hit));
}

export function capturePickupTrace(seat: HTMLElement): Trace | undefined {
  if (window.matchMedia(quiet).matches) return;
  const row = seat.closest("[data-pickup-row]");
  const inputs = row?.querySelectorAll<Input>("input, textarea");
  const menus = document.querySelectorAll('[data-testid="workspace-mention-menu"][data-pickup="true"]');
  if (menus.length !== 1 || inputs?.length !== 1) return;
  const input = inputs[0]!;
  const result = menus[0]?.querySelector<HTMLElement>('[data-testid="workspace-facts-after"]');
  if (!result || input.disabled) return;
  const viewport = window.visualViewport, source = result.getBoundingClientRect(), rect = input.getBoundingClientRect();
  if (!inView(source,viewport) || !inView(rect,viewport) || !exposed(result,source)) return;
  return { from:{x:source.left+Math.min(12,source.width/2),y:source.bottom+2},input,rect,viewport,results:observedResults(input) };
}

function mark(svg: SVGSVGElement, d: string) {
  const path = document.createElementNS(ns,"path");
  path.setAttribute("d",d);
  path.setAttribute("pathLength","1");
  svg.append(path);
  return path;
}

/** Called only after the synchronous edit succeeds. The next paint is optional;
 * the field is already writable, and on any interruption only this trace stops. */
export function playPickupTrace(trace: Trace, oldValue: string): () => void {
  const { input, from, rect, viewport } = trace;
  const reduce = window.matchMedia(quiet);
  let svg: SVGSVGElement | undefined;
  let frame = 0;
  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    svg?.getAnimations({subtree:true}).forEach(animation=>animation.cancel());
    svg?.remove();
    for (const {node} of trace.results) node.removeAttribute("data-transfer-changed");
    for (const name of ["pointerdown","keydown","beforeinput","focusin","visibilitychange"])
      document.removeEventListener(name,stop,true);
    window.removeEventListener("scroll",stop,true);
    window.removeEventListener("resize",stop);
    viewport?.removeEventListener("resize",stop);
    viewport?.removeEventListener("scroll",stop);
    reduce.removeEventListener("change",stop);
  }
  for (const name of ["pointerdown","keydown","beforeinput","focusin","visibilitychange"])
    document.addEventListener(name,stop,true);
  window.addEventListener("scroll",stop,true);
  window.addEventListener("resize",stop);
  viewport?.addEventListener("resize",stop);
  viewport?.addEventListener("scroll",stop);
  reduce.addEventListener("change",stop);
  frame = requestAnimationFrame(() => {
    frame = 0;
    const here = input.getBoundingClientRect();
    if (stopped || reduce.matches || !input.isConnected || document.activeElement!==input || input.value===oldValue ||
        !inView(here,viewport) || !exposed(input,here) || [here.x-rect.x,here.y-rect.y,here.width-rect.width,here.height-rect.height]
          .some(delta=>Math.abs(delta)>1)) { stop(); return; }
    // Only real changes of the same rendered outputs, never a simulated
    // count-up, an assumed formula or a replacement element on another page.
    for (const {node,before} of trace.results) {
      if (node.isConnected && before && node.textContent && before!==node.textContent &&
        node.closest(".forma-surface")===input.closest(".forma-surface")) node.setAttribute("data-transfer-changed","");
    }
    const end = { x:here.left+Math.min(36,here.width/3), y:here.bottom-3 };
    const distance = Math.hypot(end.x-from.x,end.y-from.y);
    const travel = distance>=32 && distance<=540;
    svg = document.createElementNS(ns,"svg");
    svg.classList.add("field-pickup-trace");
    svg.dataset.testid = "field-pickup-handoff";
    svg.dataset.route = travel ? "from-comparison" : "field-only";
    svg.setAttribute("aria-hidden","true");
    svg.setAttribute("focusable","false");
    document.body.append(svg);
    if (travel) {
      const path = mark(svg,`M${from.x} ${from.y} Q${from.x*.65+end.x*.35} ${(from.y+end.y)/2} ${end.x} ${end.y}`);
      const tail = Math.min(.17,24/distance);
      path.style.strokeDasharray = tail + " 1";
      path.animate([{strokeDashoffset:String(tail),opacity:0},
        {strokeDashoffset:"0",opacity:.75,offset:.11},
        {strokeDashoffset:String(-1+tail),opacity:.72,offset:.94},
        {strokeDashoffset:"-1",opacity:0}],{duration:216,easing:"cubic-bezier(.28,.42,.38,1)"});
    }
    const arrival = mark(svg,`M${here.left+9} ${end.y} H${end.x+10}`);
    const finish = arrival.animate([{opacity:0},{opacity:.8,offset:.22},{opacity:0}],
      {delay:travel ? 183 : 0,duration:125,easing:"ease-out",fill:"backwards"});
    void finish.finished.then(stop,stop);
  });
  return stop;
}
