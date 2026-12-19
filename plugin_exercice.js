// plugin_exercice.js — Séance de gymnastique guidée avec affichage visuel grand format
import { BasePlugin } from './context.js';

const DEFAULT_EXERCISES = [
    { nom: 'Élévation des bras', series: '2', reps: '8', tempo_conc: '2', tempo_excent: '2', repos: '5', cote: '', actif: 'oui' },
    { nom: 'Lever de genoux assis', series: '2', reps: '10', tempo_conc: '1', tempo_excent: '2', repos: '5', cote: 'g puis d', actif: 'oui' },
    { nom: 'Équilibre sur un pied', series: '2', reps: '5', duree_tenue: '3', repos: '6', cote: 'g puis d', actif: 'oui' }
];

export class ExercicePlugin extends BasePlugin {
    constructor() {
        super();
        this.name = 'EXERCICE';
        this.synonyms = ['exercice', 'exercices', 'gym', 'gymnastique', 'physio', 'séance', 'étirements', 'etirements'];
        this.aliases = {
            lance: 'play', 'démarre': 'play', demarre: 'play', commence: 'play',
            suivant: 'next', passe: 'next',
            'arrête': 'stop', arrete: 'stop', abandonne: 'stop',
            statut: 'status', 'état': 'status', etat: 'status',
            'répète': 'repeat', repete: 'repeat', encore: 'repeat'
        };
        this.extraVocab = ['vocal', 'clavier', 'continue', 'pause', 'plus', 'moins', 'vite', 'lent'];

        this.exercises = new Array();
        this.index = 0;
        this.active = false;
        this.speedFactor = 1.0; // 1.0 = normal, >1 = plus rapide, <1 = plus lent
    }

    /** Ajuste la vitesse en direct via les boutons + et - */
    adjustSpeed(delta) {
        this.speedFactor = Math.max(0.5, Math.min(2.0, +(this.speedFactor + delta).toFixed(2)));
        return Math.round(this.speedFactor * 100);
    }

    _parseCsv(text) {
        const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
        if (lines.length < 2) return new Array();

        const sep = lines.at(0).includes(';') ? ';' : ',';
        const headers = lines.at(0).split(sep).map(h => h.trim().toLowerCase());
        const rows = new Array();

        for (let i = 1; i < lines.length; i++) {
            const cols = lines.at(i).split(sep);
            const obj = {};
            headers.forEach((h, idx) => { obj[h] = (cols.at(idx) ?? '').trim(); });
            if ((obj.actif || 'oui').toLowerCase() === 'oui' && obj.nom) {
                rows.push(obj);
            }
        }
        return rows;
    }

    async _loadExercises(csvName = null) {
        const candidates = csvName
            ? [csvName]
            : ['exercices.csv', 'exercises.csv'];

        // 1. Cherche dans localStorage (fichiers importés localement)
        for (const name of candidates) {
            const localRaw = localStorage.getItem(`elvy_file_${name}`);
            if (localRaw) {
                const parsed = this._parseCsv(localRaw);
                if (parsed.length > 0) return parsed;
            }
        }

        // 2. Cherche sur le serveur (dépôt)
        for (const name of candidates) {
            try {
                const res = await fetch(`./${name}`, { cache: 'no-cache' });
                if (res.ok) {
                    const parsed = this._parseCsv(await res.text());
                    if (parsed.length > 0) return parsed;
                }
            } catch {}
        }

        // 3. Catalogue par défaut intégré si aucun CSV trouvé
        return DEFAULT_EXERCISES;
    }

    _num(row, key, defVal = 0) {
        const v = (row[key] ?? '').toString().trim();
        if (!v) return defVal;
        const n = parseFloat(v);
        return isNaN(n) ? defVal : Math.floor(n);
    }

    /** Met à jour les 3 grands panneaux visuels dans la zone centrale */
    _renderBoard(ctx, { line1, line2, line3, bgColor = '#1E293B', pulse = false }) {
        if (typeof ctx.ui?.setExerciceBoard === 'function') {
            ctx.ui.setExerciceBoard({ line1, line2, line3, bgColor, pulse });
        } else {
            ctx.ui?.setMessage?.(`${line1}\n${line2}\n${line3}`);
        }
    }

