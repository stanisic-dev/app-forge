/** Web Speech API dictation. Text goes into the prompt box; nothing is sent anywhere by this module. */
interface Recognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

export function voiceSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
}

export function startDictation(
  onText: (text: string, final: boolean) => void,
  onEnd: () => void,
): () => void {
  const w = window as unknown as Record<string, RecognitionCtor | undefined>;
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) {
    onEnd();
    return () => undefined;
  }
  const rec = new Ctor();
  rec.lang = navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = true;
  rec.addEventListener('result', (ev: Event) => {
    const e = ev as unknown as {
      resultIndex: number;
      results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
    };
    let text = '';
    let final = true;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (!r) continue;
      text += r[0].transcript;
      if (!r.isFinal) final = false;
    }
    onText(text, final);
  });
  rec.addEventListener('end', onEnd);
  rec.addEventListener('error', onEnd);
  rec.start();
  return () => rec.stop();
}
