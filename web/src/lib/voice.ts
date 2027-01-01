// Φωνητική ανάγνωση — μόνο με ελληνική μηχανή, μόνο με ρητή ενέργεια χρήστη.
// Κατάταξη φωνών: Google (Android) > enhanced/premium/Siri (iOS) > compact.
// Εκφώνηση πρόταση-πρόταση με παύσεις 180ms (ρυθμός ομιλητή + αποφυγή Chrome cutoff).
let voices: SpeechSynthesisVoice[] = [];
let speaking = false;
let speakChain: any = 0;

function refreshVoices() {
  try { voices = ('speechSynthesis' in window && speechSynthesis.getVoices()) || []; } catch (e) { voices = []; }
}
function voiceScore(v: SpeechSynthesisVoice): number {
  const n = String(v.name || '').toLowerCase();
  let s = 0;
  if (n.indexOf('google') >= 0) s += 4;
  if (n.indexOf('enhanced') >= 0 || n.indexOf('premium') >= 0 || n.indexOf('βελτιωμένη') >= 0) s += 3;
  if (n.indexOf('siri') >= 0 || n.indexOf('natural') >= 0 || n.indexOf('neural') >= 0) s += 3;
  if (n.indexOf('compact') >= 0 || n.indexOf('espeak') >= 0) s -= 2;
  return s;
}
function greekVoice(): SpeechSynthesisVoice | null {
  const el = voices.filter((v) => String(v.lang || '').toLowerCase().indexOf('el') === 0);
  if (!el.length) return null;
  el.sort((a, b) => voiceScore(b) - voiceScore(a));
  return el[0];
}
export function voiceInfo(): { supported: boolean; greek: boolean; name: string | null; count: number } {
  if (!('speechSynthesis' in window)) return { supported: false, greek: false, name: null, count: 0 };
  refreshVoices();
  const g = greekVoice();
  return { supported: true, greek: !!g, name: g ? g.name : null, count: voices.length };
}
function splitSentences(text: string): string[] {
  const m = String(text || '').match(/[^.!?…]+[.!?…]+|[^.!?…]+$/g) || [];
  return m.map((s) => s.trim()).filter((s) => s.length > 0);
}
export function isSpeaking(): boolean { return speaking; }
export function speak(text: string): boolean {
  const info = voiceInfo();
  if (!info.supported || !info.greek) return false;
  try {
    speechSynthesis.cancel();
    clearTimeout(speakChain);
    if (speaking) { speaking = false; return false; }
    const v = greekVoice();
    if (!v) return false;
    const parts = splitSentences(text);
    if (!parts.length) return false;
    speaking = true;
    let i = 0;
    function next() {
      if (!speaking) return;
      if (i >= parts.length) { speaking = false; return; }
      const u = new SpeechSynthesisUtterance(parts[i++]);
      u.voice = v;
      u.lang = v.lang || 'el-GR';
      u.rate = 1.03;
      u.onend = () => { if (speaking) speakChain = setTimeout(next, 180); };
      u.onerror = () => { speaking = false; };
      speechSynthesis.speak(u);
    }
    next();
    return true;
  } catch (e) { speaking = false; return false; }
}
export function stopSpeak() {
  try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {}
  clearTimeout(speakChain);
  speaking = false;
}
if ('speechSynthesis' in window) {
  try { speechSynthesis.addEventListener('voiceschanged', () => voiceInfo()); } catch (e) {}
  refreshVoices();
  setTimeout(() => voiceInfo(), 300);
  setTimeout(() => voiceInfo(), 1200);
}
