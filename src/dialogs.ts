export class DialogTracker {
  private custom = 0;
  private nonCustom = 0;
  private askUserActive = false;
  private ownModalOpen = false;

  promptStart(kind: string): void {
    if (kind === "custom") this.custom++; else this.nonCustom++;
  }
  promptEnd(kind: string): void {
    if (kind === "custom") this.custom = Math.max(0, this.custom - 1);
    else this.nonCustom = Math.max(0, this.nonCustom - 1);
  }
  askUserStart(): void { this.askUserActive = true; }
  askUserEnd(): void { this.askUserActive = false; }
  setOwnModalOpen(open: boolean): void { this.ownModalOpen = open; }
  reset(): void {
    this.custom = this.nonCustom = 0;
    this.askUserActive = this.ownModalOpen = false;
  }
  isOpen(): boolean { return this.nonCustom > 0 || this.customActive(); }
  isOverlay(): boolean { return this.nonCustom === 0 && this.customActive(); }
  private customActive(): boolean { return this.custom > 0 && this.askUserActive && !this.ownModalOpen; }
}
