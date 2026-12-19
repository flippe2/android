// js/audio_io.js — Équivalent navigateur de audio_io.py (TTS, STT, Bips, Anti-écho)

export class AudioIO {
    constructor({ enabled = true, grammar = [], lang = 'fr-FR' } = {}) {
        this.enabled = enabled;
        this.grammar = grammar;
        this.lang = lang;
        this.ttsActive = false; // Équivalent de self.tts_active (anti-écho)
        this.listening = false;
        this.available = false;

        // Initialisation AudioContext (pour les bips)
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.audioCtx = AudioCtx ? new AudioCtx() : null;

        // Initialisation STT (Web Speech API)
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (this.enabled && SpeechRec) {
            this.recognition = new SpeechRec();
            this.recognition.lang = this.lang;
            this.recognition.interimResults = false;
            this.recognition.maxAlternatives = 3;
            this.available = true;
        }
    }

    /** Débloque l'audio navigateur lors du premier clic utilisateur */
    unlockAudio() {
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
            this.audioCtx.resume();
        }
    }

    /**
     * Génère un bip synthétique (tic, gong, high, low) identique à audio_io.py
     */
    beep(kind = 'tic', duration = 0.15, volume = 0.35) {
        if (!this.audioCtx) return;
        this.unlockAudio();

        const freqs = { tic: 880, gong: 440, high: 1200, low: 220 };
        const f = freqs[kind] || 880;
        const now = this.audioCtx.currentTime;

        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now);

        // Enveloppe exponentielle (reproduit np.exp(-3 * t) de votre Python)
        gain.gain.setValueAtTime(volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

        osc.connect(gain);
        gain.connect(this.audioCtx.destination);

        osc.start(now);
        osc.stop(now + duration);
    }

    /**
     * Prononce le texte (TTS) avec verrou anti-écho.
     * Utilise `await audio.speak("Bonjour")` pour le mode bloquant.
     */
    speak(text, { lang = this.lang, blocking = true, rate = 0.92 } = {}) {
        if (!text || !text.trim()) return Promise.resolve();

        const ttsText = text.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
        console.log(`[TTS] ${ttsText}`);

        if (!('speechSynthesis' in window)) return Promise.resolve();

        // Coupe toute parole précédente et active l'anti-écho
        window.speechSynthesis.cancel();
        if (this.listening && this.recognition) {
            try { this.recognition.abort(); } catch (e) {}
        }

        this.ttsActive = true;
        const utterance = new SpeechSynthesisUtterance(ttsText);
        utterance.lang = lang;
        utterance.rate = rate; // Légèrement ralenti pour une meilleure intelligibilité

        const promise = new Promise((resolve) => {
            utterance.onend = () => {
                // Délai de sécurité de 250ms (comme time.sleep(0.30) en Python)
                setTimeout(() => {
                    this.ttsActive = false;
                    resolve();
                }, 250);
            };
            utterance.onerror = () => {
                this.ttsActive = false;
                resolve();
            };
        });

        window.speechSynthesis.speak(utterance);
        return blocking ? promise : Promise.resolve();
    }

    /**
     * Écoute une phrase (STT) avec timeout et filtrage optionnel par vocabulaire.
     * Ex: const rep = await audio.listenOnce({ vocab: ['oui', 'non'], timeout: 15000 });
     */
    listenOnce({ vocab = null, timeout = 15000 } = {}) {
        if (!this.available || this.ttsActive) return Promise.resolve('');

        const allowed = vocab
            ? new Set([...vocab, 'stop', 'annule', 'quitte'].map(w => w.toLowerCase()))
            : null;

        return new Promise((resolve) => {
            let resolved = false;
            this.listening = true;

            const finish = (result) => {
                if (resolved) return;
                resolved = true;
                this.listening = false;
                clearTimeout(timer);
                resolve(result);
            };

            const timer = setTimeout(() => {
                try { this.recognition.stop(); } catch (e) {}
                finish('');
            }, timeout);

            this.recognition.onresult = (event) => {
                if (this.ttsActive) return finish('');

                // Parcourt les alternatives pour trouver une correspondance exacte avec vocab
                const alternatives = Array.from(event.results[0]).map(r => r.transcript.trim().toLowerCase());
                let matched = alternatives[0] || '';

                if (allowed) {
                    const hit = alternatives.find(alt =>
                        [...allowed].some(word => alt.includes(word))
                    );
                    matched = hit || '';
                }

                if (matched) console.log(`  🎤 ${matched}`);
                finish(matched);
            };

            this.recognition.onerror = () => finish('');
            this.recognition.onend = () => finish('');

            try {
                this.recognition.start();
            } catch (e) {
                finish('');
            }
        });
    }

    /** Arrête immédiatement le micro et la synthèse vocale */
    stop() {
        this.ttsActive = false;
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        if (this.listening && this.recognition) {
            try { this.recognition.abort(); } catch (e) {}
        }
        this.listening = false;
    }
}
