// plugin_logic.js — Exercice cognitif et de mémoire auditive (équivalent de plugin_LOGIC.py)
import { BasePlugin } from './context.js';

const OISEAUX = ['hibou', 'merle', 'canari', 'perroquet', 'pie', 'moineau'];
const AUTRES = ['vache', 'chat', 'chien', 'cheval', 'mouton', 'poule'];
const COULEURS = ['vert', 'rouge', 'bleu', 'jaune', 'noir', 'blanc', 'gris'];

const NUM_WORDS = {
    0: 'zéro', 1: 'un', 2: 'deux', 3: 'trois', 4: 'quatre', 5: 'cinq',
    6: 'six', 7: 'sept', 8: 'huit', 9: 'neuf', 10: 'dix'
};

const PLURIELS = {
    hibou: 'hiboux', cheval: 'chevaux', pie: 'pies',
    moineau: 'moineaux', vache: 'vaches', chat: 'chats',
    chien: 'chiens', mouton: 'moutons', poule: 'poules',
    merle: 'merles', canari: 'canaris', perroquet: 'perroquets'
};

const COULEUR_FEM = {
    vert: 'verte', noir: 'noire', blanc: 'blanche',
    gris: 'grise', rouge: 'rouge', bleu: 'bleue', jaune: 'jaune'
};

const GENRE_ANIMAL = {
    hibou: 'm', merle: 'm', canari: 'm', perroquet: 'm',
    pie: 'f', moineau: 'm', vache: 'f', chat: 'm', chien: 'm',
    cheval: 'm', mouton: 'm', poule: 'f'
};

function pluriel(name) {
    return PLURIELS[name] || `${name}s`;
}

function accordCouleur(color, genre, plural = false) {
    let c = genre === 'f' ? (COULEUR_FEM[color] || color) : color;
    if (plural && !c.endsWith('s') && !c.endsWith('x')) {
        c += 's';
    }
    return c;
}

function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomChoice(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

function randomSample(arr, k) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, k);
}

function generateCard(level = 1) {
    const maxSpecies = level <= 2 ? 2 : (level <= 4 ? 3 : 4);
    const nSpecies = randomInt(2, maxSpecies);
    const chosen = randomSample([...OISEAUX, ...AUTRES], nSpecies);

    const animals = [];
    const parts = [];

    for (const sp of chosen) {
        const count = randomInt(1, 5);
        const category = OISEAUX.includes(sp) ? 'oiseau' : 'autre';
        const genre = GENRE_ANIMAL[sp] || 'm';
        const color = Math.random() < 0.6 ? randomChoice(COULEURS) : null;

        animals.push({ name: sp, count, color, category, genre });

        const nw = NUM_WORDS[count] ?? String(count);
        let label = count === 1 ? `${nw} ${sp}` : `${nw} ${pluriel(sp)}`;
        if (color) {
            label += ' ' + accordCouleur(color, genre, count > 1);
        }
        parts.push(label);
    }

    const phrase = parts.slice(0, -1).join(', ') + ' et ' + parts[parts.length - 1] + '.';
    return { phrase, animals };
}

function pickQuestions(card, n = 3) {
    const qs = [];
    const animals = card.animals;

    const nOiseaux = animals
        .filter(a => a.category === 'oiseau')
        .reduce((sum, a) => sum + a.count, 0);
    const nTotal = animals.reduce((sum, a) => sum + a.count, 0);

    if (nOiseaux > 0) {
        qs.push({
            text: "Combien d'oiseaux ?",
            answer: NUM_WORDS[nOiseaux] ?? String(nOiseaux),
            alt: new Set([String(nOiseaux)]),
            explain: `Il y a ${nOiseaux} oiseaux.`
        });
    }

    qs.push({
        text: "Combien d'animaux ?",
        answer: NUM_WORDS[nTotal] ?? String(nTotal),
        alt: new Set([String(nTotal)]),
        explain: `Il y a ${nTotal} animaux.`
    });

    for (const a of animals) {
        if (a.color) {
            const art = a.genre === 'f' ? 'la' : 'le';
            qs.push({
                text: a.genre === 'm'
                    ? `Quelle est la couleur du ${a.name} ?`
                    : `Quelle est la couleur de la ${a.name} ?`,
                answer: a.color,
                alt: new Set([
                    a.color,
                    accordCouleur(a.color, a.genre, false),
                    accordCouleur(a.color, a.genre, true)
                ]),
                explain: `${art[0].toUpperCase() + art.slice(1)} ${a.name} est ${accordCouleur(a.color, a.genre)}.`
            });

            qs.push({
                text: a.category === 'oiseau'
                    ? `Quel est l'oiseau ${a.color} ?`
                    : `Quel est l'animal ${a.color} ?`,
                answer: a.name,
                alt: new Set([a.name]),
                explain: `L'animal ${a.color} est ${a.genre === 'm' ? 'le' : 'la'} ${a.name}.`
            });
        }
    }

    for (const a of animals) {
        qs.push({
            text: `Y a-t-il ${a.genre === 'm' ? 'un' : 'une'} ${a.name} ?`,
            answer: 'oui',
            alt: new Set(['oui', 'yes']),
            explain: `Oui, il y a ${a.count} ${a.count === 1 ? a.name : pluriel(a.name)}.`
        });
    }

    if (qs.length <= n) return qs;

    const comptage = qs.filter(q => q.text.includes('Combien'));
    const couleur = qs.filter(q => q.text.includes('couleur'));
    const autre = qs.filter(q => !comptage.includes(q) && !couleur.includes(q));

    const picked = [];
    if (comptage.length > 0) picked.push(randomChoice(comptage));
    if (couleur.length > 0 && picked.length < n) picked.push(randomChoice(couleur));
    if (autre.length > 0 && picked.length < n) {
        picked.push(...randomSample(autre, Math.min(n - picked.length, autre.length)));
    }

    return picked.slice(0, n);
}

