// context.js — Objet unique passé à tous les plugins + classe mère BasePlugin

export class PluginContext {
    /**
     * @param {Object} options
     * @param {import('./audio_io.js').AudioIO} [options.audio]
     * @param {import('./ai_brain.js').AIBrain} [options.brain]
     * @param {import('./clock.js').AssistantClock} [options.clock]
     * @param {Object} [options.state]
     * @param {Object} [options.profile]
     * @param {Function} [options.onDisplay] - Callback optionnel pour afficher le texte à l'écran
     */
    constructor({ audio = null, brain = null, clock = null, state = null, profile = null, onDisplay = null } = {}) {
        this.audio = audio;
        this.brain = brain;
        this.clock = clock;
        this.state = state || {};
        this.profile = profile || {};
        this.secrets = brain ? brain.secrets : {};
        this.activePlugin = null;
        this.paused = false;
        this.onDisplay = onDisplay;

        // File d'interruptions (alimentée par clavier, boutons tactiles ou voix)
        this._interruptQueue = [];
        this._bindKeyboard();
    }

    _bindKeyboard() {
        if (typeof window === 'undefined') return;
        window.addEventListener('keydown', (e) => {
            // Ignore la frappe si l'utilisateur écrit dans un champ texte
            if (['INPUT', 'TEXTAREA'].includes(e.target?.tagName)) return;

            const k = e.key.toLowerCase();
            if (k === 'escape') {
                this.triggerInterrupt('pause');
            } else if (k === 'c') {
                this.triggerInterrupt('resume');
            } else if (k === 'q') {
                this.triggerInterrupt('stop');
            }
        });
    }

    /** Permet à un bouton tactile ou au clavier de déclencher une interruption immédiate */
    triggerInterrupt(action) {
        if (action === 'pause') this.paused = true;
        if (action === 'resume') this.paused = false;
        this._interruptQueue.push(action);
    }

    async say(text, { lang = 'fr-FR', blocking = true } = {}) {
        if (!text) return;
        if (this.onDisplay) this.onDisplay(text);

        if (this.audio) {
            await this.audio.speak(text, { lang, blocking });
        } else {
            console.log(text);
        }
    }

    beep(kind = 'tic', duration = 0.15) {
        if (this.audio) {
            this.audio.beep(kind, duration);
        }
    }

    async ask({ prompt = '> ', vocab = null, timeout = 20000 } = {}) {
        if (this.onDisplay && prompt && prompt !== '> ') {
            this.onDisplay(prompt);
        }
        if (this.audio) {
            return await this.audio.listenOnce({ vocab, timeout });
        }
        return window.prompt(prompt) || '';
    }

    /** Le plugin garde la main au tour suivant sans avoir besoin de dire 'STP' */
    enterSession(plugin) {
        this.activePlugin = plugin;
        this.paused = false;
    }

    /** Rend la main au scheduler principal */
    exitSession() {
        this.activePlugin = null;
        this.paused = false;
    }

    /** Vérifie clavier/tactile (ESC/c/q) ET commandes vocales (stop/pause/repeat/next) */
    checkInterrupt() {
        if (this._interruptQueue.length > 0) {
            return this._interruptQueue.shift();
        }

        // Vérifie si une phrase vocale en attente contient un mot-clé d'interruption
        if (this.audio && Array.isArray(this.audio.textQueue) && this.audio.textQueue.length > 0) {
            const txt = this.audio.textQueue.shift().toLowerCase().trim();
            if (['stop', 'arrête', 'arrete', 'abandonne', 'quitte'].some(w => txt.includes(w))) {
                return 'stop';
            }
            if (['pause', 'attends'].some(w => txt.includes(w))) {
                this.paused = true;
                return 'pause';
            }
            if (['reprends', 'continue', 'resume'].some(w => txt.includes(w))) {
                this.paused = false;
                return 'resume';
            }
            if (['répète', 'repete', 'encore'].some(w => txt.includes(w))) {
                return 'repeat';
            }
            if (['next', 'suivant', 'passe'].some(w => txt.includes(w))) {
                return 'next';
            }
        }
        return null;
    }

    /** Dort X secondes en surveillant clavier/tactile et voix sans bloquer l'interface */
    async sleepWithInterrupt(seconds) {
        const end = Date.now() + seconds * 1000;
        const sleep = (ms) => new Promise(res => setTimeout(res, ms));

        while (Date.now() < end) {
            const intr = this.checkInterrupt();
            if (intr === 'pause') {
                await this.say("En pause. Appuie sur Continuer pour reprendre, ou Stop pour arrêter.");
                while (this.paused) {
                    const sub = this.checkInterrupt();
                    if (sub === 'stop') return 'stop';
                    await sleep(100);
                }
                await this.say("On reprend.");
            } else if (['stop', 'next', 'repeat'].includes(intr)) {
                return intr;
            }
            const remaining = end - Date.now();
            if (remaining > 0) {
                await sleep(Math.min(150, remaining));
            }
        }
        return null;
    }
}

export class BasePlugin {
    constructor() {
        this.name = this.constructor.name || 'PLUGIN';
        this.synonyms = [];
        this.aliases = {};
        this.extraVocab = [];

        // Découvre automatiquement toutes les méthodes commençant par "cmd_"
        const proto = Object.getPrototypeOf(this);
        this.capabilities = Object.getOwnPropertyNames(proto)
            .filter(m => m.startsWith('cmd_') && typeof this[m] === 'function')
            .map(m => m.slice(4));
    }

    getVocab() {
        const words = new Set([
            this.name.toLowerCase(),
            ...this.synonyms.map(s => s.toLowerCase()),
            ...this.capabilities,
            ...Object.keys(this.aliases),
            ...this.extraVocab.map(w => w.toLowerCase())
        ]);
        return words;
    }

    async handle(verb, param, ctx) {
        let v = (verb || '').toLowerCase().trim();
        v = this.aliases[v] || v;

        // Permet aux plugins en session (quiz, jeu, téléphone) de capter une réponse directe
        const sessionFn = this.onSessionInput || this.on_session_input;
        if (ctx.activePlugin === this && typeof sessionFn === 'function') {
            if (!this.capabilities.includes(v)) {
                const rawInput = param ? `${verb} ${param}`.trim() : (verb || '');
                return await sessionFn.call(this, rawInput, ctx);
            }
        }

        const fn = this[`cmd_${v}`];
        if (typeof fn !== 'function') {
            return {
                ok: false,
                message: `${this.name} ne connaît pas « ${verb} ». Verbes : ${this.capabilities.join(', ')}.`
            };
        }
        return await fn.call(this, param, ctx);
    }
}
