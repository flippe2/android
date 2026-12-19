// plugin_poste.js — Jeu du facteur (équivalent de plugin_POSTE.py)
import { BasePlugin } from './context.js';

const TARIFS = [
    { weight: 20,    price: 1, spoken: 'vingt grammes' },
    { weight: 100,   price: 2, spoken: 'cent grammes' },
    { weight: 500,   price: 3, spoken: 'cinq cents grammes' },
    { weight: 2000,  price: 4, spoken: 'deux kilos' },
    { weight: 5000,  price: 5, spoken: 'cinq kilos' },
    { weight: 10000, price: 6, spoken: 'dix kilos' }
];

const STAMPS = { vert: 1, rouge: 2 };

const NUMBERS = {
    'zéro': 0, 'zero': 0, '0': 0,
    'un': 1, 'une': 1, '1': 1,
    'deux': 2, '2': 2,
    'trois': 3, '3': 3,
    'quatre': 4, '4': 4,
    'cinq': 5, '5': 5,
    'six': 6, '6': 6,
    'sept': 7, '7': 7,
    'huit': 8, '8': 8,
    'neuf': 9, '9': 9,
    'dix': 10, '10': 10
};

const COLORS = {
    vert: 'vert', verte: 'vert', verts: 'vert', vertes: 'vert',
    rouge: 'rouge', rouges: 'rouge'
};

function parsePrice(text) {
    const tokens = (text || '').toLowerCase().replace(/€/g, ' euros ').split(/\s+/);
    let price = null;
    for (const tok of tokens) {
        if (tok in NUMBERS) {
            price = NUMBERS[tok];
        } else if ((tok === 'euro' || tok === 'euros') && price !== null) {
            return price;
        }
    }
    return price;
}

function parseStamps(text) {
    const tokens = (text || '').toLowerCase().replace(/,/g, ' ').split(/\s+/);
    const counts = { rouge: 0, vert: 0 };
    let n = 1;
    for (const tok of tokens) {
        if (tok in NUMBERS) {
            n = NUMBERS[tok];
        } else if (tok in COLORS) {
            counts[COLORS[tok]] += n;
            n = 1;
        }
    }
    return counts;
}

function describeTarifs() {
    return TARIFS.map(t => `${t.spoken} : ${t.price} euros`).join('. ') + '.';
}

// ============================================================
// PLUGIN ELVY : POSTE (JEU DU FACTEUR)
// ============================================================
export class PostePlugin extends BasePlugin {
    constructor() {
        super();
        this.name = 'POSTE';
        this.synonyms = ['poste', 'facteur', 'courrier', 'timbre', 'timbres', 'affranchir', 'colis'];
        this.aliases = {
            joue: 'play', lance: 'play', commence: 'play', partie: 'play',
            statut: 'status', score: 'status', points: 'status',
            tarifs: 'tarifs', 'règles': 'tarifs', regles: 'tarifs', 'barème': 'tarifs',
            'arrête': 'stop', arrete: 'stop', quitte: 'stop'
        };
        this.extraVocab = [
            ...Object.keys(NUMBERS),
            ...Object.keys(COLORS),
            'poste', 'facteur', 'euro', 'euros', 'tarifs', 'règles',
            'répète', 'encore', 'score', 'stop', 'quitte', 'passe'
        ];

        this.score = 0;
        this.roundNum = 0;
        this.maxRounds = 10;
        this.phase = null; // "waiting_price" ou "waiting_stamps"
        this.currentTariff = null;
        this.lastQuestion = '';
    }

    async _startNextRound(ctx) {
        if (this.roundNum >= this.maxRounds) {
            await this._finishGame(ctx);
            return;
        }

        this.roundNum++;
        this.currentTariff = TARIFS[Math.floor(Math.random() * TARIFS.length)];
        this.phase = 'waiting_price';
        this.lastQuestion = `Manche ${this.roundNum} sur ${this.maxRounds}. Colis de ${this.currentTariff.spoken}. Quel tarif ?`;

        console.log(`\n  ─── Manche ${this.roundNum}/${this.maxRounds} (${this.currentTariff.spoken}) ───`);
        ctx.enterSession(this);
        await ctx.say(this.lastQuestion);
    }

    async _finishGame(ctx) {
        const maxScore = this.roundNum * 10;
        this.phase = null;
        this.currentTariff = null;
        ctx.exitSession();

        let msg = `Fin du jeu du facteur ! Ton score est de ${this.score} points sur ${maxScore}. `;
        if (maxScore > 0 && this.score >= maxScore * 0.8) {
            msg += 'Excellent, tu es un vrai facteur !';
        } else if (maxScore > 0 && this.score >= maxScore * 0.5) {
            msg += 'Bien joué, on recommence quand tu veux.';
        } else {
            msg += "C'est un bon début, on réessaiera.";
        }

        console.log(`\n  [POSTE] ${msg}\n`);
        await ctx.say(msg);
    }

