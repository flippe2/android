// scheduler.js — Moteur de planification, météo, filtrage et propositions IA
import { AssistantClock } from './clock.js';

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']; // getDay() : 0 = Dimanche en JS
const TIME_WINDOWS = {
    early:     new Array(6, 9),
    morning:   new Array(6, 12),
    midday:    new Array(11, 14),
    afternoon: new Array(14, 18),
    evening:   new Array(18, 22),
    day:       new Array(8, 20),
    any:       new Array(0, 24)
};

const WMO_MAP = {
    0: 'sunny', 1: 'mostly_sunny', 2: 'partly_cloudy', 3: 'overcast',
    45: 'fog', 48: 'fog', 51: 'light_rain', 53: 'light_rain', 55: 'light_rain',
    61: 'light_rain', 63: 'light_rain', 65: 'heavy_rain',
    80: 'light_rain', 81: 'light_rain', 82: 'heavy_rain', 95: 'heavy_rain'
};

const STATE_KEY = 'elvy_scheduler_state';
const PROFILE_KEY = 'elvy_profile';

export class SchedulerEngine {
    /**
     * @param {Object} options
     * @param {AssistantClock} options.clock
     * @param {import('./ai_brain.js').AIBrain} options.brain
     * @param {Object} [options.config]
     */
    constructor({ clock, brain, config = {} }) {
        this.clock = clock;
        this.brain = brain;
        this.cfg = config;
        this.testMode = config.test_mode ?? true;

        this.activities = [];
        this.state = this._loadLocalJson(STATE_KEY, { events: [], weather_cache: null });
        this.profile = this._loadProfile();
        this.recipes = {};
        this.dialogues = {};
        this._weatherCache = { raw: null, at: null };
    }

    /** Charge les fichiers statiques (activities.csv, recipes.json, dialogues.json) depuis le dépôt */
    async init() {
        this.activities = await this._loadActivities();
        this.recipes = await this._fetchJson('recipes.json', {});
        this.dialogues = await this._fetchJson('dialogues.json', {});
    }

