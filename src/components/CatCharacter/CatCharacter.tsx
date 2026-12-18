import { useRef } from "react";
import { useCatEngine } from "../../hooks/useCatEngine";
import "./CatCharacter.css";

export default function CatCharacter() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useCatEngine(canvasRef);
  return <canvas ref={canvasRef} className="cat-canvas" aria-label="Desktop cat" />;
}
