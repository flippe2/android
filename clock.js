// clock.js — Horloge centralisée supportant le temps réel et le mode simulation (offset)

export class AssistantClock {
    constructor({ mode = 'demo', quietHours = new Array(22, 7) } = {}) {
        this.mode = mode; // "demo" | "realtime"
        this.quietHours = [...quietHours];
        this.offsetHours = 0.0;
    }

    /** Retourne un objet Date JavaScript (temps réel ou simulé avec offset) */
    now() {
        const base = new Date();
        if (this.mode === 'realtime' || this.offsetHours === 0) {
            return base;
        }
        return new Date(base.getTime() + this.offsetHours * 3600 * 1000);
    }

    advanceHours(hours) {
        if (this.mode === 'demo') {
            this.offsetHours += hours;
        }
    }

    advanceMinutes(minutes) {
        this.advanceHours(minutes / 60.0);
    }

    jumpToMorning(targetHour = 7) {
        if (this.mode !== 'demo') return;
        const cur = this.now();
        const hoursToAdd = (24 - cur.getHours()) + targetHour - (cur.getMinutes() / 60.0);
        this.offsetHours += hoursToAdd;
    }

    reset() {
        this.offsetHours = 0.0;
    }

    isQuietTime() {
        const [start, end] = this.quietHours;
        const h = this.now().getHours();
        if (start > end) { // Traverse minuit (ex: 22h -> 7h)
            return h >= start || h < end;
        }
        return h >= start && h < end;
    }

    /** Approximation lever/coucher du soleil selon le mois [lever, coucher] */
    daylightBounds() {
        const m = this.now().getMonth() + 1; // getMonth() est 0-11 en JS, +1 pour 1-12
        if ([11, 12, 1, 2].includes(m)) {
            return;
        }
        if ([3, 4, 9, 10].includes(m)) {
            return;
        }
        return;
    }

    /** Analyse une chaîne ISO/SQL ("YYYY-MM-DD HH:MM(:SS)") ou une Date et renvoie une Date ou null */
    static parseDt(s) {
        if (!s) return null;
        if (s instanceof Date) {
            return isNaN(s.getTime()) ? null : s;
        }
        if (typeof s !== 'string') return null;

        // Normalise l'espace en 'T' et gère les formats YYYY-MM-DD HH:MM ou YYYY-MM-DD HH:MM:SS
        const match = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
        if (!match) return null;

        const [, year, month, day, hour, minute, second = '0'] = match;
        const d = new Date(
            Number(year),
            Number(month) - 1,
            Number(day),
            Number(hour),
            Number(minute),
            Number(second)
        );
        return isNaN(d.getTime()) ? null : d;
    }
}