    // ------------------------------------------------------------------
    // COMMANDES VOCALES
    // ------------------------------------------------------------------
    async cmd_play(param, ctx) {
        this.score = 0;
        this.roundNum = 0;
        await ctx.say(
            "Jeu du facteur ! J'annonce un poids, tu me dis le tarif, puis tu mets les timbres. " +
            'Un timbre vert vaut 1 euro, un rouge vaut 2 euros. ' +
            'Dis tarifs pour entendre le barème, répète pour réécouter, ou stop pour arrêter.'
        );
        await this._startNextRound(ctx);
        return { ok: true, message: '' };
    }

    async cmd_tarifs(param, ctx) {
        await ctx.say(`Voici les tarifs : ${describeTarifs()}`);
        return { ok: true, message: '' };
    }

    async cmd_status(param, ctx) {
        await ctx.say(`Score actuel : ${this.score} points, manche ${this.roundNum} sur ${this.maxRounds}.`);
        return { ok: true, message: '' };
    }

    async cmd_stop(param, ctx) {
        this.phase = null;
        this.currentTariff = null;
        ctx.exitSession();
        return { ok: true, message: `Partie arrêtée. Score final : ${this.score} points.` };
    }

    // ------------------------------------------------------------------
    // GESTION DE SESSION (TARIF PUIS TIMBRES)
    // ------------------------------------------------------------------
    async on_session_input(rawInput, ctx) {
        const low = rawInput.toLowerCase().trim();

        if (['stop', 'quitte', 'quitter', 'arrête', 'arrete', 'fin'].some(w => low.includes(w))) {
            return await this.cmd_stop(null, ctx);
        }

        if (['répète', 'repete', 'encore', 'quoi'].some(w => low.includes(w))) {
            if (this.lastQuestion) await ctx.say(this.lastQuestion);
            return { ok: true, message: '' };
        }

        if (['tarifs', 'règles', 'regles', 'barème', 'bareme'].some(w => low.includes(w))) {
            await ctx.say(describeTarifs());
            if (this.lastQuestion) await ctx.say(this.lastQuestion);
            return { ok: true, message: '' };
        }

        if (low.includes('score') || low.includes('points')) {
            await this.cmd_status(null, ctx);
            return { ok: true, message: '' };
        }

        if (!this.currentTariff) {
            await this._startNextRound(ctx);
            return { ok: true, message: '' };
        }

        const price = this.currentTariff.price;
        const spoken = this.currentTariff.spoken;

        // ─── Phase 1 : l'utilisateur donne le tarif
        if (this.phase === 'waiting_price') {
            if (low.includes('passe')) {
                await ctx.say(`On passe. ${spoken}, c'était ${price} euros.`);
                await this._startNextRound(ctx);
                return { ok: true, message: '' };
            }

            const userPrice = parsePrice(rawInput);
            if (userPrice === null) {
                await ctx.say("Je n'ai pas compris le montant. Dis par exemple : trois euros.");
                return { ok: true, message: '' };
            }

            if (userPrice !== price) {
                await ctx.say(`Non, ${spoken}, c'est ${price} euros. On passe au colis suivant.`);
                await this._startNextRound(ctx);
                return { ok: true, message: '' };
            }

            // Tarif exact -> passage aux timbres
            this.phase = 'waiting_stamps';
            this.lastQuestion = `Exact, ${price} euros ! Applique les timbres (vert 1 euro, rouge 2 euros).`;
            await ctx.say(this.lastQuestion);
            return { ok: true, message: '' };
        }

        // ─── Phase 2 : l'utilisateur applique les timbres
        if (this.phase === 'waiting_stamps') {
            const stamps = parseStamps(rawInput);
            if (stamps.rouge === 0 && stamps.vert === 0) {
                await ctx.say("Je n'ai pas compris les timbres. Dis par exemple : deux rouges et un vert.");
                return { ok: true, message: '' };
            }

            const total = stamps.rouge * STAMPS.rouge + stamps.vert * STAMPS.vert;

            const desc = new Array();
            if (stamps.rouge > 0) {
                desc.push(`${stamps.rouge} rouge${stamps.rouge > 1 ? 's' : ''}`);
            }
            if (stamps.vert > 0) {
                desc.push(`${stamps.vert} vert${stamps.vert > 1 ? 's' : ''}`);
            }
            const descStr = desc.join(' et ');

            if (total === price) {
                this.score += 10;
                await ctx.say(`Bravo ! ${descStr} font ${price} euros. C'est juste, plus 10 points !`);
            } else if (total < price) {
                this.score = Math.max(0, this.score - 3);
                await ctx.say(`Pas assez ! ${descStr} font ${total} euros, il fallait ${price}. La lettre revient, moins 3 points.`);
            } else {
                this.score = Math.max(0, this.score - 1);
                await ctx.say(`Trop affranchi ! ${descStr} font ${total} euros, il fallait ${price}. Moins 1 point.`);
            }

            console.log(`  Score : ${this.score}`);
            await this._startNextRound(ctx);
            return { ok: true, message: '' };
        }

        return { ok: false, message: '' };
    }
}

export function createPlugin() {
    return new PostePlugin();
}
