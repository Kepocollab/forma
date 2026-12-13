/** A browser tab can publish while a row or card still has private edits.
 * Don't restore through a live draft. Retain only IDs here, never private text.
 * Re-read at dismissal rather than trusting another tab's (possibly old) event. */
export class PeerDrafts {
  private held=new Set<string>();
  private dirty?:(id:string)=>boolean;
  private refresh?:()=>void;
  private scheduled=false;
  watch(dirty:(id:string)=>boolean,refresh:()=>void) {
    this.dirty=dirty;
    this.refresh=refresh;
    return ()=>{
      if (this.dirty!==dirty) return;
      this.held.clear();
      this.dirty=undefined;
      this.refresh=undefined;
    };
  }
  check(id:string,changed:boolean) {
    if (changed && this.dirty?.(id)) {
      this.held.add(id);
      return true;
    }
    this.held.delete(id);
    return false;
  }
  pending(id:string) { return this.held.has(id); }
  changed=()=>{
    if (this.scheduled || !this.held.size) return;
    this.scheduled=true;
    queueMicrotask(()=>{
      this.scheduled=false;
      for(const id of this.held) {
        if (this.dirty?.(id)) continue;
        this.refresh?.();
        break;
      }
    });
  };
}
