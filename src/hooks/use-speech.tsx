import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type SpeechState = "idle" | "speaking" | "paused";

type SpeechContextValue = {
  activeId: string | null;
  state: SpeechState;
  supported: boolean;
  speak: (id: string, text: string) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
};

const SpeechContext = createContext<SpeechContextValue | null>(null);

export function SpeechProvider({ children }: { children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [state, setState] = useState<SpeechState>("idle");
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;

  const stop = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    utteranceRef.current = null;
    setActiveId(null);
    setState("idle");
  }, [supported]);

  const speak = useCallback(
    (id: string, text: string) => {
      if (!supported || !text.trim()) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1;
      utter.pitch = 1;
      utter.lang = navigator.language || "en-US";
      utter.onend = () => {
        utteranceRef.current = null;
        setActiveId(null);
        setState("idle");
      };
      utter.onerror = () => {
        utteranceRef.current = null;
        setActiveId(null);
        setState("idle");
      };
      utteranceRef.current = utter;
      setActiveId(id);
      setState("speaking");
      window.speechSynthesis.speak(utter);
    },
    [supported],
  );

  const pause = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.pause();
    setState("paused");
  }, [supported]);

  const resume = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.resume();
    setState("speaking");
  }, [supported]);

  useEffect(() => {
    return () => {
      if (supported) window.speechSynthesis.cancel();
    };
  }, [supported]);

  return (
    <SpeechContext.Provider value={{ activeId, state, supported, speak, pause, resume, stop }}>
      {children}
    </SpeechContext.Provider>
  );
}

export function useSpeech() {
  const ctx = useContext(SpeechContext);
  if (!ctx) throw new Error("useSpeech must be used within a SpeechProvider");
  return ctx;
}
