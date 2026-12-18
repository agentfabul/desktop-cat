import { useEffect, type RefObject } from "react";
import { CatEngine } from "../engine/catEngine";

export function useCatEngine(canvasRef: RefObject<HTMLCanvasElement | null>) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new CatEngine(canvas);
    let disposed = false;
    engine.start().catch((err: unknown) => {
      if (!disposed) console.error("Desktop Cat failed to start", err);
    });
    return () => {
      disposed = true;
      engine.dispose();
    };
  }, [canvasRef]);
}