function normalize(text) {
    let t = (text || '').toLowerCase().trim();
    for (const art of ['le ', 'la ', 'les ', "l'", 'un ', 'une ', 'des ']) {
        t = t.replaceAll(art, '');
    }
    return t.split(/\s+/).join(' ');
}

function matches(user, q) {
    const u = normalize(user);
    if (!u) return false;
    const correct = normalize(q.answer);
    if (u === correct || u.includes(correct)) return true;

    for (const alt of (q.alt || [])) {
        const a = normalize(alt);
        if (u === a || u.includes(a)) return true;
    }
    return false;
}

// ============================================================
// PLUGIN ELVY : LOGIC (EXERCICE COGNITIF & MÉMOIRE)
// ============================================================
export class LogicPlugin extends BasePlugin {
    constructor() {
        super();
        this.name = 'LOGIC';
        this.synonyms = ['logic', 'logique', 'animaux', 'mémoire', 'memoire', 'attention', 'exercice'];
        this.aliases = {
            joue: 'play', lance: 'play', commence: 'play', partie: 'play',
            statut: 'status', score: 'status', points: 'status',
            arrête: 'stop', arrete: 'stop', quitte: 'stop'
        };
        this.extraVocab = [
            ...Object.values(NUM_WORDS),
            ...Array.from({ length: 11 }, (_, i) => String(i)),
            ...OISEAUX,
            ...AUTRES,
            ...Object.values(PLURIELS),
            ...COULEURS,
            ...Object.values(COULEUR_FEM),
            'logic', 'logique', 'niveau', 'oiseau', 'oiseaux', 'animal', 'animaux',
            'oui', 'non', 'aucun', 'aucune', 'je ne sais pas', 'sais pas',
            'aucune idée', 'répète', 'encore', 'score', 'stop', 'quitte'
        ];

        this.score = 0;
        this.roundNum = 0;
        this.totalRounds = 5;
        this.level = 1;
        this.cards = [];
        this.currentCard = null;
        this.questionQueue = [];
        this.currentQ = null;
        this.recallDone = false;
    }

    _buildRecallQuestion(firstCard) {
        const animals = firstCard.animals;
        const nOiseaux = animals
            .filter(a => a.category === 'oiseau')
            .reduce((sum, a) => sum + a.count, 0);
        const nTotal = animals.reduce((sum, a) => sum + a.count, 0);

        if (nOiseaux > 0) {
            return {
                text: "Petit rappel : dans la toute première phrase, combien y avait-il d'oiseaux ?",
                answer: NUM_WORDS[nOiseaux] ?? String(nOiseaux),
                alt: new Set([String(nOiseaux)]),
                explain: `C'était ${nOiseaux} oiseaux.`,
                isRecall: true
            };
        }
        return {
            text: "Petit rappel : dans la toute première phrase, combien y avait-il d'animaux ?",
            answer: NUM_WORDS[nTotal] ?? String(nTotal),
            alt: new Set([String(nTotal)]),
            explain: `C'était ${nTotal} animaux.`,
            isRecall: true
        };
    }

    async _startNextCard(ctx) {
        // Insertion du rappel différé juste après la 2e carte
        if (this.roundNum === 2 && !this.recallDone && this.cards.length > 0) {
            this.recallDone = true;
            this.currentQ = this._buildRecallQuestion(this.cards[0]);
            console.log('\n  ─── Rappel différé ───');
            await ctx.say('On va voir si tu te souviens.');
            await ctx.say(this.currentQ.text);
            return;
        }

        if (this.roundNum >= this.totalRounds) {
            await this._finishGame(ctx);
            return;
        }

        this.roundNum++;
        const card = generateCard(this.level);
        this.cards.push(card);
        this.currentCard = card;
        this.questionQueue = pickQuestions(card, 3);

        console.log(`\n  ─── Carte ${this.roundNum}/${this.totalRounds} (Niveau ${this.level}) ───`);
        console.log(`  Phrase : ${card.phrase}`);
        ctx.enterSession(this);
        await ctx.say(`Carte ${this.roundNum} sur ${this.totalRounds}. Écoute bien : ${card.phrase}`);
        await this._askNextQuestion(ctx);
    }

