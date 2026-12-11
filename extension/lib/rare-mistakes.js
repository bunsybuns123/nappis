/** At least 1,000 correct inputs between isolated, optional wrong letters. */
export class RareMistakes {
  constructor(random = Math.random) {this.random=random; this.reset();}
  reset() {this.remaining=1000+Math.floor(this.random()*801);}
  correct() {this.remaining--;}
  choose(cue) {
    if(this.remaining>0 || !/^[a-zåäö]$/i.test(cue.key)) return null;
    const visible=(cue.alternatives ?? []).filter(key=>/^[a-zåäö]$/i.test(key) && key!==cue.key);
    // Another active star is a correct key, not a rare mistake. Pick only
    // an unmarked letter in the multi-target keyboard task.
    const keys=cue.kind==="keyboard-star" ? [..."asdfjklöqwertyuiop"].filter(key=>!cue.activeKeys?.includes(key) && key!==cue.key) :
      visible.length ? [...new Set(visible)] : [..."asdfjklöqwertyuiop"].filter(key=>key!==cue.key);
    if(!keys.length)return null;
    return keys[Math.floor(this.random()*keys.length)];
  }
}
