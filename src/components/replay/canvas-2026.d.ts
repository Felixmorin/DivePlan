import type { Replay2026 } from "@/lib/replay/edition-2026";

export function createReplayCanvas(canvas: HTMLCanvasElement, snapshot: Replay2026, reduce: boolean): Promise<{
  slides: { label: string; duration?: number }[];
  render(index: number, elapsed: number): void;
  makeShareCard(): HTMLCanvasElement;
}>;
