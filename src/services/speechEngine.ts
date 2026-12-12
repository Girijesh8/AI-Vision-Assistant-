import type {SpeechStatus} from '../types/vision';

export interface SpeechOptions {
  enabled: boolean;
  voiceUri: string;
  rate: number;
  volume: number;
  interrupt?: boolean;
}

type StatusListener = (status: SpeechStatus, lastText: string) => void;

class SpeechAssistantEngine {
  private lastAnnouncement = '';
  private status: SpeechStatus = 'idle';
  private listeners = new Set<StatusListener>();

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  }

  getVoices(): SpeechSynthesisVoice[] {
    if (!this.isSupported()) return [];
    return window.speechSynthesis.getVoices();
  }

  getStatus(): SpeechStatus {
    if (!this.isSupported()) return 'unsupported';
    return this.status;
  }

  getLastAnnouncement(): string {
    return this.lastAnnouncement;
  }

  subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus(), this.lastAnnouncement);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(status: SpeechStatus) {
    this.status = status;
    for (const listener of this.listeners) {
      listener(status, this.lastAnnouncement);
    }
  }

  speak(text: string, options: SpeechOptions): boolean {
    const cleaned = text.trim();
    if (!cleaned) return false;

    this.lastAnnouncement = cleaned;

    if (!this.isSupported()) {
      this.emit('unsupported');
      return false;
    }

    if (!options.enabled) {
      this.emit('muted');
      return false;
    }

    const synth = window.speechSynthesis;
    if (options.interrupt) {
      synth.cancel();
    } else if (synth.speaking || synth.pending) {
      synth.cancel();
    }

    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.rate = Math.min(1.6, Math.max(0.6, options.rate));
    utterance.volume = Math.min(1, Math.max(0, options.volume));
    utterance.pitch = 1.0;

    if (options.voiceUri) {
      const match = synth.getVoices().find((v) => v.voiceURI === options.voiceUri);
      if (match) {
        utterance.voice = match;
      }
    }

    utterance.onstart = () => {
      this.emit('speaking');
    };
    utterance.onpause = () => {
      this.emit('paused');
    };
    utterance.onresume = () => {
      this.emit('speaking');
    };
    utterance.onend = () => {
      this.emit('idle');
    };
    utterance.onerror = (event) => {
      if (event.error === 'not-allowed') {
        this.emit('blocked');
      } else if (event.error === 'interrupted' || event.error === 'canceled') {
        this.emit('idle');
      } else {
        this.emit('idle');
      }
    };

    try {
      synth.speak(utterance);
      this.emit('speaking');
      return true;
    } catch {
      this.emit('blocked');
      return false;
    }
  }

  repeatLast(options: SpeechOptions): boolean {
    if (!this.lastAnnouncement) return false;
    return this.speak(this.lastAnnouncement, {...options, interrupt: true});
  }

  pause(): void {
    if (!this.isSupported()) return;
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      this.emit('paused');
    }
  }

  resume(): void {
    if (!this.isSupported()) return;
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      this.emit('speaking');
    }
  }

  stop(): void {
    if (!this.isSupported()) return;
    window.speechSynthesis.cancel();
    this.emit('idle');
  }
}

export const speechEngine = new SpeechAssistantEngine();