    async _askNextQuestion(ctx) {
        if (this.questionQueue.length === 0) {
            await this._startNextCard(ctx);
            return;
        }

        this.currentQ = this.questionQueue.shift();
        console.log(`  Question : ${this.currentQ.text}`);
        await ctx.say(this.currentQ.text);
    }

       async _finishGame(ctx) {
        const maxScore = this.totalRounds * 3 * 10 + 10;
        this.currentQ = null;
        this.currentCard = null;
        ctx.exitSession();

        let msg = `Fin de l'exercice ! Tu as obtenu ${this.score} points sur ${maxScore}. `;
        if (this.score >= maxScore * 0.7) {
            msg += 'Excellent, tu as une très bonne mémoire !';
        } else if (this.score >= maxScore * 0.4) {
            msg += 'Bien joué, on rejouera quand tu veux.';
        } else {
            msg += "C'est un bon entraînement, on recommencera.";
        }

        console.log(`\n  [LOGIC] ${msg}\n`);
        await ctx.say(msg);
    }

    // ------------------------------------------------------------------
    // COMMANDES VOCALES
    // ------------------------------------------------------------------
    async cmd_play(param, ctx) {
        this.level = 1;
        if (param) {
            for (const tok of param.split(/\s+/)) {
                if (/^\d+$/.test(tok)) {
                    this.level = Math.max(1, Math.min(5, parseInt(tok, 10)));
                    break;
                }
            }
        }

        this.score = 0;
        this.roundNum = 0;
        this.cards = new Array();
        this.recallDone = false;

        await ctx.say(
            `Jeu de logique et mémoire, niveau ${this.level}. ` +
            "J'énonce une phrase une seule fois, puis je te pose des questions. " +
            'Dis je ne sais pas pour passer sans perdre de point, ou stop pour arrêter.'
        );
        await this._startNextCard(ctx);
        return { ok: true, message: '' };
    }

    async cmd_status(param, ctx) {
        await ctx.say(`Score actuel : ${this.score} points, carte ${this.roundNum} sur ${this.totalRounds}.`);
        return { ok: true, message: '' };
    }

    async cmd_stop(param, ctx) {
        this.currentQ = null;
        this.currentCard = None;
        this.questionQueue = new Array();
        ctx.exitSession();
        return { ok: true, message: `Exercice arrêté. Score final : ${this.score} points.` };
    }

    // ------------------------------------------------------------------
    // GESTION DE SESSION (RÉPONSES AUX QUESTIONS)
    // ------------------------------------------------------------------
    async on_session_input(rawInput, ctx) {
        const low = rawInput.toLowerCase().trim();

        if (['stop', 'quitte', 'quitter', 'arrête', 'arrete', 'fin'].some(w => low.includes(w))) {
            return await this.cmd_stop(null, ctx);
        }

        if (low.includes('score') || low.includes('points')) {
            await this.cmd_status(null, ctx);
            if (this.currentQ) await ctx.say(this.currentQ.text);
            return { ok: true, message: '' };
        }

        if (!this.currentQ) {
            await this._startNextCard(ctx);
            return { ok: true, message: '' };
        }

        if (['répète', 'repete', 'encore', 'quoi'].some(w => low.includes(w))) {
            if (low.includes('phrase') && this.currentCard) {
                await ctx.say(this.currentCard.phrase);
            }
            await ctx.say(this.currentQ.text);
            return { ok: true, message: '' };
        }

        if (['je ne sais pas', 'sais pas', 'aucune idée', 'aucune idee', 'passe'].some(w => low.includes(w))) {
            await ctx.say(`Pas grave. ${this.currentQ.explain}`);
            await this._askNextQuestion(ctx);
            return { ok: true, message: '' };
        }

        if (matches(rawInput, this.currentQ)) {
            this.score += 10;
            console.log(`  ✓ Bravo ! Score : ${this.score}`);
            await ctx.say('Bravo !');
        } else {
            this.score = Math.max(0, this.score - 2);
            console.log(`  ✗ ${this.currentQ.explain} Score : ${this.score}`);
            await ctx.say(`Pas tout à fait. ${this.currentQ.explain}`);
        }

        await this._askNextQuestion(ctx);
        return { ok: true, message: '' };
    }
}

export function createPlugin() {
    return new LogicPlugin();
}