    _loadLocalJson(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return structuredClone(fallback);
            return JSON.parse(raw);
        } catch {
            return structuredClone(fallback);
        }
    }

    async _fetchJson(filename, fallback) {
        try {
            const res = await fetch(`./${filename}`, { cache: 'no-cache' });
            if (!res.ok) return structuredClone(fallback);
            return await res.json();
        } catch {
            return structuredClone(fallback);
        }
    }

    saveAll() {
        try {
            localStorage.setItem(STATE_KEY, JSON.stringify(this.state));
            localStorage.setItem(PROFILE_KEY, JSON.stringify(this.profile));
        } catch (e) {
            console.warn('[Scheduler] Erreur sauvegarde localStorage :', e);
        }
    }

    _loadProfile() {
        const p = this._loadLocalJson(PROFILE_KEY, {});
        const defaults = {
            taste_tags: {},
            fatigue_level: 5,
            mood_last: 'neutral',
            dialogues_done: {},
            dialogues_ignored: {},
            first_use: this._toIsoSeconds(this.clock.now())
        };
        for (const [k, v] of Object.entries(defaults)) {
            if (p[k] === undefined) p[k] = v;
        }
        return p;
    }

    _toIsoSeconds(date) {
        const pad = (n) => String(n).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    }

    _isSameDay(d1, d2) {
        return d1.getFullYear() === d2.getFullYear() &&
               d1.getMonth() === d2.getMonth() &&
               d1.getDate() === d2.getDate();
    }

    _daysDiff(now, past) {
        const dNow = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const dPast = new Date(past.getFullYear(), past.getMonth(), past.getDate());
        return Math.round((dNow - dPast) / 86400000);
    }

    /** Parseur CSV léger gérant les guillemets et reproduisant la lecture 2e ligne d'en-tête */
    _parseCsvRows(text) {
        const rows = [];
        let row = [], cell = '', inQuotes = false;
        const clean = text.replace(/^\uFEFF/, ''); // Retire le BOM UTF-8 éventuel

        for (let i = 0; i < clean.length; i++) {
            const ch = clean[i];
            const next = clean[i + 1];
            if (inQuotes) {
                if (ch === '"' && next === '"') { cell += '"'; i++; }
                else if (ch === '"') { inQuotes = false; }
                else { cell += ch; }
            } else {
                if (ch === '"') { inQuotes = true; }
                else if (ch === ',') { row.push(cell); cell = ''; }
                else if (ch === '\r' && next === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
                else if (ch === '\n' || ch === '\r') { row.push(cell); rows.push(row); row = []; cell = ''; }
                else { cell += ch; }
            }
        }
        if (cell.length > 0 || row.length > 0) {
            row.push(cell);
            rows.push(row);
        }
        return rows;
    }

    async _loadActivities() {
        try {
            const res = await fetch('./activities.csv', { cache: 'no-cache' });
            if (!res.ok) return [];
            const text = await res.text();
            const rows = this._parseCsvRows(text);
            if (rows.length < 3) return [];

            // Ligne 0 ignorée, ligne 1 = clés (identique à next(reader); keys = next(reader))
            const keys = rows[1].map(k => k.trim());
            const acts = [];

            for (let i = 2; i < rows.length; i++) {
                const r = rows[i];
                if (!r.some(c => c.trim())) continue;

                const act = {};
                keys.forEach((k, idx) => {
                    act[k] = (r[idx] ?? '').trim();
                });

                const name = act.name || '';
                if (act.priority === 'Supprimé' || !name) continue;
                act.id = `${name}@${act.destination || ''}`;
                acts.push(act);
            }
            return acts;
        } catch (e) {
            console.warn('[Scheduler] Erreur chargement activities.csv :', e);
            return [];
        }
    }

    logEvent(name, kind, extra = null, tags = null) {
        const ev = {
            when: this._toIsoSeconds(this.clock.now()),
            name,
            kind
        };
        if (tags) ev.tags = tags;
        if (extra) Object.assign(ev, extra);
        this.state.events.push(ev);
    }

    lastOfKind(name, kinds) {
        for (let i = this.state.events.length - 1; i >= 0; i--) {
            const e = this.state.events[i];
            if (e.name === name && kinds.includes(e.kind)) {
                return AssistantClock.parseDt(e.when);
            }
        }
        return null;
    }

    getLastDone(act) {
        const dt = this.lastOfKind(act.name, ['accepted', 'done']);
        if (dt) return dt;
        if (this.state.ignore_csv_last_done) return null;
        return AssistantClock.parseDt(act.last_done);
    }

    // --- Météo ---
    async getWeather() {
        const now = this.clock.now();
        if (this.testMode) {
            const conds = ['sunny', 'mostly_sunny', 'partly_cloudy', 'overcast', 'light_rain'];
            const temp = Math.floor(Math.random() * (27 - 4 + 1)) + 4;
            const cond = conds[Math.floor(Math.random() * conds.length)];
            const wind = Math.floor(Math.random() * (18 - 2 + 1)) + 2;
            return { condition: cond, temp_c: temp, feels_like_c: temp, wind_kmh: wind, uv_index: 3 };
        }

        const loc = this.cfg.location || {};
        const lat = loc.lat ?? 46.24; // Défaut Suisse romande / ou config
        const lon = loc.lon ?? 6.99;

        const cacheExpired = !this._weatherCache.raw || !this._weatherCache.at ||
            ((now - this._weatherCache.at) / 1000 > 1200);

        if (cacheExpired) {
            try {
                const url = `https://open-meteo.com{lat}&longitude=${lon}` +
                    `&hourly=temperature_2m,apparent_temperature,wind_speed_10m,uv_index,weather_code` +
                    `&forecast_days=1&timezone=auto`;
                const res = await fetch(url);
                if (res.ok) {
                    this._weatherCache.raw = await res.json();
                    this._weatherCache.at = now;
                }
            } catch (e) {
                console.warn('[Scheduler] Météo hors ligne :', e);
            }
        }

        const raw = this._weatherCache.raw;
        if (!raw || !raw.hourly) {
            return { condition: 'partly_cloudy', temp_c: 18, feels_like_c: 18, wind_kmh: 5, uv_index: 2 };
        }

        const h = Math.min(now.getHours(), raw.hourly.temperature_2m.length - 1);
        const code = Number(raw.hourly.weather_code[h] || 0);
        return {
            condition: WMO_MAP[code] || 'partly_cloudy',
            temp_c: Math.round(raw.hourly.temperature_2m[h]),
            feels_like_c: Math.round(raw.hourly.apparent_temperature[h]),
            wind_kmh: Math.round(raw.hourly.wind_speed_10m[h]),
            uv_index: Math.round(raw.hourly.uv_index[h] || 0)
        };
    }

    weatherIsExtreme(w) {
        return w.wind_kmh > 17 || w.temp_c > 26 || w.temp_c < 0 || ['heavy_rain', 'snow'].includes(w.condition);
    }

    // --- Filtrage et groupement ---
    filterAndGroup(weather) {
        const now = this.clock.now();
        const schedCfg = this.cfg.scheduler || {};
        const cdPropMs = (schedCfg.cooldown_proposed_h ?? 0.5) * 3600 * 1000;
        const cdRejMs = (schedCfg.cooldown_rejected_h ?? 6) * 3600 * 1000;
        const fatigue = this.profile.fatigue_level ?? 5;
        const currentWeekday = WEEKDAYS[now.getDay()];
        const currentHour = now.getHours();

              const candidates = [];
        for (const act of this.activities) {
            if (!['Utile', 'Agréable'].includes(act.priority)) continue;

            const wd = (act.weekdays || '').trim().toLowerCase();
            if (wd && !wd.split(',').map(d => d.trim()).includes(currentWeekday)) continue;

            const tw = (act.time_window || 'any').trim().toLowerCase();
            if (tw && tw !== 'any') {
                const inWindow = tw.split('|').some(p => {
                    const [start, end] = TIME_WINDOWS[p.trim()] || new Array(0, 24);

                    return currentHour >= start && currentHour < end;
                });
                if (!inWindow) continue;
            }

            if (fatigue >= 7 && ['exercise', 'sport', 'strength'].some(t => (act.tags || '').includes(t))) {
                continue;
            }
            if (act.environment === 'outdoor' && this.weatherIsExtreme(weather)) {
                continue;
            }

            const last = this.getLastDone(act);
            let days = parseFloat(act.days);
            if (isNaN(days)) days = 1.0;

            if (last) {
                if (days >= 1.0 && this._daysDiff(now, last) < Math.floor(days)) continue;
                if (days < 1.0 && (now - last) < days * 86400000) continue;
            }

            const lp = this.lastOfKind(act.name, ['proposed']);
            const lr = this.lastOfKind(act.name, ['rejected']);
            if ((lp && (now - lp) < cdPropMs) || (lr && (now - lr) < cdRejMs)) continue;

            candidates.push(act);
        }

        // Groupement par trip_group ou destination
        const groupsByKey = new Map();
        const solos = [];

        for (const act of candidates) {
            const trip = (act.trip_group || '').trim().toLowerCase();
            const dest = (act.destination || '').trim().toLowerCase();

            if (trip) {
                const k = `trip_${trip}`;
                if (!groupsByKey.has(k)) groupsByKey.set(k, []);
                groupsByKey.get(k).push(act);
            } else if (['', 'home', 'family'].includes(dest)) {
                solos.push(act);
            } else {
                if (!groupsByKey.has(dest)) groupsByKey.set(dest, []);
                groupsByKey.get(dest).push(act);
            }
        }

        const groups = [];
        for (const act of solos) {
            groups.push({ destination: `_solo_${act.id}`, activities: [act], score: this._score([act]) });
        }
        for (const [key, acts] of groupsByKey.entries()) {
            const slice = acts.slice(0, 3);
            groups.push({ destination: key, activities: slice, score: this._score(slice) });
        }

        groups.sort((a, b) => b.score - a.score);
        return groups;
    }

    _score(acts) {
        let s = 0.0;
        const taste = this.profile.taste_tags || {};
        for (const a of acts) {
            s += (parseFloat(a.importance) || 50) * 0.5 + (parseFloat(a.like) || 50) * 0.3;
            const tags = (a.tags || '').split('|');
            for (const t of tags) {
                s += (taste[t] || 0) * 15;
            }
        }
        return s;
    }

    fallbackHeuristic(iaInput) {
        const nProp = iaInput.n_propose || 3;
        const cands = (iaInput.candidates || []).slice(0, nProp);
        const proposals = cands.map((g, i) => ({
            group_id: g.group_id,
            activity_ids: g.activities.map(a => a.id),
            rank: i + 1,
            reason: 'Score élevé'
        }));
        const names = cands.map((g, i) => `${i + 1}. ` + g.activities.map(a => a.name).join(' + '));
        return { proposals, phrasing: 'Que préfères-tu ? ' + names.join(' / ') };
    }

    async tick(ctx) {
        const now = this.clock.now();
        const weather = await this.getWeather();
        console.log(`\n--- Tick @ ${this._toIsoSeconds(now).slice(0, 16).replace('T', ' ')} | ${weather.condition} ${weather.temp_c}°C ---`);

        // 1. Firing Obligatoire/Block
        const fired = [];
        for (const act of this.activities) {
            if (act.priority === 'Obligatoire' && act.mode === 'Block' && act.target) {
                const [th, tm] = act.target.split(':').map(Number);
                const targetDt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), th, tm, 0, 0);
                const last = this.getLastDone(act);
                const diffMs = now - targetDt;
                if ((!last || !this._isSameDay(last, now)) && diffMs >= 0 && diffMs <= 2 * 3600 * 1000) {
                    fired.push(act);
                    this.logEvent(act.name, 'fired', null, act.tags);
                }
            }
        }
        if (fired.length > 0) {
            return [{ is_firing: true, activities: fired }];
        }

        if (this.clock.isQuietTime()) {
            return [];
        }

        const groups = this.filterAndGroup(weather);
        if (groups.length === 0) {
            console.log('  Aucun candidat disponible.');
            return [];
        }

        const nProp = this.cfg.scheduler?.proposals_per_tick ?? 3;
        const iaInput = {
            now: this._toIsoSeconds(now).slice(0, 16),
            weather,
            n_propose: nProp,
            candidates: groups.slice(0, 8).map(g => ({
                group_id: g.destination,
                activities: g.activities.map(a => ({
                    id: a.id,
                    name: a.name,
                    tags: (a.tags || '').split('|')
                }))
            })),
            profile: {
                fatigue_level: this.profile.fatigue_level ?? 5,
                mood: this.profile.mood_last ?? 'neutral'
            }
        };

        const iaOut = await this.brain.chooseProposals(iaInput, (inp) => this.fallbackHeuristic(inp));
        const validGids = new Set(groups.map(g => g.destination));
        const proposals = (iaOut.proposals || []).filter(p => validGids.has(p.group_id));

        for (const p of proposals) {
            for (const aid of p.activity_ids) {
                this.logEvent(aid.split('@')[0], 'proposed', { group: p.group_id });
            }
        }

        if (proposals.length > 0 && iaOut.phrasing) {
            await ctx.say(iaOut.phrasing);
        }
        return proposals;
    }

    async acceptProposal(chosen, ctx) {
        let totalMin = 0;
        for (const aid of chosen.activity_ids) {
            const name = aid.split('@')[0];
            const act = this.activities.find(a => a.name === name);
            if (!act) continue;

            this.logEvent(name, 'accepted', null, act.tags);
            totalMin += (parseInt(act.before, 10) || 0) + (parseInt(act.after, 10) || 0);

            const recName = (act.prep_recipe || '').trim();
            if (recName && this.recipes[recName]) {
                const rec = this.recipes[recName];
                await ctx.say(`Préparation : ${rec.name}`);
                for (const step of (rec.steps || [])) {
                    console.log(`  ☐ ${step.text}`);
                }
            }
        }
        return totalMin / 60.0;
    }

    async checkDialogue(ctx) {
        const now = this.clock.now();
        for (const [did, d] of Object.entries(this.dialogues)) {
            const trig = d.trigger || {};
            const lastDone = AssistantClock.parseDt(this.profile.dialogues_done?.[did]);
            const cooldownMs = (trig.cooldown_h ?? 24) * 3600 * 1000;

            if (lastDone && (now - lastDone) < cooldownMs) continue;

            if ('hour' in trig && now.getHours() === trig.hour) {
                await ctx.say(d.question || '');
                const ans = await ctx.ask({ prompt: '  > ' });
                if (ans) {
                    this.profile.dialogues_done[did] = this._toIsoSeconds(now);
                    return true;
                }
            }
        }
        return false;
    }
}