    async _runOne(ex, idx, total, ctx) {
        const name = (ex.nom || 'Exercice').trim();
        const series = Math.max(1, this._num(ex, 'series', 1));
        const reps = Math.max(1, this._num(ex, 'reps', 8));
        const hold = this._num(ex, 'duree_tenue', 0);
        const rest = this._num(ex, 'repos', 5);

        const tc = this._num(ex, 'tempo_conc', 0);
        const te = this._num(ex, 'tempo_excent', 0);
        const bpm = this._num(ex, 'bpm', 0);
        const basePeriod = (tc + te > 0) ? (tc + te) : (bpm > 0 ? 60.0 / bpm : 3.0);

        const cote = (ex.cote || '').trim().toLowerCase();
        let sides = [''];
        if (['g puis d', 'gauche puis droite'].includes(cote)) sides = ['GAUCHE', 'DROITE'];
        else if (['d puis g', 'droite puis gauche'].includes(cote)) sides = ['DROITE', 'GAUCHE'];

        await ctx.say(`Exercice ${idx + 1} sur ${total}. ${name}.`);

        for (let sIdx = 0; sIdx < sides.length; sIdx++) {
            const side = sides.at(sIdx);
            const sideLabel = side || 'DEUX CÔTÉS';

            for (let serie = 1; serie <= series; serie++) {
                const headerTxt = `Série ${serie} / ${series}  ·  ${reps} répétitions`;

                // 1. Compte à rebours de préparation (3, 2, 1) -> Fond Jaune Ambré
                 for (const w of new Array(3, 2, 1)) {
                    this._renderBoard(ctx, {
                        line1: headerTxt,
                        line2: sideLabel,
                        line3: `PRÊT ?  ${w}`,
                        bgColor: '#D97706', // Ambre attente début
                        pulse: true
                    });
                    ctx.beep('high', 0.12);
                    const intr = await ctx.sleepWithInterrupt(1.0 / this.speedFactor);
                    if (['stop', 'next'].includes(intr)) return intr;
                }

                // 2. Signal GO -> Fond Vert
                this._renderBoard(ctx, {
                    line1: headerTxt,
                    line2: sideLabel,
                    line3: 'GO !',
                    bgColor: '#16A34A',
                    pulse: true
                });
                ctx.beep('gong', 0.25);
                let intr = await ctx.sleepWithInterrupt(basePeriod / this.speedFactor);
                if (['stop', 'next'].includes(intr)) return intr;

                // 3. Boucle des répétitions
                const stepDur = hold > 0 ? hold : basePeriod;
                for (let rep = 1; rep <= reps; rep++) {
                    const isLastTwo = (reps - rep) < 2; // Orange sur les 2 dernières reps
                    this._renderBoard(ctx, {
                        line1: headerTxt,
                        line2: `${sideLabel}  (Vitesse ${Math.round(this.speedFactor * 100)}%)`,
                        line3: `${rep} / ${reps}`,
                        bgColor: isLastTwo ? '#EA580C' : '#16A34A', // Orange pour les 2 derniers, sinon Vert
                        pulse: true // Flash visuel à chaque répétition
                    });
                    ctx.beep(isLastTwo ? 'high' : 'tic', 0.14);

                    intr = await ctx.sleepWithInterrupt(stepDur / this.speedFactor);
                    if (['stop', 'next'].includes(intr)) return intr;
                }

                ctx.beep('gong', 0.3);

                // 4. Repos ou Fin
                const isLastOverall = (serie === series && sIdx === sides.length - 1 && idx === total - 1);
                if (rest > 0 && !isLastOverall) {
                    for (let r = rest; r >= 1; r--) {
                        this._renderBoard(ctx, {
                            line1: `Série ${serie} / ${series} terminée`,
                            line2: 'REPOS',
                            line3: `${r} s`,
                            bgColor: '#0284C7', // Bleu repos
                            pulse: false
                        });
                        intr = await ctx.sleepWithInterrupt(1.0);
                        if (['stop', 'next'].includes(intr)) return intr;
                    }
                }
            }
        }

        // Fin de l'exercice -> Rouge
        this._renderBoard(ctx, {
            line1: name,
            line2: `Exercice ${idx + 1} / ${total}`,
            line3: 'TERMINÉ !',
            bgColor: '#DC2626', // Rouge si fini
            pulse: false
        });
        return 'done';
    }

    async cmd_play(param, ctx) {
        const tokens = (param || '').toLowerCase().split(/\s+/).filter(Boolean);
        const limitTok = tokens.find(t => /^\d+$/.test(t));
        const limit = limitTok ? parseInt(limitTok, 10) : null;
        const csvName = tokens.find(t => !['vocal', 'voix', 'clavier'].includes(t) && !/^\d+$/.test(t)) || null;

        let list = await this._loadExercises(csvName);
        if (limit) list = list.slice(0, limit);

        if (!list || list.length === 0) {
            return { ok: false, message: "Aucun exercice actif trouvé." };
        }

        this.exercises = list;
        this.index = 0;
        this.active = true;
        this.speedFactor = 1.0;
        ctx.enterSession(this);

        const total = this.exercises.length;
        while (this.index < total && this.active) {
            const res = await this._runOne(this.exercises.at(this.index), this.index, total, ctx);
            if (res === 'stop') {
                this.active = false;
                ctx.exitSession();
                return { ok: true, message: 'Séance arrêtée.' };
            }

            this.index++;
            if (this.index >= total) break;

                        await ctx.say('Exercice terminé. Appuie sur Suivant ou Stop.');
            const ans = (await ctx.ask()).toLowerCase();
            if (['stop', 'arrête', 'arrete', 'n', 'non'].some(w => ans.includes(w))) {
                this.active = false;
                ctx.exitSession();
                return { ok: true, message: 'Séance arrêtée.' };
            }
        }

        this.active = false;
        ctx.exitSession();
        return { ok: true, message: 'Séance terminée. Bravo !' };
    }

    async cmd_stop(param, ctx) {
        this.active = false;
        this.exercises = new Array();
        ctx.triggerInterrupt('stop');
        ctx.exitSession();
        return { ok: true, message: 'Séance arrêtée.' };
    }

    async cmd_status(param, ctx) {
        if (!this.active) return { ok: true, message: 'Aucune séance en cours.' };
        const nom = this.exercises.at(this.index)?.nom || '?';
        return { ok: true, message: `Exercice ${this.index + 1} sur ${this.exercises.length} : ${nom}` };
    }

    async cmd_repeat(param, ctx) {
        return await this.cmd_status(param, ctx);
    }
}

export function createPlugin() {
    return new ExercicePlugin();
}
